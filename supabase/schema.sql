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


-- Mediary 1.10.0 — Plans, entitlements, usage limits and template access (Owner Console + database enforcement).
-- Safe to run more than once: nothing is dropped or deleted, and the first-time seed (plans + grandfathering) runs only once.
-- Run it in the Supabase SQL Editor (no extra keys needed).

-- ---------- 1. who owns an outlet: the ACCOUNT whose plan the outlet follows ----------
-- (Being invited to someone else's outlet never counts as ownership.)
alter table public.organizations add column if not exists owner_id uuid references auth.users(id) on delete set null;
update public.organizations o set owner_id = coalesce(o.created_by, (select m.user_id from public.memberships m where m.org_id = o.id and m.role = 'owner' order by m.created_at limit 1))
  where o.owner_id is null;
create index if not exists organizations_owner_id on public.organizations (owner_id);

-- server-side creation time, so monthly counts cannot be moved by a changed browser clock (existing rows take their old created_ms once)
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'stories' and column_name = 'created_at') then
    alter table public.stories add column created_at timestamptz not null default now();
    update public.stories set created_at = to_timestamp(least(created_ms, (extract(epoch from now()) * 1000)::bigint) / 1000.0);
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'graphics' and column_name = 'created_at') then
    alter table public.graphics add column created_at timestamptz not null default now();
    update public.graphics set created_at = to_timestamp(least(created_ms, (extract(epoch from now()) * 1000)::bigint) / 1000.0);
  end if;
end $$;

-- ---------- 2. tables ----------
-- Every number below is data, edited in the Owner Console. A missing limit means unlimited.
create table if not exists public.plans (
  id text primary key check (id ~ '^[a-z0-9_-]{2,30}$'),
  name text not null check (char_length(name) between 1 and 60),
  tagline text not null default '',
  description text not null default '',
  sort int not null default 100,                       -- order on the pricing page; also "next plan up" for upgrade prompts
  active boolean not null default true,                -- can be assigned / chosen
  listed boolean not null default true,                -- shown on the pricing page
  currency text not null default 'NGN',
  price_monthly_kobo bigint not null default 0 check (price_monthly_kobo >= 0),
  price_annual_kobo bigint not null default 0 check (price_annual_kobo >= 0),
  promo_monthly_kobo bigint check (promo_monthly_kobo >= 0),   -- introductory / promotional price, shown beside the normal one
  promo_annual_kobo bigint check (promo_annual_kobo >= 0),
  promo_label text,
  limits jsonb not null default '{}'::jsonb,           -- max_owned_outlets, max_contributors, max_stories_month, max_exports_month, max_editions_month, storage_mb
  features jsonb not null default '{}'::jsonb,         -- brand_kit ('basic'|'full'), studio, frontpage, assignments, collaboration (booleans), support (label only)
  templates jsonb not null default '{}'::jsonb,        -- {"all":bool, "news":[style ids], "frontpage":[style ids], "studio":[layout keys]}
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.subscriptions (      -- one row per paying / granted account; no row = Free
  account_id uuid primary key references auth.users(id) on delete cascade,
  plan_id text not null references public.plans(id),
  cycle text not null default 'monthly' check (cycle in ('monthly','annual')),
  status text not null default 'active' check (status in ('free','pending','active','past_due','cancelled','expired','suspended')),
  source text not null default 'admin' check (source in ('free','admin','paystack')),
  current_period_end timestamptz,                      -- null = no end date
  grace_days int not null default 7 check (grace_days between 0 and 60),
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.account_overrides (  -- per-account changes on top of the plan (complimentary access, extra outlets, storage…)
  account_id uuid primary key references auth.users(id) on delete cascade,
  limits jsonb not null default '{}'::jsonb,           -- -1 = unlimited
  features jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.export_log (         -- one row per graphic file exported; the monthly export allowance counts these
  id bigserial primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  kind text not null,
  ref text,
  created_at timestamptz not null default now()
);
create index if not exists export_log_org_month on public.export_log (org_id, created_at);
create table if not exists public.platform_config (    -- owner-only settings, e.g. real storage capacity
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.account_overrides enable row level security;
alter table public.export_log enable row level security;
alter table public.platform_config enable row level security;
drop policy if exists "plans read" on public.plans;
create policy "plans read" on public.plans for select to authenticated using ((active and listed) or public.is_platform_admin());
drop policy if exists "subscriptions read own" on public.subscriptions;
create policy "subscriptions read own" on public.subscriptions for select to authenticated using (account_id = auth.uid());

-- ---------- 3. helpers (internal; people reach them only through the functions in section 5) ----------
create or replace function public.obj(v jsonb) returns jsonb language sql immutable as $$
  select case when jsonb_typeof(v) = 'object' then v else '{}'::jsonb end
$$;
create or replace function public.norm_limits(j jsonb) returns jsonb language plpgsql immutable as $$
declare k text; v jsonb; r jsonb := '{}'::jsonb;
begin   -- keep numbers that are 0 or more; a negative number (-1) means "unlimited", so the key is dropped
  for k, v in select key, value from jsonb_each(public.obj(j)) loop
    if jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric >= 0 then r := r || jsonb_build_object(k, v); end if;
  end loop;
  return r;
end $$;
create or replace function public.month_start() returns timestamptz language sql stable as $$
  select date_trunc('month', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos'    -- months follow Lagos time
$$;

-- which plan applies to an account right now: its subscription while active (or cancelled / past due but inside the paid period + grace), otherwise Free
create or replace function public.account_plan_id(acct uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select s.plan_id from public.subscriptions s
    where s.account_id = acct and s.status in ('active','cancelled','past_due')
      and (s.current_period_end is null or now() <= s.current_period_end + make_interval(days => s.grace_days))), 'free')
$$;

create or replace function public.account_effective(acct uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pid text; p public.plans; ao public.account_overrides; s public.subscriptions;
begin
  pid := public.account_plan_id(acct);
  select * into p from public.plans where id = pid;
  if not found then select * into p from public.plans where id = 'free'; end if;
  select * into ao from public.account_overrides where account_id = acct;
  select * into s from public.subscriptions where account_id = acct;
  return jsonb_build_object('plan_id', p.id, 'plan_name', p.name, 'tagline', p.tagline, 'sort', p.sort,
    'status', coalesce(s.status, 'free'), 'cycle', s.cycle, 'period_end', s.current_period_end, 'grace_days', s.grace_days, 'subscribed_plan', s.plan_id,
    'limits', public.norm_limits(public.obj(p.limits) || public.obj(ao.limits)), 'features', public.obj(p.features) || public.obj(ao.features),
    'owned_outlets', (select count(*) from public.organizations where owner_id = acct));
end $$;

-- the full picture for one outlet: its owner's plan, then the account's changes, then the outlet's own overrides (the 1.7.0 Console limits)
create or replace function public.org_effective(org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o public.organizations; a jsonb; p public.plans; ao public.account_overrides;
begin
  select * into o from public.organizations where id = org;
  if not found then return null; end if;
  a := public.account_effective(o.owner_id);
  select * into p from public.plans where id = a->>'plan_id';
  select * into ao from public.account_overrides where account_id = o.owner_id;
  return jsonb_build_object('org', org, 'owner_id', o.owner_id, 'plan_id', a->>'plan_id', 'plan_name', a->>'plan_name', 'status', a->>'status', 'period_end', a->'period_end',
    'limits', public.norm_limits(public.obj(p.limits) || public.obj(ao.limits) || public.obj(o.limits)),
    'features', public.obj(a->'features'), 'templates', public.obj(p.templates), 'org_features', public.obj(o.features));
end $$;
create or replace function public.org_limit(org uuid, k text) returns bigint
language sql stable security definer set search_path = public as $$
  select (public.org_effective(org)->'limits'->>k)::bigint
$$;
create or replace function public.org_feature_on(org uuid, k text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.org_effective(org)->'features'->>k, 'true') <> 'false'      -- a feature a plan does not mention stays on
$$;
create or replace function public.org_feature_text(org uuid, k text) returns text
language sql stable security definer set search_path = public as $$
  select public.org_effective(org)->'features'->>k
$$;
create or replace function public.org_storage_bytes(org uuid) returns bigint
language plpgsql stable security definer set search_path = public as $$
declare n bigint;
begin
  select coalesce(sum(coalesce((metadata->>'size')::bigint, 0)), 0) into n from storage.objects where bucket_id = 'photos' and name like org::text || '/%';
  return n;
exception when others then return 0;
end $$;
create or replace function public.org_usage(org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare ms timestamptz := public.month_start();
begin
  return jsonb_build_object(
    'stories_month', (select count(*) from public.stories where org_id = org and created_at >= ms),
    'stories_total', (select count(*) from public.stories where org_id = org),
    'exports_month', (select count(*) from public.export_log where org_id = org and created_at >= ms),
    'editions_month', (select count(distinct coalesce(date_iso::text, id)) from public.graphics where org_id = org and kind = 'frontpage' and created_at >= ms),
    'contributors', (select count(*) from public.memberships where org_id = org and role <> 'owner') + (select count(*) from public.invites where org_id = org),
    'graphics', (select count(*) from public.graphics where org_id = org),
    'storage_bytes', public.org_storage_bytes(org));
end $$;

-- raise a plan message the app turns into an upgrade prompt (hint = 'upgrade:<next plan>' or 'contact')
create or replace function public.plan_raise(pid text, msg text) returns void
language plpgsql security definer set search_path = public as $$
declare nx text; nn text;
begin
  select id, name into nx, nn from public.plans where active and listed and sort > coalesce((select sort from public.plans where id = pid), 0) order by sort limit 1;
  if nx is not null then raise exception using message = msg || ' Upgrade to ' || nn || ' to continue.', hint = 'upgrade:' || nx;
  else raise exception using message = msg || ' Ask the platform owner to raise this limit.', hint = 'contact'; end if;
end $$;

-- may this outlet use this template? (the single rule behind saving a graphic and exporting one)
create or replace function public.template_allowed(org uuid, kind text, ref text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare e jsonb := public.org_effective(org); t jsonb; fl jsonb; lay text; allw boolean; fs jsonb;
begin
  if e is null then return false; end if;
  if ref is null or ref = '' then return true; end if;
  t := public.obj(e->'templates'); fl := public.obj(e->'org_features'); allw := coalesce((t->>'all')::boolean, false);
  if kind = 'studio' then
    lay := regexp_replace(ref, '-(dark|light|brand|ink)$', '');
    if coalesce((fl->'blocked_layouts') ? lay, false) then return false; end if;
    return allw or coalesce((t->'studio') ? lay, false);
  elsif kind = 'individual' then
    if ref !~ '^[0-9]+$' then return true; end if;
    return allw or coalesce((t->'news') @> to_jsonb(ref::int), false);
  elsif kind = 'frontpage' then
    if ref !~ '^[0-9]+$' then return true; end if;
    fs := fl->'frontpage_styles';
    if jsonb_typeof(fs) = 'array' and jsonb_array_length(fs) > 0 and not (fs @> to_jsonb(ref::int)) then return false; end if;
    return allw or coalesce((t->'frontpage') @> to_jsonb(ref::int), false);
  end if;
  return true;
end $$;

-- ---------- 4. enforcement (all in the database; the app only reads the same numbers) ----------
-- 4a. owned outlets: only outlets the person OWNS count; memberships elsewhere never do
create or replace function public.create_organization(org_name text, org_slug text) returns public.organizations
language plpgsql security definer set search_path = public as $$
declare o public.organizations; a jsonb; lim bigint; owned bigint;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  org_slug := lower(regexp_replace(trim(org_slug), '[^a-zA-Z0-9-]+', '-', 'g'));
  if org_slug = any (public.reserved_outlet_slugs()) then raise exception 'That outlet address is reserved. Please choose another'; end if;
  a := public.account_effective(auth.uid());
  lim := (a->'limits'->>'max_owned_outlets')::bigint; owned := (a->>'owned_outlets')::bigint;
  if lim is not null and owned >= lim then
    perform public.plan_raise(a->>'plan_id', format('Your %s plan includes %s outlet%s that you own, and you already own %s.', a->>'plan_name', lim, case when lim = 1 then '' else 's' end, owned));
  end if;
  insert into public.organizations (name, slug, created_by, owner_id) values (trim(org_name), org_slug, auth.uid(), auth.uid()) returning * into o;
  insert into public.memberships (org_id, user_id, role) values (o.id, auth.uid(), 'owner');
  return o;
exception when unique_violation then raise exception 'That outlet address is already taken';
end $$;

-- 4b. contributors per outlet: editors + contributors + people waiting on an invitation (the owner is not counted)
create or replace function public.enforce_contributor_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare e jsonb; lim bigint; n bigint; mail text;
begin
  if new.role = 'owner' then return new; end if;
  if tg_table_name = 'memberships' then
    if exists (select 1 from public.memberships where org_id = new.org_id and user_id = new.user_id) then return new; end if;   -- a role change is not a new person
    select lower(email) into mail from public.profiles where id = new.user_id;
  end if;
  e := public.org_effective(new.org_id); lim := (e->'limits'->>'max_contributors')::bigint;
  if lim is null then return new; end if;
  select count(*) into n from public.memberships where org_id = new.org_id and role <> 'owner';
  n := n + (select count(*) from public.invites i where i.org_id = new.org_id and i.role <> 'owner' and (mail is null or i.email <> mail));
  if n >= lim then
    perform public.plan_raise(e->>'plan_id', format('Your %s plan allows %s contributor%s per outlet and this outlet has %s (including invitations).', e->>'plan_name', lim, case when lim = 1 then '' else 's' end, n));
  end if;
  return new;
end $$;
drop trigger if exists limit_contributors_members on public.memberships;
create trigger limit_contributors_members before insert on public.memberships for each row execute function public.enforce_contributor_limit();
drop trigger if exists limit_contributors_invites on public.invites;
create trigger limit_contributors_invites before insert on public.invites for each row execute function public.enforce_contributor_limit();

-- 4c. collaboration = the Editor role (review and publish); plans without it keep owner + contributors
create or replace function public.enforce_collaboration() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role = 'editor' and (tg_op = 'INSERT' or old.role is distinct from 'editor') and not public.org_feature_on(new.org_id, 'collaboration') then
    perform public.plan_raise(public.org_effective(new.org_id)->>'plan_id', 'The Editor role (collaboration) is not included in your plan.');
  end if;
  return new;
end $$;
drop trigger if exists collab_members on public.memberships;
create trigger collab_members before insert or update on public.memberships for each row execute function public.enforce_collaboration();
drop trigger if exists collab_invites on public.invites;
create trigger collab_invites before insert on public.invites for each row execute function public.enforce_collaboration();

-- 4d. stories created per month (existing rows being updated never count)
create or replace function public.enforce_story_quota() returns trigger
language plpgsql security definer set search_path = public as $$
declare e jsonb; lim bigint; n bigint;
begin
  if tg_op = 'UPDATE' then new.created_at := old.created_at; return new; end if;
  if exists (select 1 from public.stories where org_id = new.org_id and id = new.id) then return new; end if;
  new.created_at := now();
  e := public.org_effective(new.org_id); lim := (e->'limits'->>'max_stories_month')::bigint;
  if lim is null then return new; end if;
  select count(*) into n from public.stories where org_id = new.org_id and created_at >= public.month_start();
  if n >= lim then
    perform public.plan_raise(e->>'plan_id', format('Your %s plan allows %s stories a month for this outlet and %s have been created this month.', e->>'plan_name', lim, n));
  end if;
  return new;
end $$;
drop trigger if exists story_quota on public.stories;
create trigger story_quota before insert or update on public.stories for each row execute function public.enforce_story_quota();

-- 4e. saving a graphic: feature switched on, template included in the plan, Frontpage editions per month
create or replace function public.enforce_graphic_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare e jsonb; lim bigint; n bigint; ref text; ms timestamptz := public.month_start();
begin
  if tg_op = 'UPDATE' then new.created_at := old.created_at; return new; end if;
  if exists (select 1 from public.graphics where org_id = new.org_id and id = new.id) then return new;   -- existing items stay editable and readable
  end if;
  new.created_at := now();
  e := public.org_effective(new.org_id);
  if new.kind = 'studio' then
    if not public.org_feature_on(new.org_id, 'studio') then perform public.plan_raise(e->>'plan_id', 'Graphic Studio is not included in your plan.'); end if;
    ref := new.record->'cfg'->>'templateId';
  elsif new.kind = 'frontpage' then
    if not public.org_feature_on(new.org_id, 'frontpage') then perform public.plan_raise(e->>'plan_id', 'The Frontpage is not included in your plan.'); end if;
    ref := new.style_id::text;
  elsif new.kind = 'individual' then ref := new.style_id::text;
  end if;
  if new.kind in ('studio','frontpage','individual') and not public.template_allowed(new.org_id, new.kind, ref) then
    perform public.plan_raise(e->>'plan_id', format('That template is not included in your %s plan.', e->>'plan_name'));
  end if;
  if new.kind = 'frontpage' then
    lim := (e->'limits'->>'max_editions_month')::bigint;
    if lim is not null and not exists (select 1 from public.graphics g where g.org_id = new.org_id and g.kind = 'frontpage' and g.date_iso is not distinct from new.date_iso and g.created_at >= ms) then
      select count(distinct coalesce(date_iso::text, id)) into n from public.graphics where org_id = new.org_id and kind = 'frontpage' and created_at >= ms;
      if n >= lim then
        perform public.plan_raise(e->>'plan_id', format('Your %s plan allows %s Frontpage edition%s a month and %s %s already been made this month.', e->>'plan_name', lim, case when lim = 1 then '' else 's' end, n, case when n = 1 then 'has' else 'have' end));
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists graphic_rules on public.graphics;
create trigger graphic_rules before insert or update on public.graphics for each row execute function public.enforce_graphic_rules();

-- 4f. Assignments need a plan that includes them
create or replace function public.enforce_assignments_feature() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.org_feature_on(new.org_id, 'assignments') then
    perform public.plan_raise(public.org_effective(new.org_id)->>'plan_id', 'Assignments are not included in your plan.');
  end if;
  return new;
end $$;
drop trigger if exists assignments_feature on public.assignments;
create trigger assignments_feature before insert on public.assignments for each row execute function public.enforce_assignments_feature();

-- 4g. Brand Kit: "basic" keeps the outlet name, one logo and the colours; the fields below need "full". Values already saved are never changed or removed.
create or replace function public.brand_norm(v jsonb, def jsonb) returns jsonb language sql immutable as $$
  select case when v is null or v = 'null'::jsonb or v = '""'::jsonb then def else v end
$$;
create or replace function public.enforce_brand_kit() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text; d jsonb := '{"fontHead":"Barlow Condensed","fontBody":"Barlow","headWeight":700,"bodyWeight":500,"cornerStyle":"soft","tagline":"","whatsapp":"","email":""}'; oldv jsonb;
begin
  if new.key <> 'brand' then return new; end if;
  if coalesce(public.org_feature_text(new.org_id, 'brand_kit'), 'full') = 'full' then return new; end if;
  oldv := case when tg_op = 'UPDATE' then public.obj(old.value) else '{}'::jsonb end;
  foreach k in array array['logoAlt','fontHead','fontBody','headWeight','bodyWeight','cornerStyle','tagline','whatsapp','email'] loop
    if public.brand_norm(new.value->k, d->k) is distinct from public.brand_norm(oldv->k, d->k) then
      perform public.plan_raise(public.org_effective(new.org_id)->>'plan_id', 'The full Brand Kit (alternative logo, fonts, tagline and contact details) is not included in your plan.');
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists brand_kit_rule on public.settings;
create trigger brand_kit_rule before insert or update on public.settings for each row execute function public.enforce_brand_kit();

-- 4h. storage per outlet: new uploads are refused once the outlet has used its allowance (files already stored stay)
create or replace function public.storage_ok(org_text text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare org uuid; lim bigint;
begin
  begin org := org_text::uuid; exception when others then return false; end;
  lim := public.org_limit(org, 'storage_mb');
  if lim is null then return true; end if;
  return public.org_storage_bytes(org) < lim * 1048576;
end $$;
drop policy if exists "photos members insert" on storage.objects;
create policy "photos members insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_member_text((storage.foldername(name))[1]) and public.storage_ok((storage.foldername(name))[1]));

-- 4i. exports: the app asks before it downloads a file; this counts it, or refuses
create or replace function public.record_export(org uuid, export_kind text, ref text default null, n int default 1) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e jsonb; lim bigint; used bigint;
begin
  if auth.uid() is null or not public.is_member(org) then raise exception 'Not allowed'; end if;
  n := greatest(1, least(coalesce(n, 1), 20));
  e := public.org_effective(org);
  if export_kind in ('studio','frontpage','individual') and not public.template_allowed(org, export_kind, ref) then
    perform public.plan_raise(e->>'plan_id', format('That template is not included in your %s plan, so it cannot be exported.', e->>'plan_name'));
  end if;
  lim := (e->'limits'->>'max_exports_month')::bigint;
  select count(*) into used from public.export_log where org_id = org and created_at >= public.month_start();
  if lim is not null and used + n > lim then
    perform public.plan_raise(e->>'plan_id', format('Your %s plan allows %s graphic exports a month for this outlet and %s have been used.', e->>'plan_name', lim, used));
  end if;
  insert into public.export_log (org_id, user_id, kind, ref) select org, auth.uid(), export_kind, ref from generate_series(1, n);
  return jsonb_build_object('used', used + n, 'limit', lim);
end $$;

-- ---------- 5. what the app reads ----------
create or replace function public.org_entitlements(org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e jsonb; nx text; nn text;
begin
  if not (public.is_member(org) or public.is_platform_admin()) then raise exception 'Not allowed'; end if;
  e := public.org_effective(org);
  select id, name into nx, nn from public.plans where active and listed and sort > coalesce((select sort from public.plans where id = e->>'plan_id'), 0) order by sort limit 1;
  return e || jsonb_build_object('usage', public.org_usage(org), 'next_plan', case when nx is null then null else jsonb_build_object('id', nx, 'name', nn) end);
end $$;
create or replace function public.my_entitlements() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); a jsonb; nx text; nn text;
begin
  if me is null or not public.user_ok() then return jsonb_build_object('account', null, 'orgs', '{}'::jsonb); end if;
  a := public.account_effective(me);
  select id, name into nx, nn from public.plans where active and listed and sort > coalesce((a->>'sort')::int, 0) order by sort limit 1;
  return jsonb_build_object('account', a || jsonb_build_object('next_plan', case when nx is null then null else jsonb_build_object('id', nx, 'name', nn) end),
    'orgs', coalesce((select jsonb_object_agg(m.org_id::text, public.org_entitlements(m.org_id)) from public.memberships m where m.user_id = me and public.org_active(m.org_id)), '{}'::jsonb));
end $$;

-- ---------- 6. the owner's functions (each one refuses anyone who is not a platform admin) ----------
create or replace function public.platform_plans() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(to_jsonb(p) || jsonb_build_object('subscribers', (select count(*) from public.subscriptions s where s.plan_id = p.id and s.status in ('active','cancelled','past_due'))) order by p.sort, p.id) from public.plans p), '[]'::jsonb);
end $$;

create or replace function public.platform_save_plan(plan jsonb, reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare pid text := plan->>'id'; old public.plans; nw public.plans;
begin
  perform public.assert_platform_admin();
  if pid is null or pid !~ '^[a-z0-9_-]{2,30}$' then raise exception 'Plan id: 2 to 30 lowercase letters, numbers, - or _'; end if;
  if pid = 'free' and coalesce((plan->>'active')::boolean, true) = false then raise exception 'The Free plan cannot be deactivated'; end if;
  select * into old from public.plans where id = pid;
  insert into public.plans (id, name, tagline, description, sort, active, listed, price_monthly_kobo, price_annual_kobo, promo_monthly_kobo, promo_annual_kobo, promo_label, limits, features, templates, updated_at)
  values (pid, left(trim(coalesce(nullif(plan->>'name', ''), pid)), 60), coalesce(plan->>'tagline', ''), coalesce(plan->>'description', ''), coalesce((plan->>'sort')::int, 100),
    coalesce((plan->>'active')::boolean, true), coalesce((plan->>'listed')::boolean, true), coalesce((plan->>'price_monthly_kobo')::bigint, 0), coalesce((plan->>'price_annual_kobo')::bigint, 0),
    nullif(plan->>'promo_monthly_kobo', '')::bigint, nullif(plan->>'promo_annual_kobo', '')::bigint, nullif(plan->>'promo_label', ''),
    public.norm_limits(plan->'limits'), public.obj(plan->'features'), public.obj(plan->'templates'), now())
  on conflict (id) do update set name = excluded.name, tagline = excluded.tagline, description = excluded.description, sort = excluded.sort, active = excluded.active, listed = excluded.listed,
    price_monthly_kobo = excluded.price_monthly_kobo, price_annual_kobo = excluded.price_annual_kobo, promo_monthly_kobo = excluded.promo_monthly_kobo,
    promo_annual_kobo = excluded.promo_annual_kobo, promo_label = excluded.promo_label, limits = excluded.limits, features = excluded.features, templates = excluded.templates, updated_at = now();
  select * into nw from public.plans where id = pid;
  perform public.platform_log(case when old.id is null then 'plan.create' else 'plan.update' end, 'plan', pid, nw.name,
    jsonb_build_object('summary', coalesce(nullif(trim(reason), ''), 'no reason given'), 'reason', reason,
      'from', case when old.id is null then null else to_jsonb(old) - 'created_at' - 'updated_at' end, 'to', to_jsonb(nw) - 'created_at' - 'updated_at'));
end $$;

create or replace function public.platform_accounts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(x order by x->>'created_at' desc) from (
    select jsonb_build_object('id', p.id, 'email', p.email, 'name', p.display_name, 'created_at', p.created_at, 'suspended', p.suspended,
      'account', public.account_effective(p.id), 'subscription', (select to_jsonb(s) from public.subscriptions s where s.account_id = p.id),
      'overrides', (select to_jsonb(ao) from public.account_overrides ao where ao.account_id = p.id)) x
    from public.profiles p) t), '[]'::jsonb);
end $$;

create or replace function public.platform_set_account(target uuid, new_plan text, new_cycle text, new_status text, new_period_end timestamptz, new_grace int, new_limits jsonb, new_features jsonb, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare p public.profiles; olds public.subscriptions; oldo public.account_overrides; lim jsonb := public.obj(new_limits); feat jsonb := public.obj(new_features); st text := new_status;
begin
  perform public.assert_platform_admin();
  if nullif(trim(coalesce(reason, '')), '') is null then raise exception 'Give a reason: it is recorded in the activity log'; end if;
  select * into p from public.profiles where id = target; if not found then raise exception 'Person not found'; end if;
  if not exists (select 1 from public.plans where id = new_plan) then raise exception 'Unknown plan'; end if;
  if new_cycle not in ('monthly','annual') then new_cycle := 'monthly'; end if;
  if st not in ('free','pending','active','past_due','cancelled','expired','suspended') then raise exception 'Unknown status'; end if;
  if new_plan <> 'free' and st = 'free' then st := 'active'; end if;
  select * into olds from public.subscriptions where account_id = target;
  select * into oldo from public.account_overrides where account_id = target;
  if new_plan = 'free' and st in ('free','active') then
    delete from public.subscriptions where account_id = target;
  else
    insert into public.subscriptions as s (account_id, plan_id, cycle, status, source, current_period_end, grace_days, reason, updated_at)
    values (target, new_plan, new_cycle, st, 'admin', new_period_end, coalesce(new_grace, 7), trim(reason), now())
    on conflict (account_id) do update set plan_id = excluded.plan_id, cycle = excluded.cycle, status = excluded.status, source = 'admin',
      current_period_end = excluded.current_period_end, grace_days = excluded.grace_days, reason = excluded.reason, updated_at = now();
  end if;
  if lim = '{}'::jsonb and feat = '{}'::jsonb then
    delete from public.account_overrides where account_id = target;
  else
    insert into public.account_overrides (account_id, limits, features, updated_at) values (target, lim, feat, now())
    on conflict (account_id) do update set limits = excluded.limits, features = excluded.features, updated_at = now();
  end if;
  perform public.platform_log('account.plan', 'account', target::text, p.email,
    jsonb_build_object('summary', 'Plan ' || coalesce(olds.plan_id, 'free') || ' to ' || new_plan || ' (' || st || '). Reason: ' || trim(reason), 'reason', trim(reason),
      'from', jsonb_build_object('subscription', to_jsonb(olds), 'overrides', to_jsonb(oldo)),
      'to', jsonb_build_object('plan', new_plan, 'cycle', new_cycle, 'status', st, 'period_end', new_period_end, 'grace_days', coalesce(new_grace, 7), 'limits', lim, 'features', feat)));
end $$;

create or replace function public.platform_usage() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare ms timestamptz := public.month_start();
begin
  perform public.assert_platform_admin();
  return jsonb_build_object(
    'accounts', (select count(*) from public.profiles),
    'owners', (select count(distinct owner_id) from public.organizations where owner_id is not null),
    'outlets', (select count(*) from public.organizations),
    'by_plan', coalesce((select jsonb_object_agg(pid, n) from (select public.account_plan_id(p.id) pid, count(*) n from public.profiles p group by 1) q), '{}'::jsonb),
    'stories_month', (select count(*) from public.stories where created_at >= ms),
    'exports_month', (select count(*) from public.export_log where created_at >= ms),
    'editions_month', (select count(distinct (org_id::text || coalesce(date_iso::text, id))) from public.graphics where kind = 'frontpage' and created_at >= ms),
    'contributors', (select count(*) from public.memberships where role <> 'owner'),
    'expiring', coalesce((select jsonb_agg(jsonb_build_object('email', p.email, 'plan_id', s.plan_id, 'status', s.status, 'period_end', s.current_period_end) order by s.current_period_end)
        from public.subscriptions s join public.profiles p on p.id = s.account_id where s.current_period_end is not null and s.current_period_end < now() + interval '14 days' and s.status in ('active','cancelled','past_due')), '[]'::jsonb),
    'outlets_usage', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'plan_id', public.org_effective(o.id)->>'plan_id', 'limits', public.org_effective(o.id)->'limits', 'usage', public.org_usage(o.id)) order by o.name) from public.organizations o), '[]'::jsonb));
end $$;

create or replace function public.platform_storage() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cap bigint;
begin
  perform public.assert_platform_admin();
  select (value #>> '{}')::bigint into cap from public.platform_config where key = 'storage_capacity_mb';
  return jsonb_build_object(
    'capacity_mb', cap,
    'total_bytes', (select coalesce(sum(coalesce((metadata->>'size')::bigint, 0)), 0) from storage.objects where bucket_id = 'photos'),
    'files', (select count(*) from storage.objects where bucket_id = 'photos'),
    'uploaded_7d', (select coalesce(sum(coalesce((metadata->>'size')::bigint, 0)), 0) from storage.objects where bucket_id = 'photos' and created_at > now() - interval '7 days'),
    'uploaded_30d', (select coalesce(sum(coalesce((metadata->>'size')::bigint, 0)), 0) from storage.objects where bucket_id = 'photos' and created_at > now() - interval '30 days'),
    'outlets', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'plan_id', public.org_effective(o.id)->>'plan_id', 'bytes', public.org_storage_bytes(o.id), 'limit_mb', public.org_limit(o.id, 'storage_mb')) order by o.name) from public.organizations o), '[]'::jsonb),
    'largest', coalesce((select jsonb_agg(jsonb_build_object('name', f.name, 'bytes', f.sz, 'at', f.created_at) order by f.sz desc)
        from (select name, coalesce((metadata->>'size')::bigint, 0) sz, created_at from storage.objects where bucket_id = 'photos' order by coalesce((metadata->>'size')::bigint, 0) desc limit 20) f), '[]'::jsonb));
end $$;

create or replace function public.platform_set_config(cfg_key text, cfg_value jsonb, reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare old jsonb;
begin
  perform public.assert_platform_admin();
  if cfg_key not in ('storage_capacity_mb') then raise exception 'Unknown setting'; end if;
  select value into old from public.platform_config where key = cfg_key;
  insert into public.platform_config (key, value, updated_at) values (cfg_key, cfg_value, now()) on conflict (key) do update set value = excluded.value, updated_at = now();
  perform public.platform_log('config.set', 'config', cfg_key, cfg_key, jsonb_build_object('summary', cfg_key || ' set to ' || (cfg_value #>> '{}') || coalesce('. Reason: ' || nullif(trim(reason), ''), ''), 'from', old, 'to', cfg_value, 'reason', reason));
end $$;

-- the outlet list now also shows each outlet's plan and usage (same shape as before, plus new fields)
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
      'last_activity_ms', greatest((select max(updated_ms) from public.stories s where s.org_id = o.id), (select max(created_ms) from public.graphics g where g.org_id = o.id)),
      'owner_id', o.owner_id, 'plan_id', public.org_effective(o.id)->>'plan_id', 'plan_name', public.org_effective(o.id)->>'plan_name',
      'eff_limits', public.org_effective(o.id)->'limits', 'usage', public.org_usage(o.id)
    ) x from public.organizations o) t), '[]'::jsonb);
end $$;

-- ---------- 7. table and function privileges ----------
revoke all on public.plans, public.subscriptions, public.account_overrides, public.export_log, public.platform_config from anon;
revoke all on public.account_overrides, public.export_log, public.platform_config from authenticated;
grant select on public.plans, public.subscriptions to authenticated;
revoke all on sequence public.export_log_id_seq from anon, authenticated;
revoke all on function public.obj(jsonb), public.norm_limits(jsonb), public.month_start(), public.account_plan_id(uuid), public.account_effective(uuid), public.org_effective(uuid),
  public.org_limit(uuid, text), public.org_feature_on(uuid, text), public.org_feature_text(uuid, text), public.org_storage_bytes(uuid), public.org_usage(uuid),
  public.plan_raise(text, text), public.template_allowed(uuid, text, text), public.brand_norm(jsonb, jsonb),
  public.enforce_contributor_limit(), public.enforce_collaboration(), public.enforce_story_quota(), public.enforce_graphic_rules(), public.enforce_assignments_feature(), public.enforce_brand_kit() from public, anon, authenticated;
revoke all on function public.storage_ok(text), public.record_export(uuid, text, text, int), public.org_entitlements(uuid), public.my_entitlements(), public.create_organization(text, text),
  public.platform_plans(), public.platform_save_plan(jsonb, text), public.platform_accounts(), public.platform_set_account(uuid, text, text, text, timestamptz, int, jsonb, jsonb, text),
  public.platform_usage(), public.platform_storage(), public.platform_set_config(text, jsonb, text), public.platform_outlets() from public, anon;
grant execute on function public.storage_ok(text), public.record_export(uuid, text, text, int), public.org_entitlements(uuid), public.my_entitlements(), public.create_organization(text, text),
  public.platform_plans(), public.platform_save_plan(jsonb, text), public.platform_accounts(), public.platform_set_account(uuid, text, text, text, timestamptz, int, jsonb, jsonb, text),
  public.platform_usage(), public.platform_storage(), public.platform_set_config(text, jsonb, text), public.platform_outlets() to authenticated;

-- ---------- 8. first-time set-up: the three plans, and a complimentary plan for everyone who is already here ----------
-- Runs ONCE (it is skipped whenever the "founding" plan already exists), so later re-runs never overwrite prices or limits you have edited in the Owner Console.
do $seed$
begin
  if exists (select 1 from public.plans where id = 'founding') then return; end if;
  insert into public.plans (id, name, tagline, sort, active, listed, price_monthly_kobo, price_annual_kobo, limits, features, templates) values
    ('free', 'Free', 'Explore Mediary', 10, true, true, 0, 0,
      '{"max_owned_outlets":1,"max_contributors":1,"max_stories_month":10,"max_exports_month":5,"storage_mb":100,"max_editions_month":1}',
      '{"brand_kit":"basic","studio":true,"frontpage":true,"assignments":false,"collaboration":false,"support":"standard"}',
      $t${"all":false,"news":[0,1,2],"frontpage":[0,1],"studio":["overlay","split","quote-classic","quote-portrait","score-hero","score-split","match-preview","notice-formal","announce-bold","notice-banner","indep-flag","indep-burst","indep-photo","pr-classic","pr-sidebar"]}$t$),
    ('starter', 'Starter', 'Run your newsroom', 20, true, true, 250000, 2500000,
      '{"max_owned_outlets":1,"max_contributors":5,"max_stories_month":300,"max_exports_month":100,"storage_mb":500,"max_editions_month":5}',
      '{"brand_kit":"full","studio":true,"frontpage":true,"assignments":true,"collaboration":true,"support":"standard"}',
      $t${"all":false,"news":[0,1,2,3,4,5,6,7,8,9,10,11],"frontpage":[0,1,2,3,4,5,6,7,8,9,10,11],"studio":["overlay","split","card","poster","editorial","banner","quote-classic","quote-portrait","quote-split","quote-overlay","quote-bold","quote-editorial","profile-card","score-hero","score-split","match-preview","result-photo","star-player","league-table","market-figure","rates-board","business-headline","stat-card","notice-formal","announce-bold","notice-banner","advisory","press-statement","event-poster","event-date","event-ticket","event-overlay","invitation","hiring-bold","job-card","indep-flag","indep-burst","indep-photo","school-notebook","school-blocks","school-photo","ny-fireworks","ny-numerals","ny-frame","xmas-garland","xmas-bauble","pr-classic","pr-sidebar","pr-banner","rj-points","rj-panels","rj-letter"]}$t$),
    ('pro', 'Pro', 'Grow your publication', 30, true, true, 500000, 5000000,
      '{"max_owned_outlets":3,"max_contributors":15,"max_exports_month":250,"storage_mb":2048}',
      '{"brand_kit":"full","studio":true,"frontpage":true,"assignments":true,"collaboration":true,"support":"priority"}',
      '{"all":true}'),
    ('founding', 'Founding (complimentary)', 'Everything, no limits', 900, true, false, 0, 0, '{}',
      '{"brand_kit":"full","studio":true,"frontpage":true,"assignments":true,"collaboration":true,"support":"priority"}', '{"all":true}');
  insert into public.subscriptions (account_id, plan_id, cycle, status, source, current_period_end, reason)
    select distinct a.id, 'founding', 'annual', 'active', 'admin', null::timestamptz, 'Grandfathered when plans were introduced (1.10.0): keeps everything it had'
    from (select owner_id id from public.organizations where owner_id is not null union select id from public.profiles where is_platform_admin) a
    where a.id is not null
    on conflict (account_id) do nothing;
  insert into public.platform_config (key, value) values ('storage_capacity_mb', '1024') on conflict (key) do nothing;
  insert into public.platform_audit (action, target_type, target_id, target_name, detail)
    values ('plan.grandfather', 'platform', 'plans', 'Plans introduced', jsonb_build_object('summary', 'Created Free, Starter, Pro and Founding. Every existing outlet owner and platform owner was placed on the complimentary Founding plan (no limits).', 'accounts', (select count(*) from public.subscriptions)));
end $seed$;
insert into public.platform_config (key, value) values ('storage_capacity_mb', '1024') on conflict (key) do nothing;

-- Mediary 1.11.0 — Storage service (safe to run more than once)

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

-- =====================================================================================================
-- Mediary 1.12.0 — Billing with Paystack (same as migrate-1.11-to-1.12.sql)
-- =====================================================================================================

-- ---------- 1. tables ----------
alter table public.subscriptions add column if not exists pending_plan_id text references public.plans(id);   -- a downgrade chosen by the person; applies when the paid period ends
alter table public.subscriptions add column if not exists pending_cycle text check (pending_cycle in ('monthly','annual'));
alter table public.subscriptions add column if not exists cancelled_at timestamptz;
alter table public.subscriptions add column if not exists last_payment_id uuid;

create sequence if not exists public.receipt_seq;
create table if not exists public.payments (            -- one row per checkout; money is kept as whole kobo, never decimals
  id uuid primary key default gen_random_uuid(),
  account_id uuid references auth.users(id) on delete set null,   -- payment history is kept even if the account is removed
  email text,
  plan_id text not null references public.plans(id),
  cycle text not null check (cycle in ('monthly','annual')),
  kind text not null check (kind in ('new','renewal','upgrade')),
  amount_kobo bigint not null check (amount_kobo > 0),
  currency text not null default 'NGN',
  status text not null default 'pending' check (status in ('pending','success','failed','abandoned','review')),
  provider text not null default 'paystack',
  reference text not null unique,
  channel text,
  paid_at timestamptz,
  period_start timestamptz,
  period_end timestamptz,
  receipt_no text unique,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists payments_account_created on public.payments (account_id, created_at desc);
create index if not exists payments_status_created on public.payments (status, created_at desc);
create table if not exists public.billing_events (      -- what the payment server told the database (one line per confirmation attempt)
  id bigserial primary key,
  event_key text unique,                                -- set only for a successful activation, so the same payment can never be applied twice
  reference text,
  outcome text not null,
  detail text,
  created_at timestamptz not null default now()
);
create table if not exists public.billing_secrets (     -- the shared secret between the payment server and the database; only you set it, in the SQL Editor
  key text primary key,
  value text not null check (char_length(value) >= 24),
  updated_at timestamptz not null default now()
);
alter table public.payments enable row level security;
alter table public.billing_events enable row level security;
alter table public.billing_secrets enable row level security;
drop policy if exists "payments read own" on public.payments;
create policy "payments read own" on public.payments for select to authenticated using (account_id = auth.uid());

-- ---------- 2. which plan applies: a cancelled plan lasts to the end of the paid period; a scheduled downgrade starts when it ends ----------
create or replace function public.account_plan_id(acct uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select
      case when s.pending_plan_id is not null and s.current_period_end is not null and now() > s.current_period_end then s.pending_plan_id else s.plan_id end
    from public.subscriptions s
    where s.account_id = acct and s.status in ('active','cancelled','past_due')
      and (s.current_period_end is null
           or now() <= s.current_period_end + make_interval(days => case when s.status = 'cancelled' then 0 else s.grace_days end))), 'free')
$$;

-- ---------- 3. helpers ----------
create or replace function public.billing_price(p public.plans, cyc text) returns bigint
language sql immutable as $$
  select case when cyc = 'annual' then coalesce(p.promo_annual_kobo, p.price_annual_kobo) else coalesce(p.promo_monthly_kobo, p.price_monthly_kobo) end
$$;
create or replace function public.billing_sub_status(s public.subscriptions) returns text
language sql stable as $$
  select case
    when s.status in ('active','past_due') and s.current_period_end is not null and now() > s.current_period_end + make_interval(days => s.grace_days) then 'expired'
    when s.status in ('active','past_due') and s.current_period_end is not null and now() > s.current_period_end then 'past_due'
    when s.status = 'cancelled' and s.current_period_end is not null and now() > s.current_period_end then 'expired'
    else s.status end
$$;
create or replace function public.billing_secret_ok(secret text) returns boolean
language sql stable security definer set search_path = public as $$
  select secret is not null and exists (select 1 from public.billing_secrets where key = 'webhook' and value = secret)
$$;

-- ---------- 4. what the signed-in person sees: their subscription, what is scheduled, their payments ----------
create or replace function public.my_billing() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.subscriptions; st text; sub jsonb := null;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select * into s from public.subscriptions where account_id = uid;
  if found then
    st := public.billing_sub_status(s);
    if st <> s.status then update public.subscriptions set status = st, updated_at = now() where account_id = uid; s.status := st; end if;
    sub := jsonb_build_object('plan_id', s.plan_id, 'plan_name', (select name from public.plans where id = s.plan_id), 'cycle', s.cycle, 'status', s.status, 'source', s.source,
      'period_end', s.current_period_end, 'grace_days', s.grace_days, 'cancelled_at', s.cancelled_at,
      'pending_plan_id', s.pending_plan_id, 'pending_plan_name', (select name from public.plans where id = s.pending_plan_id), 'pending_cycle', s.pending_cycle,
      'complimentary', (s.source = 'admin' and s.current_period_end is null and s.status = 'active'));
  end if;
  return jsonb_build_object('subscription', sub, 'online_payment', exists (select 1 from public.billing_secrets where key = 'webhook'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'reference', x.reference, 'plan_id', x.plan_id, 'plan_name', x.plan_name, 'cycle', x.cycle, 'kind', x.kind,
        'amount_kobo', x.amount_kobo, 'currency', x.currency, 'status', x.st, 'channel', x.channel, 'receipt_no', x.receipt_no, 'paid_at', x.paid_at,
        'period_start', x.period_start, 'period_end', x.period_end, 'created_at', x.created_at, 'email', x.email, 'failure_reason', x.failure_reason) order by x.created_at desc)
      from (select py.*, pl.name plan_name, case when py.status = 'pending' and py.created_at < now() - interval '1 hour' then 'abandoned' else py.status end st
              from public.payments py join public.plans pl on pl.id = py.plan_id where py.account_id = uid order by py.created_at desc limit 50) x), '[]'::jsonb));
end $$;

-- ---------- 5. choosing a plan ----------
-- Upgrade or first purchase or renewal: a payment record is created (the amount comes from the plan row, never from the browser) and the payment server takes it to Paystack.
-- Downgrade while a paid period is running: nothing is charged; the change is scheduled for the end of the period.
create or replace function public.billing_start_checkout(plan text, cyc text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); p public.plans; cur public.plans; s public.subscriptions; amt bigint; k text; ref text; mail text; eff text;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  if cyc not in ('monthly','annual') then raise exception 'Choose monthly or annual'; end if;
  select * into p from public.plans where id = plan;
  if not found or not p.active or not p.listed then raise exception 'That plan cannot be bought online'; end if;
  amt := public.billing_price(p, cyc);
  if coalesce(amt, 0) <= 0 then raise exception 'That plan is free. To move to it, cancel your paid plan.'; end if;
  select * into s from public.subscriptions where account_id = uid;
  if s.account_id is not null and s.source = 'admin' and s.current_period_end is null and s.status = 'active' then
    raise exception 'Your account has complimentary access set by the Mediary team, so there is nothing to pay. Contact us to change it.'; end if;
  eff := public.account_plan_id(uid);
  select * into cur from public.plans where id = eff;
  if s.account_id is not null and eff <> 'free' then
    if p.id = s.plan_id then k := 'renewal';
    elsif p.sort > cur.sort then k := 'upgrade';
    elsif s.current_period_end is not null and now() <= s.current_period_end and s.status in ('active','cancelled') then
      update public.subscriptions set pending_plan_id = p.id, pending_cycle = cyc, status = 'active', cancelled_at = null, updated_at = now() where account_id = uid;
      perform public.platform_log('billing.downgrade_scheduled', 'account', uid::text, (select email from public.profiles where id = uid),
        jsonb_build_object('summary', 'Downgrade to ' || p.name || ' (' || cyc || ') scheduled for ' || to_char(s.current_period_end at time zone 'Africa/Lagos', 'DD Mon YYYY'), 'plan', p.id));
      return jsonb_build_object('scheduled', true, 'plan_id', p.id, 'plan_name', p.name, 'cycle', cyc, 'effective', s.current_period_end);
    else k := 'new'; end if;
  else k := 'new'; end if;
  if (select count(*) from public.payments where account_id = uid and status = 'pending' and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Too many unfinished payments. Please wait a few minutes.'; end if;
  update public.payments set status = 'abandoned', updated_at = now() where account_id = uid and status = 'pending' and created_at < now() - interval '1 hour';
  select email into mail from public.profiles where id = uid;
  if mail is null then select email into mail from auth.users where id = uid; end if;
  ref := 'MED-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 18));
  insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, currency, reference) values (uid, mail, p.id, cyc, k, amt, p.currency, ref);
  return jsonb_build_object('scheduled', false, 'reference', ref, 'amount_kobo', amt, 'currency', p.currency, 'email', mail, 'plan_id', p.id, 'plan_name', p.name, 'cycle', cyc, 'kind', k);
end $$;

-- cancel: keep everything until the paid period ends, then Free limits apply (nothing is deleted)
create or replace function public.billing_cancel() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.subscriptions;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select * into s from public.subscriptions where account_id = uid for update;
  if not found or public.account_plan_id(uid) = 'free' then raise exception 'There is no paid plan to cancel'; end if;
  if s.source = 'admin' and s.current_period_end is null then raise exception 'Your access is complimentary, so there is nothing to cancel. Contact us to change it.'; end if;
  update public.subscriptions set status = 'cancelled', cancelled_at = now(), pending_plan_id = null, pending_cycle = null, updated_at = now() where account_id = uid;
  perform public.platform_log('billing.cancel', 'account', uid::text, (select email from public.profiles where id = uid),
    jsonb_build_object('summary', 'Cancelled; access continues until ' || coalesce(to_char(s.current_period_end at time zone 'Africa/Lagos', 'DD Mon YYYY'), 'the end of the period')));
  return jsonb_build_object('ok', true, 'access_until', s.current_period_end);
end $$;
-- undo a cancellation or a scheduled downgrade while the paid period is still running
create or replace function public.billing_resume() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.subscriptions;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select * into s from public.subscriptions where account_id = uid for update;
  if not found then raise exception 'There is no subscription'; end if;
  if s.current_period_end is not null and now() > s.current_period_end then raise exception 'This period has ended. Choose a plan to renew.'; end if;
  update public.subscriptions set status = 'active', cancelled_at = null, pending_plan_id = null, pending_cycle = null, updated_at = now() where account_id = uid;
  perform public.platform_log('billing.resume', 'account', uid::text, (select email from public.profiles where id = uid), jsonb_build_object('summary', 'Cancellation or scheduled downgrade removed'));
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 6. confirming a payment (called ONLY by the payment server, after it has asked Paystack itself) ----------
-- It needs the shared secret, is idempotent on the payment reference, and activates only when the paid amount and currency equal what was recorded at checkout.
create or replace function public.billing_confirm_payment(secret text, ref text, paid_kobo bigint, cur text, prov_status text, chan text default null, paid_when timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare py public.payments; s public.subscriptions; base timestamptz; iv interval; pend timestamptz; rcpt text; p public.plans;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  select * into py from public.payments where reference = ref for update;
  if not found then
    insert into public.billing_events (reference, outcome, detail) values (left(coalesce(ref, ''), 80), 'unknown_reference', 'No checkout was recorded for this reference');
    return jsonb_build_object('ok', false, 'status', 'unknown');
  end if;
  if py.status = 'success' then
    insert into public.billing_events (reference, outcome, detail) values (ref, 'duplicate', 'Already applied; nothing changed');
    return jsonb_build_object('ok', true, 'status', 'success', 'duplicate', true, 'receipt_no', py.receipt_no, 'period_end', py.period_end);
  end if;
  if prov_status in ('pending','ongoing','processing','queued') then return jsonb_build_object('ok', true, 'status', 'pending'); end if;
  if prov_status <> 'success' then
    update public.payments set status = case when prov_status = 'abandoned' then 'abandoned' else 'failed' end, failure_reason = left('Paystack status: ' || coalesce(prov_status, 'unknown'), 200), updated_at = now() where id = py.id;
    insert into public.billing_events (reference, outcome, detail) values (ref, 'not_paid', left(coalesce(prov_status, ''), 80));
    return jsonb_build_object('ok', false, 'status', case when prov_status = 'abandoned' then 'abandoned' else 'failed' end);
  end if;
  if paid_kobo is distinct from py.amount_kobo or upper(coalesce(cur, '')) <> py.currency then
    update public.payments set status = 'review', failure_reason = left('Paid ' || coalesce(paid_kobo::text, '?') || ' ' || coalesce(cur, '?') || ' but ' || py.amount_kobo || ' ' || py.currency || ' was expected', 200), updated_at = now() where id = py.id;
    insert into public.billing_events (reference, outcome, detail) values (ref, 'amount_mismatch', 'paid ' || coalesce(paid_kobo::text, '?') || ' ' || coalesce(cur, '?') || ', expected ' || py.amount_kobo || ' ' || py.currency);
    return jsonb_build_object('ok', false, 'status', 'review');
  end if;
  if py.account_id is null then update public.payments set status = 'review', failure_reason = 'The account no longer exists', updated_at = now() where id = py.id; return jsonb_build_object('ok', false, 'status', 'review'); end if;
  select * into p from public.plans where id = py.plan_id;
  select * into s from public.subscriptions where account_id = py.account_id for update;
  iv := case when py.cycle = 'annual' then interval '1 year' else interval '1 month' end;
  base := now();
  if py.kind = 'renewal' and s.account_id is not null and s.plan_id = py.plan_id and s.current_period_end is not null and s.current_period_end > now() then base := s.current_period_end; end if;   -- renewing early adds time; it never loses any
  pend := base + iv;
  rcpt := 'MED-' || lpad(nextval('public.receipt_seq')::text, 6, '0');
  insert into public.subscriptions as x (account_id, plan_id, cycle, status, source, current_period_end, grace_days, reason, updated_at, pending_plan_id, pending_cycle, cancelled_at, last_payment_id)
    values (py.account_id, py.plan_id, py.cycle, 'active', 'paystack', pend, coalesce(s.grace_days, 7), 'Paid online (' || ref || ')', now(), null, null, null, py.id)
    on conflict (account_id) do update set plan_id = excluded.plan_id, cycle = excluded.cycle, status = 'active', source = 'paystack', current_period_end = excluded.current_period_end,
      reason = excluded.reason, updated_at = now(), pending_plan_id = null, pending_cycle = null, cancelled_at = null, last_payment_id = excluded.last_payment_id;
  update public.payments set status = 'success', channel = left(chan, 40), paid_at = coalesce(paid_when, now()), period_start = base, period_end = pend, receipt_no = rcpt, failure_reason = null, updated_at = now() where id = py.id;
  insert into public.billing_events (event_key, reference, outcome, detail) values ('paid:' || ref, ref, 'activated', rcpt || ' ' || py.plan_id || ' ' || py.cycle) on conflict (event_key) do nothing;
  insert into public.platform_audit (actor, actor_email, action, target_type, target_id, target_name, detail)
    values (null, py.email, 'billing.payment', 'account', py.account_id::text, py.email,
      jsonb_build_object('summary', 'Payment received: ' || p.name || ' (' || py.cycle || ') ' || (py.amount_kobo / 100.0)::text || ' ' || py.currency || ', receipt ' || rcpt || ', plan active to ' || to_char(pend at time zone 'Africa/Lagos', 'DD Mon YYYY'), 'reference', ref, 'kind', py.kind));
  return jsonb_build_object('ok', true, 'status', 'success', 'duplicate', false, 'receipt_no', rcpt, 'plan_id', py.plan_id, 'period_end', pend);
end $$;

-- ---------- 7. Owner Console ----------
create or replace function public.platform_payments(max_rows int default 200) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object(
    'online_payment', exists (select 1 from public.billing_secrets where key = 'webhook'),
    'totals', jsonb_build_object(
      'revenue_month_kobo', coalesce((select sum(amount_kobo) from public.payments where status = 'success' and paid_at >= public.month_start()), 0),
      'revenue_total_kobo', coalesce((select sum(amount_kobo) from public.payments where status = 'success'), 0),
      'success', (select count(*) from public.payments where status = 'success'),
      'failed', (select count(*) from public.payments where status in ('failed','abandoned') or (status = 'pending' and created_at < now() - interval '1 hour')),
      'review', (select count(*) from public.payments where status = 'review'),
      'pending', (select count(*) from public.payments where status = 'pending' and created_at >= now() - interval '1 hour')),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'reference', x.reference, 'email', x.email, 'plan_id', x.plan_id, 'plan_name', x.plan_name, 'cycle', x.cycle, 'kind', x.kind,
        'amount_kobo', x.amount_kobo, 'currency', x.currency, 'status', x.st, 'channel', x.channel, 'receipt_no', x.receipt_no, 'paid_at', x.paid_at, 'period_end', x.period_end,
        'created_at', x.created_at, 'failure_reason', x.failure_reason) order by x.created_at desc)
      from (select py.*, pl.name plan_name, case when py.status = 'pending' and py.created_at < now() - interval '1 hour' then 'abandoned' else py.status end st
              from public.payments py join public.plans pl on pl.id = py.plan_id order by py.created_at desc limit greatest(1, least(coalesce(max_rows, 200), 500))) x), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('at', e.created_at, 'reference', e.reference, 'outcome', e.outcome, 'detail', e.detail) order by e.id desc)
      from (select * from public.billing_events where outcome <> 'activated' order by id desc limit 30) e), '[]'::jsonb));
end $$;

-- ---------- 8. privileges ----------
revoke all on public.payments, public.billing_events, public.billing_secrets from anon;
revoke all on public.billing_events, public.billing_secrets from authenticated;
revoke insert, update, delete on public.payments from authenticated;
grant select on public.payments to authenticated;
revoke all on sequence public.receipt_seq from anon, authenticated;
revoke all on sequence public.billing_events_id_seq from anon, authenticated;
revoke all on function public.billing_price(public.plans, text), public.billing_sub_status(public.subscriptions), public.billing_secret_ok(text), public.account_plan_id(uuid) from public, anon, authenticated;
revoke all on function public.my_billing(), public.billing_start_checkout(text, text), public.billing_cancel(), public.billing_resume(), public.platform_payments(int) from public, anon;
grant execute on function public.my_billing(), public.billing_start_checkout(text, text), public.billing_cancel(), public.billing_resume(), public.platform_payments(int) to authenticated;
revoke all on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz) from public;
grant execute on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz) to anon, authenticated;   -- guarded by the shared secret

-- =====================================================================================================
-- Mediary 1.13.0 — launch readiness: notifications, reminders, account tools (same as migrate-1.12-to-1.13.sql)
-- =====================================================================================================

-- ---------- 1. notifications ----------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,                                    -- payment_received, payment_failed, renewal_due, grace_started, plan_ended, assignment_new, welcome …
  class text not null default 'info' check (class in ('receipt','reminder','activity','info')),   -- receipt: always emailed; reminder / activity: emailed unless switched off; info: in-app only
  title text not null check (char_length(title) between 1 and 200),
  body text not null default '',
  link text,                                             -- an in-app address such as #plan
  dedupe_key text,                                       -- the same event never makes two notifications
  created_at timestamptz not null default now(),
  read_at timestamptz,
  email_status text not null default 'none' check (email_status in ('none','pending','sending','sent','failed')),
  email_attempts int not null default 0,
  email_claimed_at timestamptz,
  email_sent_at timestamptz,
  email_error text
);
create unique index if not exists notifications_dedupe on public.notifications (account_id, dedupe_key) where dedupe_key is not null;
create index if not exists notifications_account_created on public.notifications (account_id, created_at desc);
create index if not exists notifications_email_queue on public.notifications (email_status, created_at) where email_status in ('pending','sending');
create table if not exists public.notification_prefs (
  account_id uuid primary key references auth.users(id) on delete cascade,
  email_reminders boolean not null default true,          -- renewal / plan-ending reminders
  email_activity boolean not null default true,           -- assignments and team activity
  updated_at timestamptz not null default now()
);
alter table public.notifications enable row level security;        -- no policies: people only reach their own rows through the functions below
alter table public.notification_prefs enable row level security;

-- internal: add one notification (and queue its email when the person's settings allow it)
create or replace function public.notify(acct uuid, k text, cls text, ttl text, bod text, lnk text default null, dedupe text default null) returns void
language plpgsql security definer set search_path = public as $$
declare mail text; pr public.notification_prefs; st text := 'none';
begin
  if acct is null then return; end if;
  select email into mail from public.profiles where id = acct;
  select * into pr from public.notification_prefs where account_id = acct;
  if mail is not null then
    st := case when cls = 'receipt' then 'pending' when cls = 'reminder' and coalesce(pr.email_reminders, true) then 'pending' when cls = 'activity' and coalesce(pr.email_activity, true) then 'pending' else 'none' end;
  end if;
  insert into public.notifications (account_id, kind, class, title, body, link, dedupe_key, email_status) values (acct, k, cls, left(ttl, 200), coalesce(bod, ''), lnk, dedupe, st)
    on conflict (account_id, dedupe_key) where dedupe_key is not null do nothing;
end $$;
create or replace function public.notify_admins(k text, ttl text, bod text, lnk text default null, dedupe text default null) returns void
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  for a in select id from public.profiles where is_platform_admin loop
    perform public.notify(a.id, k, 'info', ttl, bod, lnk, case when dedupe is null then null else dedupe || ':' || a.id end);
  end loop;
end $$;

-- ---------- 2. what a signed-in person can do ----------
create or replace function public.my_notifications(lim int default 40) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  return jsonb_build_object('unread', (select count(*) from public.notifications where account_id = uid and read_at is null),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'title', x.title, 'body', x.body, 'link', x.link, 'created_at', x.created_at, 'read_at', x.read_at) order by x.created_at desc)
      from (select * from public.notifications where account_id = uid order by created_at desc limit greatest(1, least(coalesce(lim, 40), 100))) x), '[]'::jsonb),
    'prefs', jsonb_build_object('email_reminders', coalesce((select email_reminders from public.notification_prefs where account_id = uid), true), 'email_activity', coalesce((select email_activity from public.notification_prefs where account_id = uid), true)));
end $$;
create or replace function public.mark_notifications_read(ids uuid[] default null) returns int
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); n int;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  update public.notifications set read_at = now() where account_id = uid and read_at is null and (ids is null or id = any (ids));
  get diagnostics n = row_count; return n;
end $$;
create or replace function public.set_notification_prefs(reminders boolean, activity boolean) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  insert into public.notification_prefs (account_id, email_reminders, email_activity) values (uid, coalesce(reminders, true), coalesce(activity, true))
    on conflict (account_id) do update set email_reminders = excluded.email_reminders, email_activity = excluded.email_activity, updated_at = now();
end $$;

-- ---------- 3. the daily sweep (called by the scheduled job with the shared secret): renewal reminders, grace, plan ended ----------
create or replace function public.notifications_sweep(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s record; d numeric; th int; endtxt text; t0 timestamptz := clock_timestamp(); fresh int; graceend timestamptz;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  update public.subscriptions x set status = public.billing_sub_status(x), updated_at = now() where x.status in ('active','past_due','cancelled') and public.billing_sub_status(x) <> x.status;
  for s in select sb.*, p.name plan_name from public.subscriptions sb join public.plans p on p.id = sb.plan_id
            where sb.current_period_end is not null and sb.plan_id <> 'founding' and sb.status in ('active','past_due','cancelled','expired')
              and sb.current_period_end > now() - make_interval(days => sb.grace_days + 3) loop
    endtxt := to_char(s.current_period_end at time zone 'Africa/Lagos', 'DD Mon YYYY');
    d := extract(epoch from (s.current_period_end - now())) / 86400.0;
    graceend := s.current_period_end + make_interval(days => s.grace_days);
    if s.status = 'active' and d > 0 and d <= 7 then
      th := case when d <= 1 then 1 when d <= 3 then 3 else 7 end;
      perform public.notify(s.account_id, 'renewal_due', 'reminder', 'Your ' || s.plan_name || ' plan ends on ' || endtxt,
        case when s.pending_plan_id is not null then 'You chose to switch to another plan when this period ends. Nothing is charged until then; you pay for the new plan at that point.'
             else 'Mediary does not charge you automatically. Renew from the Plan page before this date to keep ' || s.plan_name || '. If it ends, Free limits apply and nothing is deleted.' end,
        '#plan', 'due:' || s.current_period_end::date || ':' || th);
    elsif s.status = 'cancelled' and d > 0 and d <= 3 then
      perform public.notify(s.account_id, 'plan_ending', 'reminder', 'Your cancelled ' || s.plan_name || ' plan ends on ' || endtxt, 'After this date Free limits apply. Your content stays. You can keep your plan from the Plan page until then.', '#plan', 'cancelend:' || s.current_period_end::date);
    elsif d <= 0 and s.status in ('active','past_due') and now() <= graceend then
      perform public.notify(s.account_id, 'grace_started', 'reminder', 'Your ' || s.plan_name || ' plan has ended: renew within ' || s.grace_days || ' days',
        'Everything still works for now. Renew from the Plan page by ' || to_char(graceend at time zone 'Africa/Lagos', 'DD Mon YYYY') || ' to keep ' || s.plan_name || '.', '#plan', 'grace:' || s.current_period_end::date);
      if now() > graceend - interval '1 day' then
        perform public.notify(s.account_id, 'grace_ending', 'reminder', 'Last day to renew your ' || s.plan_name || ' plan', 'After today Free limits apply. Your content stays safe; only new additions are limited.', '#plan', 'graceend:' || s.current_period_end::date);
      end if;
    elsif s.status = 'expired' or (d <= 0 and now() > graceend) or (s.status = 'cancelled' and d <= 0) then
      perform public.notify(s.account_id, 'plan_ended', 'reminder', 'Your ' || s.plan_name || ' plan has ended', 'Free limits now apply. Nothing was deleted: your outlets, stories and files are all still here. Choose a plan on the Plan page whenever you are ready.', '#plan', 'ended:' || s.current_period_end::date);
    end if;
  end loop;
  select count(*) into fresh from public.notifications where created_at >= t0;
  return jsonb_build_object('created', fresh);
end $$;

-- ---------- 4. email queue (the server claims rows, sends them, reports back) ----------
create or replace function public.notifications_claim_email(secret text, max_n int default 25, daily_cap int default 90) returns jsonb
language plpgsql security definer set search_path = public as $$
declare room int; take int; res jsonb;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  update public.notifications set email_status = 'none', email_error = 'Not sent: older than 3 days' where email_status = 'pending' and created_at < now() - interval '3 days';
  update public.notifications set email_status = 'pending' where email_status = 'sending' and email_claimed_at < now() - interval '15 minutes';
  room := greatest(0, coalesce(daily_cap, 90) - (select count(*) from public.notifications where email_status = 'sent' and email_sent_at > now() - interval '24 hours')::int);
  take := least(greatest(coalesce(max_n, 25), 0), room);
  with c as (select id from public.notifications where email_status = 'pending' order by (class = 'receipt') desc, created_at limit take for update skip locked),
      u as (update public.notifications n set email_status = 'sending', email_claimed_at = now() from c where n.id = c.id returning n.*)
    select jsonb_agg(jsonb_build_object('id', u.id, 'kind', u.kind, 'class', u.class, 'title', u.title, 'body', u.body, 'link', u.link,
      'email', (select email from public.profiles where id = u.account_id), 'name', (select display_name from public.profiles where id = u.account_id)) order by (u.class = 'receipt') desc, u.created_at) into res from u;
  return coalesce(res, '[]'::jsonb);
end $$;
create or replace function public.notifications_email_result(secret text, nid uuid, ok boolean, err text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  if ok then update public.notifications set email_status = 'sent', email_sent_at = now(), email_error = null where id = nid;
  else update public.notifications set email_attempts = email_attempts + 1, email_status = case when email_attempts + 1 >= 3 then 'failed' else 'pending' end, email_error = left(coalesce(err, 'Send failed'), 300) where id = nid; end if;
end $$;
-- ---------- 5. billing now tells people what happened (the 1.12.0 function, with notifications added; the rules are unchanged) ----------
create or replace function public.billing_confirm_payment(secret text, ref text, paid_kobo bigint, cur text, prov_status text, chan text default null, paid_when timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare py public.payments; s public.subscriptions; base timestamptz; iv interval; pend timestamptz; rcpt text; p public.plans;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  select * into py from public.payments where reference = ref for update;
  if not found then
    insert into public.billing_events (reference, outcome, detail) values (left(coalesce(ref, ''), 80), 'unknown_reference', 'No checkout was recorded for this reference');
    return jsonb_build_object('ok', false, 'status', 'unknown');
  end if;
  if py.status = 'success' then
    insert into public.billing_events (reference, outcome, detail) values (ref, 'duplicate', 'Already applied; nothing changed');
    return jsonb_build_object('ok', true, 'status', 'success', 'duplicate', true, 'receipt_no', py.receipt_no, 'period_end', py.period_end);
  end if;
  if prov_status in ('pending','ongoing','processing','queued') then return jsonb_build_object('ok', true, 'status', 'pending'); end if;
  if prov_status <> 'success' then
    update public.payments set status = case when prov_status = 'abandoned' then 'abandoned' else 'failed' end, failure_reason = left('Paystack status: ' || coalesce(prov_status, 'unknown'), 200), updated_at = now() where id = py.id;
    insert into public.billing_events (reference, outcome, detail) values (ref, 'not_paid', left(coalesce(prov_status, ''), 80));
    perform public.notify(py.account_id, 'payment_failed', 'receipt', 'Your payment was not completed', 'Paystack did not complete this payment, so nothing changed on your plan. You can try again from the Plan page whenever you like.', '#plan', 'failed:' || ref);
    return jsonb_build_object('ok', false, 'status', case when prov_status = 'abandoned' then 'abandoned' else 'failed' end);
  end if;
  if paid_kobo is distinct from py.amount_kobo or upper(coalesce(cur, '')) <> py.currency then
    update public.payments set status = 'review', failure_reason = left('Paid ' || coalesce(paid_kobo::text, '?') || ' ' || coalesce(cur, '?') || ' but ' || py.amount_kobo || ' ' || py.currency || ' was expected', 200), updated_at = now() where id = py.id;
    insert into public.billing_events (reference, outcome, detail) values (ref, 'amount_mismatch', 'paid ' || coalesce(paid_kobo::text, '?') || ' ' || coalesce(cur, '?') || ', expected ' || py.amount_kobo || ' ' || py.currency);
    perform public.notify(py.account_id, 'payment_review', 'receipt', 'We are checking your payment', 'The amount Paystack reported does not match your order, so your plan was not changed. The Mediary team will look at it. Reference: ' || ref, '#plan', 'review:' || ref);
    perform public.notify_admins('payment_review', 'A payment needs a check', coalesce(py.email, 'An account') || ': ' || ref || ' does not match the order.', '#console/payments', 'review:' || ref);
    return jsonb_build_object('ok', false, 'status', 'review');
  end if;
  if py.account_id is null then update public.payments set status = 'review', failure_reason = 'The account no longer exists', updated_at = now() where id = py.id; return jsonb_build_object('ok', false, 'status', 'review'); end if;
  select * into p from public.plans where id = py.plan_id;
  select * into s from public.subscriptions where account_id = py.account_id for update;
  iv := case when py.cycle = 'annual' then interval '1 year' else interval '1 month' end;
  base := now();
  if py.kind = 'renewal' and s.account_id is not null and s.plan_id = py.plan_id and s.current_period_end is not null and s.current_period_end > now() then base := s.current_period_end; end if;   -- renewing early adds time; it never loses any
  pend := base + iv;
  rcpt := 'MED-' || lpad(nextval('public.receipt_seq')::text, 6, '0');
  insert into public.subscriptions as x (account_id, plan_id, cycle, status, source, current_period_end, grace_days, reason, updated_at, pending_plan_id, pending_cycle, cancelled_at, last_payment_id)
    values (py.account_id, py.plan_id, py.cycle, 'active', 'paystack', pend, coalesce(s.grace_days, 7), 'Paid online (' || ref || ')', now(), null, null, null, py.id)
    on conflict (account_id) do update set plan_id = excluded.plan_id, cycle = excluded.cycle, status = 'active', source = 'paystack', current_period_end = excluded.current_period_end,
      reason = excluded.reason, updated_at = now(), pending_plan_id = null, pending_cycle = null, cancelled_at = null, last_payment_id = excluded.last_payment_id;
  update public.payments set status = 'success', channel = left(chan, 40), paid_at = coalesce(paid_when, now()), period_start = base, period_end = pend, receipt_no = rcpt, failure_reason = null, updated_at = now() where id = py.id;
  insert into public.billing_events (event_key, reference, outcome, detail) values ('paid:' || ref, ref, 'activated', rcpt || ' ' || py.plan_id || ' ' || py.cycle) on conflict (event_key) do nothing;
  perform public.notify(py.account_id, 'payment_received', 'receipt', 'Payment received: receipt ' || rcpt, p.name || ' (' || py.cycle || '), ' || (py.amount_kobo / 100.0)::text || ' ' || py.currency || '. Your plan is active until ' || to_char(pend at time zone 'Africa/Lagos', 'DD Mon YYYY') || '. You can open or print the receipt on the Plan page.', '#plan', 'paid:' || ref);
  insert into public.platform_audit (actor, actor_email, action, target_type, target_id, target_name, detail)
    values (null, py.email, 'billing.payment', 'account', py.account_id::text, py.email,
      jsonb_build_object('summary', 'Payment received: ' || p.name || ' (' || py.cycle || ') ' || (py.amount_kobo / 100.0)::text || ' ' || py.currency || ', receipt ' || rcpt || ', plan active to ' || to_char(pend at time zone 'Africa/Lagos', 'DD Mon YYYY'), 'reference', ref, 'kind', py.kind));
  return jsonb_build_object('ok', true, 'status', 'success', 'duplicate', false, 'receipt_no', rcpt, 'plan_id', py.plan_id, 'period_end', pend);
end $$;
-- ---------- 6. automatic notifications for assignments and new accounts ----------
create or replace function public.trg_assignment_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) and new.assignee_id is distinct from me then
    perform public.notify(new.assignee_id, 'assignment_new', 'activity', 'New assignment: ' || new.title, left(coalesce(new.brief, ''), 200), '#assignments', 'asg:' || new.org_id || ':' || new.id || ':assigned:' || new.assignee_id);
  end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status in ('accepted','declined','submitted') and new.created_by is not null and new.created_by is distinct from me then
      perform public.notify(new.created_by, 'assignment_update', 'activity', 'Assignment ' || new.status || ': ' || new.title, coalesce(new.assignee_name, 'A contributor') || ' ' || new.status || ' this assignment.', '#assignments', 'asg:' || new.org_id || ':' || new.id || ':' || new.status);
    elsif new.status in ('done','cancelled') and new.assignee_id is not null and new.assignee_id is distinct from me then
      perform public.notify(new.assignee_id, 'assignment_update', 'activity', 'Assignment marked ' || new.status || ': ' || new.title, '', '#assignments', 'asg:' || new.org_id || ':' || new.id || ':' || new.status);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists assignments_notify on public.assignments;
create trigger assignments_notify after insert or update of status, assignee_id on public.assignments for each row execute function public.trg_assignment_notify();

create or replace function public.trg_profile_welcome() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify(new.id, 'welcome', 'info', 'Welcome to Mediary', 'Create your media outlet, or open the one you were invited to. The Plan page shows what your plan includes.', '#dashboard', 'welcome');
  return new;
end $$;
drop trigger if exists profiles_welcome on public.profiles;
create trigger profiles_welcome after insert on public.profiles for each row execute function public.trg_profile_welcome();

-- ---------- 7. account tools: a copy of your data, and deleting your account ----------
create or replace function public.export_my_data() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  return jsonb_build_object('exported_at', now(), 'note', 'A copy of the personal data Mediary holds about your account. Story text and graphics live in your outlets; ask your outlet owner for those.',
    'account', (select to_jsonb(p) - 'is_platform_admin' from public.profiles p where p.id = uid),
    'subscription', (select to_jsonb(s) from public.subscriptions s where s.account_id = uid),
    'outlet_memberships', coalesce((select jsonb_agg(jsonb_build_object('outlet', o.name, 'address', o.slug, 'role', m.role)) from public.memberships m join public.organizations o on o.id = m.org_id where m.user_id = uid), '[]'::jsonb),
    'outlets_owned', coalesce((select jsonb_agg(jsonb_build_object('outlet', o.name, 'address', o.slug, 'created_at', o.created_at)) from public.organizations o where o.owner_id = uid), '[]'::jsonb),
    'stories_written', coalesce((select jsonb_agg(jsonb_build_object('headline', x.headline, 'status', x.status, 'category', x.category, 'updated_ms', x.updated_ms)) from (select headline, status, category, updated_ms from public.stories where author_id = uid order by updated_ms desc limit 5000) x), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('title', a.title, 'status', a.status, 'due_date', a.due_date, 'role', case when a.assignee_id = uid then 'assignee' else 'creator' end)) from public.assignments a where a.assignee_id = uid or a.created_by = uid), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('reference', py.reference, 'plan', py.plan_id, 'cycle', py.cycle, 'amount_kobo', py.amount_kobo, 'currency', py.currency, 'status', py.status, 'receipt_no', py.receipt_no, 'paid_at', py.paid_at) order by py.created_at desc) from public.payments py where py.account_id = uid), '[]'::jsonb),
    'notifications', coalesce((select jsonb_agg(jsonb_build_object('title', n.title, 'body', n.body, 'created_at', n.created_at, 'read_at', n.read_at) order by n.created_at desc) from (select * from public.notifications where account_id = uid order by created_at desc limit 500) n), '[]'::jsonb));
end $$;

create or replace function public.delete_my_account() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); mail text; adm boolean; n int;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select email, is_platform_admin into mail, adm from public.profiles where id = uid;
  if adm then raise exception 'A platform owner account cannot be deleted here'; end if;
  select count(*) into n from public.organizations where owner_id = uid;
  if n > 0 then raise exception 'You own % outlet(s). Outlets are never deleted automatically: ask the Mediary team to transfer or remove them first, then delete your account.', n; end if;
  insert into public.platform_audit (actor, actor_email, action, target_type, target_id, target_name, detail) values (null, mail, 'account.deleted', 'account', uid::text, mail, jsonb_build_object('summary', 'Account deleted by its owner'));
  delete from auth.users where id = uid;   -- memberships, subscription, notifications go with it; payment records stay (money records), with the account link removed
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 8. the public pricing page reads this (visitors have no other way to see plans) ----------
create or replace function public.public_plans() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'tagline', tagline, 'description', description, 'currency', currency, 'price_monthly_kobo', price_monthly_kobo, 'price_annual_kobo', price_annual_kobo,
    'promo_monthly_kobo', promo_monthly_kobo, 'promo_annual_kobo', promo_annual_kobo, 'promo_label', promo_label, 'limits', limits, 'features', features, 'templates', templates) order by sort), '[]'::jsonb)
  from public.plans where active and listed
$$;

-- more words that can never be an outlet address (they are page addresses now)
create or replace function public.reserved_outlet_slugs() returns text[]
language sql immutable as $$
  select array['app','api','article','articles','assets','static','admin','administrator','www','mediary','login','signin','signup','sign-in','sign-up',
               'register','account','accounts','settings','dashboard','help','support','about','contact','terms','privacy','billing','pricing','status',
               'blog','news','story','stories','category','categories','search','feed','rss','sitemap','robots','favicon','public','private','null','undefined','new',
               'refunds','refund','cookies','legal','notifications','security','careers','press','docs','cron']
$$;

-- ---------- 9. Owner Console: how email is doing ----------
create or replace function public.platform_email_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object('pending', (select count(*) from public.notifications where email_status in ('pending','sending')),
    'sent_24h', (select count(*) from public.notifications where email_status = 'sent' and email_sent_at > now() - interval '24 hours'),
    'sent_7d', (select count(*) from public.notifications where email_status = 'sent' and email_sent_at > now() - interval '7 days'),
    'failed_7d', (select count(*) from public.notifications where email_status = 'failed' and created_at > now() - interval '7 days'),
    'last_error', (select email_error from public.notifications where email_error is not null order by created_at desc limit 1));
end $$;

-- ---------- 10. privileges ----------
revoke all on public.notifications, public.notification_prefs from anon, authenticated;
revoke all on function public.notify(uuid, text, text, text, text, text, text), public.notify_admins(text, text, text, text, text), public.trg_assignment_notify(), public.trg_profile_welcome() from public, anon, authenticated;
revoke all on function public.my_notifications(int), public.mark_notifications_read(uuid[]), public.set_notification_prefs(boolean, boolean), public.export_my_data(), public.delete_my_account(), public.platform_email_status() from public, anon;
grant execute on function public.my_notifications(int), public.mark_notifications_read(uuid[]), public.set_notification_prefs(boolean, boolean), public.export_my_data(), public.delete_my_account(), public.platform_email_status() to authenticated;
revoke all on function public.notifications_sweep(text), public.notifications_claim_email(text, int, int), public.notifications_email_result(text, uuid, boolean, text) from public;
grant execute on function public.notifications_sweep(text), public.notifications_claim_email(text, int, int), public.notifications_email_result(text, uuid, boolean, text) to anon, authenticated;   -- guarded by the shared secret
revoke all on function public.public_plans() from public;
grant execute on function public.public_plans() to anon, authenticated;
revoke all on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz) from public;
grant execute on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz) to anon, authenticated;


-- ======== 1.14.0 ========
-- Mediary 1.14.0 — money rules: proration, opt-in automatic renewal with a saved card, remove card.
-- Run in the Supabase SQL Editor after 1.13.x. One transaction; safe to run again. Nothing is deleted.

-- ---------- 1. columns and tables ----------
alter table public.subscriptions add column if not exists auto_renew boolean not null default false;          -- the person's choice; off unless they tick it at checkout
alter table public.subscriptions add column if not exists auto_renew_failures int not null default 0;
alter table public.subscriptions add column if not exists next_charge_try timestamptz;
alter table public.payments add column if not exists auto boolean not null default false;                    -- charged by the renewal job, not at a checkout
alter table public.payments add column if not exists credit_kobo bigint not null default 0;                  -- proration credit applied (amount_kobo is what was actually charged)
alter table public.payments add column if not exists save_card boolean not null default false;               -- the person ticked "renew automatically with this card"

-- the saved card. authorization_code is the key the renewal job uses at Paystack: it is NEVER returned to any browser; only the last 4 digits etc. are shown.
create table if not exists public.payment_methods (
  account_id uuid primary key references auth.users(id) on delete cascade,
  auth_code text not null,
  customer_email text not null,
  brand text, last4 text, exp_month text, exp_year text, bank text,
  created_at timestamptz not null default now()
);
alter table public.payment_methods enable row level security;      -- no policies: only the secret-guarded functions below can read it
-- a removed (or deleted-account) card is queued here so the server can also tell Paystack to deactivate it
create table if not exists public.payment_methods_retired (
  id uuid primary key default gen_random_uuid(),
  auth_code text not null,
  retired_at timestamptz not null default now(),
  done_at timestamptz
);
alter table public.payment_methods_retired enable row level security;
create or replace function public.trg_method_retire() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into public.payment_methods_retired (auth_code) values (old.auth_code); return old; end $$;
drop trigger if exists payment_methods_retire on public.payment_methods;
create trigger payment_methods_retire before delete on public.payment_methods for each row execute function public.trg_method_retire();

-- ---------- 2. proration ----------
-- Smallest amount we will ask Paystack to charge (an upgrade that is almost fully covered by credit still costs this much)
create or replace function public.billing_min_charge() returns bigint language sql immutable as $$ select 10000::bigint $$;

-- Credit for the paid time not yet used, on the current paid run: for every successful payment since the last new/upgrade purchase, the part of its period still ahead of now
create or replace function public.billing_credit(acct uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(floor(sum(
      (py.amount_kobo + py.credit_kobo)::numeric
      * extract(epoch from (py.period_end - greatest(now(), py.period_start)))
      / nullif(extract(epoch from (py.period_end - py.period_start)), 0)
    )), 0)::bigint
  from public.payments py
  where py.account_id = acct and py.status = 'success' and py.period_end > now() and py.period_start is not null
    and py.paid_at >= coalesce((select max(p2.paid_at) from public.payments p2 where p2.account_id = acct and p2.status = 'success' and p2.kind in ('new','upgrade')), '-infinity'::timestamptz)
    and exists (select 1 from public.subscriptions s where s.account_id = acct and s.source = 'paystack' and s.current_period_end > now())
$$;

-- What choosing a plan would do, without doing it (used by the review screen and by checkout itself, so they can never disagree)
create or replace function public.billing_quote_calc(uid uuid, plan text, cyc text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.plans; cur public.plans; s public.subscriptions; price bigint; k text; eff text; cr bigint := 0; ch bigint;
begin
  if cyc not in ('monthly','annual') then raise exception 'Choose monthly or annual'; end if;
  select * into p from public.plans where id = plan;
  if not found or not p.active or not p.listed then raise exception 'That plan cannot be bought online'; end if;
  price := public.billing_price(p, cyc);
  if coalesce(price, 0) <= 0 then raise exception 'That plan is free. To move to it, cancel your paid plan.'; end if;
  select * into s from public.subscriptions where account_id = uid;
  if s.account_id is not null and s.source = 'admin' and s.current_period_end is null and s.status = 'active' then
    raise exception 'Your account has complimentary access set by the Mediary team, so there is nothing to pay. Contact us to change it.'; end if;
  eff := public.account_plan_id(uid);
  select * into cur from public.plans where id = eff;
  k := 'new';
  if s.account_id is not null and eff <> 'free' then
    if p.id = s.plan_id then k := 'renewal';
    elsif p.sort > cur.sort then k := 'upgrade';
    elsif s.current_period_end is not null and now() <= s.current_period_end and s.status in ('active','cancelled') then k := 'downgrade';
    end if;
  end if;
  ch := price;
  if k = 'upgrade' then
    cr := least(public.billing_credit(uid), greatest(price - public.billing_min_charge(), 0));
    ch := price - cr;
  end if;
  return jsonb_build_object('kind', k, 'plan_id', p.id, 'plan_name', p.name, 'cycle', cyc, 'currency', p.currency, 'price_kobo', price, 'credit_kobo', cr, 'charge_kobo', case when k = 'downgrade' then 0 else ch end,
    'effective', case when k = 'downgrade' then s.current_period_end else null end);
end $$;

create or replace function public.billing_quote(plan text, cyc text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  return public.billing_quote_calc(auth.uid(), plan, cyc);
end $$;

-- replaces the 1.12 two-argument version (the third argument has a default, so an older server that sends two still works)
drop function if exists public.billing_start_checkout(text, text);
create or replace function public.billing_start_checkout(plan text, cyc text, auto_renew boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); q jsonb; s public.subscriptions; ref text; mail text; pl public.plans;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  q := public.billing_quote_calc(uid, plan, cyc);
  select * into pl from public.plans where id = plan;
  select * into s from public.subscriptions where account_id = uid;
  if q->>'kind' = 'downgrade' then
    update public.subscriptions set pending_plan_id = pl.id, pending_cycle = cyc, status = 'active', cancelled_at = null, updated_at = now() where account_id = uid;
    perform public.platform_log('billing.downgrade_scheduled', 'account', uid::text, (select email from public.profiles where id = uid),
      jsonb_build_object('summary', 'Downgrade to ' || pl.name || ' (' || cyc || ') scheduled for ' || to_char(s.current_period_end at time zone 'Africa/Lagos', 'DD Mon YYYY'), 'plan', pl.id));
    return jsonb_build_object('scheduled', true, 'plan_id', pl.id, 'plan_name', pl.name, 'cycle', cyc, 'effective', s.current_period_end);
  end if;
  if (select count(*) from public.payments where account_id = uid and status = 'pending' and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Too many unfinished payments. Please wait a few minutes.'; end if;
  update public.payments set status = 'abandoned', updated_at = now() where account_id = uid and status = 'pending' and created_at < now() - interval '1 hour';
  select email into mail from public.profiles where id = uid;
  if mail is null then select email into mail from auth.users where id = uid; end if;
  ref := 'MED-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 18));
  insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, credit_kobo, currency, reference, save_card)
    values (uid, mail, pl.id, cyc, q->>'kind', (q->>'charge_kobo')::bigint, (q->>'credit_kobo')::bigint, pl.currency, ref, coalesce(auto_renew, false));
  return jsonb_build_object('scheduled', false, 'reference', ref, 'amount_kobo', (q->>'charge_kobo')::bigint, 'credit_kobo', (q->>'credit_kobo')::bigint, 'currency', pl.currency, 'email', mail,
    'plan_id', pl.id, 'plan_name', pl.name, 'cycle', cyc, 'kind', q->>'kind', 'auto_renew', coalesce(auto_renew, false));
end $$;

-- ---------- 3. what the person sees: now with the saved card and the auto-renew switch ----------
create or replace function public.my_billing() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.subscriptions; st text; sub jsonb := null;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select * into s from public.subscriptions where account_id = uid;
  if found then
    st := public.billing_sub_status(s);
    if st <> s.status then update public.subscriptions set status = st, updated_at = now() where account_id = uid; s.status := st; end if;
    sub := jsonb_build_object('plan_id', s.plan_id, 'plan_name', (select name from public.plans where id = s.plan_id), 'cycle', s.cycle, 'status', s.status, 'source', s.source,
      'period_end', s.current_period_end, 'grace_days', s.grace_days, 'cancelled_at', s.cancelled_at,
      'pending_plan_id', s.pending_plan_id, 'pending_plan_name', (select name from public.plans where id = s.pending_plan_id), 'pending_cycle', s.pending_cycle, 'auto_renew', s.auto_renew and exists (select 1 from public.payment_methods pm where pm.account_id = uid), 'auto_failures', s.auto_renew_failures,
      'method', (select jsonb_build_object('brand', pm.brand, 'last4', pm.last4, 'exp_month', pm.exp_month, 'exp_year', pm.exp_year, 'bank', pm.bank) from public.payment_methods pm where pm.account_id = uid),
      'complimentary', (s.source = 'admin' and s.current_period_end is null and s.status = 'active'));
  end if;
  return jsonb_build_object('subscription', sub, 'online_payment', exists (select 1 from public.billing_secrets where key = 'webhook'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'reference', x.reference, 'plan_id', x.plan_id, 'plan_name', x.plan_name, 'cycle', x.cycle, 'kind', x.kind,
        'amount_kobo', x.amount_kobo, 'currency', x.currency, 'status', x.st, 'channel', x.channel, 'receipt_no', x.receipt_no, 'paid_at', x.paid_at,
        'period_start', x.period_start, 'period_end', x.period_end, 'created_at', x.created_at, 'email', x.email, 'failure_reason', x.failure_reason, 'auto', x.auto, 'credit_kobo', x.credit_kobo) order by x.created_at desc)
      from (select py.*, pl.name plan_name, case when py.status = 'pending' and py.created_at < now() - interval '1 hour' then 'abandoned' else py.status end st
              from public.payments py join public.plans pl on pl.id = py.plan_id where py.account_id = uid order by py.created_at desc limit 50) x), '[]'::jsonb));
end $$;

-- ---------- 4. the person's controls ----------
create or replace function public.billing_set_auto_renew(on_ boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.subscriptions;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select * into s from public.subscriptions where account_id = uid for update;
  if not found or s.source <> 'paystack' then raise exception 'Automatic renewal is for plans you paid for online'; end if;
  if coalesce(on_, false) and not exists (select 1 from public.payment_methods where account_id = uid) then
    raise exception 'There is no saved card yet. Tick "Renew automatically" the next time you pay by card.'; end if;
  update public.subscriptions set auto_renew = coalesce(on_, false), auto_renew_failures = 0, next_charge_try = null, updated_at = now() where account_id = uid;
  perform public.notify(uid, case when on_ then 'autorenew_on' else 'autorenew_off' end, 'activity', case when on_ then 'Automatic renewal is on' else 'Automatic renewal is off' end,
    case when on_ then 'Your plan will renew with your saved card when it ends. We email you 3 days before. You can switch this off any time on the Plan page.' else 'You will renew by hand from now on. Your plan stays active until its end date.' end, '#plan', 'ar:' || uid || ':' || extract(epoch from now())::bigint);
  return jsonb_build_object('ok', true, 'auto_renew', coalesce(on_, false));
end $$;

create or replace function public.billing_remove_method() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  delete from public.payment_methods where account_id = uid;
  update public.subscriptions set auto_renew = false, auto_renew_failures = 0, next_charge_try = null, updated_at = now() where account_id = uid;
  perform public.notify(uid, 'card_removed', 'activity', 'Your saved card was removed', 'Automatic renewal is off. Your plan stays active until its end date; renew by hand from the Plan page.', '#plan', 'cr:' || uid || ':' || extract(epoch from now())::bigint);
  insert into public.platform_audit (actor, actor_email, action, target_type, target_id, target_name, detail)
    values (uid, (select email from public.profiles where id = uid), 'billing.card_removed', 'account', uid::text, (select email from public.profiles where id = uid), jsonb_build_object('summary', 'Saved card removed by the account owner'));
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 5. the payment server (secret-guarded; same shared secret as billing_confirm_payment) ----------
-- after a verified payment: keep the card only if the person asked for it and Paystack says it can be charged again
create or replace function public.billing_save_method(secret text, ref text, auth_code text, cust_email text, reusable boolean, brand text default null, last4 text default null, exp_m text default null, exp_y text default null, bank_ text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare py public.payments;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  select * into py from public.payments where reference = ref;
  if not found or py.status <> 'success' or not py.save_card or py.account_id is null then return jsonb_build_object('ok', true, 'saved', false); end if;
  if not coalesce(reusable, false) or coalesce(auth_code, '') = '' or coalesce(cust_email, '') = '' then
    perform public.notify(py.account_id, 'autorenew_unavailable', 'activity', 'Automatic renewal could not be turned on', 'Your payment worked, but this card cannot be saved for automatic renewal. You can renew by hand from the Plan page, or try another card.', '#plan', 'arx:' || ref);
    return jsonb_build_object('ok', true, 'saved', false);
  end if;
  insert into public.payment_methods (account_id, auth_code, customer_email, brand, last4, exp_month, exp_year, bank)
    values (py.account_id, auth_code, lower(cust_email), left(brand, 30), left(last4, 4), left(exp_m, 2), left(exp_y, 4), left(bank_, 60))
    on conflict (account_id) do update set auth_code = excluded.auth_code, customer_email = excluded.customer_email, brand = excluded.brand, last4 = excluded.last4, exp_month = excluded.exp_month, exp_year = excluded.exp_year, bank = excluded.bank, created_at = now();
  update public.subscriptions set auto_renew = true, auto_renew_failures = 0, next_charge_try = null, updated_at = now() where account_id = py.account_id;
  perform public.notify(py.account_id, 'autorenew_on', 'activity', 'Automatic renewal is on', 'Your plan will renew with your ' || coalesce(brand, 'card') || coalesce(' ending ' || last4, '') || ' when it ends. We email you 3 days before. Switch it off any time on the Plan page.', '#plan', 'arOn:' || ref);
  return jsonb_build_object('ok', true, 'saved', true);
end $$;

-- which renewals are due now? Creates the payment record (amount from the plan row) and hands the server what it needs to charge. Never more than one open auto payment per account.
create or replace function public.billing_due_charges(secret text, max_n int default 20) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s record; pl public.plans; cyc text; amt bigint; ref text; res jsonb := '[]'::jsonb;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  for s in select sb.*, pm.auth_code, pm.customer_email, pm.last4 from public.subscriptions sb join public.payment_methods pm on pm.account_id = sb.account_id
            where sb.auto_renew and sb.source = 'paystack' and sb.cancelled_at is null and sb.status in ('active','past_due') and sb.current_period_end is not null
              and sb.current_period_end <= now() + interval '24 hours' and sb.current_period_end > now() - make_interval(days => sb.grace_days)
              and (sb.next_charge_try is null or sb.next_charge_try <= now()) and sb.auto_renew_failures < 3
              and not exists (select 1 from public.payments py where py.account_id = sb.account_id and py.auto and py.status = 'pending' and py.created_at > now() - interval '24 hours')
            order by sb.current_period_end limit greatest(least(coalesce(max_n, 20), 100), 1) for update of sb skip locked loop
    select * into pl from public.plans where id = coalesce(s.pending_plan_id, s.plan_id);
    cyc := coalesce(s.pending_cycle, s.cycle);
    amt := public.billing_price(pl, cyc);
    if not found or not pl.active or coalesce(amt, 0) <= 0 then continue; end if;
    ref := 'MED-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 18));
    insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, currency, reference, auto) values (s.account_id, s.customer_email, pl.id, cyc, 'renewal', amt, pl.currency, ref, true);
    update public.subscriptions set next_charge_try = now() + interval '6 hours' where account_id = s.account_id;
    res := res || jsonb_build_array(jsonb_build_object('reference', ref, 'amount_kobo', amt, 'currency', pl.currency, 'email', s.customer_email, 'auth_code', s.auth_code, 'account_id', s.account_id, 'plan_name', pl.name));
  end loop;
  return res;
end $$;

-- the charge did not go through: record it, tell the person, try again tomorrow (3 tries inside the grace days), then switch auto-renew off. Nothing is ever deleted.
create or replace function public.billing_charge_failed(secret text, ref text, reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare py public.payments; s public.subscriptions; f int; endtxt text;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  select * into py from public.payments where reference = ref and auto for update;
  if not found or py.status <> 'pending' then return jsonb_build_object('ok', true, 'changed', false); end if;
  update public.payments set status = 'failed', failure_reason = left(coalesce(reason, 'The card was not charged'), 200), updated_at = now() where id = py.id;
  select * into s from public.subscriptions where account_id = py.account_id for update;
  if not found then return jsonb_build_object('ok', true, 'changed', false); end if;
  f := s.auto_renew_failures + 1;
  update public.subscriptions set auto_renew_failures = f, next_charge_try = now() + interval '1 day', auto_renew = case when f >= 3 then false else auto_renew end, updated_at = now() where account_id = py.account_id;
  endtxt := to_char(s.current_period_end at time zone 'Africa/Lagos', 'DD Mon YYYY');
  perform public.notify(py.account_id, 'autorenew_failed', 'receipt', 'We could not renew your plan automatically',
    'Your card was not charged (' || coalesce(left(reason, 80), 'declined or needs approval') || '). ' || case when f >= 3 then 'We have switched automatic renewal off. ' else 'We will try again tomorrow. ' end ||
    'You can renew now from the Plan page, with this or another card. Your plan runs until ' || endtxt || ', then you have ' || s.grace_days || ' days of grace.', '#plan', 'arf:' || ref);
  insert into public.billing_events (reference, outcome, detail) values (ref, 'auto_charge_failed', left(coalesce(reason, ''), 120));
  return jsonb_build_object('ok', true, 'changed', true, 'failures', f);
end $$;

-- cards to deactivate at Paystack (removed by the person, or belonged to a deleted account)
create or replace function public.billing_retired_methods(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'auth_code', auth_code)) from (select * from public.payment_methods_retired where done_at is null order by retired_at limit 50) r), '[]'::jsonb);
end $$;
create or replace function public.billing_retired_done(secret text, rid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  update public.payment_methods_retired set done_at = now() where id = rid;
end $$;

-- automatic charges that Paystack has not answered yet (the server asks Paystack, so a missed webhook can never cause a second charge)
create or replace function public.billing_pending_auto(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(reference) from (select reference from public.payments where auto and status = 'pending' and created_at < now() - interval '30 minutes' and created_at > now() - interval '7 days' order by created_at limit 50) x), '[]'::jsonb);
end $$;

-- ---------- 6. confirm payment (1.13 version) + auto payments extend from the period end; success clears the failure count; receipts say what happened ----------
create or replace function public.billing_confirm_payment(secret text, ref text, paid_kobo bigint, cur text, prov_status text, chan text default null, paid_when timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare py public.payments; s public.subscriptions; base timestamptz; iv interval; pend timestamptz; rcpt text; p public.plans;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  select * into py from public.payments where reference = ref for update;
  if not found then
    insert into public.billing_events (reference, outcome, detail) values (left(coalesce(ref, ''), 80), 'unknown_reference', 'No checkout was recorded for this reference');
    return jsonb_build_object('ok', false, 'status', 'unknown');
  end if;
  if py.status = 'success' then
    insert into public.billing_events (reference, outcome, detail) values (ref, 'duplicate', 'Already applied; nothing changed');
    return jsonb_build_object('ok', true, 'status', 'success', 'duplicate', true, 'receipt_no', py.receipt_no, 'period_end', py.period_end);
  end if;
  if prov_status in ('pending','ongoing','processing','queued') then return jsonb_build_object('ok', true, 'status', 'pending'); end if;
  if prov_status <> 'success' then
    update public.payments set status = case when prov_status = 'abandoned' then 'abandoned' else 'failed' end, failure_reason = left('Paystack status: ' || coalesce(prov_status, 'unknown'), 200), updated_at = now() where id = py.id;
    insert into public.billing_events (reference, outcome, detail) values (ref, 'not_paid', left(coalesce(prov_status, ''), 80));
    perform public.notify(py.account_id, 'payment_failed', 'receipt', 'Your payment was not completed', 'Paystack did not complete this payment, so nothing changed on your plan. You can try again from the Plan page whenever you like.', '#plan', 'failed:' || ref);
    return jsonb_build_object('ok', false, 'status', case when prov_status = 'abandoned' then 'abandoned' else 'failed' end);
  end if;
  if paid_kobo is distinct from py.amount_kobo or upper(coalesce(cur, '')) <> py.currency then
    update public.payments set status = 'review', failure_reason = left('Paid ' || coalesce(paid_kobo::text, '?') || ' ' || coalesce(cur, '?') || ' but ' || py.amount_kobo || ' ' || py.currency || ' was expected', 200), updated_at = now() where id = py.id;
    insert into public.billing_events (reference, outcome, detail) values (ref, 'amount_mismatch', 'paid ' || coalesce(paid_kobo::text, '?') || ' ' || coalesce(cur, '?') || ', expected ' || py.amount_kobo || ' ' || py.currency);
    perform public.notify(py.account_id, 'payment_review', 'receipt', 'We are checking your payment', 'The amount Paystack reported does not match your order, so your plan was not changed. The Mediary team will look at it. Reference: ' || ref, '#plan', 'review:' || ref);
    perform public.notify_admins('payment_review', 'A payment needs a check', coalesce(py.email, 'An account') || ': ' || ref || ' does not match the order.', '#console/payments', 'review:' || ref);
    return jsonb_build_object('ok', false, 'status', 'review');
  end if;
  if py.account_id is null then update public.payments set status = 'review', failure_reason = 'The account no longer exists', updated_at = now() where id = py.id; return jsonb_build_object('ok', false, 'status', 'review'); end if;
  select * into p from public.plans where id = py.plan_id;
  select * into s from public.subscriptions where account_id = py.account_id for update;
  iv := case when py.cycle = 'annual' then interval '1 year' else interval '1 month' end;
  base := now();
  if py.kind = 'renewal' and s.account_id is not null and (s.plan_id = py.plan_id or py.auto) and s.current_period_end is not null and s.current_period_end > now() then base := s.current_period_end; end if;   -- renewing early adds time; it never loses any
  pend := base + iv;
  rcpt := 'MED-' || lpad(nextval('public.receipt_seq')::text, 6, '0');
  insert into public.subscriptions as x (account_id, plan_id, cycle, status, source, current_period_end, grace_days, reason, updated_at, pending_plan_id, pending_cycle, cancelled_at, last_payment_id)
    values (py.account_id, py.plan_id, py.cycle, 'active', 'paystack', pend, coalesce(s.grace_days, 7), 'Paid online (' || ref || ')', now(), null, null, null, py.id)
    on conflict (account_id) do update set plan_id = excluded.plan_id, cycle = excluded.cycle, status = 'active', source = 'paystack', current_period_end = excluded.current_period_end,
      reason = excluded.reason, updated_at = now(), pending_plan_id = null, pending_cycle = null, cancelled_at = null, last_payment_id = excluded.last_payment_id, auto_renew_failures = 0, next_charge_try = null;
  update public.payments set status = 'success', channel = left(chan, 40), paid_at = coalesce(paid_when, now()), period_start = base, period_end = pend, receipt_no = rcpt, failure_reason = null, updated_at = now() where id = py.id;
  insert into public.billing_events (event_key, reference, outcome, detail) values ('paid:' || ref, ref, 'activated', rcpt || ' ' || py.plan_id || ' ' || py.cycle) on conflict (event_key) do nothing;
  perform public.notify(py.account_id, 'payment_received', 'receipt', 'Payment received: receipt ' || rcpt, case when py.auto then 'Renewed automatically with your saved card. ' else '' end || p.name || ' (' || py.cycle || '), ' || (py.amount_kobo / 100.0)::text || ' ' || py.currency || case when py.credit_kobo > 0 then ' (after a credit of ' || (py.credit_kobo / 100.0)::text || ' for unused time on your previous plan)' else '' end || '. Your plan is active until ' || to_char(pend at time zone 'Africa/Lagos', 'DD Mon YYYY') || '. You can open or print the receipt on the Plan page.', '#plan', 'paid:' || ref);
  insert into public.platform_audit (actor, actor_email, action, target_type, target_id, target_name, detail)
    values (null, py.email, 'billing.payment', 'account', py.account_id::text, py.email,
      jsonb_build_object('summary', 'Payment received: ' || p.name || ' (' || py.cycle || ') ' || (py.amount_kobo / 100.0)::text || ' ' || py.currency || ', receipt ' || rcpt || ', plan active to ' || to_char(pend at time zone 'Africa/Lagos', 'DD Mon YYYY'), 'reference', ref, 'kind', py.kind, 'auto', py.auto, 'credit_kobo', py.credit_kobo));
  return jsonb_build_object('ok', true, 'status', 'success', 'duplicate', false, 'receipt_no', rcpt, 'plan_id', py.plan_id, 'period_end', pend);
end $$;

create or replace function public.notifications_sweep(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s record; d numeric; th int; endtxt text; t0 timestamptz := clock_timestamp(); fresh int; graceend timestamptz;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  update public.subscriptions x set status = public.billing_sub_status(x), updated_at = now() where x.status in ('active','past_due','cancelled') and public.billing_sub_status(x) <> x.status;
  for s in select sb.*, p.name plan_name from public.subscriptions sb join public.plans p on p.id = sb.plan_id
            where sb.current_period_end is not null and sb.plan_id <> 'founding' and sb.status in ('active','past_due','cancelled','expired')
              and sb.current_period_end > now() - make_interval(days => sb.grace_days + 3) loop
    endtxt := to_char(s.current_period_end at time zone 'Africa/Lagos', 'DD Mon YYYY');
    d := extract(epoch from (s.current_period_end - now())) / 86400.0;
    graceend := s.current_period_end + make_interval(days => s.grace_days);
    if s.status = 'active' and d > 0 and d <= 3 and s.auto_renew and exists (select 1 from public.payment_methods pm where pm.account_id = s.account_id) then
      perform public.notify(s.account_id, 'autorenew_upcoming', 'reminder', 'Your ' || coalesce((select name from public.plans where id = coalesce(s.pending_plan_id, s.plan_id)), s.plan_name) || ' plan renews automatically on ' || endtxt,
        'We will charge ' || coalesce((select (public.billing_price(pl, coalesce(s.pending_cycle, s.cycle)) / 100.0)::text || ' ' || pl.currency from public.plans pl where pl.id = coalesce(s.pending_plan_id, s.plan_id)), 'your plan price') || ' to your saved card. To stop this, switch off automatic renewal on the Plan page before that date.',
        '#plan', 'arn:' || s.current_period_end::date);
    elsif s.status = 'active' and d > 0 and d <= 7 and not (s.auto_renew and exists (select 1 from public.payment_methods pm where pm.account_id = s.account_id)) then
      th := case when d <= 1 then 1 when d <= 3 then 3 else 7 end;
      perform public.notify(s.account_id, 'renewal_due', 'reminder', 'Your ' || s.plan_name || ' plan ends on ' || endtxt,
        case when s.pending_plan_id is not null then 'You chose to switch to another plan when this period ends. Nothing is charged until then; you pay for the new plan at that point.'
             else 'Renew from the Plan page before this date to keep ' || s.plan_name || '. If it ends, Free limits apply and nothing is deleted.' end,
        '#plan', 'due:' || s.current_period_end::date || ':' || th);
    elsif s.status = 'cancelled' and d > 0 and d <= 3 then
      perform public.notify(s.account_id, 'plan_ending', 'reminder', 'Your cancelled ' || s.plan_name || ' plan ends on ' || endtxt, 'After this date Free limits apply. Your content stays. You can keep your plan from the Plan page until then.', '#plan', 'cancelend:' || s.current_period_end::date);
    elsif d <= 0 and s.status in ('active','past_due') and now() <= graceend then
      perform public.notify(s.account_id, 'grace_started', 'reminder', 'Your ' || s.plan_name || ' plan has ended: renew within ' || s.grace_days || ' days',
        'Everything still works for now. Renew from the Plan page by ' || to_char(graceend at time zone 'Africa/Lagos', 'DD Mon YYYY') || ' to keep ' || s.plan_name || '.', '#plan', 'grace:' || s.current_period_end::date);
      if now() > graceend - interval '1 day' then
        perform public.notify(s.account_id, 'grace_ending', 'reminder', 'Last day to renew your ' || s.plan_name || ' plan', 'After today Free limits apply. Your content stays safe; only new additions are limited.', '#plan', 'graceend:' || s.current_period_end::date);
      end if;
    elsif s.status = 'expired' or (d <= 0 and now() > graceend) or (s.status = 'cancelled' and d <= 0) then
      perform public.notify(s.account_id, 'plan_ended', 'reminder', 'Your ' || s.plan_name || ' plan has ended', 'Free limits now apply. Nothing was deleted: your outlets, stories and files are all still here. Choose a plan on the Plan page whenever you are ready.', '#plan', 'ended:' || s.current_period_end::date);
    end if;
  end loop;
  select count(*) into fresh from public.notifications where created_at >= t0;
  return jsonb_build_object('created', fresh);
end $$;

-- ---------- 7. privileges ----------
revoke all on function public.billing_min_charge(), public.billing_credit(uuid), public.billing_quote_calc(uuid, text, text), public.trg_method_retire() from public, anon, authenticated;
revoke all on function public.billing_quote(text, text), public.billing_start_checkout(text, text, boolean), public.my_billing(), public.billing_set_auto_renew(boolean), public.billing_remove_method() from public, anon;
grant execute on function public.billing_quote(text, text), public.billing_start_checkout(text, text, boolean), public.my_billing(), public.billing_set_auto_renew(boolean), public.billing_remove_method() to authenticated;
revoke all on function public.billing_save_method(text, text, text, text, boolean, text, text, text, text, text), public.billing_due_charges(text, int), public.billing_charge_failed(text, text, text), public.billing_retired_methods(text), public.billing_retired_done(text, uuid), public.billing_pending_auto(text) from public;
grant execute on function public.billing_save_method(text, text, text, text, boolean, text, text, text, text, text), public.billing_due_charges(text, int), public.billing_charge_failed(text, text, text), public.billing_retired_methods(text), public.billing_retired_done(text, uuid), public.billing_pending_auto(text) to anon, authenticated;   -- guarded by the shared secret
revoke all on public.payment_methods, public.payment_methods_retired from anon, authenticated;
revoke all on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz), public.notifications_sweep(text) from public;
grant execute on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz), public.notifications_sweep(text) to anon, authenticated;

