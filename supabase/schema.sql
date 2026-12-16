-- Mediary — database schema (v1.9.0): many media outlets, each with its own newsroom, roles and editorial workflow.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to re-run.
-- Upgrading? Run the migrate-… files in order (1.1→1.2 … 1.6→1.7, 1.8→1.9) FIRST, then this file.
-- The first account ever created becomes the Mediary platform admin.

-- ---------- people ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------- media outlets ----------
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.memberships (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','editor','contributor')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  email text not null check (email = lower(email)),
  role text not null check (role in ('owner','editor','contributor')),
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (org_id, email)
);

-- ---------- helper functions (security definer so policies cannot recurse) ----------
create or replace function public.is_member(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships where org_id = org and user_id = auth.uid())
$$;
create or replace function public.is_org_owner(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships where org_id = org and user_id = auth.uid() and role = 'owner')
$$;
create or replace function public.can_edit(org uuid) returns boolean   -- owner or editor: may manage content
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships where org_id = org and user_id = auth.uid() and role in ('owner','editor'))
$$;
create or replace function public.member_role(org uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from public.memberships where org_id = org and user_id = auth.uid()
$$;
create or replace function public.story_author(org uuid, sid text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare a uuid;
begin
  select author_id into a from public.stories where org_id = org and id = sid;
  return a;
end $$;
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_platform_admin from public.profiles where id = auth.uid()), false)
$$;
create or replace function public.shares_org(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships a join public.memberships b on a.org_id = b.org_id
                 where a.user_id = auth.uid() and b.user_id = other)
$$;
create or replace function public.is_member_text(org text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when org ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then public.is_member(org::uuid) else false end
$$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name, is_platform_admin)
  values (new.id, new.email,
          coalesce(nullif(new.raw_user_meta_data->>'display_name',''), split_part(new.email,'@',1)),
          not exists (select 1 from public.profiles))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- actions people can take (RPCs) ----------
create or replace function public.reserved_outlet_slugs() returns text[]
language sql immutable as $$
  select array['app','api','article','articles','assets','static','admin','administrator','www','mediary','login','signin','signup','sign-in','sign-up',
               'register','account','accounts','settings','dashboard','help','support','about','contact','terms','privacy','billing','pricing','status',
               'blog','news','story','stories','category','categories','search','feed','rss','sitemap','robots','favicon','public','private','null','undefined','new']
$$;

create or replace function public.create_organization(org_name text, org_slug text) returns public.organizations
language plpgsql security definer set search_path = public as $$
declare o public.organizations;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  org_slug := lower(regexp_replace(trim(org_slug), '[^a-zA-Z0-9-]+', '-', 'g'));
  -- v1.4: outlet addresses are public web addresses (yourdomain.com/<address>); these are kept for the platform itself
  if org_slug = any (public.reserved_outlet_slugs()) then raise exception 'That outlet address is reserved. Please choose another'; end if;
  insert into public.organizations (name, slug, created_by) values (trim(org_name), org_slug, auth.uid()) returning * into o;
  insert into public.memberships (org_id, user_id, role) values (o.id, auth.uid(), 'owner');
  return o;
exception when unique_violation then raise exception 'That outlet address is already taken';
end $$;

create or replace function public.set_member_role(org uuid, target uuid, new_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_org_owner(org) then raise exception 'Only the outlet owner can change roles'; end if;
  if new_role not in ('owner','editor','contributor') then raise exception 'Unknown role'; end if;
  if new_role <> 'owner' and (select role from public.memberships where org_id = org and user_id = target) = 'owner'
     and (select count(*) from public.memberships where org_id = org and role = 'owner') <= 1 then
    raise exception 'An outlet needs at least one owner';
  end if;
  update public.memberships set role = new_role where org_id = org and user_id = target;
end $$;

create or replace function public.remove_member(org uuid, target uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_org_owner(org) or target = auth.uid()) then raise exception 'Only the outlet owner can remove people'; end if;
  if (select role from public.memberships where org_id = org and user_id = target) = 'owner'
     and (select count(*) from public.memberships where org_id = org and role = 'owner') <= 1 then
    raise exception 'An outlet needs at least one owner';
  end if;
  delete from public.memberships where org_id = org and user_id = target;
end $$;

create or replace function public.accept_invite(invite uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare i public.invites;
begin
  select * into i from public.invites where id = invite and email = lower(coalesce(auth.jwt()->>'email',''));
  if not found then raise exception 'Invite not found for your email address'; end if;
  insert into public.memberships (org_id, user_id, role) values (i.org_id, auth.uid(), i.role)
    on conflict (org_id, user_id) do update set role = excluded.role;
  delete from public.invites where id = i.id;
  return i.org_id;
end $$;

revoke all on function public.create_organization(text, text), public.set_member_role(uuid, uuid, text),
  public.remove_member(uuid, uuid), public.accept_invite(uuid) from public, anon;
grant execute on function public.create_organization(text, text), public.set_member_role(uuid, uuid, text),
  public.remove_member(uuid, uuid), public.accept_invite(uuid) to authenticated;

-- ---------- access rules: people & outlets ----------
alter table public.profiles enable row level security;
drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_org(id) or public.is_platform_admin());
drop policy if exists "profiles update own name" on public.profiles;
create policy "profiles update own name" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from authenticated;
grant update (display_name) on public.profiles to authenticated;

alter table public.organizations enable row level security;
drop policy if exists "orgs public read" on public.organizations;
create policy "orgs public read" on public.organizations for select using (true);
drop policy if exists "orgs admin rename" on public.organizations;
create policy "orgs admin rename" on public.organizations for update to authenticated using (public.is_org_owner(id)) with check (public.is_org_owner(id));
revoke update on public.organizations from authenticated;
grant update (name) on public.organizations to authenticated;

alter table public.memberships enable row level security;
drop policy if exists "memberships read" on public.memberships;
create policy "memberships read" on public.memberships for select to authenticated
  using (user_id = auth.uid() or public.is_member(org_id) or public.is_platform_admin());

alter table public.invites enable row level security;
drop policy if exists "invites read" on public.invites;
create policy "invites read" on public.invites for select to authenticated
  using (public.can_edit(org_id) or email = lower(coalesce(auth.jwt()->>'email','')) or public.is_platform_admin());
drop policy if exists "invites create" on public.invites;
create policy "invites create" on public.invites for insert to authenticated
  with check (invited_by = auth.uid() and (public.is_org_owner(org_id) or (public.can_edit(org_id) and role = 'contributor')));
drop policy if exists "invites delete" on public.invites;
create policy "invites delete" on public.invites for delete to authenticated
  using (public.is_org_owner(org_id) or (public.can_edit(org_id) and role = 'contributor') or email = lower(coalesce(auth.jwt()->>'email','')));

-- ---------- content (every row belongs to one outlet) ----------
create table if not exists public.stories (
  org_id uuid not null references public.organizations(id) on delete cascade,
  id text not null,
  headline text not null,
  category text,
  summary text,
  body text,
  photo_url text,
  pub_date date,
  source text,
  url text,
  byline text,
  status text not null default 'draft' check (status in ('draft','published')),
  include_in_pulse boolean not null default false,
  link_mode text not null default 'site' check (link_mode in ('site','external')),
  slug text,
  created_ms bigint not null,
  updated_ms bigint not null,
  updated_by uuid references auth.users(id) on delete set null,
  primary key (org_id, id),
  unique (org_id, slug)
);
alter table public.stories add column if not exists author_id uuid references auth.users(id) on delete set null;
alter table public.stories add column if not exists author_name text;
alter table public.stories add column if not exists tags text[] not null default '{}';
alter table public.stories add column if not exists seo_title text;
alter table public.stories add column if not exists seo_description text;
alter table public.stories add column if not exists frontpage_eligible boolean not null default true;
alter table public.stories add column if not exists published_ms bigint;
alter table public.stories drop constraint if exists stories_status_check;
alter table public.stories add constraint stories_status_check check (status in ('draft','pending','approved','published','archived'));
update public.stories st set author_id = (select user_id from public.memberships m where m.org_id = st.org_id and m.role = 'owner' order by created_at limit 1) where author_id is null;
create index if not exists stories_org_status_date on public.stories (org_id, status, pub_date desc);
-- v1.4 public newsroom: fast category pages and old-link (/article/<slug>) lookups, published stories only
create index if not exists stories_public_category on public.stories (org_id, category, pub_date desc) where status = 'published';
create index if not exists stories_public_slug on public.stories (slug) where status = 'published';
alter table public.stories enable row level security;

-- Contributors: only their own stories, and only while the story is a draft or waiting for review.
drop policy if exists "stories read" on public.stories;
create policy "stories read" on public.stories for select
  using (status = 'published' or public.can_edit(org_id) or (public.is_member(org_id) and author_id = auth.uid()));
drop policy if exists "stories insert" on public.stories;
create policy "stories insert" on public.stories for insert to authenticated
  with check (public.can_edit(org_id) or (public.is_member(org_id) and author_id = auth.uid() and status in ('draft','pending')));
drop policy if exists "stories update" on public.stories;
create policy "stories update" on public.stories for update to authenticated
  using (public.can_edit(org_id) or (public.is_member(org_id) and author_id = auth.uid() and status in ('draft','pending')))
  with check (public.can_edit(org_id) or (public.is_member(org_id) and author_id = auth.uid() and status in ('draft','pending')));
drop policy if exists "stories delete" on public.stories;
create policy "stories delete" on public.stories for delete to authenticated
  using (public.can_edit(org_id) or (public.is_member(org_id) and author_id = auth.uid() and status in ('draft','pending')));

-- Private editorial data (verification notes, review notes, status history). Never public.
create table if not exists public.story_private (
  org_id uuid not null references public.organizations(id) on delete cascade,
  story_id text not null,
  verification_notes text,
  review_note text,
  history jsonb not null default '[]',
  updated_ms bigint not null default 0,
  primary key (org_id, story_id),
  foreign key (org_id, story_id) references public.stories(org_id, id) on delete cascade
);
alter table public.story_private enable row level security;
drop policy if exists "story_private read" on public.story_private;
create policy "story_private read" on public.story_private for select to authenticated
  using (public.can_edit(org_id) or (public.is_member(org_id) and public.story_author(org_id, story_id) = auth.uid()));
drop policy if exists "story_private write" on public.story_private;
create policy "story_private write" on public.story_private for all to authenticated
  using (public.can_edit(org_id) or (public.is_member(org_id) and public.story_author(org_id, story_id) = auth.uid()))
  with check (public.can_edit(org_id) or (public.is_member(org_id) and public.story_author(org_id, story_id) = auth.uid()));

create table if not exists public.graphics (
  org_id uuid not null references public.organizations(id) on delete cascade,
  id text not null,
  kind text not null check (kind in ('individual','pulse','studio','frontpage')),
  story_id text,
  style_id int not null default 0,
  date_iso date,
  version int not null default 1,
  title text,
  created_ms bigint not null,
  created_by uuid references auth.users(id) on delete set null,
  thumb text,
  record jsonb not null,
  primary key (org_id, id)
);
-- v1.5: databases created before 1.5 need the wider check (also in migrate-1.4-to-1.5.sql)
alter table public.graphics drop constraint if exists graphics_kind_check;
alter table public.graphics add constraint graphics_kind_check check (kind in ('individual','pulse','studio','frontpage'));
alter table public.graphics enable row level security;
drop policy if exists "graphics members" on public.graphics;
create policy "graphics members" on public.graphics for all to authenticated using (public.is_member(org_id)) with check (public.is_member(org_id));
drop policy if exists "graphics delete" on public.graphics;
drop policy if exists "graphics read" on public.graphics; drop policy if exists "graphics insert" on public.graphics; drop policy if exists "graphics update" on public.graphics; drop policy if exists "graphics members" on public.graphics;
create policy "graphics read" on public.graphics for select to authenticated using (public.is_member(org_id));
create policy "graphics insert" on public.graphics for insert to authenticated with check (public.is_member(org_id));
create policy "graphics update" on public.graphics for update to authenticated using (public.can_edit(org_id)) with check (public.can_edit(org_id));
create policy "graphics delete" on public.graphics for delete to authenticated using (public.can_edit(org_id) or created_by = auth.uid());

create table if not exists public.settings (
  org_id uuid not null references public.organizations(id) on delete cascade,
  key text not null,
  value jsonb not null,
  updated_ms bigint not null,
  updated_by uuid references auth.users(id) on delete set null,
  primary key (org_id, key)
);
alter table public.settings enable row level security;
drop policy if exists "settings members" on public.settings;
drop policy if exists "settings read" on public.settings; drop policy if exists "settings write" on public.settings;
create policy "settings read" on public.settings for select to authenticated using (public.is_member(org_id));
create policy "settings write" on public.settings for all to authenticated using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists "settings public brand" on public.settings;
create policy "settings public brand" on public.settings for select using (key = 'brand');

create table if not exists public.saved_articles (
  user_id uuid not null references auth.users(id) on delete cascade,
  org_id uuid not null,
  story_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, org_id, story_id),
  foreign key (org_id, story_id) references public.stories(org_id, id) on delete cascade
);
alter table public.saved_articles enable row level security;
drop policy if exists "saved own" on public.saved_articles;
create policy "saved own" on public.saved_articles for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- photo storage: files live under  <outlet id>/… ----------
insert into storage.buckets (id, name, public) values ('photos', 'photos', true) on conflict (id) do update set public = true;
drop policy if exists "photos staff read" on storage.objects;
drop policy if exists "photos staff insert" on storage.objects;
drop policy if exists "photos staff update" on storage.objects;
drop policy if exists "photos staff delete" on storage.objects;
drop policy if exists "photos members read" on storage.objects;
create policy "photos members read" on storage.objects for select to authenticated using (bucket_id = 'photos');
drop policy if exists "photos members insert" on storage.objects;
create policy "photos members insert" on storage.objects for insert to authenticated with check (bucket_id = 'photos' and public.is_member_text((storage.foldername(name))[1]));
drop policy if exists "photos members update" on storage.objects;
create policy "photos members update" on storage.objects for update to authenticated using (bucket_id = 'photos' and public.is_member_text((storage.foldername(name))[1]));
drop policy if exists "photos members delete" on storage.objects;
create policy "photos members delete" on storage.objects for delete to authenticated using (bucket_id = 'photos' and public.is_member_text((storage.foldername(name))[1]));

-- v1.3 cleanup (safe when already gone)
drop function if exists public.is_org_admin(uuid);

-- ---------- table privileges (needed on projects that do not auto-grant new tables to the API roles) ----------
-- Row-level security still decides WHICH rows each person can touch; these grants only let the roles reach the tables at all.
grant usage on schema public to anon, authenticated;

-- v1.4: the anonymous role (public website visitors) gets column-level access only. Row-level security still limits it to
-- published stories and the brand setting; these grants additionally hide account ids and internal fields.
-- Start from nothing for visitors (some projects hand every new table to anon automatically), then grant back only what the public site reads.
revoke all on all tables in schema public from anon;
grant select on public.organizations to authenticated;
grant select (id, name, slug, created_at) on public.organizations to anon;
grant update (name) on public.organizations to authenticated;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant select on public.memberships to authenticated;
grant select, insert, delete on public.invites to authenticated;

grant select on public.stories to authenticated;
grant select (org_id, id, headline, category, summary, body, photo_url, pub_date, source, url, byline, author_name, tags, seo_title, seo_description,
              frontpage_eligible, published_ms, status, link_mode, slug, created_ms, updated_ms) on public.stories to anon;
grant insert, update, delete on public.stories to authenticated;
grant select, insert, update, delete on public.story_private to authenticated;
grant select, insert, update, delete on public.graphics to authenticated;
grant select on public.settings to authenticated;
grant select (org_id, key, value, updated_ms) on public.settings to anon;
grant insert, update, delete on public.settings to authenticated;
grant select, insert, update, delete on public.saved_articles to authenticated;

grant execute on function public.is_member(uuid), public.is_org_owner(uuid), public.can_edit(uuid), public.member_role(uuid),
  public.story_author(uuid, text), public.is_platform_admin(), public.shares_org(uuid), public.is_member_text(text) to anon, authenticated;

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

-- ===== Mediary 1.9.0 — Assignments, publication schedule, profiles.
-- Safe to run more than once. Nothing is dropped or deleted. Run it in the Supabase SQL Editor (no extra keys needed). =====
-- Run the earlier migrate-… files first if you have not (1.4→1.5, 1.5→1.6, 1.6→1.7). 1.8.x had no database change.

-- ---------- profiles: a short public-to-the-team profile ----------
alter table public.profiles add column if not exists bio text;
alter table public.profiles add column if not exists beat text;             -- e.g. "Politics reporter" or "Sports desk"
alter table public.profiles add column if not exists default_byline text;   -- pre-fills the byline of new stories
alter table public.profiles drop constraint if exists profiles_profile_text_len;
alter table public.profiles add constraint profiles_profile_text_len check (
  char_length(coalesce(bio, '')) <= 600 and char_length(coalesce(beat, '')) <= 80 and char_length(coalesce(default_byline, '')) <= 80 and char_length(coalesce(display_name, '')) <= 80);
-- people may change only these columns of their own row (the row-level rule "profiles update own name" already limits it to their own row)
revoke update on public.profiles from authenticated;
grant update (display_name, bio, beat, default_byline) on public.profiles to authenticated;

-- ---------- stories: the date an editor or writer plans to publish ----------
alter table public.stories add column if not exists planned_date date;
create index if not exists stories_org_planned on public.stories (org_id, planned_date) where planned_date is not null;
-- (visitors never see planned_date: the public column grants on stories are unchanged)

-- ---------- assignments ----------
create table if not exists public.assignments (
  org_id uuid not null references public.organizations(id) on delete cascade,
  id text not null,
  title text not null check (char_length(title) between 1 and 200),
  brief text check (char_length(coalesce(brief, '')) <= 4000),
  category text,
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  assignee_id uuid references auth.users(id) on delete set null,   -- null = open to anyone on the pitch board
  assignee_name text,
  due_date date,
  status text not null default 'open' check (status in ('open','accepted','declined','submitted','done','cancelled')),
  story_id text,                                                   -- the story written for this assignment
  editor_note text check (char_length(coalesce(editor_note, '')) <= 2000),
  response_note text check (char_length(coalesce(response_note, '')) <= 2000),
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text,
  created_ms bigint not null,
  updated_ms bigint not null,
  primary key (org_id, id)
);
create index if not exists assignments_org_assignee on public.assignments (org_id, assignee_id, status);
create index if not exists assignments_org_due on public.assignments (org_id, due_date);

-- an assignment can only be given to someone who belongs to the outlet
create or replace function public.assignment_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.assignee_id is not null and not exists (select 1 from public.memberships where org_id = new.org_id and user_id = new.assignee_id) then
    raise exception 'That person is not a member of this outlet';
  end if;
  return new;
end $$;
drop trigger if exists assignments_check on public.assignments;
create trigger assignments_check before insert or update on public.assignments for each row execute function public.assignment_check();

alter table public.assignments enable row level security;
drop policy if exists "assignments read" on public.assignments;
create policy "assignments read" on public.assignments for select to authenticated
  using (public.can_edit(org_id) or (public.is_member(org_id) and (assignee_id = auth.uid() or assignee_id is null)));
drop policy if exists "assignments insert" on public.assignments;
create policy "assignments insert" on public.assignments for insert to authenticated with check (public.can_edit(org_id));
drop policy if exists "assignments update" on public.assignments;
create policy "assignments update" on public.assignments for update to authenticated using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists "assignments delete" on public.assignments;
create policy "assignments delete" on public.assignments for delete to authenticated using (public.can_edit(org_id));

-- Writers answer an assignment through this function: accept, decline, claim one from the pitch board, or link and submit their story.
-- Editors and owners may set any status. It never lets a writer touch the title, brief, assignee of someone else, or due date.
create or replace function public.respond_assignment(org uuid, aid text, new_status text, note text default null, story text default null) returns public.assignments
language plpgsql security definer set search_path = public as $$
declare a public.assignments; ed boolean := public.can_edit(org); me uuid := auth.uid(); now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if me is null or not public.is_member(org) then raise exception 'Sign in to this outlet first'; end if;
  if new_status not in ('open','accepted','declined','submitted','done','cancelled') then raise exception 'Unknown status'; end if;
  select * into a from public.assignments where org_id = org and id = aid for update;
  if not found then raise exception 'Assignment not found'; end if;
  if not ed then
    if a.assignee_id is not null and a.assignee_id <> me then raise exception 'This assignment belongs to someone else'; end if;
    if new_status not in ('accepted','declined','submitted') then raise exception 'Writers can accept, decline or submit an assignment'; end if;
    if a.status in ('done','cancelled') then raise exception 'This assignment is already closed'; end if;
    if story is not null and exists (select 1 from public.stories where org_id = org and id = story and author_id is distinct from me) then raise exception 'You can only link your own story'; end if;   -- a story that has not synced yet is allowed
    update public.assignments set assignee_id = coalesce(a.assignee_id, me), assignee_name = coalesce(a.assignee_name, (select display_name from public.profiles where id = me)),
      status = new_status, response_note = coalesce(note, a.response_note), story_id = coalesce(story, a.story_id), updated_ms = now_ms
      where org_id = org and id = aid returning * into a;
  else
    update public.assignments set status = new_status, response_note = coalesce(note, a.response_note), story_id = coalesce(story, a.story_id), updated_ms = now_ms
      where org_id = org and id = aid returning * into a;
  end if;
  return a;
end $$;

-- ---------- table privileges (the row-level rules above decide which rows) ----------
revoke all on public.assignments from anon;
grant select, insert, update, delete on public.assignments to authenticated;
revoke all on function public.respond_assignment(uuid, text, text, text, text), public.assignment_check() from public, anon;
grant execute on function public.respond_assignment(uuid, text, text, text, text) to authenticated;

