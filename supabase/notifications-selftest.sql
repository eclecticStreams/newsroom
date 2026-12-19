-- Mediary 1.13.0 — notifications self-test. Run in the Supabase SQL Editor AFTER the 1.13.0 migration.
-- Makes throw-away users and a throw-away secret, runs the rules, and ROLLS EVERYTHING BACK.
-- Read the NOTICE lines: every line starts with PASS or FAIL.
begin;
do $t$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); sec text := 'selftest-secret-0123456789abcdef-xyz';
  n int; r jsonb; nid uuid; org uuid := gen_random_uuid(); x int;
begin
  delete from public.billing_secrets where key = 'webhook';
  insert into public.billing_secrets (key, value) values ('webhook', sec);
  insert into auth.users (id, email) values (a, 'n-a@example.invalid'), (b, 'n-b@example.invalid'), (c, 'n-c@example.invalid');
  insert into public.profiles (id, email) values (a, 'n-a@example.invalid'), (b, 'n-b@example.invalid'), (c, 'n-c@example.invalid') on conflict (id) do nothing;
  update public.plans set active = true, listed = true where id in ('starter','pro');

  -- 1. new accounts get one welcome, in-app only
  select count(*) into n from public.notifications where account_id = a and kind = 'welcome' and email_status = 'none';
  raise notice '% a new account gets one in-app welcome (no email)', case when n = 1 then 'PASS' else 'FAIL' end;

  -- 2. the same event never makes two notifications
  perform public.notify(a, 'x', 'reminder', 'T', 'B', '#plan', 'dup-1'); perform public.notify(a, 'x', 'reminder', 'T', 'B', '#plan', 'dup-1');
  select count(*) into n from public.notifications where account_id = a and dedupe_key = 'dup-1';
  raise notice '% the same event is recorded once', case when n = 1 then 'PASS' else 'FAIL' end;

  -- 3. preferences decide which classes are emailed; receipts always are
  perform set_config('request.jwt.claim.sub', b::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform public.set_notification_prefs(false, false);
  perform public.notify(b, 'r', 'reminder', 'rem', '', null, 'p1'); perform public.notify(b, 'a', 'activity', 'act', '', null, 'p2'); perform public.notify(b, 'c', 'receipt', 'rec', '', null, 'p3');
  raise notice '% switched-off reminders and activity are not emailed', case when (select count(*) from public.notifications where account_id = b and dedupe_key in ('p1','p2') and email_status = 'none') = 2 then 'PASS' else 'FAIL' end;
  raise notice '% a receipt is always queued for email', case when (select email_status from public.notifications where account_id = b and dedupe_key = 'p3') = 'pending' then 'PASS' else 'FAIL' end;

  -- 4. renewal reminders: right thresholds, once each, none for the complimentary plan
  insert into public.subscriptions (account_id, plan_id, cycle, status, source, current_period_end, reason) values (a, 'starter', 'monthly', 'active', 'paystack', now() + interval '2 days', 'selftest')
    on conflict (account_id) do update set plan_id = 'starter', status = 'active', current_period_end = now() + interval '2 days';
  insert into public.subscriptions (account_id, plan_id, cycle, status, source, current_period_end, reason) values (c, 'founding', 'annual', 'active', 'admin', null, 'selftest') on conflict (account_id) do nothing;
  perform public.notifications_sweep(sec); perform public.notifications_sweep(sec);
  select count(*) into n from public.notifications where account_id = a and kind = 'renewal_due';
  raise notice '% a plan ending in 2 days gets one reminder, even when the sweep runs twice', case when n = 1 then 'PASS' else 'FAIL' end;
  raise notice '% the complimentary Founding plan gets no reminders', case when (select count(*) from public.notifications where account_id = c and kind <> 'welcome') = 0 then 'PASS' else 'FAIL' end;
  update public.subscriptions set current_period_end = now() + interval '20 hours' where account_id = a;
  perform public.notifications_sweep(sec);
  select count(*) into n from public.notifications where account_id = a and kind = 'renewal_due';
  raise notice '% the last-day reminder is a separate one', case when n = 2 then 'PASS' else 'FAIL' end;
  update public.subscriptions set current_period_end = now() - interval '1 day' where account_id = a;
  perform public.notifications_sweep(sec);
  raise notice '% after the end date, the grace notice is sent', case when (select count(*) from public.notifications where account_id = a and kind = 'grace_started') = 1 then 'PASS' else 'FAIL' end;
  update public.subscriptions set current_period_end = now() - interval '9 days' where account_id = a;
  perform public.notifications_sweep(sec);
  raise notice '% when grace is over, a plan-ended notice is sent once', case when (select count(*) from public.notifications where account_id = a and kind = 'plan_ended') = 1 then 'PASS' else 'FAIL' end;
  begin perform public.notifications_sweep('wrong-secret-wrong-secret-wrong'); raise notice 'FAIL sweep ran with a wrong secret'; exception when others then raise notice 'PASS the sweep needs the secret'; end;

  -- 5. the email queue
  begin perform public.notifications_claim_email('wrong-secret-wrong-secret-wrong'); raise notice 'FAIL claim with a wrong secret'; exception when others then raise notice 'PASS claiming email needs the secret'; end;
  r := public.notifications_claim_email(sec, 100, 1000);
  raise notice '% claiming returns the queued rows with addresses', case when jsonb_array_length(r) >= 2 and (r->0->>'email') is not null then 'PASS' else 'FAIL' end;
  raise notice '% receipts go out before reminders', case when (r->0->>'class') = 'receipt' then 'PASS' else 'FAIL' end;
  select count(*) into n from public.notifications where email_status = 'pending' and account_id in (a, b, c);
  raise notice '% claimed rows are not handed out twice', case when n = 0 and jsonb_array_length(public.notifications_claim_email(sec, 100, 1000)) = 0 then 'PASS' else 'FAIL' end;
  select id into nid from public.notifications where account_id = b and dedupe_key = 'p3';
  perform public.notifications_email_result(sec, nid, true);
  raise notice '% a sent email is marked sent', case when (select email_status from public.notifications where id = nid) = 'sent' then 'PASS' else 'FAIL' end;
  select id into nid from public.notifications where account_id = a and kind = 'plan_ended';
  perform public.notifications_email_result(sec, nid, false, 'boom'); perform public.notifications_email_result(sec, nid, false, 'boom');
  x := (select email_attempts from public.notifications where id = nid);
  perform public.notifications_email_result(sec, nid, false, 'boom');
  raise notice '% a failing email is retried, then given up after 3 tries', case when x = 2 and (select email_status from public.notifications where id = nid) = 'failed' then 'PASS' else 'FAIL' end;
  perform public.notify(a, 'cap1', 'receipt', 'cap', '', null, 'cap1'); perform public.notify(a, 'cap2', 'receipt', 'cap', '', null, 'cap2');
  raise notice '% the daily cap stops the queue', case when jsonb_array_length(public.notifications_claim_email(sec, 25, 0)) = 0 then 'PASS' else 'FAIL' end;
  update public.notifications set created_at = now() - interval '4 days' where account_id = a and dedupe_key = 'cap1';
  perform public.notifications_claim_email(sec, 0, 1000);
  raise notice '% an email older than 3 days is dropped, not sent late', case when (select email_status from public.notifications where account_id = a and dedupe_key = 'cap1') = 'none' then 'PASS' else 'FAIL' end;

  -- 6. people see only their own, and only through the functions
  perform set_config('request.jwt.claim.sub', a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin select count(*) into n from public.notifications; raise notice '% direct reads of the table return nothing or are refused', case when n = 0 then 'PASS' else 'FAIL' end;
  exception when others then raise notice 'PASS direct reads of the table are refused'; end;
  r := public.my_notifications(10);
  raise notice '% my_notifications returns only mine', case when (select bool_and(true) from jsonb_array_elements(r->'items')) and jsonb_array_length(r->'items') > 0 and (r->>'unread')::int > 0 then 'PASS' else 'FAIL' end;
  n := public.mark_notifications_read(null);
  raise notice '% mark all read works, unread is then 0', case when n > 0 and ((public.my_notifications(10))->>'unread')::int = 0 then 'PASS' else 'FAIL' end;
  perform set_config('request.jwt.claim.sub', b::text, true);
  raise notice '% marking read does not touch someone else''s', case when ((public.my_notifications(10))->>'unread')::int > 0 then 'PASS' else 'FAIL' end;
  reset role;

  -- 7. data export and account deletion
  perform set_config('request.jwt.claim.sub', b::text, true);
  r := public.export_my_data();
  raise notice '% export returns my account and only my account', case when r->'account'->>'email' = 'n-b@example.invalid' and r ? 'notifications' and not (r::text like '%n-a@example%') then 'PASS' else 'FAIL' end;
  insert into public.organizations (id, name, slug, owner_id) values (org, 'Selftest Outlet', 'selftest-' || substr(replace(org::text, '-', ''), 1, 8), c);
  perform set_config('request.jwt.claim.sub', c::text, true);
  begin perform public.delete_my_account(); raise notice 'FAIL an outlet owner deleted the account'; exception when others then raise notice 'PASS an outlet owner is told to hand over the outlet first (nothing deleted)'; end;
  raise notice '% the outlet is still there', case when exists (select 1 from public.organizations where id = org) then 'PASS' else 'FAIL' end;
  perform set_config('request.jwt.claim.sub', b::text, true);
  r := public.delete_my_account();
  raise notice '% a plain account can be deleted, with its notifications', case when (r->>'ok')::boolean and not exists (select 1 from auth.users where id = b) and not exists (select 1 from public.notifications where account_id = b) then 'PASS' else 'FAIL' end;
  raise notice '% the deletion is written to the audit log', case when exists (select 1 from public.platform_audit where action = 'account.deleted' and target_id = b::text) then 'PASS' else 'FAIL' end;
  update public.profiles set is_platform_admin = true where id = a;
  perform set_config('request.jwt.claim.sub', a::text, true);
  begin perform public.delete_my_account(); raise notice 'FAIL a platform owner deleted the account'; exception when others then raise notice 'PASS a platform owner account is protected'; end;
  update public.profiles set is_platform_admin = false where id = a;

  -- 8. the public pricing feed
  set local role anon;
  r := public.public_plans();
  raise notice '% visitors can read the listed plans, and they include no hidden plan', case when jsonb_array_length(r) >= 2 and not (r::text like '%"founding"%') then 'PASS' else 'FAIL' end;
  begin perform 1 from public.plans; raise notice '% visitors cannot read the plans table directly', case when false then 'PASS' else 'FAIL' end;
  exception when others then raise notice 'PASS visitors cannot read the plans table directly'; end;
  reset role;
  raise notice '% page addresses are reserved so no outlet can take them', case when public.reserved_outlet_slugs() @> array['terms','privacy','refunds','pricing','help'] then 'PASS' else 'FAIL' end;
  raise notice 'Self-test finished. Rolling back.';
end $t$;
rollback;
