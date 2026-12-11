-- Mediary v1.1 -> v1.2: turns a single-newsroom database into a multi-outlet one.
-- Run ONCE, only if you already ran the v1.1 schema. Then run schema.sql.
-- Existing stories, graphics and settings become the outlet "PulsePoint Media"; former staff/admin become its members.
do $$
declare org uuid;
begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='stories' and column_name='org_id') then
    raise notice 'Already migrated'; return;
  end if;

  create table if not exists public.organizations (id uuid primary key default gen_random_uuid(), name text not null, slug text not null unique, created_by uuid, created_at timestamptz not null default now());
  create table if not exists public.memberships (org_id uuid not null references public.organizations(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade, role text not null check (role in ('admin','editor')), created_at timestamptz not null default now(), primary key (org_id, user_id));
  insert into public.organizations (name, slug) values ('PulsePoint Media', 'pulsepoint') returning id into org;

  -- people: staff -> editor, admin -> admin (readers are not outlet members)
  insert into public.memberships (org_id, user_id, role)
    select org, id, case when role = 'admin' then 'admin' else 'editor' end from public.profiles where role in ('staff','admin');
  alter table public.profiles add column if not exists is_platform_admin boolean not null default false;
  update public.profiles set is_platform_admin = true where role = 'admin';

  -- content: attach to the outlet, switch to (org_id, id) keys
  alter table public.saved_articles drop constraint if exists saved_articles_story_id_fkey;
  alter table public.stories add column org_id uuid; update public.stories set org_id = org; alter table public.stories alter column org_id set not null;
  alter table public.stories drop constraint stories_pkey cascade; alter table public.stories drop constraint if exists stories_slug_key;
  alter table public.stories add primary key (org_id, id); alter table public.stories add unique (org_id, slug);
  alter table public.stories add foreign key (org_id) references public.organizations(id) on delete cascade;
  alter table public.graphics add column org_id uuid; update public.graphics set org_id = org; alter table public.graphics alter column org_id set not null;
  alter table public.graphics drop constraint graphics_pkey; alter table public.graphics add primary key (org_id, id);
  alter table public.graphics add foreign key (org_id) references public.organizations(id) on delete cascade;
  alter table public.settings add column org_id uuid; update public.settings set org_id = org; alter table public.settings alter column org_id set not null;
  alter table public.settings drop constraint settings_pkey; alter table public.settings add primary key (org_id, key);
  alter table public.settings add foreign key (org_id) references public.organizations(id) on delete cascade;
  alter table public.saved_articles add column org_id uuid; update public.saved_articles set org_id = org; alter table public.saved_articles alter column org_id set not null;
  alter table public.saved_articles drop constraint saved_articles_pkey; alter table public.saved_articles add primary key (user_id, org_id, story_id);

  -- retire v1.1 role machinery and old policies (schema.sql recreates the new ones)
  drop policy if exists "stories public read published" on public.stories; drop policy if exists "stories staff insert" on public.stories;
  drop policy if exists "stories staff update" on public.stories; drop policy if exists "stories staff delete" on public.stories;
  drop policy if exists "graphics staff all" on public.graphics; drop policy if exists "settings staff all" on public.settings;
  drop policy if exists "profiles read own or staff" on public.profiles;
  drop policy if exists "photos staff read" on storage.objects; drop policy if exists "photos staff insert" on storage.objects;
  drop policy if exists "photos staff update" on storage.objects; drop policy if exists "photos staff delete" on storage.objects;
  drop function if exists public.set_role(uuid, text);
  alter table public.profiles drop column role cascade;
  drop function if exists public.is_staff(); drop function if exists public.is_admin();
end $$;
