-- Mediary 1.19.0 — server-side paging self-test. Run in the Supabase SQL Editor AFTER the 1.19.0 migration.
-- Makes throw-away users, outlets, payments and activity, checks the page functions, and ROLLS EVERYTHING BACK. Every NOTICE line starts with PASS or FAIL.
begin;
create or replace function pg_temp.as_(u uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u::text, true); perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
do $t$
declare
  adm uuid := gen_random_uuid(); reg uuid := gen_random_uuid(); u uuid; o uuid; i int; x jsonb; y jsonb; ms bigint := (extract(epoch from now()) * 1000)::bigint; base int; ids text[]; ok boolean;
begin
  insert into auth.users (id, email) values (adm, 'pg-adm-' || adm || '@example.invalid'), (reg, 'pg-reg-' || reg || '@example.invalid');
  insert into public.profiles (id, email, display_name) values (adm, 'pg-adm-' || adm || '@example.invalid', 'Pager Admin'), (reg, 'pg-reg-' || reg || '@example.invalid', 'Pager Regular') on conflict (id) do nothing;
  update public.profiles set is_platform_admin = true, display_name = 'Pager Admin' where id = adm; update public.profiles set display_name = 'Pager Regular' where id = reg;
  -- 12 outlets "PGZ 01".."PGZ 12", each owned by its own person; stories grow with the number; PGZ 03 is suspended
  set local session_replication_role = replica;   -- the plan's monthly story limit is not what this test is about
  for i in 1..12 loop
    u := gen_random_uuid(); o := gen_random_uuid();
    insert into auth.users (id, email) values (u, 'pgz' || lpad(i::text, 2, '0') || '-' || u || '@example.invalid');
    insert into public.profiles (id, email, display_name, created_at) values (u, 'pgz' || lpad(i::text, 2, '0') || '-' || u || '@example.invalid', 'Pgz Person ' || i, now() - (13 - i) * interval '1 hour') on conflict (id) do nothing;
    insert into public.organizations (id, name, slug, created_by, owner_id, created_at) values (o, 'PGZ ' || lpad(i::text, 2, '0'), 'pgz-' || lpad(i::text, 2, '0') || '-' || substr(md5(o::text), 1, 6), u, u, now() - (13 - i) * interval '1 hour');
    insert into public.memberships (org_id, user_id, role) values (o, u, 'owner');
    insert into public.stories (org_id, id, headline, status, created_ms, updated_ms, author_id, slug) select o, 's' || g, 'Story ' || g, 'draft', ms, ms, u, 'pgz-' || i || '-s' || g from generate_series(1, i) g;
    update public.profiles set display_name = 'Pgz Person ' || i, created_at = now() - (13 - i) * interval '1 hour' where id = u;
    if i = 3 then update public.organizations set status = 'suspended' where id = o; end if;
  end loop;
  set local session_replication_role = origin;
  -- payments
  for i in 1..9 loop
    insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, reference, status, created_at) values (reg, 'pg-reg@example.invalid', 'starter', 'monthly', 'new', 250000, 'PGPAY-' || lpad(i::text, 3, '0'),
      case when i <= 5 then 'success' when i <= 7 then 'failed' when i = 8 then 'review' else 'pending' end, now() - (10 - i) * interval '1 minute');
  end loop;
  -- activity
  perform pg_temp.as_(adm);
  for i in 1..14 loop perform public.platform_log('outlet.note', 'outlet', 'pgz', 'PGZ marker ' || i, jsonb_build_object('summary', 'pagingtest ' || i)); end loop;

  -- A. only a platform owner
  perform pg_temp.as_(reg);
  begin perform public.platform_outlets_page('', '', 'new', 10, 0); raise notice 'FAIL a normal user read the outlet list'; exception when others then raise notice 'PASS a normal user cannot read the outlet page'; end;
  begin perform public.platform_users_page('', '', 10, 0); raise notice 'FAIL a normal user read people'; exception when others then raise notice 'PASS a normal user cannot read the people page'; end;
  begin perform public.platform_accounts_page('', 10, 0); raise notice 'FAIL a normal user read accounts'; exception when others then raise notice 'PASS a normal user cannot read the accounts page'; end;
  begin perform public.platform_payments_page('all', '', 10, 0); raise notice 'FAIL a normal user read payments'; exception when others then raise notice 'PASS a normal user cannot read the payments page'; end;
  begin perform public.platform_audit_page('', 10, 0); raise notice 'FAIL a normal user read activity'; exception when others then raise notice 'PASS a normal user cannot read the activity page'; end;
  begin perform public.platform_overview_lists(); raise notice 'FAIL a normal user read the overview lists'; exception when others then raise notice 'PASS a normal user cannot read the overview lists'; end;
  begin perform public.platform_outlet_one(o); raise notice 'FAIL a normal user read one outlet'; exception when others then raise notice 'PASS a normal user cannot read one outlet'; end;
  set local role authenticated;
  begin perform public.platform_outlet_row(o); raise notice 'FAIL the internal helper is callable'; exception when insufficient_privilege then raise notice 'PASS the internal outlet helper cannot be called directly'; end;
  reset role;

  perform pg_temp.as_(adm);
  -- B. outlets
  x := public.platform_outlets_page('pgz ', '', 'name', 5, 0);
  raise notice '% outlets: total counts all matches (12), page holds 5', case when (x->>'total')::int = 12 and jsonb_array_length(x->'rows') = 5 then 'PASS' else 'FAIL ' || (x->>'total') end;
  raise notice '% outlets sorted by name: first is PGZ 01', case when x->'rows'->0->>'name' = 'PGZ 01' and x->'rows'->4->>'name' = 'PGZ 05' then 'PASS' else 'FAIL' end;
  y := public.platform_outlets_page('pgz ', '', 'name', 5, 10);
  raise notice '% the last page holds the remaining 2 and the total is unchanged', case when jsonb_array_length(y->'rows') = 2 and (y->>'total')::int = 12 and y->'rows'->1->>'name' = 'PGZ 12' then 'PASS' else 'FAIL' end;
  y := public.platform_outlets_page('pgz ', '', 'name', 5, 500);
  raise notice '% a page past the end is empty, not an error', case when jsonb_array_length(y->'rows') = 0 and (y->>'total')::int = 12 then 'PASS' else 'FAIL' end;
  y := public.platform_outlets_page('pgz ', '', 'stories', 3, 0);
  raise notice '% sorted by most stories: PGZ 12 (12 stories) first', case when y->'rows'->0->>'name' = 'PGZ 12' and (y->'rows'->0->>'stories')::int = 12 and y->'rows'->2->>'name' = 'PGZ 10' then 'PASS' else 'FAIL' end;
  y := public.platform_outlets_page('pgz ', '', 'new', 3, 0);
  raise notice '% newest first by default', case when y->'rows'->0->>'name' = 'PGZ 12' then 'PASS' else 'FAIL' end;
  y := public.platform_outlets_page('pgz ', 'suspended', 'new', 10, 0);
  raise notice '% the status filter finds only the suspended outlet', case when (y->>'total')::int = 1 and y->'rows'->0->>'name' = 'PGZ 03' then 'PASS' else 'FAIL' end;
  y := public.platform_outlets_page('PGZ 07', '', 'new', 10, 0);
  raise notice '% search is not case sensitive and matches the name', case when (y->>'total')::int = 1 and y->'rows'->0->>'name' = 'PGZ 07' then 'PASS' else 'FAIL' end;
  y := public.platform_outlets_page('pgz09-', '', 'new', 10, 0);
  raise notice '% search matches the owner''s email', case when (y->>'total')::int = 1 and y->'rows'->0->>'name' = 'PGZ 09' then 'PASS' else 'FAIL' end;
  y := public.platform_outlets_page('%', '', 'new', 10, 0);
  raise notice '% a percent sign in the search is just a character, not a wildcard', case when (y->>'total')::int = 0 then 'PASS' else 'FAIL' end;
  y := public.platform_outlets_page('pgz ', '', 'new', 100000, -5);
  raise notice '% silly page sizes and offsets are clamped (12 rows, no error)', case when jsonb_array_length(y->'rows') = 12 then 'PASS' else 'FAIL' end;
  y := public.platform_outlet_one((select id from public.organizations where name = 'PGZ 05'));
  raise notice '% one outlet has the same shape as the list rows', case when y->>'name' = 'PGZ 05' and (y->>'stories')::int = 5 and y ? 'usage' and y ? 'eff_limits' and y ? 'owner_email' then 'PASS' else 'FAIL' end;
  x := public.platform_outlets_page('PGZ 05', '', 'new', 10, 0);
  raise notice '% list rows and the single-outlet function agree', case when x->'rows'->0 = y then 'PASS' else 'FAIL' end;
  -- C. people
  x := public.platform_users_page('pgz person', '', 4, 0);
  raise notice '% people: total 12 matches, page of 4, newest first', case when (x->>'total')::int = 12 and jsonb_array_length(x->'rows') = 4 and x->'rows'->0->>'name' = 'Pgz Person 12' then 'PASS' else 'FAIL' end;
  x := public.platform_users_page('PGZ 04', '', 10, 0);
  raise notice '% people can be found by the name of their outlet', case when (x->>'total')::int = 1 and x->'rows'->0->>'name' = 'Pgz Person 4' and jsonb_array_length(x->'rows'->0->'outlets') = 1 then 'PASS' else 'FAIL' end;
  x := public.platform_users_page('pager', 'owners', 10, 0);
  raise notice '% the Platform owners filter works', case when (x->>'total')::int = 1 and x->'rows'->0->>'name' = 'Pager Admin' then 'PASS' else 'FAIL' end;
  x := public.platform_users_page('pager regular', 'none', 10, 0);
  raise notice '% the Not in any outlet filter works', case when (x->>'total')::int = 1 and x->'rows'->0->>'name' = 'Pager Regular' then 'PASS' else 'FAIL' end;
  update public.profiles set suspended = true where id = reg;
  x := public.platform_users_page('pager', 'suspended', 10, 0);
  raise notice '% the Suspended filter works', case when (x->>'total')::int = 1 and x->'rows'->0->>'name' = 'Pager Regular' then 'PASS' else 'FAIL' end;
  -- D. accounts
  x := public.platform_accounts_page('pgz person', 5, 0);
  raise notice '% accounts: total 12, page of 5, each row carries its plan', case when (x->>'total')::int = 12 and jsonb_array_length(x->'rows') = 5 and x->'rows'->0->'account'->>'plan_id' is not null then 'PASS' else 'FAIL' end;
  x := public.platform_accounts_page('pgz person', 5, 10);
  raise notice '% accounts: last page has 2 rows', case when jsonb_array_length(x->'rows') = 2 then 'PASS' else 'FAIL' end;
  x := public.platform_accounts_page('pg-reg-', 5, 0);
  raise notice '% accounts: search by email', case when (x->>'total')::int = 1 then 'PASS' else 'FAIL' end;
  -- E. payments
  x := public.platform_payments_page('all', 'pgpay-', 4, 0);
  raise notice '% payments: total 9, page of 4, newest first', case when (x->>'total')::int = 9 and jsonb_array_length(x->'rows') = 4 and x->'rows'->0->>'reference' = 'PGPAY-009' then 'PASS' else 'FAIL' end;
  x := public.platform_payments_page('paid', 'pgpay-', 10, 0);
  raise notice '% payments: Paid filter = 5', case when (x->>'total')::int = 5 and jsonb_array_length(x->'rows') = 5 then 'PASS' else 'FAIL' end;
  x := public.platform_payments_page('failed', 'pgpay-', 10, 0);
  raise notice '% payments: Failed filter = 2', case when (x->>'total')::int = 2 then 'PASS' else 'FAIL' end;
  x := public.platform_payments_page('review', 'pgpay-', 10, 0);
  raise notice '% payments: Review filter = 1 and the row can be settled (has id and status review)', case when (x->>'total')::int = 1 and x->'rows'->0->>'status' = 'review' and x->'rows'->0->>'id' is not null then 'PASS' else 'FAIL' end;
  x := public.platform_payments_page('all', 'PGPAY-003', 10, 0);
  raise notice '% payments: search by reference ignores case', case when (x->>'total')::int = 1 and x->'rows'->0->>'plan_name' is not null then 'PASS' else 'FAIL' end;
  x := public.platform_payments_page('all', 'pgpay-', 4, 8);
  raise notice '% payments: page 3 holds the oldest 1', case when jsonb_array_length(x->'rows') = 1 and x->'rows'->0->>'reference' = 'PGPAY-001' then 'PASS' else 'FAIL' end;
  -- F. activity
  x := public.platform_audit_page('pgz marker', 5, 0);
  raise notice '% activity: total 14, page of 5, newest first', case when (x->>'total')::int = 14 and jsonb_array_length(x->'rows') = 5 and x->'rows'->0->>'target_name' = 'PGZ marker 14' then 'PASS' else 'FAIL' end;
  x := public.platform_audit_page('pagingtest 7', 5, 0);
  raise notice '% activity: search looks inside the details', case when (x->>'total')::int = 1 and x->'rows'->0->>'target_name' = 'PGZ marker 7' then 'PASS' else 'FAIL' end;
  x := public.platform_audit_page('pgz marker', 5, 10);
  raise notice '% activity: last page has 4 rows', case when jsonb_array_length(x->'rows') = 4 then 'PASS' else 'FAIL' end;
  -- G. overview
  update public.organizations set limits = jsonb_build_object('max_stories', 10) where name = 'PGZ 10';
  x := public.platform_overview_lists();
  raise notice '% overview: busiest outlets are the 5 with most stories', case when jsonb_array_length(x->'top') = 5 and x->'top'->0->>'stories' is not null then 'PASS' else 'FAIL' end;
  raise notice '% overview: the suspended outlet is listed and counted', case when (x->>'suspended_n')::int >= 1 and exists (select 1 from jsonb_array_elements(x->'suspended') e where e->>'name' = 'PGZ 03') then 'PASS' else 'FAIL' end;
  raise notice '% overview: an outlet with 10 stories on a limit of 10 is "near a limit"', case when exists (select 1 from jsonb_array_elements(x->'near') e where e->>'name' = 'PGZ 10') and (x->>'near_n')::int >= 1 then 'PASS' else 'FAIL' end;
  raise notice '% overview: a new outlet is not "idle" (needs 7 days of age)', case when not exists (select 1 from jsonb_array_elements(x->'idle') e where e->>'name' = 'PGZ 05') then 'PASS' else 'FAIL' end;
  raise notice '% overview lists stay small (at most 20 per list)', case when jsonb_array_length(x->'suspended') <= 20 and jsonb_array_length(x->'idle') <= 20 and jsonb_array_length(x->'near') <= 20 then 'PASS' else 'FAIL' end;
end $t$;
rollback;
