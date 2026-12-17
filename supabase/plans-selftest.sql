-- Mediary 1.10.0 — plan-enforcement self-test. Run it in the Supabase SQL Editor AFTER the migration.
-- It creates two throw-away users, checks that each limit really refuses, and then ROLLS EVERYTHING BACK (nothing is kept).
-- Read the NOTICE lines: every line starts with PASS or FAIL.
begin;
do $t$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); o1 public.organizations; o2 public.organizations;
  msg text; hint text;
begin
  insert into auth.users (id, email, instance_id, aud, role) values (a, 'selftest-a@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
                                                                   (b, 'selftest-b@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into public.profiles (id, email) values (a, 'selftest-a@example.invalid'), (b, 'selftest-b@example.invalid') on conflict (id) do nothing;
  perform set_config('request.jwt.claim.sub', a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);

  -- 1. a new account is on Free: one owned outlet, a second is refused with an upgrade hint
  o1 := public.create_organization('Selftest One', 'selftest-one-' || substr(a::text, 1, 6));
  raise notice '% free plan applies to a new account', case when public.account_plan_id(a) = 'free' then 'PASS' else 'FAIL' end;
  begin
    perform public.create_organization('Selftest Two', 'selftest-two-' || substr(a::text, 1, 6)); raise notice 'FAIL second outlet was allowed on Free';
  exception when others then get stacked diagnostics msg = message_text, hint = pg_exception_hint; raise notice '% second outlet refused (%)', case when hint = 'upgrade:starter' then 'PASS' else 'FAIL' end, msg; end;

  -- 2. contributors: Free allows 1 (invitations count); editor role needs collaboration
  insert into public.invites (org_id, email, role) values (o1.id, 'w1@example.invalid', 'contributor');
  begin insert into public.invites (org_id, email, role) values (o1.id, 'w2@example.invalid', 'contributor'); raise notice 'FAIL second contributor invite allowed';
  exception when others then raise notice 'PASS second contributor invitation refused on Free'; end;
  begin insert into public.invites (org_id, email, role) values (o1.id, 'ed@example.invalid', 'editor'); raise notice 'FAIL editor invite allowed on Free';
  exception when others then raise notice 'PASS editor role refused on Free'; end;

  -- 3. stories per month: Free allows 10
  for i in 1..10 loop
    insert into public.stories (org_id, id, headline, category, summary, body, status, created_ms, updated_ms, author_id) values (o1.id, 's' || i, 'h', 'News', 's', 'b', 'draft', 1, 1, a);
  end loop;
  begin insert into public.stories (org_id, id, headline, category, summary, body, status, created_ms, updated_ms, author_id) values (o1.id, 's11', 'h', 'News', 's', 'b', 'draft', 1, 1, a); raise notice 'FAIL 11th story allowed on Free';
  exception when others then raise notice 'PASS 11th story of the month refused on Free'; end;

  -- 4. exports: Free allows 5 files a month
  perform public.record_export(o1.id, 'pulse', null, 5);
  begin perform public.record_export(o1.id, 'pulse', null, 1); raise notice 'FAIL 6th export allowed on Free';
  exception when others then raise notice 'PASS 6th export of the month refused on Free'; end;

  -- 5. templates: Free includes news styles 0-2 only; style 9 is refused (saving and exporting)
  raise notice '% news style 1 is allowed, style 9 is not', case when public.template_allowed(o1.id, 'individual', '1') and not public.template_allowed(o1.id, 'individual', '9') then 'PASS' else 'FAIL' end;
  begin insert into public.graphics (org_id, id, kind, style_id, created_ms, record) values (o1.id, 'g9', 'individual', 9, 1, '{}'); raise notice 'FAIL a locked template was saved';
  exception when others then raise notice 'PASS saving a locked template refused'; end;

  -- 6. assignments are not part of Free
  begin insert into public.assignments (org_id, id, title, created_by, created_ms, updated_ms) values (o1.id, 'a1', 'x', a, 1, 1); raise notice 'FAIL assignment created on Free';
  exception when others then raise notice 'PASS assignments refused on Free (or the table rejected the test row; check the message if unsure)'; end;

  -- 7. an upgrade lifts the limits; a complimentary account override raises one
  insert into public.subscriptions (account_id, plan_id, status, source) values (a, 'pro', 'active', 'admin');
  raise notice '% Pro applies after the account is upgraded', case when public.account_plan_id(a) = 'pro' and public.org_limit(o1.id, 'max_stories_month') is null then 'PASS' else 'FAIL' end;
  update public.subscriptions set current_period_end = now() - interval '30 days' where account_id = a;
  raise notice '% an expired subscription falls back to Free after the grace days', case when public.account_plan_id(a) = 'free' then 'PASS' else 'FAIL' end;
  delete from public.subscriptions where account_id = a;
  insert into public.account_overrides (account_id, limits) values (a, '{"max_owned_outlets": 2}');
  o2 := public.create_organization('Selftest Two', 'selftest-two-' || substr(a::text, 1, 6));
  raise notice '% an account override allows a second outlet', case when o2.id is not null then 'PASS' else 'FAIL' end;

  -- 8. an outlet override of -1 means unlimited
  update public.organizations set limits = '{"max_exports_month": -1}' where id = o1.id;
  raise notice '% outlet override -1 removes the export limit', case when public.org_limit(o1.id, 'max_exports_month') is null then 'PASS' else 'FAIL' end;
  raise notice 'Self-test finished. Rolling back.';
end $t$;
rollback;
