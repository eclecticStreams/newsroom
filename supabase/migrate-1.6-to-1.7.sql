-- Mediary 1.7.0 migration: run once (from 1.6.x). Then run verify-database.sql.
-- ===== Mediary 1.7.0 — Owner Console (platform owner dashboard, outlet and user controls, limits, audit log) =====
-- Safe to run more than once. Nothing is dropped or deleted. Uses only the normal SQL Editor; no extra keys are needed.

-- ---------- columns ----------
alter table public.organizations add column if not exists status text not null default 'active';
alter table public.organizations drop constraint if exists organizations_status_check;
alter table public.organizations add constraint organizations_status_check check (status in ('active','suspended'));
alter table public.organizations add column if not exists suspended_reason text;
alter table public.organizations add column if not exists limits jsonb not null default '{}'::jsonb;    -- {max_stories, max_members, max_graphics}; missing = unlimited
alter table public.organizations add column if not exists features jsonb not null default '{}'::jsonb;  -- {tones, families, blocked_layouts, frontpage_styles}; missing = everything allowed
alter table public.profiles add column if not exists suspended boolean not null default false;
alter table public.profiles add column if not exists last_seen_at timestamptz;

-- private owner-only tables: row-level security ON and no policies and no grants, so only the platform_* functions below can touch them
create table if not exists public.platform_notes (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  note text not null default '',
  updated_at timestamptz not null default now()
);
create table if not exists public.platform_audit (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor uuid references auth.users(id) on delete set null,
  actor_email text,
  action text not null,
  target_type text,
  target_id text,
  target_name text,
  detail jsonb not null default '{}'::jsonb
);
alter table public.platform_notes enable row level security;
alter table public.platform_audit enable row level security;
revoke all on public.platform_notes, public.platform_audit from anon, authenticated;

-- ---------- a suspended outlet or a suspended person has no access ----------
create or replace function public.org_active(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select status = 'active' from public.organizations where id = org), false)
$$;
create or replace function public.user_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select not coalesce((select suspended from public.profiles where id = auth.uid()), false)
$$;
create or replace function public.is_member(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships where org_id = org and user_id = auth.uid()) and public.org_active(org) and public.user_ok()
$$;
create or replace function public.is_org_owner(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships where org_id = org and user_id = auth.uid() and role = 'owner') and public.org_active(org) and public.user_ok()
$$;
create or replace function public.can_edit(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships where org_id = org and user_id = auth.uid() and role in ('owner','editor')) and public.org_active(org) and public.user_ok()
$$;
create or replace function public.member_role(org uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when public.org_active(org) and public.user_ok() then (select role from public.memberships where org_id = org and user_id = auth.uid()) end
$$;
-- the public website shows an outlet's published stories only while the outlet is active
drop policy if exists "stories read" on public.stories;
create policy "stories read" on public.stories for select
  using ((status = 'published' and public.org_active(org_id)) or public.can_edit(org_id) or (public.is_member(org_id) and author_id = auth.uid()));

-- ---------- limits set by the platform owner ----------
create or replace function public.enforce_outlet_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; n int; lim_key text := tg_argv[0]; tbl text := tg_argv[1]; pk text := tg_argv[2]; noun text := tg_argv[3]; existing boolean;
begin
  select nullif(limits->>lim_key, '')::int into lim from public.organizations where id = new.org_id;
  if lim is null then return new; end if;
  execute format('select exists (select 1 from public.%I where org_id = $1 and %I::text = $2)', tbl, pk) into existing using new.org_id, to_jsonb(new)->>pk;
  if existing then return new; end if;   -- updating a row that already exists never counts against the limit
  execute format('select count(*) from public.%I where org_id = $1', tbl) into n using new.org_id;
  if n >= lim then raise exception 'This outlet has reached its limit of % % (set by the platform owner)', lim, noun; end if;
  return new;
end $$;
drop trigger if exists limit_stories on public.stories;
create trigger limit_stories before insert on public.stories for each row execute function public.enforce_outlet_limit('max_stories', 'stories', 'id', 'stories');
drop trigger if exists limit_graphics on public.graphics;
create trigger limit_graphics before insert on public.graphics for each row execute function public.enforce_outlet_limit('max_graphics', 'graphics', 'id', 'graphics');
drop trigger if exists limit_members on public.memberships;
create trigger limit_members before insert on public.memberships for each row execute function public.enforce_outlet_limit('max_members', 'memberships', 'user_id', 'team members');

-- ---------- the owner's functions (each one refuses anyone who is not a platform admin) ----------
create or replace function public.assert_platform_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin if not public.is_platform_admin() then raise exception 'Platform owner access only'; end if; end $$;
create or replace function public.platform_log(act text, ttype text, tid text, tname text, det jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.platform_audit (actor, actor_email, action, target_type, target_id, target_name, detail)
  values (auth.uid(), (select email from public.profiles where id = auth.uid()), act, ttype, tid, tname, coalesce(det, '{}'::jsonb));
end $$;

create or replace function public.touch_seen() returns void
language sql security definer set search_path = public as $$
  update public.profiles set last_seen_at = now() where id = auth.uid()
$$;

create or replace function public.platform_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object(
    'outlets', (select count(*) from public.organizations),
    'suspended_outlets', (select count(*) from public.organizations where status = 'suspended'),
    'users', (select count(*) from public.profiles),
    'suspended_users', (select count(*) from public.profiles where suspended),
    'active_users_7d', (select count(*) from public.profiles where last_seen_at > now() - interval '7 days'),
    'stories', (select count(*) from public.stories),
    'published', (select count(*) from public.stories where status = 'published'),
    'graphics', (select count(*) from public.graphics),
    'new_outlets_30d', (select count(*) from public.organizations where created_at > now() - interval '30 days'),
    'new_users_30d', (select count(*) from public.profiles where created_at > now() - interval '30 days'),
    'graphics_by_kind', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, count(*) n from public.graphics group by kind) k),
    'signups', (select coalesce(jsonb_agg(jsonb_build_object('day', d, 'users', n) order by d), '[]'::jsonb) from (select created_at::date d, count(*) n from public.profiles where created_at > now() - interval '30 days' group by 1) s)
  );
end $$;

create or replace function public.platform_outlets() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(x order by x->>'created_at' desc) from (
    select jsonb_build_object(
      'id', o.id, 'name', o.name, 'slug', o.slug, 'status', o.status, 'suspended_reason', o.suspended_reason, 'created_at', o.created_at,
      'limits', o.limits, 'features', o.features, 'note', coalesce((select n.note from public.platform_notes n where n.org_id = o.id), ''),
      'owner_email', (select p.email from public.memberships m join public.profiles p on p.id = m.user_id where m.org_id = o.id and m.role = 'owner' order by m.created_at limit 1),
      'members', (select count(*) from public.memberships m where m.org_id = o.id),
      'stories', (select count(*) from public.stories s where s.org_id = o.id),
      'published', (select count(*) from public.stories s where s.org_id = o.id and s.status = 'published'),
      'graphics', (select count(*) from public.graphics g where g.org_id = o.id),
      'last_activity_ms', greatest((select max(updated_ms) from public.stories s where s.org_id = o.id), (select max(created_ms) from public.graphics g where g.org_id = o.id))
    ) x from public.organizations o) t), '[]'::jsonb);
end $$;

create or replace function public.platform_outlet_members(org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', p.id, 'email', p.email, 'name', p.display_name, 'role', m.role, 'suspended', p.suspended, 'last_seen_at', p.last_seen_at, 'joined', m.created_at) order by m.created_at)
    from public.memberships m join public.profiles p on p.id = m.user_id where m.org_id = org), '[]'::jsonb);
end $$;

create or replace function public.platform_users() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(x order by x->>'created_at' desc) from (
    select jsonb_build_object('id', p.id, 'email', p.email, 'name', p.display_name, 'created_at', p.created_at, 'last_seen_at', p.last_seen_at, 'suspended', p.suspended, 'is_platform_admin', p.is_platform_admin,
      'outlets', coalesce((select jsonb_agg(jsonb_build_object('org_id', o.id, 'name', o.name, 'role', m.role)) from public.memberships m join public.organizations o on o.id = m.org_id where m.user_id = p.id), '[]'::jsonb)) x
    from public.profiles p) t), '[]'::jsonb);
end $$;

create or replace function public.platform_set_outlet(org uuid, new_status text, reason text, new_limits jsonb, new_features jsonb, new_note text) returns void
language plpgsql security definer set search_path = public as $$
declare o public.organizations;
begin
  perform public.assert_platform_admin();
  if new_status not in ('active','suspended') then raise exception 'Unknown status'; end if;
  select * into o from public.organizations where id = org; if not found then raise exception 'Outlet not found'; end if;
  update public.organizations set status = new_status, suspended_reason = case when new_status = 'suspended' then nullif(trim(coalesce(reason, '')), '') else null end,
    limits = coalesce(new_limits, '{}'::jsonb), features = coalesce(new_features, '{}'::jsonb) where id = org;
  insert into public.platform_notes (org_id, note, updated_at) values (org, coalesce(new_note, ''), now())
    on conflict (org_id) do update set note = excluded.note, updated_at = now();
  if o.status is distinct from new_status then perform public.platform_log(case when new_status = 'suspended' then 'outlet.suspend' else 'outlet.restore' end, 'outlet', org::text, o.name, jsonb_build_object('reason', reason)); end if;
  if o.limits is distinct from coalesce(new_limits, '{}'::jsonb) then perform public.platform_log('outlet.limits', 'outlet', org::text, o.name, jsonb_build_object('from', o.limits, 'to', coalesce(new_limits, '{}'::jsonb))); end if;
  if o.features is distinct from coalesce(new_features, '{}'::jsonb) then perform public.platform_log('outlet.features', 'outlet', org::text, o.name, jsonb_build_object('from', o.features, 'to', coalesce(new_features, '{}'::jsonb))); end if;
end $$;

create or replace function public.platform_set_user(target uuid, new_suspended boolean) returns void
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  perform public.assert_platform_admin();
  select * into p from public.profiles where id = target; if not found then raise exception 'Person not found'; end if;
  if target = auth.uid() then raise exception 'You cannot suspend your own account'; end if;
  if p.is_platform_admin then raise exception 'Remove platform-owner access first, then suspend'; end if;
  update public.profiles set suspended = new_suspended where id = target;
  perform public.platform_log(case when new_suspended then 'user.suspend' else 'user.restore' end, 'user', target::text, p.email, '{}'::jsonb);
end $$;

create or replace function public.platform_set_admin(target uuid, make_admin boolean) returns void
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  perform public.assert_platform_admin();
  select * into p from public.profiles where id = target; if not found then raise exception 'Person not found'; end if;
  if not make_admin and target = auth.uid() then raise exception 'You cannot remove your own owner access'; end if;
  if not make_admin and (select count(*) from public.profiles where is_platform_admin) <= 1 then raise exception 'There must be at least one platform owner'; end if;
  update public.profiles set is_platform_admin = make_admin where id = target;
  perform public.platform_log(case when make_admin then 'owner.grant' else 'owner.revoke' end, 'user', target::text, p.email, '{}'::jsonb);
end $$;

create or replace function public.platform_audit_log(max_rows int default 200) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(to_jsonb(a) order by a.at desc) from (select * from public.platform_audit order by at desc limit greatest(1, least(coalesce(max_rows, 200), 1000))) a), '[]'::jsonb);
end $$;

revoke all on function public.assert_platform_admin(), public.platform_log(text, text, text, text, jsonb), public.touch_seen(), public.platform_overview(), public.platform_outlets(),
  public.platform_outlet_members(uuid), public.platform_users(), public.platform_set_outlet(uuid, text, text, jsonb, jsonb, text), public.platform_set_user(uuid, boolean),
  public.platform_set_admin(uuid, boolean), public.platform_audit_log(int) from public, anon;
grant execute on function public.touch_seen(), public.platform_overview(), public.platform_outlets(), public.platform_outlet_members(uuid), public.platform_users(),
  public.platform_set_outlet(uuid, text, text, jsonb, jsonb, text), public.platform_set_user(uuid, boolean), public.platform_set_admin(uuid, boolean), public.platform_audit_log(int) to authenticated;
grant execute on function public.org_active(uuid), public.user_ok() to anon, authenticated;
grant select (status) on public.organizations to anon;   -- the public website hides suspended outlets
