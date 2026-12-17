-- Mediary 1.10.0 — Plans, entitlements, usage limits and template access (Owner Console + database enforcement).
-- Safe to run more than once: nothing is dropped or deleted, and the first-time seed (plans + grandfathering) runs only once.
-- Run the earlier migrate-… files first if you have not (…, 1.7→1.8 none, 1.8→1.9). Run it in the Supabase SQL Editor (no extra keys needed).
-- Everything is one transaction: if any statement fails, nothing is changed.
begin;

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

commit;
