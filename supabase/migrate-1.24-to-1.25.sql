-- Mediary 1.24.0 -> 1.25.0. Run in the Supabase SQL Editor, then verify-database.sql. Safe to run again. Adds a table; changes no existing data.

-- Studio drafts and outlet templates
create table if not exists public.creative_items (
  org_id uuid not null references public.organizations(id) on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  type text not null check (type in ('project','template')),
  name text not null check (char_length(name) <= 120),
  category text check (char_length(category) <= 60),
  shared boolean not null default false,
  status text not null default 'active' check (status in ('active','archived')),
  version int not null default 1 check (version >= 1),
  record jsonb not null check (pg_column_size(record) <= 2000000),
  thumb text check (char_length(thumb) <= 400000),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_ms bigint not null,
  updated_ms bigint not null,
  primary key (org_id, id)
);
alter table public.creative_items enable row level security;
-- the creator is whoever first saved the item: it cannot be claimed for someone else, and editing never changes it
create or replace function public.creative_keep_creator() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then new.created_by := auth.uid(); else new.created_by := old.created_by; end if;
  end if;
  return new;
end $$;
drop trigger if exists creative_keep_creator on public.creative_items;
create trigger creative_keep_creator before insert or update on public.creative_items for each row execute function public.creative_keep_creator();
drop policy if exists "creative read" on public.creative_items; drop policy if exists "creative insert" on public.creative_items;
drop policy if exists "creative update" on public.creative_items; drop policy if exists "creative delete" on public.creative_items;
create policy "creative read" on public.creative_items for select to authenticated
  using (public.can_edit(org_id) and (shared or created_by = auth.uid() or public.is_org_owner(org_id)));
create policy "creative insert" on public.creative_items for insert to authenticated with check (public.can_edit(org_id));
create policy "creative update" on public.creative_items for update to authenticated
  using (public.can_edit(org_id) and (created_by = auth.uid() or (shared and type = 'template') or public.is_org_owner(org_id)))
  with check (public.can_edit(org_id));
create policy "creative delete" on public.creative_items for delete to authenticated
  using (public.can_edit(org_id) and (created_by = auth.uid() or public.is_org_owner(org_id)));
revoke all on public.creative_items from anon, authenticated;
grant select, insert, update, delete on public.creative_items to authenticated;
revoke all on function public.creative_keep_creator() from public, anon, authenticated;

-- files used by drafts and templates are kept, moved and exported like the rest
create or replace function public.platform_media_rewrite_urls(old_prefix text, reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare base text := public.media_base('r2'); np text; s int; g int; st int; c int; left_n bigint;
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
  update public.creative_items set thumb = replace(thumb, old_prefix, np), record = replace(record::text, old_prefix, np)::jsonb where thumb like old_prefix || '%' or record::text like '%' || old_prefix || '%';
  get diagnostics c = row_count;
  perform public.platform_log('media.rewrite', 'media', 'urls', 'Photo addresses', jsonb_build_object('summary', format('Rewrote photo addresses to R2: %s stories, %s graphics, %s settings. Reason: %s', s, g, st, trim(reason)), 'reason', trim(reason)));
  return jsonb_build_object('stories', s, 'graphics', g, 'settings', st, 'drafts_and_templates', c);
end $$;

create or replace function public.platform_media_orphans() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return (select jsonb_build_object('count', count(*), 'bytes', coalesce(sum(size), 0),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'org_id', x.org_id, 'provider', x.provider, 'path', x.path, 'size', x.size) order by x.size desc) from (select * from public.media_files mm where mm.status = 'ready' and mm.created_at < now() - interval '1 day' and (mm.legacy_path is null or mm.legacy_purged_at is not null) and not exists (select 1 from public.stories s where s.org_id = mm.org_id and (s.photo_url like '%' || mm.path || '%' or s.body like '%' || mm.path || '%')) and not exists (select 1 from public.graphics g where g.org_id = mm.org_id and (g.thumb like '%' || mm.path || '%' or g.record::text like '%' || mm.path || '%')) and not exists (select 1 from public.settings st where st.org_id = mm.org_id and st.value::text like '%' || mm.path || '%') and not exists (select 1 from public.creative_items ci where ci.org_id = mm.org_id and (ci.thumb like '%' || mm.path || '%' or ci.record::text like '%' || mm.path || '%')) order by mm.size desc limit 200) x), '[]'::jsonb))
    from public.media_files m where m.status = 'ready' and m.created_at < now() - interval '1 day' and (m.legacy_path is null or m.legacy_purged_at is not null)
      and not exists (select 1 from public.stories s where s.org_id = m.org_id and (s.photo_url like '%' || m.path || '%' or s.body like '%' || m.path || '%'))
      and not exists (select 1 from public.graphics g where g.org_id = m.org_id and (g.thumb like '%' || m.path || '%' or g.record::text like '%' || m.path || '%'))
      and not exists (select 1 from public.settings st where st.org_id = m.org_id and st.value::text like '%' || m.path || '%') and not exists (select 1 from public.creative_items ci where ci.org_id = m.org_id and (ci.thumb like '%' || m.path || '%' or ci.record::text like '%' || m.path || '%')));
end $$;

create or replace function public.outlet_export(org uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); res jsonb;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if not public.is_org_owner(org) then raise exception 'Only the outlet owner can export everything'; end if;
  if not public.rate_limit_me('export', 5, 3600) then raise exception 'You have exported several times in the last hour. Please try again later.'; end if;
  select jsonb_build_object(
    'app', 'mediary-outlet-export', 'format', 1, 'exported_at', now(),
    'outlet', (select jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'created_at', o.created_at) from public.organizations o where o.id = org),
    'team', coalesce((select jsonb_agg(jsonb_build_object('name', p.display_name, 'email', p.email, 'role', m.role, 'joined', m.created_at) order by m.created_at)
                        from public.memberships m left join public.profiles p on p.id = m.user_id where m.org_id = org), '[]'::jsonb),
    'stories', coalesce((select jsonb_agg(to_jsonb(s) order by s.created_ms) from public.stories s where s.org_id = org), '[]'::jsonb),
    'story_notes', coalesce((select jsonb_agg(to_jsonb(sp)) from public.story_private sp where sp.org_id = org), '[]'::jsonb),
    'graphics', coalesce((select jsonb_agg((to_jsonb(g) - 'thumb') order by g.created_ms) from public.graphics g where g.org_id = org), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(to_jsonb(a)) from public.assignments a where a.org_id = org), '[]'::jsonb),
    'drafts_and_templates', coalesce((select jsonb_agg((to_jsonb(ci) - 'thumb') order by ci.created_ms) from public.creative_items ci where ci.org_id = org), '[]'::jsonb),
    'settings', coalesce((select jsonb_object_agg(st.key, st.value) from public.settings st where st.org_id = org), '{}'::jsonb)
  ) into res;
  return res;
end $$;
