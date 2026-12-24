-- Mediary 1.30.0 -> 1.31.0 : Video Studio (run once in the Supabase SQL editor; safe to run again). Run 1.29-to-1.30 first.

create or replace function public.feature_keys() returns text[] language sql immutable as $$
  select array['studio','frontpage','meme','social','video','news_graphics','assignments','schedule']
$$;

alter table public.render_jobs drop constraint if exists render_jobs_status_check;
alter table public.render_jobs add constraint render_jobs_status_check check (status in ('queued','working','done','failed','cancelled','removed'));

create or replace function public.video_upload_request(org uuid, file_name text, file_mime text, file_size bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e jsonb; lim bigint; used bigint; ext text; new_id uuid := gen_random_uuid();
begin
  if auth.uid() is null or not coalesce(public.is_member(org), false) then raise exception 'Not allowed'; end if;
  if 'video' = any (public.features_off()) then raise exception 'Video Studio is switched off at the moment.'; end if;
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

create or replace function public.render_list(org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not coalesce(public.is_member(org), false) then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(x order by x->>'created_at' desc) from (
    select jsonb_build_object('id', j.id, 'name', left(j.spec->>'name', 80), 'status', j.status, 'progress', j.progress, 'error', j.error, 'created_at', j.created_at, 'input_id', j.input_id,
      'output_id', case when v.status = 'ready' and v.expires_at > now() then v.id end, 'expires_at', v.expires_at, 'size', v.size) as x
    from public.render_jobs j left join public.video_files v on v.id = j.output_id where j.org_id = render_list.org and j.status <> 'removed' order by j.created_at desc limit 50) q), '[]'::jsonb);
end $$;

-- a person clears a finished, failed or cancelled video: the finished copy and, if nothing else uses it, the original
create or replace function public.render_remove(job uuid) returns void
language plpgsql security definer set search_path = public as $$
declare j public.render_jobs;
begin
  select * into j from public.render_jobs where id = job for update;
  if not found or not coalesce(public.is_member(j.org_id), false) or not (coalesce(public.can_edit(j.org_id), false) or j.created_by = auth.uid()) then raise exception 'Not allowed'; end if;
  if j.status not in ('done','failed','cancelled') then raise exception 'This video is still being made.'; end if;
  update public.render_jobs set status = 'removed' where id = job;
  update public.video_files set status = 'deleted' where id = j.output_id;
  update public.video_files set status = 'deleted' where id = j.input_id and status <> 'deleted'
    and not exists (select 1 from public.render_jobs o where o.input_id = j.input_id and o.status <> 'removed');
end $$;

-- the overlay pictures and replacement sound are only needed while the video is made
create or replace function public.render_tidy() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('done','failed','cancelled') and old.status in ('queued','working') then
    update public.video_files f set status = 'deleted' where f.org_id = new.org_id and f.status <> 'deleted' and (f.mime = 'image/png' or f.mime like 'audio/%')
      and new.spec::text like '%' || f.id::text || '%'
      and not exists (select 1 from public.render_jobs o where o.id <> new.id and o.status in ('queued','working') and o.spec::text like '%' || f.id::text || '%');
  end if;
  return new;
end $$;
drop trigger if exists render_tidy on public.render_jobs;
create trigger render_tidy after update of status on public.render_jobs for each row execute function public.render_tidy();

revoke all on function public.render_remove(uuid), public.render_tidy() from public, anon, authenticated;
grant execute on function public.render_remove(uuid) to authenticated;
