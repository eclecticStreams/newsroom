-- ===== Mediary 1.19.0 — server-side paging for the Owner Console lists.
-- Safe to run more than once. Nothing is dropped or deleted. Run it in the Supabase SQL Editor (no extra keys needed). =====
-- Before this, each Owner Console list (Outlets, People, Accounts, Payments, Activity) downloaded everything and the app sliced it. Now the database filters,
-- sorts and returns ONE page plus the total, so the lists stay fast with thousands of rows. Every function checks for a platform owner itself.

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
