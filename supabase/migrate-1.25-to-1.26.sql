-- Mediary 1.25.0 -> 1.26.0 : the Mediary meme library (run once in the Supabase SQL editor; safe to run again).
-- Outlets never read these tables directly: everything goes through the functions below, which check who is asking.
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
