-- Mediary — database schema (v1.15.0): many media outlets, each with its own newsroom, roles and editorial workflow.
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

-- =====================================================================================
-- 1.15.0 — Founding Media Partners + the shared "Powered by" footer
-- =====================================================================================

-- ---------- 1. what each payment records about discounts (amount_kobo stays "what was actually charged") ----------
alter table public.payments add column if not exists list_kobo bigint;                          -- the plan's regular price for that cycle, before any promotion
alter table public.payments add column if not exists founding_kobo bigint not null default 0;   -- Founding Partner discount applied
alter table public.payments add column if not exists reward_kobo bigint not null default 0;     -- referral reward applied
alter table public.payments add column if not exists reward_use jsonb;                          -- which rewards were reserved: [{id, kobo}]. Only marked used when the payment succeeds.

-- ---------- 2. the programme (one row of settings, owner-edited) ----------
create table if not exists public.founding_programme (
  id int primary key default 1 check (id = 1),
  name text not null default 'Mediary Founding Media Partners',
  description text not null default 'We are recruiting the first media organisations to build Mediary with us. Founding Partners get a launch discount, priority onboarding and a direct line to the team.',
  status text not null default 'draft' check (status in ('draft','active','paused','closed')),
  target int not null default 10 check (target between 1 and 1000),
  auto_close boolean not null default true,                 -- close recruitment automatically when the target is reached
  application_open boolean not null default true,
  deadline timestamptz,
  show_promo boolean not null default true,                 -- the public page and in-app invitation
  discount_pct int not null default 20 check (discount_pct between 1 and 100),
  discount_months int not null default 6 check (discount_months between 1 and 36),
  start_rule text not null default 'approval' check (start_rule in ('approval','next_payment')),   -- when the discount window starts
  eligible_plans text[] not null default '{}',              -- empty = every paid plan
  combine_promos boolean not null default false,            -- may the discount stack with a plan's own promotional price?
  allow_cancelled boolean not null default false,           -- does a cancelled-but-not-yet-ended subscription still qualify?
  on_lapse text not null default 'keep' check (on_lapse in ('keep','suspend')),   -- subscription ended / unpaid: keep the partner, or suspend benefits
  ref_enabled boolean not null default true,
  ref_type text not null default 'percent' check (ref_type in ('percent','credit')),
  ref_amount bigint not null default 10 check (ref_amount >= 0),   -- percent, or kobo for credit
  ref_expiry_days int not null default 180 check (ref_expiry_days between 1 and 1095),
  ref_max int not null default 0 check (ref_max >= 0),            -- rewards per partner; 0 = no limit
  ref_plans text[] not null default '{}',                         -- plans the referred outlet must buy for the referral to count; empty = any paid plan
  ref_min_kobo bigint not null default 0 check (ref_min_kobo >= 0),
  ref_combine_founding boolean not null default true,
  ref_combine_promos boolean not null default false,
  ref_attach_hours int not null default 72 check (ref_attach_hours between 1 and 720),   -- a referral link only counts for accounts created this recently
  ref_pending_days int not null default 30 check (ref_pending_days between 1 and 365),
  promo_headline text not null default 'Become One of Mediary''s First 10 Media Partners',
  promo_body text not null default 'Join the first ten paying media organisations and help shape the platform. Founding Partners receive a launch discount, priority onboarding, a direct feedback channel, public recognition and rewards for referring other outlets.',
  cta_label text not null default 'Apply to become a Founding Partner',
  full_message text not null default 'Our founding partner recruitment is currently full.',
  requirements text not null default E'An active paid Mediary subscription.\nA registered media outlet on Mediary.\nApproval by the Mediary team: applying does not by itself grant any benefit.',
  terms text not null default E'Founding Partner status is granted only after approval by Mediary.\nThe discount applies to subscription payments made inside the discount period and never changes the listed price of any plan.\nThe discount cannot be applied twice to the same organisation, and changing plans does not restart it.\nMediary may suspend or revoke status for misuse, including self-referral or fake referrals.\nThese terms are a draft and should be reviewed before launch.',
  announcement text not null default '',
  recognition_title text not null default 'Mediary Founding Media Partner',
  recognition_message text not null default 'Thank you for being one of the first media organisations to build Mediary with us.',
  show_badge boolean not null default true,
  updated_at timestamptz not null default now(),
  constraint founding_ref_pct check (ref_type = 'credit' or ref_amount <= 100)
);
insert into public.founding_programme (id) values (1) on conflict (id) do nothing;

-- ---------- 3. applications, enrolments, the discount ledger, referrals, rewards, feedback ----------
create table if not exists public.partner_applications (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references auth.users(id) on delete cascade,
  org_id uuid references public.organizations(id) on delete set null,
  org_name text not null,
  contact_name text, contact_email text, contact_phone text, message text,
  status text not null default 'pending' check (status in ('pending','approved','rejected','withdrawn')),
  decision_note text, decided_by uuid references auth.users(id) on delete set null, decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists partner_apps_one_open on public.partner_applications (account_id) where status in ('pending','approved');
create index if not exists partner_apps_status on public.partner_applications (status, created_at desc);

create table if not exists public.partner_enrolments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null unique references auth.users(id) on delete cascade,     -- one enrolment per paying account: this is what makes a second discount impossible
  org_id uuid references public.organizations(id) on delete set null,
  org_name text not null,
  application_id uuid references public.partner_applications(id) on delete set null,
  status text not null default 'active' check (status in ('active','suspended','revoked')),
  recognised boolean not null default true,                                       -- recognition and discount are separate: the discount ending never clears this
  suspend_reason text,
  discount_pct int not null check (discount_pct between 1 and 100),               -- snapshot at enrolment, so later programme edits never change a partner's deal
  discount_months int not null check (discount_months between 1 and 36),
  discount_start timestamptz, discount_end timestamptz,                           -- null until the window starts (start rule "first payment")
  ref_code text not null unique,
  enrolled_at timestamptz not null default now(), enrolled_by uuid references auth.users(id) on delete set null,
  suspended_at timestamptz, revoked_at timestamptz, revoke_reason text,
  updated_at timestamptz not null default now()
);
create table if not exists public.partner_discounts (          -- every discount ever applied: one row per payment per kind
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null references public.partner_enrolments(id) on delete cascade,
  account_id uuid not null references auth.users(id) on delete cascade,
  payment_id uuid not null references public.payments(id) on delete cascade,
  kind text not null check (kind in ('founding','referral_reward')),
  pct int, list_kobo bigint, discount_kobo bigint not null,
  period_start timestamptz, period_end timestamptz,
  created_at timestamptz not null default now(),
  unique (payment_id, kind)
);
create table if not exists public.partner_referrals (
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null references public.partner_enrolments(id) on delete cascade,
  referrer_account uuid not null references auth.users(id) on delete cascade,
  referred_account uuid not null unique references auth.users(id) on delete cascade,   -- an account can be referred once
  code text not null,
  status text not null default 'pending' check (status in ('pending','qualified','rejected','expired')),
  reason text,
  payment_id uuid references public.payments(id) on delete set null,
  created_at timestamptz not null default now(), qualified_at timestamptz,
  check (referrer_account <> referred_account)
);
create index if not exists partner_referrals_enrol on public.partner_referrals (enrolment_id, created_at desc);
create table if not exists public.partner_rewards (
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null references public.partner_enrolments(id) on delete cascade,
  account_id uuid not null references auth.users(id) on delete cascade,
  referral_id uuid not null unique references public.partner_referrals(id) on delete cascade,   -- one reward per referral, ever
  kind text not null check (kind in ('percent','credit')),
  amount bigint not null, remaining_kobo bigint not null default 0,
  status text not null default 'available' check (status in ('available','used','expired','void')),
  expires_at timestamptz not null,
  used_payment_id uuid references public.payments(id) on delete set null, used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists partner_rewards_acct on public.partner_rewards (account_id, status, expires_at);
create table if not exists public.partner_feedback (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references auth.users(id) on delete cascade,
  enrolment_id uuid references public.partner_enrolments(id) on delete set null,
  org_name text not null,
  category text not null check (category in ('feature','bug','usability','suggestion','idea')),
  subject text not null check (char_length(subject) between 3 and 140),
  description text not null check (char_length(description) between 3 and 4000),
  status text not null default 'new' check (status in ('new','review','planned','progress','resolved','declined')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists partner_feedback_acct on public.partner_feedback (account_id, created_at desc);
create table if not exists public.partner_feedback_replies (
  id uuid primary key default gen_random_uuid(),
  feedback_id uuid not null references public.partner_feedback(id) on delete cascade,
  author uuid references auth.users(id) on delete set null,
  body text not null check (char_length(body) between 1 and 4000),
  internal boolean not null default false,                 -- internal notes are never shown to the partner
  created_at timestamptz not null default now()
);
create table if not exists public.partner_notes (
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null references public.partner_enrolments(id) on delete cascade,
  author uuid references auth.users(id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
-- row-level security on, no policies: people and the browser reach these only through the guarded functions below
alter table public.founding_programme enable row level security;
alter table public.partner_applications enable row level security;
alter table public.partner_enrolments enable row level security;
alter table public.partner_discounts enable row level security;
alter table public.partner_referrals enable row level security;
alter table public.partner_rewards enable row level security;
alter table public.partner_feedback enable row level security;
alter table public.partner_feedback_replies enable row level security;
alter table public.partner_notes enable row level security;
revoke all on public.founding_programme, public.partner_applications, public.partner_enrolments, public.partner_discounts, public.partner_referrals, public.partner_rewards,
  public.partner_feedback, public.partner_feedback_replies, public.partner_notes from anon, authenticated;

-- ---------- 4. helpers (internal) ----------
create or replace function public.founding_slots_used() returns int
language sql stable security definer set search_path = public as $$ select count(*)::int from public.partner_enrolments where status <> 'revoked' $$;

create or replace function public.mask_email(e text) returns text
language sql immutable as $$ select case when e is null or position('@' in e) < 2 then '' else left(e, 1) || '***' || substr(e, position('@' in e)) end $$;

-- can this account hold Founding Partner status right now? Only an active, paid, online subscription qualifies (never complimentary or free).
create or replace function public.founding_eligible(acct uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pr public.founding_programme; s public.subscriptions; st text;
begin
  select * into pr from public.founding_programme where id = 1;
  select * into s from public.subscriptions where account_id = acct;
  if not found or s.source <> 'paystack' or s.plan_id = 'free' then return jsonb_build_object('ok', false, 'reason', 'An active paid subscription is required'); end if;
  st := public.billing_sub_status(s);
  if cardinality(pr.eligible_plans) > 0 and not (s.plan_id = any (pr.eligible_plans)) then return jsonb_build_object('ok', false, 'reason', 'This plan is not part of the programme'); end if;
  if st = 'active' then return jsonb_build_object('ok', true); end if;
  if st = 'cancelled' and s.current_period_end > now() and pr.allow_cancelled then return jsonb_build_object('ok', true); end if;
  return jsonb_build_object('ok', false, 'reason', case st when 'past_due' then 'The subscription payment is overdue' when 'expired' then 'The subscription has ended' when 'cancelled' then 'The subscription is cancelled' else 'The subscription is not active' end);
end $$;

-- the discounts for one prospective payment. Order: plan price → founding discount (only for the part of the new period inside the discount window) → referral reward.
-- Used by the review screen, by checkout and by the automatic renewal job, so they can never disagree.
create or replace function public.founding_price_calc(acct uuid, pl public.plans, cyc text, price bigint, ps timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pr public.founding_programme; en public.partner_enrolments; has_en boolean := false; promo boolean; iv interval; pe timestamptz; ws timestamptz; we timestamptz; ov numeric;
  fd bigint := 0; rw bigint := 0; use jsonb := '[]'::jsonb; rem bigint; r record; pctdone boolean := false; x bigint; note text; mn bigint := public.billing_min_charge();
begin
  select * into pr from public.founding_programme where id = 1;
  promo := case when cyc = 'annual' then pl.promo_annual_kobo is not null else pl.promo_monthly_kobo is not null end;
  iv := case when cyc = 'annual' then interval '1 year' else interval '1 month' end; pe := ps + iv;
  select * into en from public.partner_enrolments where account_id = acct and status = 'active'; has_en := found;
  if has_en then
    if promo and not pr.combine_promos then note := 'This plan already has a promotional price, so the founding discount is not added.';
    elsif cardinality(pr.eligible_plans) > 0 and not (pl.id = any (pr.eligible_plans)) then note := 'The founding discount does not apply to this plan.';
    else
      ws := coalesce(en.discount_start, ps); we := coalesce(en.discount_end, ws + make_interval(months => en.discount_months));
      if we > ps and ws < pe then
        ov := extract(epoch from (least(pe, we) - greatest(ps, ws))) / extract(epoch from (pe - ps));
        fd := least(floor(price * en.discount_pct / 100.0 * ov)::bigint, greatest(price - mn, 0));
      end if;
    end if;
  end if;
  if not (promo and not pr.ref_combine_promos) and not (fd > 0 and not pr.ref_combine_founding) then
    rem := greatest(price - fd - mn, 0);
    for r in select * from public.partner_rewards where account_id = acct and status = 'available' and expires_at > now() order by expires_at, created_at loop
      exit when rem <= 0;
      if r.kind = 'percent' then
        if pctdone then continue; end if;
        x := least(floor(price * r.amount / 100.0)::bigint, rem); pctdone := true;
      else x := least(r.remaining_kobo, rem); end if;
      if x <= 0 then continue; end if;
      rw := rw + x; rem := rem - x; use := use || jsonb_build_array(jsonb_build_object('id', r.id, 'kobo', x));
    end loop;
  end if;
  return jsonb_build_object('founding_kobo', fd, 'founding_pct', case when fd > 0 then en.discount_pct else 0 end, 'reward_kobo', rw, 'reward_use', use, 'note', note);
end $$;

-- ---------- 5. billing uses it (the plan price itself is never modified) ----------
create or replace function public.billing_quote_calc(uid uuid, plan text, cyc text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.plans; cur public.plans; s public.subscriptions; price bigint; list bigint; k text; eff text; cr bigint := 0; ch bigint; ps timestamptz := now(); fp jsonb; fd bigint; rw bigint; rem bigint;
begin
  if cyc not in ('monthly','annual') then raise exception 'Choose monthly or annual'; end if;
  select * into p from public.plans where id = plan;
  if not found or not p.active or not p.listed then raise exception 'That plan cannot be bought online'; end if;
  price := public.billing_price(p, cyc);
  list := case when cyc = 'annual' then p.price_annual_kobo else p.price_monthly_kobo end;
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
  if k = 'renewal' and s.current_period_end is not null and s.current_period_end > now() then ps := s.current_period_end; end if;   -- same rule the payment uses: renewing early adds time
  fd := 0; rw := 0; fp := jsonb_build_object('reward_use', '[]'::jsonb);
  if k <> 'downgrade' then
    fp := public.founding_price_calc(uid, p, cyc, price, ps);
    fd := (fp->>'founding_kobo')::bigint; rw := (fp->>'reward_kobo')::bigint;
  end if;
  rem := price - fd - rw; ch := rem;
  if k = 'upgrade' then
    cr := least(public.billing_credit(uid), greatest(rem - public.billing_min_charge(), 0));
    ch := rem - cr;
  end if;
  return jsonb_build_object('kind', k, 'plan_id', p.id, 'plan_name', p.name, 'cycle', cyc, 'currency', p.currency, 'price_kobo', price, 'list_kobo', list,
    'founding_kobo', fd, 'founding_pct', coalesce((fp->>'founding_pct')::int, 0), 'reward_kobo', rw, 'reward_use', fp->'reward_use', 'discount_note', fp->>'note',
    'credit_kobo', cr, 'charge_kobo', case when k = 'downgrade' then 0 else ch end,
    'effective', case when k = 'downgrade' then s.current_period_end else null end);
end $$;

drop function if exists public.billing_start_checkout(text, text, boolean);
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
  insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, credit_kobo, currency, reference, save_card, list_kobo, founding_kobo, reward_kobo, reward_use)
    values (uid, mail, pl.id, cyc, q->>'kind', (q->>'charge_kobo')::bigint, (q->>'credit_kobo')::bigint, pl.currency, ref, coalesce(auto_renew, false),
            (q->>'list_kobo')::bigint, (q->>'founding_kobo')::bigint, (q->>'reward_kobo')::bigint, case when (q->>'reward_kobo')::bigint > 0 then q->'reward_use' else null end);
  return jsonb_build_object('scheduled', false, 'reference', ref, 'amount_kobo', (q->>'charge_kobo')::bigint, 'credit_kobo', (q->>'credit_kobo')::bigint, 'currency', pl.currency, 'email', mail,
    'plan_id', pl.id, 'plan_name', pl.name, 'cycle', cyc, 'kind', q->>'kind', 'auto_renew', coalesce(auto_renew, false),
    'list_kobo', (q->>'list_kobo')::bigint, 'founding_kobo', (q->>'founding_kobo')::bigint, 'reward_kobo', (q->>'reward_kobo')::bigint);
end $$;

create or replace function public.billing_due_charges(secret text, max_n int default 20) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s record; pl public.plans; cyc text; price bigint; amt bigint; ref text; res jsonb := '[]'::jsonb; ps timestamptz; fp jsonb; fd bigint; rw bigint; list bigint;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  for s in select sb.*, pm.auth_code, pm.customer_email, pm.last4 from public.subscriptions sb join public.payment_methods pm on pm.account_id = sb.account_id
            where sb.auto_renew and sb.source = 'paystack' and sb.cancelled_at is null and sb.status in ('active','past_due') and sb.current_period_end is not null
              and sb.current_period_end <= now() + interval '24 hours' and sb.current_period_end > now() - make_interval(days => sb.grace_days)
              and (sb.next_charge_try is null or sb.next_charge_try <= now()) and sb.auto_renew_failures < 3
              and not exists (select 1 from public.payments py where py.account_id = sb.account_id and py.auto and py.status = 'pending' and py.created_at > now() - interval '24 hours')
            order by sb.current_period_end limit greatest(least(coalesce(max_n, 20), 100), 1) for update of sb skip locked loop
    select * into pl from public.plans where id = coalesce(s.pending_plan_id, s.plan_id);
    if not found or not pl.active then continue; end if;
    cyc := coalesce(s.pending_cycle, s.cycle);
    price := public.billing_price(pl, cyc);
    if coalesce(price, 0) <= 0 then continue; end if;
    list := case when cyc = 'annual' then pl.price_annual_kobo else pl.price_monthly_kobo end;
    ps := case when s.current_period_end > now() then s.current_period_end else now() end;
    fp := public.founding_price_calc(s.account_id, pl, cyc, price, ps);
    fd := (fp->>'founding_kobo')::bigint; rw := (fp->>'reward_kobo')::bigint; amt := price - fd - rw;
    ref := 'MED-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 18));
    insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, currency, reference, auto, list_kobo, founding_kobo, reward_kobo, reward_use)
      values (s.account_id, s.customer_email, pl.id, cyc, 'renewal', amt, pl.currency, ref, true, list, fd, rw, case when rw > 0 then fp->'reward_use' else null end);
    update public.subscriptions set next_charge_try = now() + interval '6 hours' where account_id = s.account_id;
    res := res || jsonb_build_array(jsonb_build_object('reference', ref, 'amount_kobo', amt, 'currency', pl.currency, 'email', s.customer_email, 'auth_code', s.auth_code, 'account_id', s.account_id, 'plan_name', pl.name));
  end loop;
  return res;
end $$;

-- what the person's plan page needs, plus the discount lines of each payment
create or replace function public.my_billing() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.subscriptions; st text; sub jsonb := null; nxt jsonb := null; pl public.plans; cyc text; price bigint; ps timestamptz; fp jsonb; list bigint;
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
    if s.source = 'paystack' and s.plan_id <> 'free' then
      select * into pl from public.plans where id = coalesce(s.pending_plan_id, s.plan_id); cyc := coalesce(s.pending_cycle, s.cycle);
      if found then
        price := public.billing_price(pl, cyc); list := case when cyc = 'annual' then pl.price_annual_kobo else pl.price_monthly_kobo end;
        ps := case when s.current_period_end > now() then s.current_period_end else now() end;
        fp := public.founding_price_calc(uid, pl, cyc, price, ps);
        nxt := jsonb_build_object('plan_name', pl.name, 'cycle', cyc, 'currency', pl.currency, 'list_kobo', list, 'price_kobo', price, 'founding_kobo', (fp->>'founding_kobo')::bigint, 'founding_pct', (fp->>'founding_pct')::int,
          'reward_kobo', (fp->>'reward_kobo')::bigint, 'net_kobo', price - (fp->>'founding_kobo')::bigint - (fp->>'reward_kobo')::bigint, 'note', fp->>'note');
      end if;
    end if;
  end if;
  return jsonb_build_object('subscription', sub, 'next_charge', nxt, 'online_payment', exists (select 1 from public.billing_secrets where key = 'webhook'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'reference', x.reference, 'plan_id', x.plan_id, 'plan_name', x.plan_name, 'cycle', x.cycle, 'kind', x.kind,
        'amount_kobo', x.amount_kobo, 'currency', x.currency, 'status', x.st, 'channel', x.channel, 'receipt_no', x.receipt_no, 'paid_at', x.paid_at,
        'period_start', x.period_start, 'period_end', x.period_end, 'created_at', x.created_at, 'email', x.email, 'failure_reason', x.failure_reason, 'auto', x.auto, 'credit_kobo', x.credit_kobo,
        'list_kobo', x.list_kobo, 'founding_kobo', x.founding_kobo, 'reward_kobo', x.reward_kobo) order by x.created_at desc)
      from (select py.*, pl2.name plan_name, case when py.status = 'pending' and py.created_at < now() - interval '1 hour' then 'abandoned' else py.status end st
              from public.payments py join public.plans pl2 on pl2.id = py.plan_id where py.account_id = uid order by py.created_at desc limit 50) x), '[]'::jsonb));
end $$;

-- ---------- 6. after a payment is verified and recorded: ledger, discount window, rewards used, referral qualified ----------
-- Runs inside the same transaction as billing_confirm_payment. If anything in here fails, the payment still succeeds and the problem is logged.
create or replace function public.trg_payment_founding() returns trigger
language plpgsql security definer set search_path = public as $$
declare pr public.founding_programme; en public.partner_enrolments; rf public.partner_referrals; ren public.partner_enrolments; u jsonb; n int; rid uuid; plan_ok boolean;
begin
  begin
    if new.account_id is null then return new; end if;
    select * into pr from public.founding_programme where id = 1;
    select * into en from public.partner_enrolments where account_id = new.account_id;
    if found then
      if en.status = 'active' and en.discount_start is null and new.period_start is not null then
        update public.partner_enrolments set discount_start = new.period_start, discount_end = new.period_start + make_interval(months => discount_months), updated_at = now() where id = en.id;
        perform public.notify(en.account_id, 'founding_discount_started', 'activity', 'Your Founding Partner discount has started', en.discount_pct || '% off for ' || en.discount_months || ' months, starting with this payment.', '#founding', 'fds:' || en.id);
      end if;
      if coalesce(new.founding_kobo, 0) > 0 then
        insert into public.partner_discounts (enrolment_id, account_id, payment_id, kind, pct, list_kobo, discount_kobo, period_start, period_end)
          values (en.id, new.account_id, new.id, 'founding', en.discount_pct, coalesce(new.list_kobo, new.amount_kobo + new.founding_kobo + new.reward_kobo), new.founding_kobo, new.period_start, new.period_end) on conflict (payment_id, kind) do nothing;
      end if;
    end if;
    if coalesce(new.reward_kobo, 0) > 0 then
      for u in select * from jsonb_array_elements(coalesce(new.reward_use, '[]'::jsonb)) loop
        update public.partner_rewards set remaining_kobo = greatest(remaining_kobo - (u->>'kobo')::bigint, 0),
            status = case when kind = 'percent' or remaining_kobo - (u->>'kobo')::bigint <= 0 then 'used' else status end,
            used_payment_id = new.id, used_at = now()
          where id = (u->>'id')::uuid and status = 'available';
      end loop;
      select * into en from public.partner_enrolments where account_id = new.account_id;
      if found then
        insert into public.partner_discounts (enrolment_id, account_id, payment_id, kind, list_kobo, discount_kobo, period_start, period_end)
          values (en.id, new.account_id, new.id, 'referral_reward', coalesce(new.list_kobo, new.amount_kobo + new.founding_kobo + new.reward_kobo), new.reward_kobo, new.period_start, new.period_end) on conflict (payment_id, kind) do nothing;
      end if;
    end if;
    -- a referral counts only now: a verified payment by the referred account
    select * into rf from public.partner_referrals where referred_account = new.account_id and status = 'pending' for update;
    if found then
      select * into ren from public.partner_enrolments where id = rf.enrolment_id;
      plan_ok := cardinality(pr.ref_plans) = 0 or new.plan_id = any (pr.ref_plans);
      if not pr.ref_enabled or ren.status <> 'active' then
        update public.partner_referrals set status = 'rejected', reason = 'The referring partner is not active', payment_id = new.id where id = rf.id;
      elsif rf.created_at < now() - make_interval(days => pr.ref_pending_days) then
        update public.partner_referrals set status = 'expired', reason = 'The referral window had passed' where id = rf.id;
      elsif not plan_ok or new.amount_kobo < pr.ref_min_kobo then
        null;   -- this payment is too small or for another plan: stay pending, a later payment can still qualify it
      else
        select count(*) into n from public.partner_rewards where enrolment_id = ren.id and status <> 'void';
        update public.partner_referrals set status = 'qualified', qualified_at = now(), payment_id = new.id,
            reason = case when pr.ref_max > 0 and n >= pr.ref_max then 'Reward limit reached' else null end where id = rf.id;
        if not (pr.ref_max > 0 and n >= pr.ref_max) and pr.ref_amount > 0 then
          insert into public.partner_rewards (enrolment_id, account_id, referral_id, kind, amount, remaining_kobo, expires_at)
            values (ren.id, ren.account_id, rf.id, pr.ref_type, pr.ref_amount, case when pr.ref_type = 'credit' then pr.ref_amount else 0 end, now() + make_interval(days => pr.ref_expiry_days))
            on conflict (referral_id) do nothing returning id into rid;
          if rid is not null then
            perform public.notify(ren.account_id, 'referral_reward', 'activity', 'A referral paid: you earned a reward',
              case when pr.ref_type = 'percent' then pr.ref_amount || '% off your next payment' else (pr.ref_amount / 100.0)::text || ' NGN credit' end || ' is waiting on your Founding Partner page.', '#founding', 'rw:' || rf.id);
          end if;
        else
          perform public.notify(ren.account_id, 'referral_qualified', 'activity', 'A referral paid', 'A new outlet you referred has paid. No reward was added: the reward limit has been reached.', '#founding', 'rq:' || rf.id);
        end if;
      end if;
    end if;
  exception when others then
    insert into public.billing_events (reference, outcome, detail) values (new.reference, 'founding_error', left(sqlerrm, 200));
  end;
  return new;
end $$;
drop trigger if exists payments_founding on public.payments;
create trigger payments_founding after update of status on public.payments for each row
  when (old.status is distinct from 'success' and new.status = 'success') execute function public.trg_payment_founding();

-- ---------- 7. the public invitation and the person's own view ----------
create or replace function public.founding_public() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pr public.founding_programme; used int; isopen boolean;
begin
  select * into pr from public.founding_programme where id = 1;
  used := public.founding_slots_used();
  isopen := pr.status = 'active' and pr.application_open and (pr.deadline is null or pr.deadline > now()) and used < pr.target;
  return jsonb_build_object('enabled', pr.status <> 'draft' and pr.show_promo, 'status', pr.status, 'name', pr.name, 'description', pr.description,
    'target', pr.target, 'enrolled', used, 'remaining', greatest(pr.target - used, 0), 'open', isopen, 'full', used >= pr.target,
    'discount_pct', pr.discount_pct, 'discount_months', pr.discount_months, 'start_rule', pr.start_rule, 'deadline', pr.deadline,
    'headline', pr.promo_headline, 'body', pr.promo_body, 'cta', pr.cta_label, 'full_message', pr.full_message, 'requirements', pr.requirements, 'terms', pr.terms,
    'announcement', pr.announcement, 'recognition_title', pr.recognition_title, 'recognition_message', pr.recognition_message, 'show_badge', pr.show_badge,
    'ref_enabled', pr.ref_enabled, 'ref_type', pr.ref_type, 'ref_amount', pr.ref_amount, 'ref_expiry_days', pr.ref_expiry_days);
end $$;

create or replace function public.founding_my() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); en public.partner_enrolments; ap public.partner_applications; pr public.founding_programme; st text; enj jsonb := null; refj jsonb := null; mine jsonb;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select * into pr from public.founding_programme where id = 1;
  select * into ap from public.partner_applications where account_id = uid order by created_at desc limit 1;
  select * into en from public.partner_enrolments where account_id = uid;
  if en.id is not null then
    st := case when en.status = 'revoked' then 'revoked' when en.status = 'suspended' then 'paused' when en.discount_start is null then 'waiting'
               when now() < en.discount_start then 'upcoming' when now() >= en.discount_end then 'ended' else 'active' end;
    enj := jsonb_build_object('id', en.id, 'status', en.status, 'recognised', en.recognised and en.status <> 'revoked', 'org_name', en.org_name, 'enrolled_at', en.enrolled_at, 'discount_pct', en.discount_pct, 'discount_months', en.discount_months,
      'discount_start', en.discount_start, 'discount_end', en.discount_end, 'discount_state', st, 'code', en.ref_code, 'suspend_reason', en.suspend_reason);
    refj := jsonb_build_object('enabled', pr.ref_enabled and en.status = 'active',
      'total', (select count(*) from public.partner_referrals where enrolment_id = en.id),
      'pending', (select count(*) from public.partner_referrals where enrolment_id = en.id and status = 'pending'),
      'successful', (select count(*) from public.partner_referrals where enrolment_id = en.id and status = 'qualified'),
      'rewards_earned', (select count(*) from public.partner_rewards where enrolment_id = en.id and status <> 'void'),
      'rewards_used', (select count(*) from public.partner_rewards where enrolment_id = en.id and status = 'used'),
      'available_credit_kobo', coalesce((select sum(remaining_kobo) from public.partner_rewards where enrolment_id = en.id and status = 'available' and kind = 'credit' and expires_at > now()), 0),
      'available_percent', coalesce((select max(amount) from public.partner_rewards where enrolment_id = en.id and status = 'available' and kind = 'percent' and expires_at > now()), 0),
      'available_count', (select count(*) from public.partner_rewards where enrolment_id = en.id and status = 'available' and expires_at > now()),
      'list', coalesce((select jsonb_agg(jsonb_build_object('who', coalesce(nullif(pf.display_name, ''), public.mask_email(pf.email)), 'status', r.status, 'reason', r.reason, 'created_at', r.created_at, 'qualified_at', r.qualified_at) order by r.created_at desc)
                         from public.partner_referrals r left join public.profiles pf on pf.id = r.referred_account where r.enrolment_id = en.id), '[]'::jsonb),
      'rewards', coalesce((select jsonb_agg(jsonb_build_object('kind', w.kind, 'amount', w.amount, 'remaining_kobo', w.remaining_kobo, 'status', case when w.status = 'available' and w.expires_at <= now() then 'expired' else w.status end, 'expires_at', w.expires_at, 'created_at', w.created_at) order by w.created_at desc)
                         from public.partner_rewards w where w.enrolment_id = en.id), '[]'::jsonb));
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name)), '[]'::jsonb) into mine
    from public.organizations o join public.memberships m on m.org_id = o.id and m.user_id = uid and m.role = 'owner' where o.status = 'active';
  return jsonb_build_object('programme', public.founding_public(), 'eligible', public.founding_eligible(uid), 'enrolment', enj, 'referrals', refj, 'my_orgs', mine,
    'application', case when ap.id is null then null else jsonb_build_object('id', ap.id, 'status', ap.status, 'org_name', ap.org_name, 'created_at', ap.created_at, 'decided_at', ap.decided_at, 'decision_note', ap.decision_note) end,
    'discounts', coalesce((select jsonb_agg(jsonb_build_object('kind', d.kind, 'pct', d.pct, 'list_kobo', d.list_kobo, 'discount_kobo', d.discount_kobo, 'created_at', d.created_at) order by d.created_at desc)
                  from (select * from public.partner_discounts where account_id = uid order by created_at desc limit 24) d), '[]'::jsonb));
end $$;

create or replace function public.founding_apply(org uuid, contact_name text, contact_phone text, message text, accept_terms boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pr public.founding_programme; o public.organizations; el jsonb; mail text; aid uuid;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  perform pg_advisory_xact_lock(15001);
  select * into pr from public.founding_programme where id = 1;
  if pr.status <> 'active' or not pr.application_open or (pr.deadline is not null and pr.deadline <= now()) then raise exception 'Applications are not open right now'; end if;
  if public.founding_slots_used() >= pr.target then raise exception '%', pr.full_message; end if;
  if not coalesce(accept_terms, false) then raise exception 'Please accept the programme terms'; end if;
  select * into o from public.organizations where id = org and status = 'active';
  if not found or not exists (select 1 from public.memberships where org_id = org and user_id = uid and role = 'owner') then raise exception 'Choose an outlet that you own'; end if;
  el := public.founding_eligible(uid);
  if not (el->>'ok')::boolean then raise exception '%', coalesce(el->>'reason', 'An active paid subscription is required'); end if;
  if exists (select 1 from public.partner_enrolments where account_id = uid and status <> 'revoked') then raise exception 'You are already a Founding Partner'; end if;
  if exists (select 1 from public.partner_applications where account_id = uid and status = 'pending') then raise exception 'Your application is already waiting for review'; end if;
  if (select count(*) from public.partner_applications where account_id = uid) >= 3 then raise exception 'You have already applied. Contact support if something changed.'; end if;
  if char_length(trim(coalesce(contact_name, ''))) < 2 then raise exception 'Enter a contact name'; end if;
  select email into mail from public.profiles where id = uid;
  insert into public.partner_applications (account_id, org_id, org_name, contact_name, contact_email, contact_phone, message)
    values (uid, o.id, o.name, left(trim(contact_name), 80), mail, left(trim(coalesce(contact_phone, '')), 40), left(trim(coalesce(message, '')), 1500)) returning id into aid;
  perform public.notify_admins('founding_application', 'New Founding Partner application', o.name || ' applied to become a Founding Partner.', '#console/founding', 'fa:' || aid);
  perform public.notify(uid, 'founding_applied', 'activity', 'We received your application', 'Thank you. The Mediary team will review it and reply here. Applying does not change your plan or price until you are approved.', '#founding', 'fapp:' || aid);
  return jsonb_build_object('ok', true, 'id', aid);
end $$;

create or replace function public.founding_feedback_submit(category text, subject text, description text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); en public.partner_enrolments; fid uuid;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select * into en from public.partner_enrolments where account_id = uid and status = 'active';
  if not found then raise exception 'The feedback channel is for active Founding Partners'; end if;
  if category not in ('feature','bug','usability','suggestion','idea') then raise exception 'Choose a category'; end if;
  if (select count(*) from public.partner_feedback where account_id = uid and created_at > now() - interval '1 day') >= 10 then raise exception 'You have sent a lot today. Please try again tomorrow.'; end if;
  insert into public.partner_feedback (account_id, enrolment_id, org_name, category, subject, description) values (uid, en.id, en.org_name, category, left(trim(subject), 140), left(trim(description), 4000)) returning id into fid;
  perform public.notify_admins('founding_feedback', 'New partner feedback', en.org_name || ': ' || left(trim(subject), 80), '#console/founding', 'ff:' || fid);
  return jsonb_build_object('ok', true, 'id', fid);
end $$;

create or replace function public.founding_my_feedback() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'category', f.category, 'subject', f.subject, 'description', f.description, 'status', f.status, 'created_at', f.created_at, 'updated_at', f.updated_at,
      'replies', coalesce((select jsonb_agg(jsonb_build_object('body', r.body, 'created_at', r.created_at) order by r.created_at) from public.partner_feedback_replies r where r.feedback_id = f.id and not r.internal), '[]'::jsonb)) order by f.created_at desc)
    from public.partner_feedback f where f.account_id = auth.uid()), '[]'::jsonb);
end $$;

-- called once after sign-up with the ?ref= code from the link. Quietly does nothing when a rule is not met (so it cannot be used to probe codes).
create or replace function public.referral_attach(code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pr public.founding_programme; en public.partner_enrolments; made timestamptz; c text := upper(trim(coalesce(code, '')));
begin
  if uid is null then raise exception 'Sign in first'; end if;
  if c !~ '^[A-Z0-9]{4,20}$' then return jsonb_build_object('ok', false); end if;
  select * into pr from public.founding_programme where id = 1;
  if not pr.ref_enabled then return jsonb_build_object('ok', false); end if;
  select * into en from public.partner_enrolments where ref_code = c and status = 'active';
  if not found then return jsonb_build_object('ok', false); end if;
  if en.account_id = uid then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  if exists (select 1 from public.partner_referrals where referred_account = uid) then return jsonb_build_object('ok', true, 'already', true); end if;
  select created_at into made from public.profiles where id = uid;
  if made is null or made < now() - make_interval(hours => pr.ref_attach_hours) then return jsonb_build_object('ok', false, 'reason', 'old_account'); end if;
  if exists (select 1 from public.payments where account_id = uid and status = 'success') then return jsonb_build_object('ok', false, 'reason', 'already_paid'); end if;
  if exists (select 1 from public.memberships a join public.memberships b on a.org_id = b.org_id where a.user_id = uid and b.user_id = en.account_id) then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  insert into public.partner_referrals (enrolment_id, referrer_account, referred_account, code) values (en.id, en.account_id, uid, c) on conflict (referred_account) do nothing;
  perform public.notify(en.account_id, 'referral_signup', 'activity', 'Someone signed up with your link', 'It counts as a successful referral once they make a verified payment.', '#founding', 'rs:' || uid);
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 8. owner tools ----------
create or replace function public.founding_enrol_internal(acct uuid, org uuid, appid uuid, by uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare pr public.founding_programme; en public.partner_enrolments; el jsonb; oname text; code text; eid uuid; st timestamptz;
begin
  perform pg_advisory_xact_lock(15001);
  select * into pr from public.founding_programme where id = 1;
  el := public.founding_eligible(acct);
  if not (el->>'ok')::boolean then raise exception 'Not eligible: %', coalesce(el->>'reason', 'no active paid subscription'); end if;
  select name into oname from public.organizations where id = org;
  if oname is null then raise exception 'Choose an outlet'; end if;
  select * into en from public.partner_enrolments where account_id = acct;
  if found and en.status <> 'revoked' then raise exception 'This account is already enrolled'; end if;
  if public.founding_slots_used() >= pr.target then raise exception 'All % founding places are taken. Raise the target first.', pr.target; end if;
  if found then   -- a revoked partner returns on the same record: the old discount window stays, it is never restarted
    update public.partner_enrolments set status = 'active', recognised = true, suspend_reason = null, suspended_at = null, revoked_at = null, revoke_reason = null,
      org_id = org, org_name = oname, application_id = coalesce(appid, application_id), enrolled_by = by, enrolled_at = now(), updated_at = now() where id = en.id returning id into eid;
  else
    loop
      code := 'MED' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
      exit when not exists (select 1 from public.partner_enrolments where ref_code = code);
    end loop;
    st := case when pr.start_rule = 'approval' then now() else null end;
    insert into public.partner_enrolments (account_id, org_id, org_name, application_id, discount_pct, discount_months, discount_start, discount_end, ref_code, enrolled_by)
      values (acct, org, oname, appid, pr.discount_pct, pr.discount_months, st, case when st is not null then st + make_interval(months => pr.discount_months) end, code, by) returning id into eid;
  end if;
  if pr.auto_close and pr.status = 'active' and public.founding_slots_used() >= pr.target then
    update public.founding_programme set status = 'closed', updated_at = now() where id = 1;
    perform public.platform_log('founding.auto_closed', 'programme', '1', pr.name, jsonb_build_object('summary', 'Recruitment closed automatically: the target of ' || pr.target || ' was reached'));
  end if;
  perform public.notify(acct, 'founding_enrolled', 'activity', 'You are a ' || pr.recognition_title, pr.discount_pct || '% off for ' || pr.discount_months || ' months, a referral link and a direct feedback channel are on your Founding Partner page.', '#founding', 'fe:' || eid || ':' || extract(epoch from now())::bigint);
  return eid;
end $$;

create or replace function public.founding_admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pr public.founding_programme;
begin
  perform public.assert_platform_admin();
  select * into pr from public.founding_programme where id = 1;
  return jsonb_build_object('programme', to_jsonb(pr), 'stats', jsonb_build_object(
    'target', pr.target, 'enrolled', public.founding_slots_used(), 'remaining', greatest(pr.target - public.founding_slots_used(), 0),
    'applications', (select count(*) from public.partner_applications), 'pending', (select count(*) from public.partner_applications where status = 'pending'),
    'approved', (select count(*) from public.partner_applications where status = 'approved'), 'rejected', (select count(*) from public.partner_applications where status = 'rejected'),
    'active_partners', (select count(*) from public.partner_enrolments where status = 'active'), 'suspended', (select count(*) from public.partner_enrolments where status = 'suspended'), 'revoked', (select count(*) from public.partner_enrolments where status = 'revoked'),
    'discounts_active', (select count(*) from public.partner_enrolments where status = 'active' and discount_start is not null and now() >= discount_start and now() < discount_end),
    'discounts_expired', (select count(*) from public.partner_enrolments where discount_end is not null and now() >= discount_end),
    'discount_given_kobo', coalesce((select sum(discount_kobo) from public.partner_discounts where kind = 'founding'), 0),
    'referrals_total', (select count(*) from public.partner_referrals), 'referrals_successful', (select count(*) from public.partner_referrals where status = 'qualified'),
    'referrals_pending', (select count(*) from public.partner_referrals where status = 'pending'),
    'rewards_issued', (select count(*) from public.partner_rewards where status <> 'void'), 'rewards_used', (select count(*) from public.partner_rewards where status = 'used'),
    'feedback_total', (select count(*) from public.partner_feedback),
    'feedback', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.partner_feedback group by status) q), '{}'::jsonb)));
end $$;

create or replace function public.founding_admin_save(s jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr public.founding_programme; used int; newtarget int;
begin
  perform public.assert_platform_admin();
  if jsonb_typeof(s) <> 'object' then raise exception 'Nothing to save'; end if;
  select * into pr from public.founding_programme where id = 1 for update;
  used := public.founding_slots_used();
  newtarget := case when s ? 'target' then (s->>'target')::int else pr.target end;
  if newtarget < used then raise exception 'The target cannot be lower than the % partners already enrolled', used; end if;
  update public.founding_programme set
    name = case when s ? 'name' and char_length(trim(s->>'name')) between 3 and 80 then trim(s->>'name') else name end,
    description = case when s ? 'description' then left(s->>'description', 1000) else description end,
    status = case when s ? 'status' then s->>'status' else status end,
    target = newtarget,
    auto_close = case when s ? 'auto_close' then (s->>'auto_close')::boolean else auto_close end,
    application_open = case when s ? 'application_open' then (s->>'application_open')::boolean else application_open end,
    deadline = case when s ? 'deadline' then nullif(s->>'deadline', '')::timestamptz else deadline end,
    show_promo = case when s ? 'show_promo' then (s->>'show_promo')::boolean else show_promo end,
    discount_pct = case when s ? 'discount_pct' then (s->>'discount_pct')::int else discount_pct end,
    discount_months = case when s ? 'discount_months' then (s->>'discount_months')::int else discount_months end,
    start_rule = case when s ? 'start_rule' then s->>'start_rule' else start_rule end,
    eligible_plans = case when s ? 'eligible_plans' then coalesce((select array_agg(x) from jsonb_array_elements_text(s->'eligible_plans') x), '{}') else eligible_plans end,
    combine_promos = case when s ? 'combine_promos' then (s->>'combine_promos')::boolean else combine_promos end,
    allow_cancelled = case when s ? 'allow_cancelled' then (s->>'allow_cancelled')::boolean else allow_cancelled end,
    on_lapse = case when s ? 'on_lapse' then s->>'on_lapse' else on_lapse end,
    ref_enabled = case when s ? 'ref_enabled' then (s->>'ref_enabled')::boolean else ref_enabled end,
    ref_type = case when s ? 'ref_type' then s->>'ref_type' else ref_type end,
    ref_amount = case when s ? 'ref_amount' then (s->>'ref_amount')::bigint else ref_amount end,
    ref_expiry_days = case when s ? 'ref_expiry_days' then (s->>'ref_expiry_days')::int else ref_expiry_days end,
    ref_max = case when s ? 'ref_max' then (s->>'ref_max')::int else ref_max end,
    ref_plans = case when s ? 'ref_plans' then coalesce((select array_agg(x) from jsonb_array_elements_text(s->'ref_plans') x), '{}') else ref_plans end,
    ref_min_kobo = case when s ? 'ref_min_kobo' then (s->>'ref_min_kobo')::bigint else ref_min_kobo end,
    ref_combine_founding = case when s ? 'ref_combine_founding' then (s->>'ref_combine_founding')::boolean else ref_combine_founding end,
    ref_combine_promos = case when s ? 'ref_combine_promos' then (s->>'ref_combine_promos')::boolean else ref_combine_promos end,
    ref_attach_hours = case when s ? 'ref_attach_hours' then (s->>'ref_attach_hours')::int else ref_attach_hours end,
    ref_pending_days = case when s ? 'ref_pending_days' then (s->>'ref_pending_days')::int else ref_pending_days end,
    promo_headline = case when s ? 'promo_headline' then left(s->>'promo_headline', 160) else promo_headline end,
    promo_body = case when s ? 'promo_body' then left(s->>'promo_body', 1500) else promo_body end,
    cta_label = case when s ? 'cta_label' then left(s->>'cta_label', 60) else cta_label end,
    full_message = case when s ? 'full_message' then left(s->>'full_message', 300) else full_message end,
    requirements = case when s ? 'requirements' then left(s->>'requirements', 2000) else requirements end,
    terms = case when s ? 'terms' then left(s->>'terms', 8000) else terms end,
    announcement = case when s ? 'announcement' then left(s->>'announcement', 600) else announcement end,
    recognition_title = case when s ? 'recognition_title' then left(s->>'recognition_title', 80) else recognition_title end,
    recognition_message = case when s ? 'recognition_message' then left(s->>'recognition_message', 400) else recognition_message end,
    show_badge = case when s ? 'show_badge' then (s->>'show_badge')::boolean else show_badge end,
    updated_at = now()
  where id = 1;
  perform public.platform_log('founding.settings', 'programme', '1', pr.name, jsonb_build_object('summary', 'Founding programme settings changed: ' || (select string_agg(k, ', ') from jsonb_object_keys(s) k), 'keys', (select jsonb_agg(k) from jsonb_object_keys(s) k)));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.founding_admin_partners() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(x order by x->>'sort_at' desc) from (
    select jsonb_build_object('kind', 'enrolment', 'id', e.id, 'enrolment_id', e.id, 'account_id', e.account_id, 'org_id', e.org_id, 'org_name', e.org_name,
      'logo', (select case when length(st.value->>'logoPrimary') < 80000 then st.value->>'logoPrimary' end from public.settings st where st.org_id = e.org_id and st.key = 'brand'),
      'contact_name', coalesce(a.contact_name, pf.display_name), 'email', coalesce(a.contact_email, pf.email), 'plan', (select p.name from public.subscriptions sb join public.plans p on p.id = sb.plan_id where sb.account_id = e.account_id),
      'sub_status', (select public.billing_sub_status(sb) from public.subscriptions sb where sb.account_id = e.account_id),
      'applied_at', a.created_at, 'approved_at', e.enrolled_at, 'founding_status', e.status, 'recognised', e.recognised and e.status <> 'revoked',
      'discount_start', e.discount_start, 'discount_end', e.discount_end, 'discount_pct', e.discount_pct,
      'discount_state', case when e.status = 'revoked' then 'revoked' when e.status = 'suspended' then 'paused' when e.discount_start is null then 'waiting' when now() < e.discount_start then 'upcoming' when now() >= e.discount_end then 'ended' else 'active' end,
      'referrals', (select count(*) from public.partner_referrals r where r.enrolment_id = e.id and r.status = 'qualified'), 'referrals_all', (select count(*) from public.partner_referrals r where r.enrolment_id = e.id),
      'account_status', case when pf.suspended then 'suspended' else 'active' end, 'code', e.ref_code, 'suspend_reason', e.suspend_reason, 'sort_at', e.enrolled_at) x
    from public.partner_enrolments e left join public.partner_applications a on a.id = e.application_id left join public.profiles pf on pf.id = e.account_id
    union all
    select jsonb_build_object('kind', 'application', 'id', a.id, 'application_id', a.id, 'account_id', a.account_id, 'org_id', a.org_id, 'org_name', a.org_name,
      'logo', (select case when length(st.value->>'logoPrimary') < 80000 then st.value->>'logoPrimary' end from public.settings st where st.org_id = a.org_id and st.key = 'brand'),
      'contact_name', a.contact_name, 'email', a.contact_email, 'phone', a.contact_phone, 'message', a.message, 'plan', (select p.name from public.subscriptions sb join public.plans p on p.id = sb.plan_id where sb.account_id = a.account_id),
      'sub_status', (select public.billing_sub_status(sb) from public.subscriptions sb where sb.account_id = a.account_id),
      'applied_at', a.created_at, 'founding_status', case when a.status = 'pending' then 'pending' else a.status end, 'decision_note', a.decision_note, 'eligible', public.founding_eligible(a.account_id),
      'account_status', case when pf.suspended then 'suspended' else 'active' end, 'sort_at', a.created_at) x
    from public.partner_applications a left join public.profiles pf on pf.id = a.account_id
    where a.status in ('pending','rejected','withdrawn') and not exists (select 1 from public.partner_enrolments e where e.account_id = a.account_id and e.status <> 'revoked')
  ) q), '[]'::jsonb);
end $$;

create or replace function public.founding_admin_candidates() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('account_id', sb.account_id, 'email', pf.email, 'name', pf.display_name, 'plan', p.name,
      'orgs', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name)), '[]'::jsonb) from public.organizations o join public.memberships m on m.org_id = o.id and m.user_id = sb.account_id and m.role = 'owner'))
      order by pf.email)
    from public.subscriptions sb join public.profiles pf on pf.id = sb.account_id join public.plans p on p.id = sb.plan_id
    where (public.founding_eligible(sb.account_id)->>'ok')::boolean and not exists (select 1 from public.partner_enrolments e where e.account_id = sb.account_id and e.status <> 'revoked')), '[]'::jsonb);
end $$;

create or replace function public.founding_admin_decide(app uuid, approve boolean, note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.partner_applications; eid uuid; pr public.founding_programme;
begin
  perform public.assert_platform_admin();
  select * into a from public.partner_applications where id = app for update;
  if not found or a.status <> 'pending' then raise exception 'This application is not waiting for a decision'; end if;
  if approve then
    eid := public.founding_enrol_internal(a.account_id, a.org_id, a.id, auth.uid());
    update public.partner_applications set status = 'approved', decision_note = left(note, 500), decided_by = auth.uid(), decided_at = now() where id = a.id;
    perform public.platform_log('founding.approve', 'enrolment', eid::text, a.org_name, jsonb_build_object('summary', 'Approved ' || a.org_name || ' as a Founding Partner', 'note', note));
  else
    update public.partner_applications set status = 'rejected', decision_note = left(note, 500), decided_by = auth.uid(), decided_at = now() where id = a.id;
    perform public.notify(a.account_id, 'founding_rejected', 'activity', 'About your Founding Partner application', coalesce(nullif(trim(note), ''), 'We are not able to offer a Founding Partner place right now. Your plan and price are unchanged.'), '#founding', 'fr:' || a.id);
    perform public.platform_log('founding.reject', 'application', a.id::text, a.org_name, jsonb_build_object('summary', 'Rejected the Founding Partner application of ' || a.org_name, 'note', note));
  end if;
  return jsonb_build_object('ok', true, 'enrolment_id', eid);
end $$;

create or replace function public.founding_admin_enrol(acct uuid, org uuid default null, note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := org; eid uuid; nm text;
begin
  perform public.assert_platform_admin();
  if o is null then select m.org_id into o from public.memberships m where m.user_id = acct and m.role = 'owner' order by m.created_at limit 1; end if;
  eid := public.founding_enrol_internal(acct, o, null, auth.uid());
  select org_name into nm from public.partner_enrolments where id = eid;
  if note is not null and trim(note) <> '' then insert into public.partner_notes (enrolment_id, author, body) values (eid, auth.uid(), left(trim(note), 2000)); end if;
  perform public.platform_log('founding.enrol', 'enrolment', eid::text, nm, jsonb_build_object('summary', 'Enrolled ' || nm || ' as a Founding Partner', 'note', note));
  return jsonb_build_object('ok', true, 'enrolment_id', eid);
end $$;

create or replace function public.founding_admin_set_status(enrol uuid, action text, reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.partner_enrolments; pr public.founding_programme;
begin
  perform public.assert_platform_admin();
  select * into e from public.partner_enrolments where id = enrol for update;
  if not found then raise exception 'Partner not found'; end if;
  select * into pr from public.founding_programme where id = 1;
  if action = 'suspend' then
    if e.status <> 'active' then raise exception 'Only an active partner can be suspended'; end if;
    update public.partner_enrolments set status = 'suspended', suspend_reason = left(coalesce(nullif(trim(reason), ''), 'Suspended by the Mediary team'), 300), suspended_at = now(), updated_at = now() where id = e.id;
    perform public.notify(e.account_id, 'founding_suspended', 'activity', 'Your Founding Partner benefits are paused', coalesce(nullif(trim(reason), ''), 'The Mediary team paused your benefits. Contact us if you have questions.'), '#founding', 'fsp:' || e.id || ':' || extract(epoch from now())::bigint);
  elsif action = 'reinstate' then
    if e.status <> 'suspended' then raise exception 'Only a suspended partner can be reinstated'; end if;
    update public.partner_enrolments set status = 'active', suspend_reason = null, suspended_at = null, updated_at = now() where id = e.id;
    perform public.notify(e.account_id, 'founding_reinstated', 'activity', 'Your Founding Partner benefits are back', 'Your discount and referral link are active again.', '#founding', 'fre:' || e.id || ':' || extract(epoch from now())::bigint);
  elsif action = 'revoke' then
    if e.status = 'revoked' then raise exception 'Already revoked'; end if;
    update public.partner_enrolments set status = 'revoked', recognised = false, revoked_at = now(), revoke_reason = left(coalesce(nullif(trim(reason), ''), 'Revoked by the Mediary team'), 300), updated_at = now() where id = e.id;
    update public.partner_rewards set status = 'void' where enrolment_id = e.id and status = 'available';
    perform public.notify(e.account_id, 'founding_revoked', 'activity', 'Your Founding Partner status has ended', coalesce(nullif(trim(reason), ''), 'The Mediary team ended your Founding Partner status. Your plan and content are not affected.'), '#founding', 'frv:' || e.id || ':' || extract(epoch from now())::bigint);
  else raise exception 'Unknown action'; end if;
  perform public.platform_log('founding.' || action, 'enrolment', e.id::text, e.org_name, jsonb_build_object('summary', initcap(action) || ': ' || e.org_name, 'reason', reason));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.founding_admin_set_dates(enrol uuid, start_at timestamptz, end_at timestamptz, reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.partner_enrolments;
begin
  perform public.assert_platform_admin();
  select * into e from public.partner_enrolments where id = enrol for update;
  if not found then raise exception 'Partner not found'; end if;
  if e.status = 'revoked' then raise exception 'A revoked partner has no discount to edit'; end if;
  if start_at is null or end_at is null or end_at <= start_at then raise exception 'The end date must be after the start date'; end if;
  if end_at > start_at + interval '36 months' then raise exception 'The discount cannot run for more than 36 months'; end if;
  update public.partner_enrolments set discount_start = start_at, discount_end = end_at, updated_at = now() where id = e.id;
  perform public.platform_log('founding.dates', 'enrolment', e.id::text, e.org_name, jsonb_build_object('summary', 'Discount dates changed for ' || e.org_name, 'from', jsonb_build_array(e.discount_start, e.discount_end), 'to', jsonb_build_array(start_at, end_at), 'reason', reason));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.founding_admin_add_note(enrol uuid, body text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  if char_length(trim(coalesce(body, ''))) < 1 then raise exception 'Write a note first'; end if;
  insert into public.partner_notes (enrolment_id, author, body) values (enrol, auth.uid(), left(trim(body), 2000));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.founding_admin_partner(enrol uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e public.partner_enrolments;
begin
  perform public.assert_platform_admin();
  select * into e from public.partner_enrolments where id = enrol;
  if not found then raise exception 'Partner not found'; end if;
  return jsonb_build_object('enrolment', to_jsonb(e) - 'ref_code', 'code', e.ref_code, 'email', (select email from public.profiles where id = e.account_id),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('body', n.body, 'created_at', n.created_at, 'author', (select coalesce(display_name, email) from public.profiles where id = n.author)) order by n.created_at desc) from public.partner_notes n where n.enrolment_id = e.id), '[]'::jsonb),
    'referrals', coalesce((select jsonb_agg(jsonb_build_object('who', coalesce(pf.email, '—'), 'status', r.status, 'reason', r.reason, 'created_at', r.created_at, 'qualified_at', r.qualified_at) order by r.created_at desc) from public.partner_referrals r left join public.profiles pf on pf.id = r.referred_account where r.enrolment_id = e.id), '[]'::jsonb),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('kind', w.kind, 'amount', w.amount, 'status', w.status, 'expires_at', w.expires_at, 'created_at', w.created_at) order by w.created_at desc) from public.partner_rewards w where w.enrolment_id = e.id), '[]'::jsonb),
    'discounts', coalesce((select jsonb_agg(jsonb_build_object('kind', d.kind, 'pct', d.pct, 'list_kobo', d.list_kobo, 'discount_kobo', d.discount_kobo, 'created_at', d.created_at) order by d.created_at desc) from public.partner_discounts d where d.enrolment_id = e.id), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('action', a.action, 'summary', a.detail->>'summary', 'at', a.created_at) order by a.created_at desc) from (select * from public.platform_audit where target_type = 'enrolment' and target_id = e.id::text order by created_at desc limit 30) a), '[]'::jsonb));
end $$;

create or replace function public.founding_admin_feedback() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'org_name', f.org_name, 'email', (select email from public.profiles where id = f.account_id), 'category', f.category, 'subject', f.subject, 'description', f.description, 'status', f.status, 'created_at', f.created_at,
      'replies', coalesce((select jsonb_agg(jsonb_build_object('body', r.body, 'internal', r.internal, 'created_at', r.created_at) order by r.created_at) from public.partner_feedback_replies r where r.feedback_id = f.id), '[]'::jsonb)) order by f.created_at desc)
    from public.partner_feedback f), '[]'::jsonb);
end $$;

create or replace function public.founding_admin_feedback_update(fid uuid, new_status text default null, reply text default null, internal_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f public.partner_feedback;
begin
  perform public.assert_platform_admin();
  select * into f from public.partner_feedback where id = fid for update;
  if not found then raise exception 'Feedback not found'; end if;
  if new_status is not null and new_status not in ('new','review','planned','progress','resolved','declined') then raise exception 'Unknown status'; end if;
  if new_status is not null and new_status <> f.status then update public.partner_feedback set status = new_status, updated_at = now() where id = f.id; end if;
  if reply is not null and trim(reply) <> '' then
    insert into public.partner_feedback_replies (feedback_id, author, body, internal) values (f.id, auth.uid(), left(trim(reply), 4000), false);
    update public.partner_feedback set updated_at = now() where id = f.id;
    perform public.notify(f.account_id, 'founding_reply', 'activity', 'The Mediary team replied to your feedback', left(trim(reply), 160), '#founding', 'frp:' || f.id || ':' || extract(epoch from now())::bigint);
  elsif new_status is not null and new_status <> f.status then
    perform public.notify(f.account_id, 'founding_status', 'info', 'Your feedback is now: ' || new_status, left(f.subject, 100), '#founding', 'fst:' || f.id || ':' || new_status);
  end if;
  if internal_note is not null and trim(internal_note) <> '' then insert into public.partner_feedback_replies (feedback_id, author, body, internal) values (f.id, auth.uid(), left(trim(internal_note), 4000), true); end if;
  perform public.platform_log('founding.feedback', 'feedback', f.id::text, f.org_name, jsonb_build_object('summary', 'Feedback "' || left(f.subject, 60) || '" updated' || coalesce(' → ' || new_status, '')));
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 9. the "Powered by" footer (settings the owner edits; shown by one shared component in the app) ----------
create or replace function public.app_attribution() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('enabled', coalesce((v->>'enabled')::boolean, true), 'text', coalesce(nullif(trim(v->>'text'), ''), 'Powered by Eclectic Visuals'), 'url', coalesce(v->>'url', ''))
  from (select (select value from public.platform_config where key = 'attribution') v) q
$$;
create or replace function public.attribution_save(enabled boolean, txt text, url text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u text := trim(coalesce(url, '')); t text := trim(coalesce(txt, ''));
begin
  perform public.assert_platform_admin();
  if u <> '' and (u !~* '^https?://[^\s]+$' or char_length(u) > 300) then raise exception 'Enter a full web address starting with https://'; end if;
  if char_length(t) > 80 then raise exception 'Keep the footer text under 80 characters'; end if;
  insert into public.platform_config (key, value, updated_at) values ('attribution', jsonb_build_object('enabled', coalesce(enabled, true), 'text', t, 'url', u), now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  perform public.platform_log('attribution.save', 'config', 'attribution', 'Footer', jsonb_build_object('summary', 'Footer attribution ' || case when coalesce(enabled, true) then 'shown' else 'hidden' end || ': "' || t || '"' || case when u <> '' then ' → ' || u else ' (no link)' end));
  return public.app_attribution();
end $$;

-- ---------- 10. the daily sweep (called by the existing cron, secret-guarded like the other jobs) ----------
create or replace function public.founding_sweep(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr public.founding_programme; e record; n_susp int := 0; n_back int := 0; n_rw int := 0; n_rf int := 0; n_soon int := 0; n_end int := 0; el jsonb;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  select * into pr from public.founding_programme where id = 1;
  update public.partner_rewards set status = 'expired' where status = 'available' and expires_at <= now(); get diagnostics n_rw = row_count;
  update public.partner_referrals set status = 'expired', reason = 'The referral window passed without a payment' where status = 'pending' and created_at < now() - make_interval(days => pr.ref_pending_days); get diagnostics n_rf = row_count;
  for e in select * from public.partner_enrolments where status in ('active','suspended') loop
    el := public.founding_eligible(e.account_id);
    if pr.on_lapse = 'suspend' and e.status = 'active' and not (el->>'ok')::boolean then
      update public.partner_enrolments set status = 'suspended', suspend_reason = 'lapse', suspended_at = now(), updated_at = now() where id = e.id; n_susp := n_susp + 1;
      perform public.notify(e.account_id, 'founding_suspended', 'activity', 'Your Founding Partner benefits are paused', 'Your subscription is no longer active. Renew it and your benefits come back automatically.', '#plan', 'fsl:' || e.id || ':' || current_date);
      perform public.platform_log('founding.lapse', 'enrolment', e.id::text, e.org_name, jsonb_build_object('summary', 'Benefits paused automatically: ' || coalesce(el->>'reason', 'subscription not active')));
    elsif e.status = 'suspended' and e.suspend_reason = 'lapse' and (el->>'ok')::boolean then
      update public.partner_enrolments set status = 'active', suspend_reason = null, suspended_at = null, updated_at = now() where id = e.id; n_back := n_back + 1;
      perform public.notify(e.account_id, 'founding_reinstated', 'activity', 'Your Founding Partner benefits are back', 'Thanks for renewing. Your discount and referral link are active again.', '#founding', 'fbk:' || e.id || ':' || current_date);
    end if;
    if e.status = 'active' and e.discount_end is not null then
      if e.discount_end > now() and e.discount_end <= now() + interval '14 days' then
        perform public.notify(e.account_id, 'founding_discount_ending', 'reminder', 'Your Founding Partner discount ends on ' || to_char(e.discount_end at time zone 'Africa/Lagos', 'DD Mon YYYY'), 'After that date your plan renews at the regular price. You stay a Founding Media Partner.', '#founding', 'fde:' || e.id || ':' || e.discount_end::date); n_soon := n_soon + 1;
      elsif e.discount_end <= now() and e.discount_end > now() - interval '7 days' then
        perform public.notify(e.account_id, 'founding_discount_ended', 'activity', 'Your Founding Partner discount has ended', 'Your plan now renews at the regular price. Your Founding Partner recognition and referral link stay.', '#founding', 'fdx:' || e.id || ':' || e.discount_end::date); n_end := n_end + 1;
      end if;
    end if;
  end loop;
  return jsonb_build_object('rewards_expired', n_rw, 'referrals_expired', n_rf, 'suspended', n_susp, 'reinstated', n_back, 'ending_soon', n_soon, 'ended', n_end);
end $$;

-- the new public page address cannot be taken by an outlet
create or replace function public.reserved_outlet_slugs() returns text[]
language sql immutable as $$
  select array['app','api','article','articles','assets','static','admin','administrator','www','mediary','login','signin','signup','sign-in','sign-up',
               'register','account','accounts','settings','dashboard','help','support','about','contact','terms','privacy','refunds','billing','pricing','status','partners','founding',
               'blog','news','story','stories','category','categories','search','feed','rss','sitemap','robots','favicon','public','private','null','undefined','new']
$$;

-- ======== 1.16.0 ========
-- ---------- 1. a trial is a subscription whose source is 'trial' ----------
alter table public.subscriptions drop constraint if exists subscriptions_source_check;
alter table public.subscriptions add constraint subscriptions_source_check check (source in ('free','admin','paystack','trial'));

create table if not exists public.account_trials (            -- one row per account, ever: the primary key is what makes a trial once-per-account
  account_id uuid primary key references auth.users(id) on delete cascade,
  plan_id text not null references public.plans(id),
  days int not null check (days between 1 and 60),
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  status text not null default 'active' check (status in ('active','ended','converted')),
  converted_at timestamptz
);
alter table public.account_trials enable row level security;

-- ---------- 2. promo codes ----------
create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'),
  description text,
  kind text not null check (kind in ('percent','fixed','months')),   -- percent off · fixed naira off · free months (taken off the first payment)
  value bigint not null check (value > 0),                            -- percent 1–100 · kobo · months 1–12
  plan_ids text[] not null default '{}',                              -- empty = every plan
  cycle text not null default 'any' check (cycle in ('any','monthly','annual')),
  starts_at timestamptz,
  expires_at timestamptz,
  max_uses int check (max_uses is null or max_uses > 0),
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind <> 'percent' or value <= 100),
  check (kind <> 'months' or value <= 12)
);
create unique index if not exists promo_codes_code_uq on public.promo_codes (upper(code));
create table if not exists public.promo_redemptions (          -- written only when a verified payment succeeds
  id uuid primary key default gen_random_uuid(),
  promo_id uuid not null references public.promo_codes(id) on delete restrict,
  account_id uuid not null references auth.users(id) on delete cascade,
  payment_id uuid not null unique references public.payments(id) on delete cascade,
  kobo bigint not null,
  created_at timestamptz not null default now(),
  unique (promo_id, account_id)
);
alter table public.promo_codes enable row level security;
alter table public.promo_redemptions enable row level security;
revoke all on public.account_trials, public.promo_codes, public.promo_redemptions from anon, authenticated;

alter table public.payments add column if not exists promo_id uuid references public.promo_codes(id) on delete set null;
alter table public.payments add column if not exists promo_kobo bigint not null default 0;
alter table public.payments add column if not exists promo_code text;

-- ---------- 3. trial rules ----------
create or replace function public.trial_config() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('enabled', coalesce((v->>'enabled')::boolean, true), 'days', coalesce((v->>'days')::int, 14), 'plan_id', coalesce(nullif(v->>'plan_id', ''), 'starter'))
  from (select (select value from public.platform_config where key = 'trial') v) q
$$;

create or replace function public.trial_eligible(acct uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c jsonb := public.trial_config(); p public.plans;
begin
  if not (c->>'enabled')::boolean then return jsonb_build_object('ok', false, 'reason', 'Free trials are not available right now'); end if;
  select * into p from public.plans where id = c->>'plan_id';
  if not found or not p.active or p.id = 'free' or coalesce(p.price_monthly_kobo, 0) <= 0 then return jsonb_build_object('ok', false, 'reason', 'Free trials are not available right now'); end if;
  if exists (select 1 from public.account_trials where account_id = acct) then return jsonb_build_object('ok', false, 'reason', 'This account has already had its free trial'); end if;
  if exists (select 1 from public.payments where account_id = acct and status = 'success') then return jsonb_build_object('ok', false, 'reason', 'Free trials are for accounts that have not paid yet'); end if;
  if public.account_plan_id(acct) <> 'free' then return jsonb_build_object('ok', false, 'reason', 'You already have a plan'); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.trial_start() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e jsonb; c jsonb := public.trial_config(); p public.plans; endt timestamptz; d int;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  perform pg_advisory_xact_lock(hashtext('trial:' || uid::text));
  e := public.trial_eligible(uid);
  if not (e->>'ok')::boolean then raise exception '%', e->>'reason'; end if;
  select * into p from public.plans where id = c->>'plan_id';
  d := (c->>'days')::int; endt := now() + make_interval(days => d);
  insert into public.account_trials (account_id, plan_id, days, started_at, ends_at) values (uid, p.id, d, now(), endt);
  insert into public.subscriptions as x (account_id, plan_id, cycle, status, source, current_period_end, grace_days, reason, updated_at)
    values (uid, p.id, 'monthly', 'active', 'trial', endt, 0, 'Free trial', now())
    on conflict (account_id) do update set plan_id = excluded.plan_id, cycle = 'monthly', status = 'active', source = 'trial', current_period_end = excluded.current_period_end,
      grace_days = 0, reason = 'Free trial', updated_at = now(), pending_plan_id = null, pending_cycle = null, cancelled_at = null, auto_renew = false, auto_renew_failures = 0, next_charge_try = null;
  perform public.notify(uid, 'trial_started', 'activity', 'Your ' || d || '-day free trial of ' || p.name || ' has started',
    'Everything in ' || p.name || ' is open until ' || to_char(endt at time zone 'Africa/Lagos', 'DD Mon YYYY') || '. No card was taken and nothing is charged automatically. When it ends you simply return to Free; nothing is deleted.', '#plan', 'trial:start');
  perform public.platform_log('trial.start', 'account', uid::text, (select email from public.profiles where id = uid), jsonb_build_object('summary', 'Started a ' || d || '-day free trial of ' || p.name, 'plan', p.id, 'ends_at', endt));
  return jsonb_build_object('ok', true, 'plan_id', p.id, 'plan_name', p.name, 'days', d, 'ends_at', endt);
end $$;

-- ---------- 4. promo code rules (one function; the review screen and checkout both use it, so they cannot disagree) ----------
create or replace function public.promo_check(acct uuid, raw text, p public.plans, cyc text, price bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.promo_codes; used int; k bigint; cap bigint; lbl text; mn bigint := public.billing_min_charge();
begin
  select * into c from public.promo_codes where upper(code) = upper(btrim(coalesce(raw, '')));
  if not found or not c.active then raise exception 'That code is not valid'; end if;
  if c.starts_at is not null and c.starts_at > now() then raise exception 'That code is not active yet'; end if;
  if c.expires_at is not null and c.expires_at <= now() then raise exception 'That code has expired'; end if;
  if cardinality(c.plan_ids) > 0 and not (p.id = any (c.plan_ids)) then raise exception 'That code does not apply to the % plan', p.name; end if;
  if c.cycle <> 'any' and c.cycle <> cyc then raise exception 'That code is for % payments only', c.cycle; end if;
  if p.promo_monthly_kobo is not null or p.promo_annual_kobo is not null then raise exception 'This plan already has a promotional price, so a code cannot be added'; end if;
  if exists (select 1 from public.payments where account_id = acct and status = 'success') or exists (select 1 from public.promo_redemptions where promo_id = c.id and account_id = acct) then
    raise exception 'Codes can only be used on your first payment'; end if;
  if c.max_uses is not null then
    select (select count(*) from public.promo_redemptions where promo_id = c.id)
         + (select count(distinct account_id) from public.payments where promo_id = c.id and status = 'pending' and created_at > now() - interval '1 hour' and account_id <> acct) into used;
    if used >= c.max_uses then raise exception 'That code has been fully used'; end if;
  end if;
  k := case c.kind when 'percent' then floor(price * c.value / 100.0)::bigint
                   when 'fixed' then least(c.value, price)
                   else floor(price * least(c.value, case when cyc = 'annual' then 12 else 1 end) / (case when cyc = 'annual' then 12 else 1 end)::numeric)::bigint end;
  cap := greatest(price - mn, 0);
  k := least(k, cap);
  if k <= 0 then raise exception 'That code gives no discount on this plan'; end if;
  lbl := case c.kind when 'percent' then c.value || '% off' when 'fixed' then (c.value / 100.0)::text || ' NGN off' else c.value || ' free month' || case when c.value > 1 then 's' else '' end end;
  return jsonb_build_object('ok', true, 'id', c.id, 'code', c.code, 'kobo', k, 'label', lbl);
end $$;

-- ---------- 5. billing uses them (the plan price itself is never modified) ----------
drop function if exists public.billing_quote_calc(uuid, text, text);
drop function if exists public.billing_quote(text, text);
drop function if exists public.billing_start_checkout(text, text, boolean);

create or replace function public.billing_quote_calc(uid uuid, plan text, cyc text, promo text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.plans; cur public.plans; s public.subscriptions; price bigint; list bigint; k text; eff text; cr bigint := 0; ch bigint; ps timestamptz := now(); fp jsonb; fd bigint; rw bigint; rem bigint; istrial boolean := false; pm jsonb; pk bigint := 0;
begin
  if cyc not in ('monthly','annual') then raise exception 'Choose monthly or annual'; end if;
  select * into p from public.plans where id = plan;
  if not found or not p.active or not p.listed then raise exception 'That plan cannot be bought online'; end if;
  price := public.billing_price(p, cyc);
  list := case when cyc = 'annual' then p.price_annual_kobo else p.price_monthly_kobo end;
  if coalesce(price, 0) <= 0 then raise exception 'That plan is free. To move to it, cancel your paid plan.'; end if;
  select * into s from public.subscriptions where account_id = uid;
  istrial := coalesce(s.source = 'trial', false);   -- paying during a trial is a new purchase: it starts today, the unused trial days are not added
  if s.account_id is not null and s.source = 'admin' and s.current_period_end is null and s.status = 'active' then
    raise exception 'Your account has complimentary access set by the Mediary team, so there is nothing to pay. Contact us to change it.'; end if;
  eff := public.account_plan_id(uid);
  select * into cur from public.plans where id = eff;
  k := 'new';
  if s.account_id is not null and eff <> 'free' and not istrial then
    if p.id = s.plan_id then k := 'renewal';
    elsif p.sort > cur.sort then k := 'upgrade';
    elsif s.current_period_end is not null and now() <= s.current_period_end and s.status in ('active','cancelled') then k := 'downgrade';
    end if;
  end if;
  if k = 'renewal' and s.current_period_end is not null and s.current_period_end > now() then ps := s.current_period_end; end if;   -- same rule the payment uses: renewing early adds time
  fd := 0; rw := 0; fp := jsonb_build_object('reward_use', '[]'::jsonb);
  if k <> 'downgrade' then
    fp := public.founding_price_calc(uid, p, cyc, price, ps);
    fd := (fp->>'founding_kobo')::bigint; rw := (fp->>'reward_kobo')::bigint;
  end if;
  if promo is not null and btrim(promo) <> '' then
    if k <> 'new' then raise exception 'Codes can only be used on your first payment'; end if;
    if fd > 0 or rw > 0 then raise exception 'A code cannot be combined with another discount on your account'; end if;
    pm := public.promo_check(uid, promo, p, cyc, price);
    pk := (pm->>'kobo')::bigint;
  end if;
  rem := price - fd - rw - pk; ch := rem;
  if k = 'upgrade' then
    cr := least(public.billing_credit(uid), greatest(rem - public.billing_min_charge(), 0));
    ch := rem - cr;
  end if;
  return jsonb_build_object('kind', k, 'plan_id', p.id, 'plan_name', p.name, 'cycle', cyc, 'currency', p.currency, 'price_kobo', price, 'list_kobo', list,
    'founding_kobo', fd, 'founding_pct', coalesce((fp->>'founding_pct')::int, 0), 'reward_kobo', rw, 'reward_use', fp->'reward_use', 'discount_note', fp->>'note',
    'promo_kobo', pk, 'promo_id', pm->>'id', 'promo_code', pm->>'code', 'promo_label', pm->>'label', 'from_trial', istrial, 'credit_kobo', cr, 'charge_kobo', case when k = 'downgrade' then 0 else ch end,
    'effective', case when k = 'downgrade' then s.current_period_end else null end);
end $$;

create or replace function public.billing_quote(plan text, cyc text, promo text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  return public.billing_quote_calc(auth.uid(), plan, cyc, promo);
end $$;

create or replace function public.billing_start_checkout(plan text, cyc text, auto_renew boolean default false, promo text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); q jsonb; s public.subscriptions; ref text; mail text; pl public.plans;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  q := public.billing_quote_calc(uid, plan, cyc, promo);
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
  insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, credit_kobo, currency, reference, save_card, list_kobo, founding_kobo, reward_kobo, reward_use, promo_id, promo_kobo, promo_code)
    values (uid, mail, pl.id, cyc, q->>'kind', (q->>'charge_kobo')::bigint, (q->>'credit_kobo')::bigint, pl.currency, ref, coalesce(auto_renew, false),
            (q->>'list_kobo')::bigint, (q->>'founding_kobo')::bigint, (q->>'reward_kobo')::bigint, case when (q->>'reward_kobo')::bigint > 0 then q->'reward_use' else null end,
            nullif(q->>'promo_id', '')::uuid, coalesce((q->>'promo_kobo')::bigint, 0), q->>'promo_code');
  return jsonb_build_object('scheduled', false, 'reference', ref, 'amount_kobo', (q->>'charge_kobo')::bigint, 'credit_kobo', (q->>'credit_kobo')::bigint, 'currency', pl.currency, 'email', mail,
    'plan_id', pl.id, 'plan_name', pl.name, 'cycle', cyc, 'kind', q->>'kind', 'auto_renew', coalesce(auto_renew, false),
    'list_kobo', (q->>'list_kobo')::bigint, 'founding_kobo', (q->>'founding_kobo')::bigint, 'reward_kobo', (q->>'reward_kobo')::bigint, 'promo_kobo', coalesce((q->>'promo_kobo')::bigint, 0));
end $$;

create or replace function public.my_billing() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.subscriptions; st text; sub jsonb := null; nxt jsonb := null; pl public.plans; cyc text; price bigint; ps timestamptz; fp jsonb; list bigint; tr public.account_trials; te jsonb; tc jsonb;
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
    if s.source = 'paystack' and s.plan_id <> 'free' then
      select * into pl from public.plans where id = coalesce(s.pending_plan_id, s.plan_id); cyc := coalesce(s.pending_cycle, s.cycle);
      if found then
        price := public.billing_price(pl, cyc); list := case when cyc = 'annual' then pl.price_annual_kobo else pl.price_monthly_kobo end;
        ps := case when s.current_period_end > now() then s.current_period_end else now() end;
        fp := public.founding_price_calc(uid, pl, cyc, price, ps);
        nxt := jsonb_build_object('plan_name', pl.name, 'cycle', cyc, 'currency', pl.currency, 'list_kobo', list, 'price_kobo', price, 'founding_kobo', (fp->>'founding_kobo')::bigint, 'founding_pct', (fp->>'founding_pct')::int,
          'reward_kobo', (fp->>'reward_kobo')::bigint, 'net_kobo', price - (fp->>'founding_kobo')::bigint - (fp->>'reward_kobo')::bigint, 'note', fp->>'note');
      end if;
    end if;
  end if;
  select * into tr from public.account_trials where account_id = uid;
  te := public.trial_eligible(uid); tc := public.trial_config();
  return jsonb_build_object('trial', jsonb_build_object('available', coalesce((te->>'ok')::boolean, false), 'reason', te->>'reason', 'days', (tc->>'days')::int, 'plan_id', tc->>'plan_id',
      'plan_name', (select name from public.plans where id = tc->>'plan_id'), 'started_at', tr.started_at, 'ends_at', tr.ends_at,
      'status', case when tr.account_id is null then null when tr.status = 'active' and tr.ends_at <= now() then 'ended' else tr.status end,
      'on_trial', coalesce(s.source = 'trial', false) and tr.account_id is not null and tr.ends_at > now()),
    'subscription', sub, 'next_charge', nxt, 'online_payment', exists (select 1 from public.billing_secrets where key = 'webhook'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'reference', x.reference, 'plan_id', x.plan_id, 'plan_name', x.plan_name, 'cycle', x.cycle, 'kind', x.kind,
        'amount_kobo', x.amount_kobo, 'currency', x.currency, 'status', x.st, 'channel', x.channel, 'receipt_no', x.receipt_no, 'paid_at', x.paid_at,
        'period_start', x.period_start, 'period_end', x.period_end, 'created_at', x.created_at, 'email', x.email, 'failure_reason', x.failure_reason, 'auto', x.auto, 'credit_kobo', x.credit_kobo,
        'list_kobo', x.list_kobo, 'founding_kobo', x.founding_kobo, 'reward_kobo', x.reward_kobo, 'promo_kobo', x.promo_kobo, 'promo_code', x.promo_code) order by x.created_at desc)
      from (select py.*, pl2.name plan_name, case when py.status = 'pending' and py.created_at < now() - interval '1 hour' then 'abandoned' else py.status end st
              from public.payments py join public.plans pl2 on pl2.id = py.plan_id where py.account_id = uid order by py.created_at desc limit 50) x), '[]'::jsonb));
end $$;

-- the renewal reminders skip trials (a trial has its own reminders)
create or replace function public.notifications_sweep(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s record; d numeric; th int; endtxt text; t0 timestamptz := clock_timestamp(); fresh int; graceend timestamptz;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  update public.subscriptions x set status = public.billing_sub_status(x), updated_at = now() where x.status in ('active','past_due','cancelled') and public.billing_sub_status(x) <> x.status;
  for s in select sb.*, p.name plan_name from public.subscriptions sb join public.plans p on p.id = sb.plan_id
            where sb.current_period_end is not null and sb.source <> 'trial' and sb.plan_id <> 'founding' and sb.status in ('active','past_due','cancelled','expired')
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

-- ---------- 6. after a payment is verified: record the code used, mark a trial converted. Never blocks a payment. ----------
create or replace function public.trg_payment_offers() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if new.account_id is null then return new; end if;
    if new.promo_id is not null and coalesce(new.promo_kobo, 0) > 0 then
      insert into public.promo_redemptions (promo_id, account_id, payment_id, kobo) values (new.promo_id, new.account_id, new.id, new.promo_kobo) on conflict do nothing;
    end if;
    update public.account_trials set status = 'converted', converted_at = now() where account_id = new.account_id and status in ('active','ended');
  exception when others then
    insert into public.billing_events (reference, outcome, detail) values (new.reference, 'offers_error', left(sqlerrm, 200));
  end;
  return new;
end $$;
drop trigger if exists payments_offers on public.payments;
create trigger payments_offers after update of status on public.payments for each row
  when (old.status is distinct from 'success' and new.status = 'success') execute function public.trg_payment_offers();

-- ---------- 7. trial reminders and ending (daily job, secret-guarded like the others) ----------
create or replace function public.trial_sweep(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t record; d numeric; n_soon int := 0; n_end int := 0; th int; nm text;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  for t in select a.*, s.source sub_source from public.account_trials a left join public.subscriptions s on s.account_id = a.account_id where a.status = 'active' loop
    select name into nm from public.plans where id = t.plan_id;
    d := extract(epoch from (t.ends_at - now())) / 86400.0;
    if d > 0 and d <= 3 and t.sub_source = 'trial' then
      th := case when d <= 1 then 1 else 3 end;
      perform public.notify(t.account_id, 'trial_ending', 'reminder', 'Your free trial of ' || nm || ' ends on ' || to_char(t.ends_at at time zone 'Africa/Lagos', 'DD Mon YYYY'),
        'Choose a plan on the Plan page to keep ' || nm || '. If you do nothing you return to Free, and nothing is deleted. No card is on file, so nothing is charged.', '#plan', 'tre:' || th); n_soon := n_soon + 1;
    elsif d <= 0 then
      update public.account_trials set status = 'ended' where account_id = t.account_id;
      update public.subscriptions set status = 'expired', updated_at = now() where account_id = t.account_id and source = 'trial' and status = 'active';
      perform public.notify(t.account_id, 'trial_ended', 'reminder', 'Your free trial of ' || nm || ' has ended',
        'You are back on Free limits. Your outlets, stories and files are all still here. Choose a plan on the Plan page whenever you are ready.', '#plan', 'tre:end'); n_end := n_end + 1;
    end if;
  end loop;
  return jsonb_build_object('ending_soon', n_soon, 'ended', n_end);
end $$;

-- ---------- 8. owner console: trial settings and promo codes ----------
create or replace function public.trial_admin_get() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object('config', public.trial_config(),
    'stats', jsonb_build_object('started', (select count(*) from public.account_trials), 'active', (select count(*) from public.account_trials where status = 'active' and ends_at > now()),
      'converted', (select count(*) from public.account_trials where status = 'converted'), 'ended', (select count(*) from public.account_trials where status = 'ended' or (status = 'active' and ends_at <= now()))),
    'recent', coalesce((select jsonb_agg(x order by x.started_at desc) from (select t.account_id, pr.email, t.plan_id, t.started_at, t.ends_at,
        case when t.status = 'active' and t.ends_at <= now() then 'ended' else t.status end status
        from public.account_trials t left join public.profiles pr on pr.id = t.account_id order by t.started_at desc limit 50) x), '[]'::jsonb));
end $$;

create or replace function public.trial_admin_save(enabled boolean, days int, plan_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.plans;
begin
  perform public.assert_platform_admin();
  if days is null or days < 1 or days > 60 then raise exception 'A trial can last 1 to 60 days'; end if;
  select * into p from public.plans where id = plan_id;
  if not found or not p.active or p.id = 'free' or coalesce(p.price_monthly_kobo, 0) <= 0 then raise exception 'Choose an active paid plan for the trial'; end if;
  insert into public.platform_config (key, value, updated_at) values ('trial', jsonb_build_object('enabled', coalesce(enabled, true), 'days', days, 'plan_id', p.id), now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  perform public.platform_log('trial.settings', 'config', 'trial', 'Free trial', jsonb_build_object('summary', 'Free trial ' || case when coalesce(enabled, true) then 'on' else 'off' end || ': ' || days || ' days of ' || p.name));
  return public.trial_config();
end $$;

create or replace function public.trial_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('enabled', (c->>'enabled')::boolean and p.id is not null and p.active and coalesce(p.price_monthly_kobo, 0) > 0, 'days', (c->>'days')::int, 'plan_id', c->>'plan_id', 'plan_name', p.name)
  from (select public.trial_config() c) q left join public.plans p on p.id = q.c->>'plan_id'
$$;

create or replace function public.promo_admin_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'description', c.description, 'kind', c.kind, 'value', c.value, 'plan_ids', c.plan_ids, 'cycle', c.cycle,
      'starts_at', c.starts_at, 'expires_at', c.expires_at, 'max_uses', c.max_uses, 'active', c.active, 'created_at', c.created_at,
      'used', (select count(*) from public.promo_redemptions r where r.promo_id = c.id), 'given_kobo', coalesce((select sum(kobo) from public.promo_redemptions r where r.promo_id = c.id), 0),
      'state', case when not c.active then 'paused' when c.expires_at is not null and c.expires_at <= now() then 'expired' when c.starts_at is not null and c.starts_at > now() then 'scheduled'
                    when c.max_uses is not null and (select count(*) from public.promo_redemptions r where r.promo_id = c.id) >= c.max_uses then 'used up' else 'live' end) order by c.created_at desc)
    from public.promo_codes c), '[]'::jsonb);
end $$;

create or replace function public.promo_admin_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cid uuid := nullif(p->>'id', '')::uuid; cd text := upper(btrim(coalesce(p->>'code', ''))); k text := p->>'kind'; v bigint := nullif(p->>'value', '')::bigint; cy text := coalesce(nullif(p->>'cycle', ''), 'any');
  plans text[] := coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p->'plan_ids', '[]'::jsonb)) x), '{}'); mu int := nullif(p->>'max_uses', '')::int;
  sa timestamptz := nullif(p->>'starts_at', '')::timestamptz; ea timestamptz := nullif(p->>'expires_at', '')::timestamptz; old public.promo_codes; used int := 0; nid uuid;
begin
  perform public.assert_platform_admin();
  if cd !~ '^[A-Z0-9][A-Z0-9_-]{2,31}$' then raise exception 'A code is 3 to 32 letters, numbers, - or _'; end if;
  if k not in ('percent','fixed','months') then raise exception 'Choose the kind of discount'; end if;
  if v is null or v <= 0 then raise exception 'Enter the discount amount'; end if;
  if k = 'percent' and v > 100 then raise exception 'A percentage cannot be above 100'; end if;
  if k = 'months' and v > 12 then raise exception 'Free months can be 1 to 12'; end if;
  if cy not in ('any','monthly','annual') then raise exception 'Choose monthly, annual or any'; end if;
  if mu is not null and mu <= 0 then raise exception 'Maximum uses must be above zero (or empty for no limit)'; end if;
  if sa is not null and ea is not null and ea <= sa then raise exception 'The end date must be after the start date'; end if;
  if exists (select 1 from unnest(plans) x where not exists (select 1 from public.plans where id = x)) then raise exception 'One of the chosen plans does not exist'; end if;
  if cid is null then
    if exists (select 1 from public.promo_codes where upper(code) = cd) then raise exception 'That code already exists'; end if;
    insert into public.promo_codes (code, description, kind, value, plan_ids, cycle, starts_at, expires_at, max_uses, active, created_by)
      values (cd, left(nullif(btrim(p->>'description'), ''), 200), k, v, plans, cy, sa, ea, mu, coalesce((p->>'active')::boolean, true), auth.uid()) returning id into nid;
    perform public.platform_log('promo.create', 'promo', nid::text, cd, jsonb_build_object('summary', 'Created promo code ' || cd));
    return jsonb_build_object('id', nid);
  end if;
  select * into old from public.promo_codes where id = cid for update;
  if not found then raise exception 'That code no longer exists'; end if;
  select count(*) into used from public.promo_redemptions where promo_id = cid;
  if used > 0 and (old.code <> cd or old.kind <> k or old.value <> v) then raise exception 'This code has been used, so its name and discount are locked. Pause it and create a new one instead.'; end if;
  if cd <> old.code and exists (select 1 from public.promo_codes where upper(code) = cd and id <> cid) then raise exception 'That code already exists'; end if;
  if mu is not null and mu < used then raise exception 'Maximum uses cannot be below the % already used', used; end if;
  update public.promo_codes set code = cd, description = left(nullif(btrim(p->>'description'), ''), 200), kind = k, value = v, plan_ids = plans, cycle = cy, starts_at = sa, expires_at = ea, max_uses = mu,
    active = coalesce((p->>'active')::boolean, active), updated_at = now() where id = cid;
  perform public.platform_log('promo.update', 'promo', cid::text, cd, jsonb_build_object('summary', 'Edited promo code ' || cd));
  return jsonb_build_object('id', cid);
end $$;

create or replace function public.promo_admin_set_active(cid uuid, on_ boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cd text;
begin
  perform public.assert_platform_admin();
  update public.promo_codes set active = coalesce(on_, false), updated_at = now() where id = cid returning code into cd;
  if cd is null then raise exception 'That code no longer exists'; end if;
  perform public.platform_log('promo.toggle', 'promo', cid::text, cd, jsonb_build_object('summary', 'Promo code ' || cd || case when on_ then ' resumed' else ' paused' end));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.promo_admin_delete(cid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cd text;
begin
  perform public.assert_platform_admin();
  select code into cd from public.promo_codes where id = cid;
  if cd is null then raise exception 'That code no longer exists'; end if;
  if exists (select 1 from public.promo_redemptions where promo_id = cid) or exists (select 1 from public.payments where promo_id = cid and status in ('pending','success','review')) then
    raise exception 'This code has been used, so it cannot be deleted. Pause it instead.'; end if;
  delete from public.promo_codes where id = cid;
  perform public.platform_log('promo.delete', 'promo', cid::text, cd, jsonb_build_object('summary', 'Deleted promo code ' || cd));
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 9. privileges ----------
revoke all on function public.trial_config(), public.trial_eligible(uuid), public.promo_check(uuid, text, public.plans, text, bigint), public.trg_payment_offers(), public.billing_quote_calc(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.trial_start(), public.billing_quote(text, text, text), public.billing_start_checkout(text, text, boolean, text), public.my_billing() from public, anon;
grant execute on function public.trial_start(), public.billing_quote(text, text, text), public.billing_start_checkout(text, text, boolean, text), public.my_billing() to authenticated;
revoke all on function public.trial_public() from public;
grant execute on function public.trial_public() to anon, authenticated;
revoke all on function public.trial_admin_get(), public.trial_admin_save(boolean, int, text), public.promo_admin_list(), public.promo_admin_save(jsonb), public.promo_admin_set_active(uuid, boolean), public.promo_admin_delete(uuid) from public, anon;
grant execute on function public.trial_admin_get(), public.trial_admin_save(boolean, int, text), public.promo_admin_list(), public.promo_admin_save(jsonb), public.promo_admin_set_active(uuid, boolean), public.promo_admin_delete(uuid) to authenticated;   -- each checks for a platform owner itself
revoke all on function public.trial_sweep(text), public.notifications_sweep(text) from public;
grant execute on function public.trial_sweep(text), public.notifications_sweep(text) to anon, authenticated;     -- guarded by the shared secret


-- ======== 1.17.0 ========
-- ---------- 1. what a manual payment remembers ----------
alter table public.payments add column if not exists manual_ref text;       -- the bank's own reference / narration for the transfer
alter table public.payments add column if not exists manual_by uuid references auth.users(id) on delete set null;
alter table public.payments add column if not exists manual_note text;
create unique index if not exists payments_manual_ref_uq on public.payments (lower(manual_ref)) where manual_ref is not null;   -- the same transfer cannot be recorded twice

-- ---------- 2. what the price would be for someone else (so the owner sees it before recording) ----------
create or replace function public.payment_manual_quote(acct uuid, plan text, cyc text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q jsonb;
begin
  perform public.assert_platform_admin();
  if not exists (select 1 from auth.users where id = acct) then raise exception 'That account does not exist'; end if;
  q := public.billing_quote_calc(acct, plan, cyc, null);
  return q || jsonb_build_object('email', (select email from public.profiles where id = acct));
end $$;

-- ---------- 3. record a transfer: it goes through the SAME confirmation as an online payment ----------
-- (period dates, receipt number, notification, Founding Partner and referral rules, trial conversion), so nothing can differ.
create or replace function public.payment_manual_record(acct uuid, plan text, cyc text, received_kobo bigint, bank_ref text, received_at timestamptz default null, note text default null, reason text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; pl public.plans; ref text; mail text; sec text; tmp boolean := false; res jsonb; br text := btrim(coalesce(bank_ref, ''));
begin
  perform public.assert_platform_admin();
  if not exists (select 1 from auth.users where id = acct) then raise exception 'That account does not exist'; end if;
  if char_length(br) < 4 or char_length(br) > 80 then raise exception 'Enter the bank reference or narration of the transfer (4 to 80 characters)'; end if;
  if coalesce(received_kobo, 0) <= 0 then raise exception 'Enter the amount received'; end if;
  if received_at is not null and received_at > now() + interval '1 day' then raise exception 'The date received cannot be in the future'; end if;
  if exists (select 1 from public.payments where lower(manual_ref) = lower(br)) then raise exception 'A transfer with that bank reference has already been recorded'; end if;
  q := public.billing_quote_calc(acct, plan, cyc, null);
  if q->>'kind' = 'downgrade' then raise exception 'That would be a downgrade. Downgrades are scheduled by the account holder from the Plan page, with nothing to pay.'; end if;
  if received_kobo <> (q->>'charge_kobo')::bigint and char_length(btrim(coalesce(reason, ''))) < 3 then
    raise exception 'The amount received differs from the price (% NGN). Give a reason; it is recorded in the activity log.', ((q->>'charge_kobo')::bigint / 100.0)::text; end if;
  select * into pl from public.plans where id = plan;
  select email into mail from public.profiles where id = acct; if mail is null then select email into mail from auth.users where id = acct; end if;
  ref := 'MED-BT' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 14));
  insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, credit_kobo, currency, reference, channel, provider, list_kobo, founding_kobo, reward_kobo, reward_use, manual_ref, manual_by, manual_note)
    values (acct, mail, pl.id, cyc, q->>'kind', received_kobo, (q->>'credit_kobo')::bigint, pl.currency, ref, 'bank_transfer', 'bank_transfer', (q->>'list_kobo')::bigint, (q->>'founding_kobo')::bigint, (q->>'reward_kobo')::bigint,
            case when (q->>'reward_kobo')::bigint > 0 then q->'reward_use' else null end, br, auth.uid(), left(btrim(concat_ws(' · ', nullif(btrim(coalesce(note, '')), ''), nullif(btrim(coalesce(reason, '')), '')) ), 300));
  select value into sec from public.billing_secrets where key = 'webhook';
  if sec is null then   -- online payment is not set up yet: use a throw-away secret that exists only inside this transaction and is removed before it ends
    sec := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); insert into public.billing_secrets (key, value) values ('webhook', sec); tmp := true; end if;
  res := public.billing_confirm_payment(sec, ref, received_kobo, pl.currency, 'success', 'bank_transfer', coalesce(received_at, now()));
  if tmp then delete from public.billing_secrets where key = 'webhook'; end if;
  if coalesce(res->>'status', '') <> 'success' then raise exception 'The payment could not be applied (%)', coalesce(res->>'status', 'unknown'); end if;
  perform public.platform_log('payment.manual', 'account', acct::text, mail, jsonb_build_object('summary', 'Bank transfer recorded: ' || pl.name || ' (' || cyc || '), ' || (received_kobo / 100.0)::text || ' ' || pl.currency || ', bank reference ' || br
      || case when received_kobo <> (q->>'charge_kobo')::bigint then ', differs from price ' || ((q->>'charge_kobo')::bigint / 100.0)::text || ': ' || btrim(reason) else '' end, 'reference', ref, 'receipt_no', res->>'receipt_no'));
  return jsonb_build_object('ok', true, 'reference', ref, 'receipt_no', res->>'receipt_no', 'period_end', res->'period_end', 'plan_name', pl.name, 'email', mail);
end $$;

-- ---------- 4. a payment held for review (Paystack reported a different amount) can be settled by the owner ----------
create or replace function public.payment_review_resolve(pid uuid, accept boolean, reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare py public.payments; sec text; tmp boolean := false; res jsonb; rs text := btrim(coalesce(reason, ''));
begin
  perform public.assert_platform_admin();
  if char_length(rs) < 3 then raise exception 'Give a reason; it is recorded in the activity log'; end if;
  select * into py from public.payments where id = pid for update;
  if not found then raise exception 'That payment no longer exists'; end if;
  if py.status <> 'review' then raise exception 'Only a payment that needs a check can be settled here'; end if;
  if not accept then
    update public.payments set status = 'failed', failure_reason = left('Rejected by Mediary: ' || rs, 200), updated_at = now() where id = pid;
    perform public.notify(py.account_id, 'payment_failed', 'receipt', 'Your payment was not accepted', 'We could not match this payment to your order, so your plan was not changed. Please contact the Mediary team with reference ' || py.reference || '.', '#plan', 'rejected:' || py.reference);
    perform public.platform_log('payment.reject', 'account', py.account_id::text, py.email, jsonb_build_object('summary', 'Payment held for review was rejected: ' || py.reference || '. ' || rs, 'reference', py.reference));
    return jsonb_build_object('ok', true, 'status', 'failed');
  end if;
  select value into sec from public.billing_secrets where key = 'webhook';
  if sec is null then sec := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); insert into public.billing_secrets (key, value) values ('webhook', sec); tmp := true; end if;
  res := public.billing_confirm_payment(sec, py.reference, py.amount_kobo, py.currency, 'success', coalesce(py.channel, 'review'), now());
  if tmp then delete from public.billing_secrets where key = 'webhook'; end if;
  if coalesce(res->>'status', '') <> 'success' then raise exception 'The payment could not be applied (%)', coalesce(res->>'status', 'unknown'); end if;
  update public.payments set manual_by = auth.uid(), manual_note = left(rs, 300) where id = pid;
  perform public.platform_log('payment.accept', 'account', py.account_id::text, py.email, jsonb_build_object('summary', 'Payment held for review was accepted: ' || py.reference || '. ' || rs, 'reference', py.reference, 'receipt_no', res->>'receipt_no'));
  return jsonb_build_object('ok', true, 'status', 'success', 'receipt_no', res->>'receipt_no');
end $$;

-- the owner's payment list also shows how each payment arrived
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
        'created_at', x.created_at, 'failure_reason', x.failure_reason, 'provider', x.provider, 'manual_ref', x.manual_ref, 'manual_note', x.manual_note) order by x.created_at desc)
      from (select py.*, pl.name plan_name, case when py.status = 'pending' and py.created_at < now() - interval '1 hour' then 'abandoned' else py.status end st
              from public.payments py join public.plans pl on pl.id = py.plan_id order by py.created_at desc limit greatest(1, least(coalesce(max_rows, 200), 500))) x), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('at', e.created_at, 'reference', e.reference, 'outcome', e.outcome, 'detail', e.detail) order by e.id desc)
      from (select * from public.billing_events where outcome <> 'activated' order by id desc limit 30) e), '[]'::jsonb));
end $$;

-- ---------- 5. privileges ----------
revoke all on function public.payment_manual_quote(uuid, text, text), public.payment_manual_record(uuid, text, text, bigint, text, timestamptz, text, text), public.payment_review_resolve(uuid, boolean, text) from public, anon;
grant execute on function public.payment_manual_quote(uuid, text, text), public.payment_manual_record(uuid, text, text, bigint, text, timestamptz, text, text), public.payment_review_resolve(uuid, boolean, text) to authenticated;   -- each checks for a platform owner itself


-- ======== 1.18.0 ========
-- ---------- 1. the time an editor chose ----------
alter table public.stories add column if not exists publish_at timestamptz;     -- set only on an Approved story; the story goes live when this time passes
create index if not exists stories_publish_due on public.stories (publish_at) where publish_at is not null;
-- (visitors never see publish_at: the public column grants on stories are unchanged, and only Published stories are public)

-- ---------- 2. who may schedule, and when a schedule is cleared ----------
create or replace function public.trg_story_schedule() returns trigger
language plpgsql security definer set search_path = public as $$
declare changed boolean;
begin
  if coalesce(current_setting('mediary.flip', true), '') = '1' then return new; end if;   -- the publishing job itself
  changed := case when tg_op = 'INSERT' then new.publish_at is not null else new.publish_at is distinct from old.publish_at end;
  if changed and new.publish_at is not null then
    if not public.can_edit(new.org_id) then raise exception 'Only an editor can schedule a story'; end if;
    if new.status <> 'approved' then raise exception 'Only an approved story can be scheduled'; end if;
    if new.publish_at < now() - interval '2 minutes' then raise exception 'Pick a time in the future'; end if;
  end if;
  if new.status <> 'approved' then new.publish_at := null; end if;   -- sending a story back, publishing it by hand or archiving it ends its schedule
  return new;
end $$;
drop trigger if exists stories_schedule on public.stories;
create trigger stories_schedule before insert or update on public.stories for each row execute function public.trg_story_schedule();

-- ---------- 3. publish what is due ----------
-- Anyone may call it (public site visits, an editor opening the app, the daily job, an outside timer): it takes no input and only
-- publishes stories an editor already scheduled whose time has passed, in outlets that are active. Safe to run any number of times.
create or replace function public.publish_due_stories() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; nowms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  perform set_config('mediary.flip', '1', true);
  for r in select org_id, id, headline, author_id, publish_at from public.stories
            where status = 'approved' and publish_at is not null and publish_at <= now() and public.org_active(org_id)
            order by publish_at limit 50 for update skip locked loop
    update public.stories set status = 'published', published_ms = (extract(epoch from r.publish_at) * 1000)::bigint, pub_date = (r.publish_at at time zone 'Africa/Lagos')::date, publish_at = null,
        slug = coalesce(nullif(slug, ''), left(btrim(regexp_replace(lower(headline), '[^a-z0-9]+', '-', 'g'), '-'), 60) || '-' || right(id, 5)),
        updated_ms = greatest(nowms, updated_ms + 1)
      where org_id = r.org_id and id = r.id;
    update public.story_private set history = coalesce(history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', nowms, 'by', 'Scheduler', 'to', 'published', 'note', 'Published on schedule')), updated_ms = greatest(nowms, updated_ms + 1)
      where org_id = r.org_id and story_id = r.id;
    perform public.notify(r.author_id, 'story_published', 'activity', 'Your story was published on schedule', left(r.headline, 120), '#news', 'sp:' || r.org_id || ':' || r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.trg_story_schedule() from public, anon, authenticated;
revoke all on function public.publish_due_stories() from public;
grant execute on function public.publish_due_stories() to anon, authenticated;


-- ======== 1.19.0 ========
-- ---------- 1. one outlet as the console shows it (used by the page functions, never called directly) ----------
create or replace function public.platform_outlet_row(oid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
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
    'eff_limits', public.org_effective(o.id)->'limits', 'usage', public.org_usage(o.id))
  from public.organizations o where o.id = oid
$$;

create or replace function public.platform_outlet_one(org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return public.platform_outlet_row(org);
end $$;

-- ---------- 2. Outlets ----------
create or replace function public.platform_outlets_page(q text default '', st text default '', sort text default 'new', lim int default 25, off int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare qq text := lower(trim(coalesce(q, ''))); l int := greatest(1, least(coalesce(lim, 25), 200)); o int := greatest(0, coalesce(off, 0)); total bigint; rows jsonb;
begin
  perform public.assert_platform_admin();
  with f as (
    select g.id, row_number() over (order by case when sort = 'stories' then g.sn end desc nulls last, case when sort = 'active' then g.last_ms end desc nulls last,
                                              case when sort = 'name' then lower(g.name) end asc, g.created_at desc, g.id) ord
    from (select og.id, og.name, og.created_at,
            (select count(*) from public.stories s where s.org_id = og.id) sn,
            greatest((select max(updated_ms) from public.stories s where s.org_id = og.id), (select max(created_ms) from public.graphics gr where gr.org_id = og.id)) last_ms
          from public.organizations og
          where (coalesce(st, '') = '' or og.status = st)
            and (qq = '' or position(qq in lower(og.name || ' ' || og.slug || ' ' || coalesce((select p.email from public.memberships m join public.profiles p on p.id = m.user_id where m.org_id = og.id and m.role = 'owner' order by m.created_at limit 1), ''))) > 0)) g),
  pg as (select id, ord from f order by ord offset o limit l)
  select (select count(*) from f), coalesce(jsonb_agg(public.platform_outlet_row(pg.id) order by pg.ord), '[]'::jsonb) into total, rows from pg;
  return jsonb_build_object('total', total, 'rows', rows);
end $$;

-- ---------- 3. People ----------
create or replace function public.platform_users_page(q text default '', flt text default '', lim int default 25, off int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare qq text := lower(trim(coalesce(q, ''))); l int := greatest(1, least(coalesce(lim, 25), 200)); o int := greatest(0, coalesce(off, 0)); total bigint; rows jsonb;
begin
  perform public.assert_platform_admin();
  with f as (
    select p.id, row_number() over (order by p.created_at desc, p.id) ord from public.profiles p
    where (coalesce(flt, '') = '' or (flt = 'suspended' and p.suspended) or (flt = 'owners' and p.is_platform_admin) or (flt = 'none' and not exists (select 1 from public.memberships m where m.user_id = p.id)))
      and (qq = '' or position(qq in lower(coalesce(p.display_name, '') || ' ' || coalesce(p.email, '') || ' ' || coalesce((select string_agg(og.name, ' ') from public.memberships m join public.organizations og on og.id = m.org_id where m.user_id = p.id), ''))) > 0)),
  pg as (select id, ord from f order by ord offset o limit l)
  select (select count(*) from f),
    coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'email', p.email, 'name', p.display_name, 'created_at', p.created_at, 'last_seen_at', p.last_seen_at, 'suspended', p.suspended, 'is_platform_admin', p.is_platform_admin,
      'outlets', coalesce((select jsonb_agg(jsonb_build_object('org_id', og.id, 'name', og.name, 'role', m.role)) from public.memberships m join public.organizations og on og.id = m.org_id where m.user_id = p.id), '[]'::jsonb)) order by pg.ord), '[]'::jsonb)
    into total, rows from pg join public.profiles p on p.id = pg.id;
  return jsonb_build_object('total', total, 'rows', rows);
end $$;

-- ---------- 4. Accounts (plans) ----------
create or replace function public.platform_accounts_page(q text default '', lim int default 25, off int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare qq text := lower(trim(coalesce(q, ''))); l int := greatest(1, least(coalesce(lim, 25), 200)); o int := greatest(0, coalesce(off, 0)); total bigint; rows jsonb;
begin
  perform public.assert_platform_admin();
  select count(*) into total from public.profiles p where qq = '' or position(qq in lower(coalesce(p.email, '') || ' ' || coalesce(p.display_name, ''))) > 0;
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'email', p.email, 'name', p.display_name, 'created_at', p.created_at, 'suspended', p.suspended,
      'account', public.account_effective(p.id), 'subscription', (select to_jsonb(s) from public.subscriptions s where s.account_id = p.id),
      'overrides', (select to_jsonb(ao) from public.account_overrides ao where ao.account_id = p.id)) order by p.created_at desc, p.id), '[]'::jsonb) into rows
    from (select * from public.profiles p0 where qq = '' or position(qq in lower(coalesce(p0.email, '') || ' ' || coalesce(p0.display_name, ''))) > 0 order by p0.created_at desc, p0.id offset o limit l) p;
  return jsonb_build_object('total', total, 'rows', rows);
end $$;

-- ---------- 5. Payments (the totals and Paystack events stay in platform_payments) ----------
create or replace function public.platform_payments_page(flt text default 'all', q text default '', lim int default 25, off int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare qq text := lower(trim(coalesce(q, ''))); l int := greatest(1, least(coalesce(lim, 25), 200)); o int := greatest(0, coalesce(off, 0)); total bigint; rows jsonb;
begin
  perform public.assert_platform_admin();
  select count(*) into total from public.payments py
    where (coalesce(flt, 'all') = 'all'
        or (flt = 'paid' and py.status = 'success')
        or (flt = 'failed' and (py.status in ('failed','abandoned') or (py.status = 'pending' and py.created_at < now() - interval '1 hour')))
        or (flt = 'review' and py.status = 'review'))
      and (qq = '' or position(qq in lower(coalesce(py.email, '') || ' ' || coalesce(py.reference, '') || ' ' || coalesce(py.receipt_no, '') || ' ' || coalesce(py.manual_ref, ''))) > 0);
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'reference', x.reference, 'email', x.email, 'plan_id', x.plan_id, 'plan_name', x.plan_name, 'cycle', x.cycle, 'kind', x.kind,
      'amount_kobo', x.amount_kobo, 'currency', x.currency, 'status', x.st, 'channel', x.channel, 'receipt_no', x.receipt_no, 'paid_at', x.paid_at, 'period_end', x.period_end,
      'created_at', x.created_at, 'failure_reason', x.failure_reason, 'provider', x.provider, 'manual_ref', x.manual_ref, 'manual_note', x.manual_note) order by x.created_at desc, x.id), '[]'::jsonb) into rows
    from (select py.*, pl.name plan_name, case when py.status = 'pending' and py.created_at < now() - interval '1 hour' then 'abandoned' else py.status end st
            from public.payments py join public.plans pl on pl.id = py.plan_id
            where (coalesce(flt, 'all') = 'all'
                or (flt = 'paid' and py.status = 'success')
                or (flt = 'failed' and (py.status in ('failed','abandoned') or (py.status = 'pending' and py.created_at < now() - interval '1 hour')))
                or (flt = 'review' and py.status = 'review'))
              and (qq = '' or position(qq in lower(coalesce(py.email, '') || ' ' || coalesce(py.reference, '') || ' ' || coalesce(py.receipt_no, '') || ' ' || coalesce(py.manual_ref, ''))) > 0)
            order by py.created_at desc, py.id offset o limit l) x;
  return jsonb_build_object('total', total, 'rows', rows);
end $$;

-- ---------- 6. Activity ----------
create or replace function public.platform_audit_page(q text default '', lim int default 50, off int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare qq text := lower(trim(coalesce(q, ''))); l int := greatest(1, least(coalesce(lim, 50), 200)); o int := greatest(0, coalesce(off, 0)); total bigint; rows jsonb;
begin
  perform public.assert_platform_admin();
  select count(*) into total from public.platform_audit a
    where qq = '' or position(qq in lower(coalesce(a.actor_email, '') || ' ' || a.action || ' ' || coalesce(a.target_name, '') || ' ' || coalesce(a.detail::text, ''))) > 0;
  select coalesce(jsonb_agg(to_jsonb(a) order by a.at desc, a.id desc), '[]'::jsonb) into rows
    from (select * from public.platform_audit b where qq = '' or position(qq in lower(coalesce(b.actor_email, '') || ' ' || b.action || ' ' || coalesce(b.target_name, '') || ' ' || coalesce(b.detail::text, ''))) > 0
          order by b.at desc, b.id desc offset o limit l) a;
  return jsonb_build_object('total', total, 'rows', rows);
end $$;

-- ---------- 7. Overview: only the few outlets that need attention ----------
create or replace function public.platform_overview_lists() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare top jsonb; susp jsonb; idle jsonb; near jsonb; susp_n bigint; idle_n bigint; near_n bigint; cut bigint := (extract(epoch from now() - interval '30 days') * 1000)::bigint;
begin
  perform public.assert_platform_admin();
  with s as (
    select og.id, (select count(*) from public.stories x where x.org_id = og.id) sn, (select count(*) from public.memberships m where m.org_id = og.id) mn, (select count(*) from public.graphics g where g.org_id = og.id) gn,
           og.limits lim, og.status st, og.created_at, greatest((select max(updated_ms) from public.stories x where x.org_id = og.id), (select max(created_ms) from public.graphics g where g.org_id = og.id)) last_ms
    from public.organizations og),
  fl as (select s.*, (st = 'active' and (last_ms is null or last_ms < cut) and created_at < now() - interval '7 days') is_idle,
           ((coalesce((lim->>'max_stories')::numeric, 0) > 0 and sn >= (lim->>'max_stories')::numeric * 0.9) or (coalesce((lim->>'max_members')::numeric, 0) > 0 and mn >= (lim->>'max_members')::numeric * 0.9)
            or (coalesce((lim->>'max_graphics')::numeric, 0) > 0 and gn >= (lim->>'max_graphics')::numeric * 0.9)) is_near from s)
  select (select count(*) from fl where st = 'suspended'), (select count(*) from fl where is_idle), (select count(*) from fl where is_near),
    (select coalesce(jsonb_agg(public.platform_outlet_row(t.id) order by t.sn desc, t.id), '[]'::jsonb) from (select id, sn from fl order by sn desc, id limit 5) t),
    (select coalesce(jsonb_agg(public.platform_outlet_row(t.id) order by t.created_at desc, t.id), '[]'::jsonb) from (select id, created_at from fl where st = 'suspended' order by created_at desc, id limit 20) t),
    (select coalesce(jsonb_agg(public.platform_outlet_row(t.id) order by t.created_at desc, t.id), '[]'::jsonb) from (select id, created_at from fl where is_idle order by created_at desc, id limit 20) t),
    (select coalesce(jsonb_agg(public.platform_outlet_row(t.id) order by t.created_at desc, t.id), '[]'::jsonb) from (select id, created_at from fl where is_near order by created_at desc, id limit 20) t)
  into susp_n, idle_n, near_n, top, susp, idle, near;
  return jsonb_build_object('top', top, 'suspended', susp, 'idle', idle, 'near', near, 'suspended_n', susp_n, 'idle_n', idle_n, 'near_n', near_n);
end $$;

-- ---------- 8. privileges ----------
revoke all on function public.platform_outlet_row(uuid) from public, anon, authenticated;   -- internal helper: only the functions below use it
revoke all on function public.platform_outlet_one(uuid), public.platform_outlets_page(text, text, text, int, int), public.platform_users_page(text, text, int, int), public.platform_accounts_page(text, int, int),
  public.platform_payments_page(text, text, int, int), public.platform_audit_page(text, int, int), public.platform_overview_lists() from public, anon;
grant execute on function public.platform_outlet_one(uuid), public.platform_outlets_page(text, text, text, int, int), public.platform_users_page(text, text, int, int), public.platform_accounts_page(text, int, int),
  public.platform_payments_page(text, text, int, int), public.platform_audit_page(text, int, int), public.platform_overview_lists() to authenticated;   -- each one checks for a platform owner itself


-- ======== 1.21.0 ========
-- ---------- 1. support messages ----------
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references auth.users(id) on delete set null,
  email text not null,
  org_id uuid references public.organizations(id) on delete set null,
  org_name text,
  topic text not null default 'other' check (topic in ('payment','account','stories','graphics','site','other')),
  subject text not null check (char_length(subject) between 3 and 120),
  body text not null check (char_length(body) between 10 and 4000),
  status text not null default 'open' check (status in ('open','answered','closed')),
  reply text,
  replied_at timestamptz,
  replied_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_tickets_status_idx on public.support_tickets (status, created_at desc);
create index if not exists support_tickets_account_idx on public.support_tickets (account_id, created_at desc);
alter table public.support_tickets enable row level security;       -- no policies: reachable only through the functions below
revoke all on public.support_tickets from anon, authenticated;

-- a signed-in person sends a message (at most 5 a day, so the inbox cannot be flooded)
create or replace function public.support_submit(topic text, subject text, body text, org uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); mail text; oname text; tid uuid; t text := lower(coalesce(topic, 'other')); adm record;
begin
  if uid is null then raise exception 'Sign in to contact support'; end if;
  select email into mail from public.profiles where id = uid;
  if mail is null then raise exception 'Your account has no email address'; end if;
  if t not in ('payment','account','stories','graphics','site','other') then t := 'other'; end if;
  if char_length(trim(coalesce(subject, ''))) < 3 then raise exception 'Please add a short subject'; end if;
  if char_length(trim(coalesce(subject, ''))) > 120 then raise exception 'Please keep the subject under 120 characters'; end if;
  if char_length(trim(coalesce(body, ''))) < 10 then raise exception 'Please describe the problem in a sentence or two'; end if;
  if char_length(trim(coalesce(body, ''))) > 4000 then raise exception 'Please keep the message under 4000 characters'; end if;
  if (select count(*) from public.support_tickets where account_id = uid and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'You have sent several messages today. Please wait for our reply, or try again tomorrow.'; end if;
  if org is not null then
    select name into oname from public.organizations where id = org and exists (select 1 from public.memberships m where m.org_id = org and m.user_id = uid);
    if oname is null then org := null; end if;     -- only an outlet the sender belongs to
  end if;
  insert into public.support_tickets (account_id, email, org_id, org_name, topic, subject, body) values (uid, mail, org, oname, t, left(trim(subject), 120), left(trim(body), 4000)) returning id into tid;
  for adm in select id from public.profiles where is_platform_admin loop
    perform public.notify(adm.id, 'support_new', 'activity', 'New support message: ' || left(trim(subject), 80), left(trim(body), 240) || ' (from ' || mail || ')', '#console/support', 'ticket-' || tid);
  end loop;
  return tid;
end $$;

-- the sender sees their own messages and any reply
create or replace function public.support_mine() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'topic', t.topic, 'subject', t.subject, 'body', t.body, 'status', t.status, 'reply', t.reply, 'replied_at', t.replied_at, 'created_at', t.created_at, 'org_name', t.org_name) order by t.created_at desc), '[]'::jsonb)
  from (select * from public.support_tickets where account_id = auth.uid() order by created_at desc limit 20) t
$$;

-- the owner's inbox: one page at a time
create or replace function public.platform_support_page(st text default '', q text default '', lim int default 25, off int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare qq text := lower(trim(coalesce(q, ''))); l int := greatest(1, least(coalesce(lim, 25), 200)); o int := greatest(0, coalesce(off, 0)); total bigint; rows jsonb;
begin
  perform public.assert_platform_admin();
  select count(*) into total from public.support_tickets t where (coalesce(st, '') = '' or t.status = st) and (qq = '' or position(qq in lower(t.email || ' ' || t.subject || ' ' || t.body || ' ' || coalesce(t.org_name, ''))) > 0);
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id), '[]'::jsonb) into rows
    from (select t.* from public.support_tickets t where (coalesce(st, '') = '' or t.status = st) and (qq = '' or position(qq in lower(t.email || ' ' || t.subject || ' ' || t.body || ' ' || coalesce(t.org_name, ''))) > 0)
          order by t.created_at desc, t.id offset o limit l) x;
  return jsonb_build_object('total', total, 'rows', rows, 'open_n', (select count(*) from public.support_tickets where status = 'open'));
end $$;

-- reply (the sender is notified, and emailed if their notification settings allow) and optionally close
create or replace function public.platform_support_reply(tid uuid, msg text, close boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.support_tickets;
begin
  perform public.assert_platform_admin();
  if char_length(trim(coalesce(msg, ''))) < 2 then raise exception 'Write a reply first'; end if;
  select * into t from public.support_tickets where id = tid for update;
  if not found then raise exception 'That message no longer exists'; end if;
  update public.support_tickets set reply = left(trim(msg), 4000), replied_at = now(), replied_by = auth.uid(), status = case when close then 'closed' else 'answered' end, updated_at = now() where id = tid;
  perform public.notify(t.account_id, 'support_reply', 'activity', 'Reply to your message: ' || left(t.subject, 80), left(trim(msg), 1000), '#help', 'reply-' || tid || '-' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
  perform public.platform_log('support.reply', 'support', tid::text, t.email, jsonb_build_object('summary', 'Replied to ' || t.email || ': ' || left(t.subject, 80)));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.platform_support_status(tid uuid, st text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.support_tickets;
begin
  perform public.assert_platform_admin();
  if st not in ('open','answered','closed') then raise exception 'Unknown status'; end if;
  select * into t from public.support_tickets where id = tid for update;
  if not found then raise exception 'That message no longer exists'; end if;
  update public.support_tickets set status = st, updated_at = now() where id = tid;
  perform public.platform_log('support.status', 'support', tid::text, t.email, jsonb_build_object('summary', 'Marked a message from ' || t.email || ' as ' || st));
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 2. support contact details (editable by the owner; Vercel settings still win when set) ----------
create or replace function public.support_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.platform_config where key = 'support'), '{}'::jsonb)
$$;

create or replace function public.platform_support_config_save(email text, whatsapp text, hours text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(coalesce(email, ''))); w text := regexp_replace(coalesce(whatsapp, ''), '[^0-9]', '', 'g'); h text := left(trim(coalesce(hours, '')), 140);
begin
  perform public.assert_platform_admin();
  if e <> '' and e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That email address does not look right'; end if;
  if w <> '' and char_length(w) not between 8 and 15 then raise exception 'WhatsApp number: use digits with the country code, for example 2348012345678'; end if;
  insert into public.platform_config (key, value, updated_at) values ('support', jsonb_build_object('email', e, 'whatsapp', w, 'hours', h), now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  perform public.platform_log('support.settings', 'config', 'support', 'Support contact', jsonb_build_object('summary', 'Support contact updated'));
  return public.support_public();
end $$;

-- ---------- 3. visit counts without cookies or personal data ----------
create table if not exists public.site_stats (
  day date not null,
  key text not null check (key in ('landing','pricing','partners','signup_start')),
  n bigint not null default 0,
  primary key (day, key)
);
alter table public.site_stats enable row level security;
revoke all on public.site_stats from anon, authenticated;

-- adds 1 to today's (Lagos) count for a known page or step. Stores no address, device or person.
create or replace function public.track(k text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if k is null or k not in ('landing','pricing','partners','signup_start') then return; end if;
  insert into public.site_stats (day, key, n) values ((now() at time zone 'Africa/Lagos')::date, k, 1)
    on conflict (day, key) do update set n = public.site_stats.n + 1;
end $$;

-- the owner's growth view: visits, sign-ups and what people went on to do
create or replace function public.platform_funnel(days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d int := greatest(1, least(coalesce(days, 30), 365)); today date := (now() at time zone 'Africa/Lagos')::date; since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(days, 30), 365)));
begin
  perform public.assert_platform_admin();
  return jsonb_build_object('days', d,
    'views', jsonb_build_object(
      'landing', coalesce((select sum(n) from public.site_stats where key = 'landing' and day > today - d), 0), 'pricing', coalesce((select sum(n) from public.site_stats where key = 'pricing' and day > today - d), 0),
      'partners', coalesce((select sum(n) from public.site_stats where key = 'partners' and day > today - d), 0), 'signup_start', coalesce((select sum(n) from public.site_stats where key = 'signup_start' and day > today - d), 0)),
    'signups', (select count(*) from public.profiles where created_at >= since),
    'outlets', (select count(*) from public.organizations where created_at >= since),
    'with_story', (select count(*) from public.organizations o where o.created_at >= since and exists (select 1 from public.stories s where s.org_id = o.id)),
    'with_published', (select count(*) from public.organizations o where o.created_at >= since and exists (select 1 from public.stories s where s.org_id = o.id and s.status = 'published')),
    'trials_started', (select count(*) from public.account_trials where started_at >= since),
    'first_payments', (select count(*) from (select account_id, min(coalesce(paid_at, created_at)) f from public.payments where status = 'success' group by account_id) x where x.f >= since),
    'revenue_kobo', coalesce((select sum(amount_kobo) from public.payments where status = 'success' and coalesce(paid_at, created_at) >= since), 0),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', g.day, 'landing', coalesce(v.n, 0), 'signups', coalesce(s.n, 0)) order by g.day), '[]'::jsonb)
              from generate_series(today - (d - 1), today, interval '1 day') as gs(day0)
              cross join lateral (select gs.day0::date as day) g
              left join (select day, n from public.site_stats where key = 'landing') v on v.day = g.day
              left join (select (created_at at time zone 'Africa/Lagos')::date as day, count(*) n from public.profiles where created_at >= since group by 1) s on s.day = g.day));
end $$;



-- ======== 1.22.0 ========
-- Mediary 1.22.0 — request limits, outlet export, daily health summary.
-- ---------- 1. request limits (per signed-in person) ----------
create table if not exists public.rate_hits (
  uid uuid not null,
  k text not null check (char_length(k) between 1 and 40),
  at timestamptz not null default now()
);
create index if not exists rate_hits_uid_k_at on public.rate_hits (uid, k, at desc);
alter table public.rate_hits enable row level security;   -- no policies: only the functions below touch it

/* true = go ahead (and the call is counted); false = too many calls in the window */
create or replace function public.rate_limit_me(k text, max_n int, window_s int) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if k is null or char_length(k) not between 1 and 40 or max_n not between 1 and 1000 or window_s not between 1 and 86400 then raise exception 'Bad limit settings'; end if;
  delete from public.rate_hits h where h.uid = me and h.at < now() - interval '1 day';
  select count(*) into n from public.rate_hits h where h.uid = me and h.k = rate_limit_me.k and h.at > now() - make_interval(secs => window_s);
  if n >= max_n then return false; end if;
  insert into public.rate_hits (uid, k) values (me, rate_limit_me.k);
  return true;
end $$;

-- ---------- 2. outlet export (the owner takes everything with them) ----------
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
    'settings', coalesce((select jsonb_object_agg(st.key, st.value) from public.settings st where st.org_id = org), '{}'::jsonb)
  ) into res;
  return res;
end $$;

-- ---------- 3. daily health summary (read by the daily job with the shared secret) ----------
create or replace function public.ops_digest(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'open_tickets', (select count(*) from public.support_tickets where status = 'open'),
    'oldest_open_hours', (select coalesce(round(extract(epoch from now() - min(created_at)) / 3600), 0) from public.support_tickets where status = 'open'),
    'failed_payments_24h', (select count(*) from public.payments where status = 'failed' and updated_at > now() - interval '1 day'),
    'stuck_payments', (select count(*) from public.payments where status = 'pending' and created_at < now() - interval '2 hours' and created_at > now() - interval '3 days'),
    'payments_for_review', (select count(*) from public.payments where status = 'review'),
    'emails_failed_24h', (select count(*) from public.notifications where email_status = 'failed' and created_at > now() - interval '1 day'),
    'upload_errors_24h', (select count(*) from public.media_errors where created_at > now() - interval '1 day'),
    'new_signups_24h', (select count(*) from public.profiles where created_at > now() - interval '1 day')
  );
end $$;


-- ---------- 4. privileges ----------
revoke all on table public.rate_hits from public, anon, authenticated;
revoke all on function public.rate_limit_me(text, int, int), public.outlet_export(uuid) from public, anon;
grant execute on function public.rate_limit_me(text, int, int), public.outlet_export(uuid) to authenticated;   -- export checks for the outlet owner itself
revoke all on function public.ops_digest(text) from public;
grant execute on function public.ops_digest(text) to anon, authenticated;   -- guarded by the shared secret, like the other daily-job functions

-- 1.22.1: projects that auto-grant new objects to API roles kept rights the app never uses (safe to run again)
revoke all on public.account_overrides, public.export_log, public.platform_config from authenticated;
revoke insert, update, delete on public.plans, public.subscriptions from authenticated;
revoke update on public.invites from authenticated;
revoke insert, update, delete on public.memberships from authenticated;
revoke insert, delete on public.organizations, public.profiles from authenticated;
revoke execute on function public.platform_log(text, text, text, text, jsonb), public.assert_platform_admin(), public.assignment_check() from public, anon, authenticated;

-- ======== 1.25.0 ========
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

-- ======== 1.26.0 ========
create table if not exists public.meme_categories (
  id text primary key,
  name text not null check (length(trim(name)) between 1 and 40),
  sort int not null default 100,
  active boolean not null default true
);
insert into public.meme_categories (id, name, sort) values
  ('reactions','Reactions',1), ('sarcasm','Sarcasm',2), ('campus-life','Campus Life',3), ('journalism-and-newsroom','Journalism and Newsroom',4),
  ('nigerian-humour','Nigerian Humour',5), ('entertainment','Entertainment',6), ('sports','Sports',7), ('politics','Politics',8),
  ('workplace','Workplace',9), ('business','Business',10), ('everyday-situations','Everyday Situations',11), ('trending-topics','Trending Topics',12)
on conflict (id) do nothing;

create table if not exists public.library_templates (
  id uuid primary key default gen_random_uuid(),
  category text not null references public.meme_categories(id),
  title text not null check (length(trim(title)) between 1 and 80),
  scene jsonb not null check (pg_column_size(scene) <= 2621440 and octet_length(scene::text) <= 2621440),
  thumb text check (thumb is null or length(thumb) <= 200000),
  licence text not null check (length(trim(licence)) >= 3),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  featured boolean not null default false,
  plans text[] not null default '{}',
  version int not null default 1,
  history jsonb not null default '[]',
  use_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.meme_categories enable row level security;
alter table public.library_templates enable row level security;
revoke all on public.meme_categories, public.library_templates from public, anon, authenticated;

create or replace function public.meme_library(org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare plan text;
begin
  if not coalesce(public.is_member(org), false) then raise exception 'Not allowed'; end if;
  plan := public.org_effective(org)->>'plan_id';
  return jsonb_build_object(
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.sort, c.name) from meme_categories c where c.active), '[]'::jsonb),
    'templates', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'category', t.category, 'thumb', t.thumb, 'featured', t.featured, 'version', t.version,
        'allowed', cardinality(t.plans) = 0 or coalesce(plan = any(t.plans), false)) order by t.featured desc, t.updated_at desc)
      from library_templates t join meme_categories c on c.id = t.category where t.status = 'published' and c.active), '[]'::jsonb));
end $$;

create or replace function public.meme_template_use(org uuid, tid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t library_templates; eff jsonb;
begin
  if not coalesce(public.can_edit(org), false) then raise exception 'Only owners and editors can use library templates'; end if;
  select l.* into t from library_templates l join meme_categories c on c.id = l.category where l.id = tid and l.status = 'published' and c.active;
  if not found then raise exception 'That template is no longer in the library'; end if;
  eff := public.org_effective(org);
  if cardinality(t.plans) > 0 and not coalesce((eff->>'plan_id') = any(t.plans), false) then
    perform public.plan_raise(eff->>'plan_id', 'That library template is not included in your ' || coalesce(eff->>'plan_name', 'current') || ' plan.');
  end if;
  update library_templates set use_count = use_count + 1 where id = tid;
  return jsonb_build_object('id', t.id, 'title', t.title, 'version', t.version, 'scene', t.scene);
end $$;

create or replace function public.platform_library() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object(
    'categories', coalesce((select jsonb_agg(to_jsonb(c) order by c.sort, c.name) from meme_categories c), '[]'::jsonb),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.sort) from plans p), '[]'::jsonb),
    'templates', coalesce((select jsonb_agg(to_jsonb(t) - 'scene' - 'history' order by t.updated_at desc) from library_templates t), '[]'::jsonb));
end $$;

create or replace function public.platform_library_get(tid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  perform public.assert_platform_admin();
  select to_jsonb(t) - 'history' into r from library_templates t where t.id = tid;
  if r is null then raise exception 'Template not found'; end if;
  return r;
end $$;

-- A new template starts as a draft. Saving an existing one keeps the design it replaces (last 10 versions).
create or replace function public.platform_library_save(tid uuid, title text, category text, scene jsonb, thumb text, licence text) returns uuid
language plpgsql security definer set search_path = public as $$
declare old library_templates; new_id uuid;
begin
  perform public.assert_platform_admin();
  if length(trim(coalesce(licence, ''))) < 3 then raise exception 'Say where the artwork comes from (licence or source)'; end if;
  if tid is null then
    insert into library_templates (category, title, scene, thumb, licence) values (platform_library_save.category, trim(platform_library_save.title), platform_library_save.scene, platform_library_save.thumb, trim(platform_library_save.licence)) returning id into new_id;
  else
    select * into old from library_templates t where t.id = tid for update;
    if not found then raise exception 'Template not found'; end if;
    update library_templates t set category = platform_library_save.category, title = trim(platform_library_save.title), thumb = platform_library_save.thumb, licence = trim(platform_library_save.licence),
      scene = platform_library_save.scene, updated_at = now(),
      version = case when old.scene = platform_library_save.scene then old.version else old.version + 1 end,
      history = case when old.scene = platform_library_save.scene then old.history else
        (select coalesce(jsonb_agg(x.v order by x.n), '[]'::jsonb) from (select v, n from jsonb_array_elements(old.history || jsonb_build_array(jsonb_build_object('version', old.version, 'scene', old.scene, 'at', old.updated_at))) with ordinality as e(v, n) order by n desc limit 10) x) end
      where t.id = tid;
    new_id := tid;
  end if;
  perform public.platform_log(case when tid is null then 'library.create' else 'library.update' end, 'template', new_id::text, trim(title), '{}'::jsonb);
  return new_id;
end $$;

create or replace function public.platform_library_set(tid uuid, new_status text, new_featured boolean, new_plans text[], new_title text, new_category text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  update library_templates set status = new_status, featured = new_featured, plans = coalesce(new_plans, '{}'), title = trim(new_title), category = new_category, updated_at = now() where id = tid;
  if not found then raise exception 'Template not found'; end if;
  perform public.platform_log('library.set', 'template', tid::text, trim(new_title), jsonb_build_object('status', new_status, 'featured', new_featured, 'plans', new_plans));
end $$;

-- A template people have used is archived, never deleted.
create or replace function public.platform_library_delete(tid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t library_templates;
begin
  perform public.assert_platform_admin();
  select * into t from library_templates where id = tid;
  if not found then raise exception 'Template not found'; end if;
  if t.use_count > 0 then raise exception 'Outlets have used this template. Archive it instead.'; end if;
  delete from library_templates where id = tid;
  perform public.platform_log('library.delete', 'template', tid::text, t.title, '{}'::jsonb);
end $$;

create or replace function public.platform_meme_category(cid text, cname text, csort int, cactive boolean) returns void
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  perform public.assert_platform_admin();
  if length(trim(coalesce(cname, ''))) not between 1 and 40 then raise exception 'Give the category a name of up to 40 characters'; end if;
  if exists (select 1 from meme_categories c where lower(c.name) = lower(trim(cname)) and c.id is distinct from cid) then raise exception 'There is already a category with that name'; end if;
  if cid is null then
    k := trim(both '-' from regexp_replace(lower(trim(cname)), '[^a-z0-9]+', '-', 'g'));
    if k = '' or exists (select 1 from meme_categories where id = k) then k := k || '-' || substr(md5(random()::text), 1, 6); end if;
    insert into meme_categories (id, name, sort, active) values (k, trim(cname), csort, cactive);
  else
    k := cid;
    update meme_categories set name = trim(cname), sort = csort, active = cactive where id = cid;
    if not found then raise exception 'Category not found'; end if;
  end if;
  perform public.platform_log('library.category', 'category', k, trim(cname), jsonb_build_object('active', cactive));
end $$;

revoke all on function public.meme_library(uuid), public.meme_template_use(uuid,uuid), public.platform_library(), public.platform_library_get(uuid),
  public.platform_library_save(uuid,text,text,jsonb,text,text), public.platform_library_set(uuid,text,boolean,text[],text,text),
  public.platform_library_delete(uuid), public.platform_meme_category(text,text,int,boolean) from public, anon;
grant execute on function public.meme_library(uuid), public.meme_template_use(uuid,uuid), public.platform_library(), public.platform_library_get(uuid),
  public.platform_library_save(uuid,text,text,jsonb,text,text), public.platform_library_set(uuid,text,boolean,text[],text,text),
  public.platform_library_delete(uuid), public.platform_meme_category(text,text,int,boolean) to authenticated;

-- ======== 1.28.0 ========
create or replace function public.feature_keys() returns text[] language sql immutable as $$
  select array['studio','frontpage','meme','social','news_graphics','assignments','schedule']
$$;
create or replace function public.features_off() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce((select array(select jsonb_array_elements_text(value)) from public.platform_config where key = 'features_off'), '{}'::text[])
$$;
create or replace function public.features_off_map() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_object_agg(k, false) from unnest(public.features_off()) k), '{}'::jsonb)
$$;
create or replace function public.feature_of_export(kind text) returns text language sql immutable as $$
  select case kind when 'individual' then 'news_graphics' else kind end
$$;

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
    'features', public.obj(a->'features') || public.features_off_map(), 'switched_off', to_jsonb(public.features_off()), 'templates', public.obj(p.templates), 'org_features', public.obj(o.features));
end $$;

create or replace function public.record_export(org uuid, export_kind text, ref text default null, n int default 1) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e jsonb; lim bigint; used bigint;
begin
  if auth.uid() is null or not public.is_member(org) then raise exception 'Not allowed'; end if;
  n := greatest(1, least(coalesce(n, 1), 20));
  e := public.org_effective(org);
  if public.feature_of_export(export_kind) = any (public.features_off()) then raise exception 'This feature is switched off at the moment.'; end if;
  if export_kind in ('meme','social') and not public.org_feature_on(org, export_kind) then
    perform public.plan_raise(e->>'plan_id', format('That is not included in your %s plan.', e->>'plan_name'));
  end if;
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

create or replace function public.meme_template_use(org uuid, tid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t library_templates; eff jsonb;
begin
  if not coalesce(public.can_edit(org), false) then raise exception 'Only owners and editors can use library templates'; end if;
  select l.* into t from library_templates l join meme_categories c on c.id = l.category where l.id = tid and l.status = 'published' and c.active;
  if not found then raise exception 'That template is no longer in the library'; end if;
  eff := public.org_effective(org);
  if not public.org_feature_on(org, 'meme') then
    if 'meme' = any (public.features_off()) then raise exception 'Meme Studio is switched off at the moment.'; end if;
    perform public.plan_raise(eff->>'plan_id', 'Meme Studio is not included in your plan.');
  end if;
  if cardinality(t.plans) > 0 and not coalesce((eff->>'plan_id') = any(t.plans), false) then
    perform public.plan_raise(eff->>'plan_id', 'That library template is not included in your ' || coalesce(eff->>'plan_name', 'current') || ' plan.');
  end if;
  update library_templates set use_count = use_count + 1 where id = tid;
  return jsonb_build_object('id', t.id, 'title', t.title, 'version', t.version, 'scene', t.scene);
end $$;

create or replace function public.public_plans() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'tagline', tagline, 'description', description, 'currency', currency, 'price_monthly_kobo', price_monthly_kobo, 'price_annual_kobo', price_annual_kobo,
    'promo_monthly_kobo', promo_monthly_kobo, 'promo_annual_kobo', promo_annual_kobo, 'promo_label', promo_label, 'limits', limits, 'features', features || public.features_off_map(), 'templates', templates) order by sort), '[]'::jsonb)
  from public.plans where active and listed
$$;

create or replace function public.platform_features() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object('off', to_jsonb(public.features_off()),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'max_video_seconds', p.limits->'max_video_seconds') order by p.sort, p.id) from public.plans p), '[]'::jsonb));
end $$;

create or replace function public.platform_set_feature(feature text, is_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare off text[];
begin
  perform public.assert_platform_admin();
  if feature is null or not feature = any (public.feature_keys()) or is_on is null then raise exception 'Unknown feature'; end if;
  off := array_remove(public.features_off(), feature);
  if not is_on then off := off || feature; end if;
  insert into public.platform_config (key, value, updated_at) values ('features_off', to_jsonb(off), now()) on conflict (key) do update set value = excluded.value, updated_at = now();
  perform public.platform_log('feature.switch', 'config', feature, feature, jsonb_build_object('summary', feature || case when is_on then ' switched on' else ' switched off' end));
end $$;

-- seconds: 0 = no video on this plan, null = no limit. The Video Studio (a later release) reads this.
create or replace function public.platform_set_video_limit(plan text, seconds int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  if seconds is not null and seconds not between 0 and 3600 then raise exception 'Video length must be between 0 and 3600 seconds'; end if;
  update public.plans p set limits = case when seconds is null then p.limits - 'max_video_seconds' else p.limits || jsonb_build_object('max_video_seconds', seconds) end, updated_at = now() where p.id = plan;
  if not found then raise exception 'Unknown plan'; end if;
  perform public.platform_log('plan.video', 'plan', plan, plan, jsonb_build_object('summary', 'video length: ' || coalesce(seconds::text || ' seconds', 'no limit')));
end $$;

-- starting values, only for plans that have none yet; change them in Owner Console -> Features
update public.plans set limits = limits || '{"max_video_seconds":0}'::jsonb where id = 'free' and limits->'max_video_seconds' is null and not exists (select 1 from public.platform_config where key = 'video_seeded');
update public.plans set limits = limits || '{"max_video_seconds":60}'::jsonb where id = 'starter' and limits->'max_video_seconds' is null and not exists (select 1 from public.platform_config where key = 'video_seeded');
update public.plans set limits = limits || '{"max_video_seconds":180}'::jsonb where id = 'pro' and limits->'max_video_seconds' is null and not exists (select 1 from public.platform_config where key = 'video_seeded');
insert into public.platform_config (key, value) values ('video_seeded', 'true'::jsonb) on conflict (key) do nothing;

revoke all on function public.features_off(), public.features_off_map(), public.platform_features(), public.platform_set_feature(text,boolean), public.platform_set_video_limit(text,int) from public, anon;
grant execute on function public.features_off(), public.features_off_map(), public.platform_features(), public.platform_set_feature(text,boolean), public.platform_set_video_limit(text,int) to authenticated;

-- ======== 1.30.0 ========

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

-- ======== 1.31.0 ========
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

-- ======== 1.32.0 ========
create or replace function public.render_list(org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not coalesce(public.is_member(org), false) then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(x order by x->>'created_at' desc) from (
    select jsonb_build_object('id', j.id, 'name', left(j.spec->>'name', 80), 'meme', coalesce(j.spec->>'meme', '') = 'true', 'status', j.status, 'progress', j.progress, 'error', j.error, 'created_at', j.created_at, 'input_id', j.input_id,
      'output_id', case when v.status = 'ready' and v.expires_at > now() then v.id end, 'expires_at', v.expires_at, 'size', v.size) as x
    from public.render_jobs j left join public.video_files v on v.id = j.output_id where j.org_id = render_list.org and j.status <> 'removed' order by j.created_at desc limit 50) q), '[]'::jsonb);
end $$;

-- a video made in Meme Studio also follows Meme Studio's switch and the plan
create or replace function public.render_meme_allowed() returns trigger
language plpgsql security definer set search_path = public as $$
declare e jsonb;
begin
  if coalesce(new.spec->>'meme', '') <> 'true' then return new; end if;
  if 'meme' = any (public.features_off()) then raise exception 'Meme Studio is switched off at the moment.'; end if;
  if not public.org_feature_on(new.org_id, 'meme') then
    e := public.org_effective(new.org_id);
    perform public.plan_raise(e->>'plan_id', format('That is not included in your %s plan.', e->>'plan_name'));
  end if;
  return new;
end $$;
drop trigger if exists render_meme_allowed on public.render_jobs;
create trigger render_meme_allowed before insert on public.render_jobs for each row execute function public.render_meme_allowed();
revoke all on function public.render_meme_allowed() from public, anon, authenticated;

-- ======== 1.37.0 ========

create table if not exists public.story_reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  story_id text not null,
  story_slug text not null,
  headline text not null default '',
  reason text not null check (reason in ('inaccurate','offensive','privacy','copyright','other')),
  details text not null default '' check (char_length(details) <= 1000),
  contact text not null default '' check (char_length(contact) <= 120),
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by uuid references auth.users(id) on delete set null
);
create index if not exists story_reports_org on public.story_reports (org_id, status, created_at desc);
create index if not exists story_reports_story on public.story_reports (org_id, story_id, created_at desc);
alter table public.story_reports enable row level security;   -- no policies: reached only through the functions below
revoke all on public.story_reports from anon, authenticated;

-- a reader (no account) reports a published story. Limits live here because anyone can call it.
create or replace function public.report_story(org_slug text, slug_of text, why text, more text default '', reach text default '') returns text
language plpgsql security definer set search_path = public as $$
declare o record; s record; r text; m record; label text;
begin
  select id, name into o from public.organizations where slug = lower(org_slug) and coalesce(status, 'active') = 'active';
  if not found then return 'gone'; end if;
  select id, slug, headline into s from public.stories where org_id = o.id and slug = lower(slug_of) and status = 'published';
  if not found then return 'gone'; end if;
  r := case when why in ('inaccurate','offensive','privacy','copyright','other') then why else 'other' end;
  if (select count(*) from public.story_reports x where x.org_id = o.id and x.story_id = s.id and x.status = 'open') >= 20
     or (select count(*) from public.story_reports x where x.org_id = o.id and x.created_at > now() - interval '1 hour') >= 30
     or (select count(*) from public.story_reports x where x.org_id = o.id and x.created_at > now() - interval '24 hours') >= 150 then
    return 'busy';
  end if;
  insert into public.story_reports (org_id, story_id, story_slug, headline, reason, details, contact)
    values (o.id, s.id, s.slug, left(coalesce(s.headline, ''), 300), r, left(btrim(coalesce(more, '')), 1000), left(btrim(coalesce(reach, '')), 120));
  label := case r when 'inaccurate' then 'Inaccurate information' when 'offensive' then 'Offensive or harmful' when 'privacy' then 'Privacy' when 'copyright' then 'Copyright' else 'Something else' end;
  -- one notification per person, per story, per day, so a flood of reports is not a flood of email
  for m in select user_id from public.memberships where org_id = o.id and role in ('owner','editor') loop
    perform public.notify(m.user_id, 'story_report', 'activity', 'A reader reported a story', left(s.headline, 200) || E'\nReason: ' || label, '#reports', 'report:' || o.id || ':' || s.id || ':' || current_date);
  end loop;
  perform public.notify_admins('story_report', 'Story report at ' || o.name, left(s.headline, 200) || ' (' || label || ')', '#reports', 'preport:' || o.id || ':' || s.id || ':' || current_date);
  return 'ok';
end $$;

-- editors see their outlet's reports; the platform owner may pass no outlet and see all of them
create or replace function public.story_reports_list(org uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if org is null then perform public.assert_platform_admin();
  elsif not (coalesce(public.can_edit(org), false) or public.is_platform_admin()) then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by (q.status = 'open') desc, q.created_at desc) from (
    select r.id, r.org_id, o.name as outlet, o.slug as outlet_slug, r.story_id, r.story_slug, r.headline, r.reason, r.details, r.contact, r.status, r.note, r.created_at, r.handled_at
    from public.story_reports r join public.organizations o on o.id = r.org_id
    where story_reports_list.org is null or r.org_id = story_reports_list.org
    order by (r.status = 'open') desc, r.created_at desc limit 200) q), '[]'::jsonb);
end $$;

create or replace function public.story_report_set(report uuid, new_status text, new_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare r public.story_reports;
begin
  select * into r from public.story_reports where id = report;
  if not found or auth.uid() is null or not (coalesce(public.can_edit(r.org_id), false) or public.is_platform_admin()) then raise exception 'Not allowed'; end if;
  if new_status not in ('open','resolved','dismissed') then raise exception 'Unknown status'; end if;
  update public.story_reports set status = new_status, note = left(btrim(coalesce(new_note, '')), 500),
    handled_at = case when new_status = 'open' then null else now() end, handled_by = case when new_status = 'open' then null else auth.uid() end where id = report;
end $$;

revoke all on function public.report_story(text, text, text, text, text), public.story_reports_list(uuid), public.story_report_set(uuid, text, text) from public, anon, authenticated;
grant execute on function public.report_story(text, text, text, text, text) to anon, authenticated;
grant execute on function public.story_reports_list(uuid), public.story_report_set(uuid, text, text) to authenticated;

-- ======== 1.38.0 ========

alter table public.notifications drop constraint if exists notifications_class_check;
alter table public.notifications add constraint notifications_class_check check (class in ('receipt','reminder','activity','info','announcement'));
alter table public.notification_prefs add column if not exists email_announcements boolean not null default true;

create table if not exists public.platform_occasions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  logo text check (logo is null or (char_length(logo) <= 250000 and logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$')),
  theme text not null default 'celebration' check (theme in ('christmas','newyear','celebration','notice')),
  title text not null default '' check (char_length(title) <= 120),
  body text not null default '' check (char_length(body) <= 600),
  notify boolean not null default false,
  email boolean not null default false,
  delivered_at timestamptz,
  created_at timestamptz not null default now()
);
-- day and month only (no year, so no ages). Kept apart from profiles so teammates cannot see it.
create table if not exists public.birthdays (
  account_id uuid primary key references auth.users(id) on delete cascade,
  day int not null check (day between 1 and 31),
  month int not null check (month between 1 and 12),
  updated_at timestamptz not null default now()
);
create table if not exists public.birthday_wishes (
  account_id uuid not null references auth.users(id) on delete cascade,
  year int not null,
  title text not null,
  body text not null default '',
  shows_until timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (account_id, year)
);
alter table public.platform_occasions enable row level security;
alter table public.birthdays enable row level security;
alter table public.birthday_wishes enable row level security;
revoke all on public.platform_occasions, public.birthdays, public.birthday_wishes from anon, authenticated;

-- internal: one announcement to one person, emailed when asked and the person has not switched it off
create or replace function public.announce(acct uuid, k text, ttl text, bod text, dedupe text, mail boolean) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (account_id, kind, class, title, body, link, dedupe_key, email_status)
  select p.id, k, 'announcement', left(ttl, 200), coalesce(bod, ''), '#dashboard', dedupe,
    case when mail and p.email is not null and coalesce((select email_announcements from public.notification_prefs n where n.account_id = p.id), true) then 'pending' else 'none' end
  from public.profiles p where p.id = acct and not coalesce(p.suspended, false)
  on conflict (account_id, dedupe_key) where dedupe_key is not null do nothing
$$;

create or replace function public.birthday_config() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('auto', true, 'email', true, 'title', 'Happy birthday, {name}!', 'body', 'Everyone at Mediary wishes you a wonderful year ahead.')
    || coalesce((select value from public.platform_config where key = 'birthday'), '{}'::jsonb)
$$;

create or replace function public.birthday_give(acct uuid, ttl text, bod text, mail boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Africa/Lagos')::date; yr int; who text; t text; b text; n int;
begin
  yr := extract(year from today)::int;
  select split_part(coalesce(nullif(btrim(display_name), ''), 'friend'), ' ', 1) into who from public.profiles where id = acct and not coalesce(suspended, false);
  if not found then return false; end if;
  t := left(replace(ttl, '{name}', who), 120); b := left(replace(coalesce(bod, ''), '{name}', who), 600);
  insert into public.birthday_wishes (account_id, year, title, body, shows_until) values (acct, yr, t, b, ((today + 3)::timestamp at time zone 'Africa/Lagos'))
    on conflict (account_id, year) do nothing;
  get diagnostics n = row_count;
  if n = 0 then return false; end if;
  perform public.announce(acct, 'birthday', t, b, 'bday:' || yr, mail);
  return true;
end $$;

-- internal: send whatever is due now. Safe to call any number of times.
create or replace function public.occasions_deliver() returns int
language plpgsql security definer set search_path = public as $$
declare o record; p record; c jsonb; today date := (now() at time zone 'Africa/Lagos')::date; d int; m int; leap boolean; sent int := 0;
begin
  for o in update public.platform_occasions set delivered_at = now() where notify and delivered_at is null and starts_at <= now() and ends_at > now() returning * loop
    for p in select id from public.profiles where not coalesce(suspended, false) loop
      perform public.announce(p.id, 'occasion', coalesce(nullif(o.title, ''), o.name), o.body, 'occ:' || o.id, o.email); sent := sent + 1;
    end loop;
  end loop;
  c := public.birthday_config();
  if (c->>'auto')::boolean then
    d := extract(day from today)::int; m := extract(month from today)::int;
    leap := extract(day from make_date(extract(year from today)::int, 3, 1) - 1) = 29;
    for p in select b.account_id from public.birthdays b
             where ((b.month = m and b.day = d) or (not leap and m = 2 and d = 28 and b.month = 2 and b.day = 29))
               and not exists (select 1 from public.birthday_wishes w where w.account_id = b.account_id and w.year = extract(year from today)::int) loop
      if public.birthday_give(p.account_id, c->>'title', c->>'body', (c->>'email')::boolean) then sent := sent + 1; end if;
    end loop;
  end if;
  return sent;
end $$;

create or replace function public.occasions_sweep(secret text) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  return public.occasions_deliver();
end $$;

-- what the app shows right now. Visitors (the sign-in screen) get the logo only.
create or replace function public.current_occasion() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); lg record; res jsonb;
begin
  if uid is not null then perform public.occasions_deliver(); end if;
  select logo, ends_at into lg from public.platform_occasions where logo is not null and starts_at <= now() and ends_at > now() order by starts_at desc, created_at desc limit 1;
  res := jsonb_build_object('logo', lg.logo, 'logo_until', lg.ends_at, 'banners', '[]'::jsonb, 'birthday', null);
  if uid is null then return res; end if;
  return res || jsonb_build_object(
    'banners', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'theme', o.theme, 'title', o.title, 'body', o.body, 'until', o.ends_at) order by o.starts_at desc) from public.platform_occasions o where o.title <> '' and o.starts_at <= now() and o.ends_at > now()), '[]'::jsonb),
    'birthday', (select jsonb_build_object('title', w.title, 'body', w.body, 'until', w.shows_until) from public.birthday_wishes w where w.account_id = uid and w.shows_until > now() order by w.year desc limit 1));
end $$;

-- a person's own birthday
create or replace function public.my_birthday() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('day', (select day from public.birthdays where account_id = auth.uid()), 'month', (select month from public.birthdays where account_id = auth.uid()))
$$;
create or replace function public.birthday_store(acct uuid, d int, m int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if d is null and m is null then delete from public.birthdays where account_id = acct; return; end if;
  if d is null or m is null or m not between 1 and 12 or d < 1 or d > (array[31,29,31,30,31,30,31,31,30,31,30,31])[m] then raise exception 'That is not a real date'; end if;
  insert into public.birthdays (account_id, day, month) values (acct, d, m) on conflict (account_id) do update set day = excluded.day, month = excluded.month, updated_at = now();
end $$;
create or replace function public.set_my_birthday(d int, m int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  perform public.birthday_store(auth.uid(), d, m);
end $$;
create or replace function public.set_announcement_email(on_off boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into public.notification_prefs (account_id, email_announcements) values (auth.uid(), coalesce(on_off, true))
    on conflict (account_id) do update set email_announcements = excluded.email_announcements, updated_at = now();
end $$;

-- Owner Console
create or replace function public.platform_occasions_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(to_jsonb(o) order by o.starts_at desc) from (select * from public.platform_occasions order by starts_at desc limit 40) o), '[]'::jsonb);
end $$;
create or replace function public.platform_occasion_save(item jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare oid uuid := nullif(item->>'id', '')::uuid; lg text := nullif(item->>'logo', ''); t text := btrim(coalesce(item->>'title', '')); nm text := btrim(coalesce(item->>'name', ''));
  s timestamptz := (item->>'starts_at')::timestamptz; e timestamptz := (item->>'ends_at')::timestamptz; nt boolean := coalesce((item->>'notify')::boolean, false);
begin
  perform public.assert_platform_admin();
  if nm = '' then raise exception 'Give it a name'; end if;
  if s is null or e is null or e <= s then raise exception 'The end must be after the start'; end if;
  if lg is not null and (char_length(lg) > 250000 or lg !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$') then raise exception 'That logo file is too large or not a PNG, JPG or WebP'; end if;
  if lg is null and t = '' and not nt then raise exception 'Add a logo, a banner or a notification'; end if;
  if nt and t = '' then raise exception 'A notification needs a title'; end if;
  if oid is null then
    insert into public.platform_occasions (name, starts_at, ends_at, logo, theme, title, body, notify, email)
      values (nm, s, e, lg, coalesce(item->>'theme', 'celebration'), t, btrim(coalesce(item->>'body', '')), nt, nt and coalesce((item->>'email')::boolean, false)) returning id into oid;
  else
    update public.platform_occasions set name = nm, starts_at = s, ends_at = e, logo = lg, theme = coalesce(item->>'theme', 'celebration'), title = t, body = btrim(coalesce(item->>'body', '')), notify = nt, email = nt and coalesce((item->>'email')::boolean, false) where id = oid;
    if not found then raise exception 'That occasion no longer exists'; end if;
  end if;
  insert into public.platform_audit (actor, actor_email, action, target_type, target_id, target_name, detail) values (auth.uid(), coalesce(auth.jwt()->>'email', ''), 'occasion.save', 'platform', oid::text, nm, '{}'::jsonb);
  perform public.occasions_deliver();
  return oid;
end $$;
create or replace function public.platform_occasion_delete(occasion uuid) returns void
language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  perform public.assert_platform_admin();
  delete from public.platform_occasions where id = occasion returning name into nm;
  if nm is not null then insert into public.platform_audit (actor, actor_email, action, target_type, target_id, target_name, detail) values (auth.uid(), coalesce(auth.jwt()->>'email', ''), 'occasion.delete', 'platform', occasion::text, nm, '{}'::jsonb); end if;
end $$;
create or replace function public.platform_birthdays() returns jsonb
language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Africa/Lagos')::date; yr int;
begin
  perform public.assert_platform_admin();
  perform public.occasions_deliver();
  yr := extract(year from today)::int;
  return jsonb_build_object('settings', public.birthday_config(),
    'people', coalesce((select jsonb_agg(to_jsonb(q) order by q.days_until, q.name) from (
      select b.account_id, p.display_name as name, p.email, b.day, b.month, (x.next - today) as days_until,
        exists (select 1 from public.birthday_wishes w where w.account_id = b.account_id and w.year = yr) as sent
      from public.birthdays b join public.profiles p on p.id = b.account_id
      cross join lateral (select case when c.this >= today then c.this else c.later end as next from (select
          make_date(yr, b.month, least(b.day, extract(day from (make_date(yr, b.month, 1) + interval '1 month - 1 day'))::int)) as this,
          make_date(yr + 1, b.month, least(b.day, extract(day from (make_date(yr + 1, b.month, 1) + interval '1 month - 1 day'))::int)) as later) c) x
      order by (x.next - today) limit 200) q), '[]'::jsonb));
end $$;
create or replace function public.platform_birthday_settings(auto_on boolean, ttl text, bod text, mail boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  if btrim(coalesce(ttl, '')) = '' then raise exception 'Write a title'; end if;
  insert into public.platform_config (key, value) values ('birthday', jsonb_build_object('auto', coalesce(auto_on, true), 'email', coalesce(mail, true), 'title', left(btrim(ttl), 120), 'body', left(btrim(coalesce(bod, '')), 600)))
    on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;
create or replace function public.platform_birthday_set(person_email text, d int, m int) returns void
language plpgsql security definer set search_path = public as $$
declare a uuid;
begin
  perform public.assert_platform_admin();
  select id into a from public.profiles where lower(email) = lower(btrim(person_email));
  if a is null then raise exception 'No account uses that email'; end if;
  perform public.birthday_store(a, d, m);
end $$;
create or replace function public.platform_birthday_send(person uuid, ttl text, bod text, mail boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  if btrim(coalesce(ttl, '')) = '' then raise exception 'Write a title'; end if;
  if not public.birthday_give(person, ttl, bod, coalesce(mail, true)) then raise exception 'This person has already had birthday wishes this year'; end if;
end $$;

-- the email queue: greetings wait longer (the daily email limit) and never hold up receipts
create or replace function public.notifications_claim_email(secret text, max_n int default 25, daily_cap int default 90) returns jsonb
language plpgsql security definer set search_path = public as $$
declare room int; take int; res jsonb;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  update public.notifications set email_status = 'none', email_error = 'Not sent: waited too long' where email_status = 'pending' and created_at < now() - case when class = 'announcement' then interval '10 days' else interval '3 days' end;
  update public.notifications set email_status = 'pending' where email_status = 'sending' and email_claimed_at < now() - interval '15 minutes';
  room := greatest(0, coalesce(daily_cap, 90) - (select count(*) from public.notifications where email_status = 'sent' and email_sent_at > now() - interval '24 hours')::int);
  take := least(greatest(coalesce(max_n, 25), 0), room);
  with c as (select id from public.notifications where email_status = 'pending' order by (class = 'receipt') desc, (class = 'announcement'), created_at limit take for update skip locked),
      u as (update public.notifications n set email_status = 'sending', email_claimed_at = now() from c where n.id = c.id returning n.*)
    select jsonb_agg(jsonb_build_object('id', u.id, 'kind', u.kind, 'class', u.class, 'title', u.title, 'body', u.body, 'link', u.link,
      'email', (select email from public.profiles where id = u.account_id), 'name', (select display_name from public.profiles where id = u.account_id)) order by (u.class = 'receipt') desc, u.created_at) into res from u;
  return coalesce(res, '[]'::jsonb);
end $$;

create or replace function public.my_notifications(lim int default 40) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  return jsonb_build_object('unread', (select count(*) from public.notifications where account_id = uid and read_at is null),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'title', x.title, 'body', x.body, 'link', x.link, 'created_at', x.created_at, 'read_at', x.read_at) order by x.created_at desc)
      from (select * from public.notifications where account_id = uid order by created_at desc limit greatest(1, least(coalesce(lim, 40), 100))) x), '[]'::jsonb),
    'prefs', jsonb_build_object('email_reminders', coalesce((select email_reminders from public.notification_prefs where account_id = uid), true), 'email_activity', coalesce((select email_activity from public.notification_prefs where account_id = uid), true), 'email_announcements', coalesce((select email_announcements from public.notification_prefs where account_id = uid), true)));
end $$;

create or replace function public.export_my_data() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  return jsonb_build_object('exported_at', now(), 'note', 'A copy of the personal data Mediary holds about your account. Story text and graphics live in your outlets; ask your outlet owner for those.',
    'birthday', (select jsonb_build_object('day', b.day, 'month', b.month) from public.birthdays b where b.account_id = uid),
    'account', (select to_jsonb(p) - 'is_platform_admin' from public.profiles p where p.id = uid),
    'subscription', (select to_jsonb(s) from public.subscriptions s where s.account_id = uid),
    'outlet_memberships', coalesce((select jsonb_agg(jsonb_build_object('outlet', o.name, 'address', o.slug, 'role', m.role)) from public.memberships m join public.organizations o on o.id = m.org_id where m.user_id = uid), '[]'::jsonb),
    'outlets_owned', coalesce((select jsonb_agg(jsonb_build_object('outlet', o.name, 'address', o.slug, 'created_at', o.created_at)) from public.organizations o where o.owner_id = uid), '[]'::jsonb),
    'stories_written', coalesce((select jsonb_agg(jsonb_build_object('headline', x.headline, 'status', x.status, 'category', x.category, 'updated_ms', x.updated_ms)) from (select headline, status, category, updated_ms from public.stories where author_id = uid order by updated_ms desc limit 5000) x), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('title', a.title, 'status', a.status, 'due_date', a.due_date, 'role', case when a.assignee_id = uid then 'assignee' else 'creator' end)) from public.assignments a where a.assignee_id = uid or a.created_by = uid), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('reference', py.reference, 'plan', py.plan_id, 'cycle', py.cycle, 'amount_kobo', py.amount_kobo, 'currency', py.currency, 'status', py.status, 'receipt_no', py.receipt_no, 'paid_at', py.paid_at) order by py.created_at desc) from public.payments py where py.account_id = uid), '[]'::jsonb),
    'notifications', coalesce((select jsonb_agg(jsonb_build_object('title', n.title, 'body', n.body, 'created_at', n.created_at, 'read_at', n.read_at) order by n.created_at desc) from (select * from public.notifications where account_id = uid order by created_at desc limit 500) n), '[]'::jsonb));
end $$;

revoke all on function public.announce(uuid, text, text, text, text, boolean), public.birthday_config(), public.birthday_give(uuid, text, text, boolean), public.occasions_deliver(), public.birthday_store(uuid, int, int) from public, anon, authenticated;
revoke all on function public.occasions_sweep(text), public.current_occasion(), public.my_birthday(), public.set_my_birthday(int, int), public.set_announcement_email(boolean), public.platform_occasions_list(), public.platform_occasion_save(jsonb), public.platform_occasion_delete(uuid), public.platform_birthdays(), public.platform_birthday_settings(boolean, text, text, boolean), public.platform_birthday_set(text, int, int), public.platform_birthday_send(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.occasions_sweep(text) to anon, authenticated;
grant execute on function public.current_occasion() to anon, authenticated;
grant execute on function public.my_birthday(), public.set_my_birthday(int, int), public.set_announcement_email(boolean), public.platform_occasions_list(), public.platform_occasion_save(jsonb), public.platform_occasion_delete(uuid), public.platform_birthdays(), public.platform_birthday_settings(boolean, text, text, boolean), public.platform_birthday_set(text, int, int), public.platform_birthday_send(uuid, text, text, boolean) to authenticated;
