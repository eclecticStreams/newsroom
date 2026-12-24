-- Mediary 1.29.0 -> 1.30.0 : private video files and the render queue (run once in the Supabase SQL editor; safe to run again).
-- The files live in a PRIVATE R2 bucket. The render worker proves itself with a secret you set below:
--     select public.set_render_secret('a-long-random-text-of-at-least-32-characters');

create table if not exists public.video_files (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete set null,   -- null = outlet removed; the clean-up then removes the file
  kind text not null check (kind in ('upload','render')),
  path text not null unique,
  name text not null default '',
  mime text not null,
  size bigint not null default 0 check (size >= 0),
  status text not null default 'pending' check (status in ('pending','ready','deleted')),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,                                                 -- finished videos only (30 days)
  purged_at timestamptz                                                   -- set once the stored file has been removed
);
create index if not exists video_files_org on public.video_files (org_id, status);

create table if not exists public.render_jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  input_id uuid not null references public.video_files(id) on delete cascade,
  output_id uuid references public.video_files(id) on delete set null,
  spec jsonb not null,
  status text not null default 'queued' check (status in ('queued','working','done','failed','cancelled')),
  progress int not null default 0,
  attempts int not null default 0,
  lease uuid,
  locked_until timestamptz,
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists render_jobs_queue on public.render_jobs (status, created_at);
create index if not exists render_jobs_org on public.render_jobs (org_id, created_at desc);

-- no direct access at all: everything goes through the functions below
alter table public.video_files enable row level security;
alter table public.render_jobs enable row level security;

-- video counts towards the outlet's storage allowance
create or replace function public.org_storage_bytes(org uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select (select coalesce(sum(size), 0) from public.media_files m where m.org_id = org and (m.status = 'ready' or (m.status = 'pending' and m.created_at > now() - interval '1 hour')))::bigint
       + (select coalesce(sum(size), 0) from public.video_files v where v.org_id = org and (v.status = 'ready' or (v.status = 'pending' and v.created_at > now() - interval '1 hour'))
            and (v.expires_at is null or v.expires_at > now()))::bigint
$$;

-- 0 = no video on this plan, null = no limit
create or replace function public.video_seconds(org uuid) returns int
language sql stable security definer set search_path = public as $$
  select (public.org_effective(org)->'limits'->>'max_video_seconds')::int
$$;

create or replace function public.video_upload_request(org uuid, file_name text, file_mime text, file_size bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e jsonb; lim bigint; used bigint; ext text; new_id uuid := gen_random_uuid();
begin
  if auth.uid() is null or not coalesce(public.is_member(org), false) then raise exception 'Not allowed'; end if;
  e := public.org_effective(org);
  if (e->'limits'->>'max_video_seconds')::int = 0 then perform public.plan_raise(e->>'plan_id', format('Video is not included in your %s plan.', e->>'plan_name')); end if;
  ext := case file_mime when 'video/mp4' then 'mp4' when 'video/quicktime' then 'mov' when 'video/webm' then 'webm' when 'image/png' then 'png' when 'audio/mpeg' then 'mp3' when 'audio/mp4' then 'm4a' end;
  if ext is null then raise exception 'That file type is not allowed. Use an MP4, MOV or WebM video, a PNG overlay, or MP3 or M4A audio.'; end if;
  if file_size is null or file_size <= 0 then raise exception 'The file is empty'; end if;
  if file_size > (case when file_mime like 'video/%' then 209715200 when file_mime like 'audio/%' then 31457280 else 10485760 end) then
    raise exception 'That file is too large. Videos can be up to 200 MB, audio 30 MB and overlays 10 MB.'; end if;
  if (select count(*) from public.video_files v where v.org_id = org and v.status = 'pending' and v.created_at > now() - interval '1 hour') >= 30 then raise exception 'Too many uploads are still unfinished. Wait a few minutes.'; end if;
  lim := (e->'limits'->>'storage_mb')::bigint; used := public.org_storage_bytes(org);
  if lim is not null and used + file_size > lim * 1048576 then
    perform public.plan_raise(e->>'plan_id', format('This outlet has used %s MB of the %s MB storage included in your %s plan.', round(used / 1048576.0, 1), lim, e->>'plan_name'));
  end if;
  insert into public.video_files (id, org_id, kind, path, name, mime, size, uploaded_by)
    values (new_id, org, 'upload', 'mediary/video/' || org::text || '/uploads/' || new_id::text || '.' || ext, left(regexp_replace(coalesce(file_name, ''), '[^A-Za-z0-9._ -]', '_', 'g'), 120), file_mime, file_size, auth.uid());
  return jsonb_build_object('id', new_id);
end $$;

-- what the upload/download service needs to sign one file: the uploader while pending, any member of the outlet once ready
create or replace function public.video_for_signing(file_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('path', v.path, 'mime', v.mime, 'size', v.size, 'status', v.status, 'name', v.name, 'kind', v.kind)
  from public.video_files v where v.id = file_id and v.org_id is not null and coalesce(public.is_member(v.org_id), false) and (v.expires_at is null or v.expires_at > now())
    and (v.status = 'ready' or (v.status = 'pending' and v.kind = 'upload' and v.uploaded_by = auth.uid()))
$$;

create or replace function public.video_confirm(file_id uuid, real_size bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v public.video_files;
begin
  select * into v from public.video_files where id = file_id and uploaded_by = auth.uid() and kind = 'upload' and status = 'pending';
  if not found or not coalesce(public.is_member(v.org_id), false) then raise exception 'Upload not found'; end if;
  if real_size is null or real_size <= 0 or real_size > v.size then raise exception 'The uploaded file is not what was declared.'; end if;
  update public.video_files set status = 'ready', size = real_size where id = v.id;
end $$;

create or replace function public.video_delete(file_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v public.video_files;
begin
  select * into v from public.video_files where id = file_id and status <> 'deleted';
  if not found or not coalesce(public.is_member(v.org_id), false) or not (coalesce(public.can_edit(v.org_id), false) or v.uploaded_by = auth.uid()) then raise exception 'Not allowed'; end if;
  if exists (select 1 from public.render_jobs j where j.status in ('queued','working') and (j.input_id = v.id or j.spec::text like '%' || v.id::text || '%')) then raise exception 'A video being made still needs this file.'; end if;
  update public.video_files set status = 'deleted' where id = v.id;
end $$;

-- spec: {ratio, res, fit, start, end, volume, box:{x,y,w,h}, overlays:[{id,from,to}], audio}
create or replace function public.render_create(org uuid, input uuid, spec jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare e jsonb; lim bigint; o jsonb; new_id uuid := gen_random_uuid();
begin
  if auth.uid() is null or not coalesce(public.is_member(org), false) then raise exception 'Not allowed'; end if;
  e := public.org_effective(org);
  if (e->'limits'->>'max_video_seconds')::int = 0 then perform public.plan_raise(e->>'plan_id', format('Video is not included in your %s plan.', e->>'plan_name')); end if;
  if spec is null or jsonb_typeof(spec) <> 'object' or length(spec::text) > 8000 then raise exception 'The video settings are not valid'; end if;
  if coalesce(spec->>'ratio', '') not in ('9:16','1:1','4:5','16:9') or coalesce(spec->>'res', '') not in ('720','1080') then raise exception 'Choose a size for the video'; end if;
  if not exists (select 1 from public.video_files v where v.id = input and v.org_id = org and v.status = 'ready' and v.mime like 'video/%' and (v.expires_at is null or v.expires_at > now())) then raise exception 'Upload the video first'; end if;
  if spec ? 'overlays' then
    if jsonb_typeof(spec->'overlays') <> 'array' or jsonb_array_length(spec->'overlays') > 20 then raise exception 'Too many overlays'; end if;
    for o in select * from jsonb_array_elements(spec->'overlays') loop
      if not exists (select 1 from public.video_files v where v.id::text = o->>'id' and v.org_id = org and v.status = 'ready' and v.mime = 'image/png') then raise exception 'An overlay picture is missing'; end if;
    end loop;
  end if;
  if coalesce(spec->>'audio', '') <> '' and not exists (select 1 from public.video_files v where v.id::text = spec->>'audio' and v.org_id = org and v.status = 'ready' and v.mime like 'audio/%') then raise exception 'The audio file is missing'; end if;
  if (select count(*) from public.render_jobs j where j.org_id = org and j.status in ('queued','working')) >= 3 then raise exception 'Three videos are already being made. Wait for one to finish.'; end if;
  lim := (e->'limits'->>'storage_mb')::bigint;
  if lim is not null and public.org_storage_bytes(org) >= lim * 1048576 then perform public.plan_raise(e->>'plan_id', 'This outlet has no storage left for a new video.'); end if;
  perform public.record_export(org, 'video', new_id::text);   -- counts towards the month; given back if the video cannot be made
  insert into public.render_jobs (id, org_id, created_by, input_id, spec) values (new_id, org, auth.uid(), input, spec);
  return new_id;
end $$;

create or replace function public.render_refund(job uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.export_log where kind = 'video' and ref = job::text
$$;

create or replace function public.render_cancel(job uuid) returns void
language plpgsql security definer set search_path = public as $$
declare j public.render_jobs;
begin
  select * into j from public.render_jobs where id = job for update;
  if not found or not coalesce(public.is_member(j.org_id), false) or not (coalesce(public.can_edit(j.org_id), false) or j.created_by = auth.uid()) then raise exception 'Not allowed'; end if;
  if j.status <> 'queued' then raise exception 'Only a video that is still waiting can be cancelled.'; end if;
  update public.render_jobs set status = 'cancelled', finished_at = now() where id = job;
  perform public.render_refund(job);
end $$;

create or replace function public.render_list(org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not coalesce(public.is_member(org), false) then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(x order by x->>'created_at' desc) from (
    select jsonb_build_object('id', j.id, 'status', j.status, 'progress', j.progress, 'error', j.error, 'created_at', j.created_at, 'input_id', j.input_id,
      'output_id', case when v.status = 'ready' and v.expires_at > now() then v.id end, 'expires_at', v.expires_at, 'size', v.size) as x
    from public.render_jobs j left join public.video_files v on v.id = j.output_id where j.org_id = render_list.org order by j.created_at desc limit 50) q), '[]'::jsonb);
end $$;

-- ---------- the worker (proves itself with the secret; called through api/render.js) ----------
create or replace function public.set_render_secret(secret text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if length(coalesce(secret, '')) < 32 then raise exception 'Use at least 32 characters'; end if;
  insert into public.platform_config (key, value) values ('render_secret_hash', to_jsonb(encode(sha256(convert_to(secret, 'UTF8')), 'hex')))
    on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;
create or replace function public.render_auth(secret text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.platform_config where key = 'render_secret_hash' and value #>> '{}' = encode(sha256(convert_to(coalesce(secret, ''), 'UTF8')), 'hex')) then
    raise exception 'Not allowed' using errcode = '42501'; end if;
end $$;

create or replace function public.render_claim(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare j public.render_jobs; v public.video_files; out_id uuid; ticket uuid := gen_random_uuid(); r record;
begin
  perform public.render_auth(secret);
  insert into public.platform_config (key, value) values ('render_seen', to_jsonb(now())) on conflict (key) do update set value = excluded.value, updated_at = now();
  -- a worker that stopped half way: try once more, then give up and give the export back
  for r in select id, attempts from public.render_jobs where status = 'working' and locked_until < now() for update skip locked loop
    if r.attempts < 2 then update public.render_jobs set status = 'queued', lease = null, progress = 0 where id = r.id;
    else update public.render_jobs set status = 'failed', error = 'The video took too long or the render service stopped.', finished_at = now() where id = r.id; perform public.render_refund(r.id); end if;
  end loop;
  select * into j from public.render_jobs where status = 'queued' order by created_at limit 1 for update skip locked;
  if not found then return null; end if;
  out_id := j.output_id;
  if out_id is null then
    out_id := gen_random_uuid();
    insert into public.video_files (id, org_id, kind, path, name, mime, uploaded_by, expires_at)
      values (out_id, j.org_id, 'render', 'mediary/video/' || j.org_id::text || '/renders/' || j.id::text || '.mp4', 'video.mp4', 'video/mp4', j.created_by, now() + interval '30 days');
  end if;
  update public.render_jobs set status = 'working', attempts = attempts + 1, lease = ticket, locked_until = now() + interval '35 minutes', output_id = out_id where id = j.id;
  select * into v from public.video_files where id = j.input_id;
  return jsonb_build_object('job', j.id, 'lease', ticket, 'spec', j.spec, 'max_seconds', public.video_seconds(j.org_id),
    'input', jsonb_build_object('path', v.path, 'mime', v.mime),
    'files', coalesce((select jsonb_object_agg(f.id, jsonb_build_object('path', f.path, 'mime', f.mime)) from public.video_files f where f.org_id = j.org_id and f.status = 'ready' and j.spec::text like '%' || f.id::text || '%'), '{}'::jsonb),
    'output', (select path from public.video_files where id = out_id));
end $$;

create or replace function public.render_progress(secret text, job uuid, ticket uuid, percent int) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  perform public.render_auth(secret);
  update public.render_jobs set progress = greatest(0, least(99, percent)), locked_until = now() + interval '35 minutes' where id = job and lease = ticket and status = 'working';
  return found;
end $$;

-- the output path, so the service can check the file arrived before calling render_finish
create or replace function public.render_output(secret text, job uuid, ticket uuid) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.render_auth(secret);
  return (select v.path from public.render_jobs j join public.video_files v on v.id = j.output_id where j.id = job and j.lease = ticket and j.status = 'working');
end $$;

create or replace function public.render_finish(secret text, job uuid, ticket uuid, out_size bigint) returns boolean
language plpgsql security definer set search_path = public as $$
declare j public.render_jobs;
begin
  perform public.render_auth(secret);
  select * into j from public.render_jobs where id = job and lease = ticket and status = 'working' for update;
  if not found or coalesce(out_size, 0) <= 0 then return false; end if;
  update public.video_files set status = 'ready', size = out_size, expires_at = now() + interval '30 days' where id = j.output_id;
  update public.render_jobs set status = 'done', progress = 100, finished_at = now(), error = null where id = job;
  return true;
end $$;

create or replace function public.render_fail(secret text, job uuid, ticket uuid, message text) returns boolean
language plpgsql security definer set search_path = public as $$
declare j public.render_jobs;
begin
  perform public.render_auth(secret);
  select * into j from public.render_jobs where id = job and lease = ticket and status = 'working' for update;
  if not found then return false; end if;
  update public.render_jobs set status = 'failed', finished_at = now(), error = left(coalesce(nullif(message, ''), 'The video could not be made.'), 300) where id = job;
  update public.video_files set status = 'deleted' where id = j.output_id;
  perform public.render_refund(job);
  return true;
end $$;

-- files whose stored copy should be removed: deleted, expired finished videos, abandoned uploads, removed outlets
create or replace function public.video_purge_list(secret text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.render_auth(secret);
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'path', path)) from (select id, path from public.video_files where purged_at is null and (status = 'deleted' or org_id is null
    or (expires_at < now()) or (status = 'pending' and kind = 'upload' and created_at < now() - interval '24 hours')) order by created_at limit 50) q), '[]'::jsonb);
end $$;
create or replace function public.video_purged(secret text, ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.render_auth(secret);
  update public.video_files set status = 'deleted', purged_at = now() where id = any (ids) and (status = 'deleted' or org_id is null or expires_at < now() or (status = 'pending' and created_at < now() - interval '24 hours'));
end $$;

create or replace function public.platform_video_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object('secret_set', exists (select 1 from public.platform_config where key = 'render_secret_hash'),
    'seen', (select value #>> '{}' from public.platform_config where key = 'render_seen'),
    'queued', (select count(*) from public.render_jobs where status = 'queued'), 'working', (select count(*) from public.render_jobs where status = 'working'),
    'failed_week', (select count(*) from public.render_jobs where status = 'failed' and finished_at > now() - interval '7 days'),
    'done_week', (select count(*) from public.render_jobs where status = 'done' and finished_at > now() - interval '7 days'));
end $$;

revoke all on public.video_files, public.render_jobs from public, anon, authenticated;
revoke all on function public.org_storage_bytes(uuid), public.video_seconds(uuid), public.render_refund(uuid), public.set_render_secret(text), public.render_auth(text),
  public.video_upload_request(uuid,text,text,bigint), public.video_for_signing(uuid), public.video_confirm(uuid,bigint), public.video_delete(uuid),
  public.render_create(uuid,uuid,jsonb), public.render_cancel(uuid), public.render_list(uuid), public.platform_video_status(),
  public.render_claim(text), public.render_progress(text,uuid,uuid,int), public.render_output(text,uuid,uuid), public.render_finish(text,uuid,uuid,bigint),
  public.render_fail(text,uuid,uuid,text), public.video_purge_list(text), public.video_purged(text,uuid[]) from public, anon, authenticated;
grant execute on function public.video_upload_request(uuid,text,text,bigint), public.video_for_signing(uuid), public.video_confirm(uuid,bigint), public.video_delete(uuid),
  public.render_create(uuid,uuid,jsonb), public.render_cancel(uuid), public.render_list(uuid), public.platform_video_status() to authenticated;
-- these check the render secret themselves
grant execute on function public.render_claim(text), public.render_progress(text,uuid,uuid,int), public.render_output(text,uuid,uuid), public.render_finish(text,uuid,uuid,bigint),
  public.render_fail(text,uuid,uuid,text), public.video_purge_list(text), public.video_purged(text,uuid[]) to anon;
