-- Mediary — database schema (v1.4.0): many media outlets, each with its own newsroom, roles and editorial workflow.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to re-run.
-- Upgrading? Run the migrate-… files in order (1.1→1.2, 1.2→1.3, 1.3→1.4) FIRST, then this file.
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
