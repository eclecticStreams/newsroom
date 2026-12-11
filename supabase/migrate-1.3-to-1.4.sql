-- Mediary v1.3 -> v1.4 (public newsroom). Additive and safe to re-run; nothing is dropped or rewritten.
-- Run ONCE in the Supabase SQL Editor, then run schema.sql (it replaces create_organization with the reserved-address check).

-- 1. Outlet addresses become public web addresses (yourdomain.com/<address>), so a few names are kept for the platform.
create or replace function public.reserved_outlet_slugs() returns text[]
language sql immutable as $$
  select array['app','api','article','articles','assets','static','admin','administrator','www','mediary','login','signin','signup','sign-in','sign-up',
               'register','account','accounts','settings','dashboard','help','support','about','contact','terms','privacy','billing','pricing','status',
               'blog','news','story','stories','category','categories','search','feed','rss','sitemap','robots','favicon','public','private','null','undefined','new']
$$;

-- 2. Indexes for the public pages (published stories only).
create index if not exists stories_public_category on public.stories (org_id, category, pub_date desc) where status = 'published';
create index if not exists stories_public_slug on public.stories (slug) where status = 'published';

-- 3. The anonymous role (website visitors) may read only named columns: no account ids, no internal fields.
revoke all on all tables in schema public from anon;   -- visitors start from nothing (some projects give anon every new table), then get back only what is granted below
grant select on public.organizations, public.stories, public.settings to authenticated;
grant select (id, name, slug, created_at) on public.organizations to anon;
grant select (org_id, id, headline, category, summary, body, photo_url, pub_date, source, url, byline, author_name, tags, seo_title, seo_description,
              frontpage_eligible, published_ms, status, link_mode, slug, created_ms, updated_ms) on public.stories to anon;
grant select (org_id, key, value, updated_ms) on public.settings to anon;

-- 4. Report (changes nothing): outlets that already use a reserved address. Their pages would not be reachable on the public site.
--    An owner can ask the platform admin to rename them; new outlets can no longer pick these names.
select id, name, slug as "outlet address that is now reserved" from public.organizations where slug = any (public.reserved_outlet_slugs());
