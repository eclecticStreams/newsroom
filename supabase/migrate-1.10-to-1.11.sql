-- Mediary 1.11.0 — Storage service: one record per file, validated uploads, R2 support, move + clean-up tools.
-- Safe to run more than once. Run migrate-1.9-to-1.10.sql first. One transaction: if anything fails, nothing is changed.
begin;

-- ---------- 1. one record per stored file (whichever provider holds it) ----------
create table if not exists public.media_files (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null check (provider in ('supabase','r2')),
  path text not null,                                   -- supabase: <outlet>/<folder>/<hash>.<ext>   r2: mediary/outlets/<outlet>/<folder>/<hash>.<ext>
  legacy_path text,                                     -- the old Supabase path of a file that has been moved to R2
  legacy_purged_at timestamptz,                         -- set once the old Supabase copy has been deleted
  folder text not null default '',
  name text not null default '',
  mime text not null,
  size bigint not null check (size >= 0),
  sha256 text,                                          -- fingerprint of the file's bytes (empty for files that existed before 1.11.0)
  access text not null default 'public' check (access in ('public','private')),
  status text not null default 'ready' check (status in ('pending','ready','deleted')),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  moved_at timestamptz,
  deleted_at timestamptz
);
create unique index if not exists media_files_provider_path on public.media_files (provider, path);
create unique index if not exists media_files_org_sha on public.media_files (org_id, sha256) where sha256 is not null and status <> 'deleted';
create index if not exists media_files_org on public.media_files (org_id, status);
create table if not exists public.media_errors (        -- upload problems reported by the app, newest shown in the Console
  id bigserial primary key,
  org_id uuid references public.organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  provider text,
  message text not null,
  created_at timestamptz not null default now()
);
alter table public.media_files enable row level security;
alter table public.media_errors enable row level security;

-- files that were uploaded before 1.11.0 become records too (safe to re-run: existing records are skipped)
do $$ begin
  insert into public.media_files (org_id, provider, path, folder, name, mime, size, status, created_at)
  select o.id, 'supabase', so.name, coalesce(nullif(split_part(so.name, '/', 2), ''), ''), regexp_replace(so.name, '^.*/', ''),
         coalesce(so.metadata->>'mimetype', 'application/octet-stream'), coalesce((so.metadata->>'size')::bigint, 0), 'ready', so.created_at
  from storage.objects so join public.organizations o on o.id::text = split_part(so.name, '/', 1)
  where so.bucket_id = 'photos'
  on conflict (provider, path) do nothing;
exception when others then raise notice 'Existing photos could not be listed (%). They will not count towards storage until you re-run this file.', sqlerrm;
end $$;

-- ---------- 2. helpers ----------
create or replace function public.media_cfg(k text) returns text
language sql stable security definer set search_path = public as $$
  select value #>> '{}' from public.platform_config where key = k
$$;
create or replace function public.media_base(prov text) returns text
language sql stable security definer set search_path = public as $$
  select case when prov = 'r2' then nullif(regexp_replace(coalesce(public.media_cfg('media_public_base'), ''), '/+$', ''), '') else null end
$$;
create or replace function public.media_registered(p text) returns boolean     -- used by the photo-bucket upload policy
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.media_files m where m.provider = 'supabase' and m.path = p and m.uploaded_by = auth.uid() and m.status in ('pending','ready'))
$$;
-- storage used by an outlet: every file counted once (identical files are never stored twice); an upload that never finished stops counting after an hour
create or replace function public.org_storage_bytes(org uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(size), 0)::bigint from public.media_files where org_id = org and (status = 'ready' or (status = 'pending' and created_at > now() - interval '1 hour'))
$$;

-- ---------- 3. uploads: validate, apply the plan's storage allowance, never store the same file twice ----------
create or replace function public.request_upload(org uuid, file_folder text, file_name text, file_mime text, file_size bigint, file_sha text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e jsonb; lim bigint; used bigint; prov text; ext text; pth text; ex public.media_files; f text := lower(coalesce(file_folder, '')); new_id uuid;
begin
  if auth.uid() is null or not public.is_member(org) then raise exception 'Not allowed'; end if;
  ext := case file_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' when 'image/gif' then 'gif' when 'image/svg+xml' then 'svg' else null end;
  if ext is null then raise exception 'That file type is not allowed. Use a JPEG, PNG, WebP, GIF or SVG image.'; end if;
  if file_size is null or file_size <= 0 then raise exception 'The file is empty'; end if;
  if file_size > 10485760 then raise exception 'Images must be smaller than 10 MB.'; end if;
  if file_sha is null or file_sha !~ '^[0-9a-f]{64}$' then raise exception 'The file fingerprint is not valid'; end if;
  if f not in ('logos','news-images','graphics','frontpages','brand','stories') then raise exception 'Unknown upload folder'; end if;
  select * into ex from public.media_files where org_id = org and sha256 = file_sha and status <> 'deleted';
  if found then
    if ex.status = 'ready' then return jsonb_build_object('duplicate', true, 'id', ex.id, 'provider', ex.provider, 'path', ex.path, 'base', public.media_base(ex.provider)); end if;
    return jsonb_build_object('duplicate', false, 'resume', true, 'id', ex.id, 'provider', ex.provider, 'path', ex.path, 'base', public.media_base(ex.provider));   -- an unfinished upload of the same file: try again
  end if;
  e := public.org_effective(org); lim := (e->'limits'->>'storage_mb')::bigint; used := public.org_storage_bytes(org);
  if lim is not null and used + file_size > lim * 1048576 then
    perform public.plan_raise(e->>'plan_id', format('This outlet has used %s MB of the %s MB storage included in your %s plan.', round(used / 1048576.0, 1), lim, e->>'plan_name'));
  end if;
  prov := coalesce(nullif(public.media_cfg('media_provider'), ''), 'supabase');
  if prov = 'r2' and public.media_base('r2') is null then prov := 'supabase'; end if;
  pth := case when prov = 'r2' then 'mediary/outlets/' || org::text || '/' || f || '/' || file_sha || '.' || ext else org::text || '/' || f || '/' || file_sha || '.' || ext end;
  insert into public.media_files (org_id, provider, path, folder, name, mime, size, sha256, status, uploaded_by)
    values (org, prov, pth, f, left(regexp_replace(coalesce(file_name, ''), '[^A-Za-z0-9._ -]', '_', 'g'), 120), file_mime, file_size, file_sha, 'pending', auth.uid()) returning media_files.id into new_id;
  return jsonb_build_object('duplicate', false, 'id', new_id, 'provider', prov, 'path', pth, 'base', public.media_base(prov));
end $$;

create or replace function public.confirm_upload(media_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.media_files; real_size bigint;
begin
  select * into m from public.media_files where id = media_id and uploaded_by = auth.uid();
  if not found then raise exception 'Upload not found'; end if;
  if m.status = 'ready' then return jsonb_build_object('ok', true, 'provider', m.provider, 'path', m.path, 'base', public.media_base(m.provider)); end if;
  if m.status <> 'pending' then raise exception 'Upload not found'; end if;
  if m.provider = 'supabase' then   -- Supabase can tell us the real size
    select (metadata->>'size')::bigint into real_size from storage.objects where bucket_id = 'photos' and name = m.path;
    if real_size is null then raise exception 'The file did not arrive. Please try again.'; end if;
    if real_size > 10485760 then delete from storage.objects where bucket_id = 'photos' and name = m.path; update public.media_files set status = 'deleted', deleted_at = now() where id = m.id; raise exception 'Images must be smaller than 10 MB.'; end if;
    update public.media_files set size = real_size where id = m.id;
  end if;
  update public.media_files set status = 'ready' where id = m.id;
  return jsonb_build_object('ok', true, 'provider', m.provider, 'path', m.path, 'base', public.media_base(m.provider));
end $$;

create or replace function public.log_media_error(org uuid, prov text, msg text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_member(org) then return; end if;
  insert into public.media_errors (org_id, user_id, provider, message) values (org, auth.uid(), left(prov, 20), left(coalesce(msg, ''), 300));
  delete from public.media_errors where id < (select coalesce(max(id), 0) - 500 from public.media_errors);
end $$;

-- the photo bucket now only accepts a file the person registered through request_upload (so type, size and the plan allowance were already checked)
drop policy if exists "photos members insert" on storage.objects;
create policy "photos members insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_member_text((storage.foldername(name))[1]) and public.media_registered(name));
drop policy if exists "photos owner delete" on storage.objects;
create policy "photos owner delete" on storage.objects for delete to authenticated using (bucket_id = 'photos' and public.is_platform_admin());

-- a brand-new database change (URL rewrite below) must not be refused by plan rules
create or replace function public.enforce_brand_kit() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text; d jsonb := '{"fontHead":"Barlow Condensed","fontBody":"Barlow","headWeight":700,"bodyWeight":500,"cornerStyle":"soft","tagline":"","whatsapp":"","email":""}'; oldv jsonb;
begin
  if new.key <> 'brand' then return new; end if;
  if coalesce(current_setting('mediary.bypass_rules', true), '') = '1' then return new; end if;
  if coalesce(public.org_feature_text(new.org_id, 'brand_kit'), 'full') = 'full' then return new; end if;
  oldv := case when tg_op = 'UPDATE' then public.obj(old.value) else '{}'::jsonb end;
  foreach k in array array['logoAlt','fontHead','fontBody','headWeight','bodyWeight','cornerStyle','tagline','whatsapp','email'] loop
    if public.brand_norm(new.value->k, d->k) is distinct from public.brand_norm(oldv->k, d->k) then
      perform public.plan_raise(public.org_effective(new.org_id)->>'plan_id', 'The full Brand Kit (alternative logo, fonts, tagline and contact details) is not included in your plan.');
    end if;
  end loop;
  return new;
end $$;

-- ---------- 4. owner tools: move existing photos to R2, point every saved reference at the new address, clean up ----------
create or replace function public.platform_set_config(cfg_key text, cfg_value jsonb, reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare old jsonb; v text := cfg_value #>> '{}';
begin
  perform public.assert_platform_admin();
  if cfg_key not in ('storage_capacity_mb','media_provider','media_public_base') then raise exception 'Unknown setting'; end if;
  if cfg_key = 'media_provider' then
    if v not in ('supabase','r2') then raise exception 'Provider must be supabase or r2'; end if;
    if v = 'r2' and public.media_base('r2') is null then raise exception 'Set the public address for R2 files first'; end if;
  end if;
  if cfg_key = 'media_public_base' and v <> '' and v !~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._~/-]*)?$' then raise exception 'The public address must start with https:// and contain no spaces'; end if;
  select value into old from public.platform_config where key = cfg_key;
  insert into public.platform_config (key, value, updated_at) values (cfg_key, cfg_value, now()) on conflict (key) do update set value = excluded.value, updated_at = now();
  perform public.platform_log('config.set', 'config', cfg_key, cfg_key, jsonb_build_object('summary', cfg_key || ' set to ' || coalesce(v, '') || coalesce('. Reason: ' || nullif(trim(reason), ''), ''), 'from', old, 'to', cfg_value, 'reason', reason));
end $$;

create or replace function public.platform_media_to_move(batch int default 20) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object('remaining', (select count(*) from public.media_files where provider = 'supabase' and status = 'ready'),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'path', path, 'mime', mime, 'size', size)) from (select * from public.media_files where provider = 'supabase' and status = 'ready' order by created_at limit least(greatest(batch, 1), 50)) q), '[]'::jsonb));
end $$;

create or replace function public.platform_media_mark_moved(ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform public.assert_platform_admin();
  if public.media_base('r2') is null then raise exception 'Set the public address for R2 files first'; end if;
  update public.media_files set legacy_path = path, path = 'mediary/outlets/' || path, provider = 'r2', moved_at = now() where id = any (ids) and provider = 'supabase' and status = 'ready';
  get diagnostics n = row_count;
  return n;
end $$;

-- after EVERY file has been copied: every saved reference (story photo, graphics, brand logos) is rewritten to the new address
create or replace function public.platform_media_rewrite_urls(old_prefix text, reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare base text := public.media_base('r2'); np text; s int; g int; st int; left_n bigint;
begin
  perform public.assert_platform_admin();
  if base is null then raise exception 'Set the public address for R2 files first'; end if;
  if old_prefix is null or old_prefix !~ '^https://.+/storage/v1/object/public/photos/$' then raise exception 'Unexpected Supabase address'; end if;
  select count(*) into left_n from public.media_files where provider = 'supabase' and status = 'ready';
  if left_n > 0 then raise exception '% file(s) have not been moved to R2 yet', left_n; end if;
  if nullif(trim(coalesce(reason, '')), '') is null then raise exception 'Give a reason: it is recorded in the activity log'; end if;
  np := base || '/mediary/outlets/';
  perform set_config('mediary.bypass_rules', '1', true);
  update public.stories set photo_url = replace(photo_url, old_prefix, np), body = replace(body, old_prefix, np) where photo_url like old_prefix || '%' or body like '%' || old_prefix || '%';
  get diagnostics s = row_count;
  update public.graphics set thumb = replace(thumb, old_prefix, np), record = replace(record::text, old_prefix, np)::jsonb where thumb like old_prefix || '%' or record::text like '%' || old_prefix || '%';
  get diagnostics g = row_count;
  update public.settings set value = replace(value::text, old_prefix, np)::jsonb where value::text like '%' || old_prefix || '%';
  get diagnostics st = row_count;
  perform public.platform_log('media.rewrite', 'media', 'urls', 'Photo addresses', jsonb_build_object('summary', format('Rewrote photo addresses to R2: %s stories, %s graphics, %s settings. Reason: %s', s, g, st, trim(reason)), 'reason', trim(reason)));
  return jsonb_build_object('stories', s, 'graphics', g, 'settings', st);
end $$;

create or replace function public.platform_media_legacy(batch int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object('remaining', (select count(*) from public.media_files where legacy_path is not null and legacy_purged_at is null),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'legacy_path', legacy_path)) from (select id, legacy_path from public.media_files where legacy_path is not null and legacy_purged_at is null order by moved_at limit least(greatest(batch, 1), 100)) q), '[]'::jsonb));
end $$;
create or replace function public.platform_media_legacy_done(ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform public.assert_platform_admin();
  update public.media_files set legacy_purged_at = now() where id = any (ids) and legacy_path is not null;
  get diagnostics n = row_count; return n;
end $$;

-- files nothing refers to any more (older than a day, so uploads in progress are safe)
create or replace function public.platform_media_orphans() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return (select jsonb_build_object('count', count(*), 'bytes', coalesce(sum(size), 0),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'org_id', x.org_id, 'provider', x.provider, 'path', x.path, 'size', x.size) order by x.size desc) from (select * from public.media_files mm where mm.status = 'ready' and mm.created_at < now() - interval '1 day' and (mm.legacy_path is null or mm.legacy_purged_at is not null) and not exists (select 1 from public.stories s where s.org_id = mm.org_id and (s.photo_url like '%' || mm.path || '%' or s.body like '%' || mm.path || '%')) and not exists (select 1 from public.graphics g where g.org_id = mm.org_id and (g.thumb like '%' || mm.path || '%' or g.record::text like '%' || mm.path || '%')) and not exists (select 1 from public.settings st where st.org_id = mm.org_id and st.value::text like '%' || mm.path || '%') order by mm.size desc limit 200) x), '[]'::jsonb))
    from public.media_files m where m.status = 'ready' and m.created_at < now() - interval '1 day' and (m.legacy_path is null or m.legacy_purged_at is not null)
      and not exists (select 1 from public.stories s where s.org_id = m.org_id and (s.photo_url like '%' || m.path || '%' or s.body like '%' || m.path || '%'))
      and not exists (select 1 from public.graphics g where g.org_id = m.org_id and (g.thumb like '%' || m.path || '%' or g.record::text like '%' || m.path || '%'))
      and not exists (select 1 from public.settings st where st.org_id = m.org_id and st.value::text like '%' || m.path || '%'));
end $$;
create or replace function public.platform_media_delete(ids uuid[], reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  perform public.assert_platform_admin();
  if nullif(trim(coalesce(reason, '')), '') is null then raise exception 'Give a reason: it is recorded in the activity log'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'provider', provider, 'path', path)), '[]'::jsonb) into r from public.media_files where id = any (ids) and status = 'ready';
  update public.media_files set status = 'deleted', deleted_at = now() where id = any (ids) and status = 'ready';
  perform public.platform_log('media.delete', 'media', 'files', 'Unused files', jsonb_build_object('summary', format('Deleted %s unused file(s). Reason: %s', jsonb_array_length(r), trim(reason)), 'reason', trim(reason)));
  return r;
end $$;

create or replace function public.platform_storage() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cap bigint;
begin
  perform public.assert_platform_admin();
  select (value #>> '{}')::bigint into cap from public.platform_config where key = 'storage_capacity_mb';
  return jsonb_build_object(
    'capacity_mb', cap,
    'total_bytes', (select coalesce(sum(size), 0) from public.media_files where status = 'ready'),
    'files', (select count(*) from public.media_files where status = 'ready'),
    'uploaded_7d', (select coalesce(sum(size), 0) from public.media_files where status = 'ready' and created_at > now() - interval '7 days'),
    'uploaded_30d', (select coalesce(sum(size), 0) from public.media_files where status = 'ready' and created_at > now() - interval '30 days'),
    'by_provider', coalesce((select jsonb_object_agg(provider, jsonb_build_object('files', n, 'bytes', b)) from (select provider, count(*) n, coalesce(sum(size), 0) b from public.media_files where status = 'ready' group by provider) q), '{}'::jsonb),
    'by_plan', coalesce((select jsonb_object_agg(pid, b) from (select public.org_effective(org_id)->>'plan_id' pid, sum(size) b from public.media_files where status = 'ready' group by 1) q), '{}'::jsonb),
    'config', jsonb_build_object('provider', coalesce(nullif(public.media_cfg('media_provider'), ''), 'supabase'), 'base', coalesce(public.media_cfg('media_public_base'), '')),
    'to_move', (select count(*) from public.media_files where provider = 'supabase' and status = 'ready'),
    'legacy_to_purge', (select count(*) from public.media_files where legacy_path is not null and legacy_purged_at is null),
    'outlets', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'plan_id', public.org_effective(o.id)->>'plan_id', 'bytes', public.org_storage_bytes(o.id), 'limit_mb', public.org_limit(o.id, 'storage_mb')) order by o.name) from public.organizations o), '[]'::jsonb),
    'largest', coalesce((select jsonb_agg(jsonb_build_object('name', f.name, 'bytes', f.size, 'at', f.created_at, 'provider', f.provider, 'outlet', f.oname) order by f.size desc)
        from (select m.name, m.size, m.created_at, m.provider, o.name oname from public.media_files m join public.organizations o on o.id = m.org_id where m.status = 'ready' order by m.size desc limit 20) f), '[]'::jsonb),
    'errors', coalesce((select jsonb_agg(jsonb_build_object('at', e.created_at, 'provider', e.provider, 'message', e.message, 'outlet', o.name) order by e.id desc) from (select * from public.media_errors order by id desc limit 20) e left join public.organizations o on o.id = e.org_id), '[]'::jsonb));
end $$;

-- ---------- 5. privileges ----------
revoke all on public.media_files, public.media_errors from anon, authenticated;
revoke all on sequence public.media_errors_id_seq from anon, authenticated;
revoke all on function public.media_cfg(text), public.media_base(text), public.org_storage_bytes(uuid), public.enforce_brand_kit() from public, anon, authenticated;
revoke all on function public.media_registered(text), public.request_upload(uuid, text, text, text, bigint, text), public.confirm_upload(uuid), public.log_media_error(uuid, text, text),
  public.platform_set_config(text, jsonb, text), public.platform_media_to_move(int), public.platform_media_mark_moved(uuid[]), public.platform_media_rewrite_urls(text, text),
  public.platform_media_legacy(int), public.platform_media_legacy_done(uuid[]), public.platform_media_orphans(), public.platform_media_delete(uuid[], text), public.platform_storage() from public, anon;
grant execute on function public.media_registered(text), public.request_upload(uuid, text, text, text, bigint, text), public.confirm_upload(uuid), public.log_media_error(uuid, text, text),
  public.platform_set_config(text, jsonb, text), public.platform_media_to_move(int), public.platform_media_mark_moved(uuid[]), public.platform_media_rewrite_urls(text, text),
  public.platform_media_legacy(int), public.platform_media_legacy_done(uuid[]), public.platform_media_orphans(), public.platform_media_delete(uuid[], text), public.platform_storage() to authenticated;
insert into public.platform_config (key, value) values ('media_provider', '"supabase"') on conflict (key) do nothing;
insert into public.platform_config (key, value) values ('media_public_base', '""') on conflict (key) do nothing;

-- lets the upload service confirm that an R2 upload was registered by this person before it signs anything
create or replace function public.media_for_signing(media_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('provider', provider, 'path', path, 'mime', mime, 'size', size, 'status', status)
  from public.media_files where id = media_id and uploaded_by = auth.uid() and status in ('pending','ready')
$$;
revoke all on function public.media_for_signing(uuid) from public, anon;
grant execute on function public.media_for_signing(uuid) to authenticated;

commit;
