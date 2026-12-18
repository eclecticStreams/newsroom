-- Mediary 1.12.0 — billing self-test. Run it in the Supabase SQL Editor AFTER the migration.
-- It makes two throw-away users and a throw-away payment secret, runs the money rules, and ROLLS EVERYTHING BACK (nothing is kept, your real secret is untouched).
-- Read the NOTICE lines: every line starts with PASS or FAIL.
begin;
do $t$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); r jsonb; r2 jsonb; ref text; ref2 text; msg text; n int; sec text := 'selftest-secret-0123456789abcdef-xyz';
  s public.subscriptions; end1 timestamptz; amt bigint; sp record;
begin
  delete from public.billing_secrets where key = 'webhook';       -- only inside this rolled-back test
  insert into public.billing_secrets (key, value) values ('webhook', sec);
  insert into auth.users (id, email, instance_id, aud, role) values (a, 'bill-a@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
                                                                   (b, 'bill-b@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into public.profiles (id, email) values (a, 'bill-a@example.invalid'), (b, 'bill-b@example.invalid') on conflict (id) do nothing;
  update public.plans set active = true, listed = true where id in ('starter','pro');
  perform set_config('request.jwt.claim.sub', a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);

  -- 1. checkout: the amount comes from the plan row; a free plan, a hidden plan and a bad cycle are refused
  select price_monthly_kobo into amt from public.plans where id = 'starter';
  r := public.billing_start_checkout('starter', 'monthly'); ref := r->>'reference';
  raise notice '% checkout records a pending payment for the plan price (% kobo)', case when (r->>'amount_kobo')::bigint = amt and amt > 0 and r->>'kind' = 'new' then 'PASS' else 'FAIL' end, r->>'amount_kobo';
  begin perform public.billing_start_checkout('free', 'monthly'); raise notice 'FAIL free plan was sold'; exception when others then raise notice 'PASS the free plan cannot be bought'; end;
  begin perform public.billing_start_checkout('founding', 'monthly'); raise notice 'FAIL hidden Founding plan was sold'; exception when others then raise notice 'PASS the hidden Founding plan cannot be bought'; end;
  begin perform public.billing_start_checkout('starter', 'weekly'); raise notice 'FAIL bad cycle accepted'; exception when others then raise notice 'PASS a bad billing cycle is refused'; end;

  -- 2. the confirmation function: wrong secret, wrong amount, not paid, unknown reference
  begin perform public.billing_confirm_payment('wrong-secret-wrong-secret-wrong', ref, amt, 'NGN', 'success'); raise notice 'FAIL wrong secret accepted';
  exception when others then raise notice 'PASS a wrong secret is refused'; end;
  begin perform public.billing_confirm_payment(null, ref, amt, 'NGN', 'success'); raise notice 'FAIL empty secret accepted';
  exception when others then raise notice 'PASS an empty secret is refused'; end;
  r2 := public.billing_confirm_payment(sec, ref, amt - 100, 'NGN', 'success');
  raise notice '% a payment of the wrong amount is held for review and does not activate', case when r2->>'status' = 'review' and public.account_plan_id(a) = 'free' then 'PASS' else 'FAIL' end;
  r2 := public.billing_confirm_payment(sec, 'MED-DOESNOTEXIST', amt, 'NGN', 'success');
  raise notice '% an unknown reference activates nothing', case when r2->>'status' = 'unknown' then 'PASS' else 'FAIL' end;
  r := public.billing_start_checkout('starter', 'monthly'); ref := r->>'reference';
  r2 := public.billing_confirm_payment(sec, ref, amt, 'NGN', 'failed');
  raise notice '% a failed payment is recorded and activates nothing', case when r2->>'status' = 'failed' and public.account_plan_id(a) = 'free' then 'PASS' else 'FAIL' end;

  -- 3. a verified payment activates the plan, once
  r := public.billing_start_checkout('starter', 'monthly'); ref := r->>'reference';
  r2 := public.billing_confirm_payment(sec, ref, amt, 'NGN', 'success', 'card');
  select * into s from public.subscriptions where account_id = a; end1 := s.current_period_end;
  raise notice '% a verified payment activates Starter for about a month with a receipt (%)', case when r2->>'status' = 'success' and public.account_plan_id(a) = 'starter' and s.status = 'active' and s.source = 'paystack'
    and end1 between now() + interval '27 days' and now() + interval '32 days' and r2->>'receipt_no' like 'MED-%' then 'PASS' else 'FAIL' end, r2->>'receipt_no';
  r2 := public.billing_confirm_payment(sec, ref, amt, 'NGN', 'success', 'card');
  select * into s from public.subscriptions where account_id = a;
  raise notice '% the same payment sent again (webhook replay) changes nothing', case when (r2->>'duplicate')::boolean and s.current_period_end = end1 then 'PASS' else 'FAIL' end;
  select count(*) into n from public.payments where account_id = a and status = 'success';
  raise notice '% exactly one successful payment and one receipt exist', case when n = 1 and (select count(distinct receipt_no) from public.payments where account_id = a and receipt_no is not null) = 1 then 'PASS' else 'FAIL' end;

  -- 4. renewing early adds a month on top of the remaining time
  r := public.billing_start_checkout('starter', 'monthly'); ref := r->>'reference';
  raise notice '% buying the same plan again is a renewal', case when r->>'kind' = 'renewal' then 'PASS' else 'FAIL' end;
  perform public.billing_confirm_payment(sec, ref, amt, 'NGN', 'success');
  select * into s from public.subscriptions where account_id = a;
  raise notice '% an early renewal extends from the current end date, losing no time', case when s.current_period_end between end1 + interval '27 days' and end1 + interval '32 days' then 'PASS' else 'FAIL' end;

  -- 5. upgrade applies at once; a downgrade is only scheduled
  select price_annual_kobo into amt from public.plans where id = 'pro';
  r := public.billing_start_checkout('pro', 'annual'); ref := r->>'reference';
  raise notice '% choosing a higher plan is an upgrade at the annual price', case when r->>'kind' = 'upgrade' and (r->>'amount_kobo')::bigint = amt then 'PASS' else 'FAIL' end;
  r2 := public.billing_confirm_payment(sec, ref, amt, 'NGN', 'success');
  raise notice '% Pro applies right after the upgrade payment', case when public.account_plan_id(a) = 'pro' then 'PASS' else 'FAIL' end;
  r := public.billing_start_checkout('starter', 'monthly');
  select * into s from public.subscriptions where account_id = a;
  raise notice '% choosing a lower plan charges nothing and is scheduled; Pro stays until the period ends', case when (r->>'scheduled')::boolean and s.pending_plan_id = 'starter' and public.account_plan_id(a) = 'pro'
    and (select count(*) from public.payments where account_id = a and status = 'pending') = 0 then 'PASS' else 'FAIL' end;
  update public.subscriptions set current_period_end = now() - interval '1 day' where account_id = a;
  raise notice '% after the period ends the scheduled lower plan applies (inside the grace days)', case when public.account_plan_id(a) = 'starter' then 'PASS' else 'FAIL' end;
  update public.subscriptions set current_period_end = now() - interval '8 days' where account_id = a;
  raise notice '% after the grace days the account is on Free (content is kept)', case when public.account_plan_id(a) = 'free' then 'PASS' else 'FAIL' end;
  r := public.my_billing();
  raise notice '% the billing page reports the subscription as expired', case when r->'subscription'->>'status' = 'expired' then 'PASS' else 'FAIL' end;

  -- 6. an expired account can pay again and gets a fresh period; cancel keeps access to the end, with no grace
  select price_monthly_kobo into amt from public.plans where id = 'pro';
  r := public.billing_start_checkout('pro', 'monthly'); ref := r->>'reference';
  raise notice '% after expiry a purchase starts fresh', case when r->>'kind' = 'new' then 'PASS' else 'FAIL' end;
  perform public.billing_confirm_payment(sec, ref, amt, 'NGN', 'success');
  perform public.billing_cancel();
  select * into s from public.subscriptions where account_id = a;
  raise notice '% cancelling keeps Pro until the period ends', case when s.status = 'cancelled' and public.account_plan_id(a) = 'pro' then 'PASS' else 'FAIL' end;
  perform public.billing_resume();
  select * into s from public.subscriptions where account_id = a;
  raise notice '% a cancellation can be undone while the period runs', case when s.status = 'active' and s.cancelled_at is null then 'PASS' else 'FAIL' end;
  perform public.billing_cancel();
  update public.subscriptions set current_period_end = now() - interval '1 hour' where account_id = a;
  raise notice '% a cancelled plan has no grace: Free once the paid period is over', case when public.account_plan_id(a) = 'free' then 'PASS' else 'FAIL' end;

  -- 7. complimentary access cannot be bought over, and one person cannot see or touch another's payments
  perform set_config('request.jwt.claim.sub', b::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  insert into public.subscriptions (account_id, plan_id, cycle, status, source, current_period_end, reason) values (b, 'founding', 'annual', 'active', 'admin', null, 'selftest');
  begin perform public.billing_start_checkout('starter', 'monthly'); raise notice 'FAIL a complimentary account was charged';
  exception when others then raise notice 'PASS a complimentary account is not charged'; end;
  begin perform public.billing_cancel(); raise notice 'FAIL a complimentary account was cancelled';
  exception when others then raise notice 'PASS a complimentary account cannot be cancelled by accident'; end;
  set local role authenticated;
  select count(*) into n from public.payments where account_id = a;
  raise notice '% another account''s payments are invisible', case when n = 0 then 'PASS' else 'FAIL' end;
  begin insert into public.payments (account_id, plan_id, cycle, kind, amount_kobo, reference) values (b, 'starter', 'monthly', 'new', 1, 'MED-FORGED'); raise notice 'FAIL a person wrote a payment row';
  exception when others then raise notice 'PASS people cannot create payment rows themselves'; end;
  begin perform 1 from public.billing_secrets; raise notice 'FAIL the secret table was readable';
  exception when others then raise notice 'PASS people cannot read the secret'; end;
  begin perform public.platform_payments(); raise notice 'FAIL a non-owner read the payments report';
  exception when others then raise notice 'PASS only the platform owner can read the payments report'; end;
  reset role;
  raise notice 'Self-test finished. Rolling back.';
end $t$;
rollback;
