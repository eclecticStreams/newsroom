-- Mediary 1.17.0 — bank transfer self-test. Run in the Supabase SQL Editor AFTER the 1.17.0 migration.
-- Makes throw-away users, runs the rules, and ROLLS EVERYTHING BACK. Every NOTICE line starts with PASS or FAIL.
begin;
create or replace function pg_temp.as_(u uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u::text, true); perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
do $t$
declare
  adm uuid := gen_random_uuid(); a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); d uuid := gen_random_uuid();
  P bigint; r jsonb; q jsonb; j jsonb; pid uuid; had_secret boolean; n int; pe timestamptz;
begin
  select exists (select 1 from public.billing_secrets where key = 'webhook') into had_secret;
  insert into auth.users (id, email) select u, u::text || '@example.invalid' from unnest(array[adm, a, b, c, d]) u;
  insert into public.profiles (id, email) select u, u::text || '@example.invalid' from unnest(array[adm, a, b, c, d]) u on conflict (id) do nothing;
  update public.profiles set is_platform_admin = true where id = adm;
  update public.plans set active = true, listed = true, promo_monthly_kobo = null, promo_annual_kobo = null where id in ('starter','pro');
  update public.founding_programme set status = 'draft';
  select price_monthly_kobo into P from public.plans where id = 'starter';

  -- A. only the owner
  perform pg_temp.as_(a);
  begin perform public.payment_manual_record(a, 'starter', 'monthly', P, 'BANK-REF-0001'); raise notice 'FAIL a normal account recorded its own transfer'; exception when others then raise notice 'PASS a normal account cannot record a transfer'; end;
  begin perform public.payment_manual_quote(a, 'starter', 'monthly'); raise notice 'FAIL a normal account read a manual quote'; exception when others then raise notice 'PASS a normal account cannot use the owner quote'; end;
  begin perform public.payment_review_resolve(gen_random_uuid(), true, 'because'); raise notice 'FAIL a normal account settled a review'; exception when others then raise notice 'PASS a normal account cannot settle a payment'; end;

  -- B. recording a transfer
  perform pg_temp.as_(adm);
  q := public.payment_manual_quote(a, 'starter', 'monthly');
  raise notice '% the owner sees the price the account would pay', case when (q->>'charge_kobo')::bigint = P and q->>'kind' = 'new' then 'PASS' else 'FAIL' end;
  begin perform public.payment_manual_record(a, 'starter', 'monthly', P, 'xy'); raise notice 'FAIL a 2-character bank reference was accepted'; exception when others then raise notice 'PASS the bank reference is required'; end;
  begin perform public.payment_manual_record(a, 'starter', 'monthly', 0, 'BANK-REF-0001'); raise notice 'FAIL a zero amount was accepted'; exception when others then raise notice 'PASS the amount is required'; end;
  begin perform public.payment_manual_record(a, 'starter', 'monthly', P, 'BANK-REF-0001', now() + interval '10 days'); raise notice 'FAIL a future date was accepted'; exception when others then raise notice 'PASS a future date is refused'; end;
  begin perform public.payment_manual_record(gen_random_uuid(), 'starter', 'monthly', P, 'BANK-REF-0001'); raise notice 'FAIL an unknown account was accepted'; exception when others then raise notice 'PASS an unknown account is refused'; end;
  begin perform public.payment_manual_record(a, 'starter', 'monthly', P - 5000, 'BANK-REF-0001'); raise notice 'FAIL a different amount was accepted without a reason'; exception when others then raise notice 'PASS an amount that differs from the price needs a reason'; end;
  r := public.payment_manual_record(a, 'starter', 'monthly', P, 'BANK-REF-0001', now() - interval '1 day', 'GTB transfer');
  raise notice '% recording gives a receipt and a plan period', case when r->>'receipt_no' like 'MED-%' and r->'period_end' is not null then 'PASS' else 'FAIL' end;
  raise notice '% the account now has Starter, paid for', case when public.account_plan_id(a) = 'starter' and (select source from public.subscriptions where account_id = a) = 'paystack' then 'PASS' else 'FAIL' end;
  raise notice '% the payment is marked as a bank transfer with who recorded it', case when (select provider from public.payments where account_id = a) = 'bank_transfer' and (select channel from public.payments where account_id = a) = 'bank_transfer'
    and (select manual_by from public.payments where account_id = a) = adm and (select manual_ref from public.payments where account_id = a) = 'BANK-REF-0001' then 'PASS' else 'FAIL' end;
  raise notice '% the date received is the paid date', case when (select paid_at from public.payments where account_id = a) < now() - interval '20 hours' then 'PASS' else 'FAIL' end;
  raise notice '% the person is notified with a receipt', case when exists (select 1 from public.notifications where account_id = a and kind = 'payment_received') then 'PASS' else 'FAIL' end;
  begin perform public.payment_manual_record(b, 'starter', 'monthly', P, 'bank-ref-0001'); raise notice 'FAIL the same transfer was recorded twice'; exception when others then raise notice 'PASS the same bank reference (any capitalisation) cannot be recorded twice'; end;
  raise notice '% a successful recording leaves no billing secret behind when none existed', case when had_secret or not exists (select 1 from public.billing_secrets where key = 'webhook') then 'PASS' else 'FAIL' end;
  raise notice '% it is in the audit log', case when exists (select 1 from public.platform_audit where action = 'payment.manual') then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(a); j := public.my_billing();
  raise notice '% the person sees it in their own payment list', case when exists (select 1 from jsonb_array_elements(j->'payments') x where x->>'channel' = 'bank_transfer' and x->>'status' = 'success') then 'PASS' else 'FAIL' end;

  -- C. renewing by transfer adds time, never loses it
  perform pg_temp.as_(adm);
  pe := (select current_period_end from public.subscriptions where account_id = a);
  q := public.payment_manual_quote(a, 'starter', 'monthly'); raise notice '% the same plan is a renewal', case when q->>'kind' = 'renewal' then 'PASS' else 'FAIL' end;
  perform public.payment_manual_record(a, 'starter', 'monthly', P, 'BANK-REF-0002');
  raise notice '% a renewal is added after the current period', case when (select current_period_end from public.subscriptions where account_id = a) > pe + interval '27 days' then 'PASS' else 'FAIL' end;

  -- D. a different amount with a reason; an upgrade; a downgrade is refused
  r := public.payment_manual_record(b, 'starter', 'monthly', P - 50000, 'BANK-REF-0003', null, null, 'Agreed discount for a student outlet');
  raise notice '% a different amount is recorded as received, with the reason in the log', case when (select amount_kobo from public.payments where account_id = b) = P - 50000 and exists (select 1 from public.platform_audit where action = 'payment.manual' and detail->>'summary' like '%Agreed discount%') then 'PASS' else 'FAIL' end;
  begin perform public.payment_manual_record(b, 'free', 'monthly', P, 'BANK-REF-0004'); raise notice 'FAIL the Free plan was bought'; exception when others then raise notice 'PASS the Free plan cannot be "paid for"'; end;
  perform public.payment_manual_record(c, 'pro', 'monthly', (select price_monthly_kobo from public.plans where id = 'pro'), 'BANK-REF-0005');
  begin perform public.payment_manual_record(c, 'starter', 'monthly', P, 'BANK-REF-0006'); raise notice 'FAIL a downgrade was recorded'; exception when others then raise notice 'PASS a downgrade is refused (the person schedules it themselves)'; end;

  -- E. a payment held for review
  insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, reference, status, failure_reason) values (d, 'x@example.invalid', 'starter', 'monthly', 'new', P, 'MED-REVIEW0001', 'review', 'Paid 100 NGN but price expected');
  select id into pid from public.payments where reference = 'MED-REVIEW0001';
  begin perform public.payment_review_resolve(pid, true, ''); raise notice 'FAIL a review was settled with no reason'; exception when others then raise notice 'PASS settling a review needs a reason'; end;
  perform public.payment_review_resolve(pid, true, 'Customer sent the balance by transfer');
  raise notice '% accepting a held payment activates the plan', case when public.account_plan_id(d) = 'starter' and (select status from public.payments where id = pid) = 'success' then 'PASS' else 'FAIL' end;
  begin perform public.payment_review_resolve(pid, true, 'again'); raise notice 'FAIL a settled payment was settled again'; exception when others then raise notice 'PASS a payment can only be settled once'; end;
  insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, reference, status) values (b, 'y@example.invalid', 'pro', 'monthly', 'upgrade', 500000, 'MED-REVIEW0002', 'review');
  select id into pid from public.payments where reference = 'MED-REVIEW0002';
  perform public.payment_review_resolve(pid, false, 'Wrong amount, not received');
  raise notice '% rejecting leaves the plan unchanged and marks the payment failed', case when (select status from public.payments where id = pid) = 'failed' and public.account_plan_id(b) = 'starter' then 'PASS' else 'FAIL' end;
  j := public.platform_payments();
  raise notice '% the owner list shows how each payment arrived', case when exists (select 1 from jsonb_array_elements(j->'rows') x where x->>'provider' = 'bank_transfer' and x->>'manual_ref' = 'BANK-REF-0001') then 'PASS' else 'FAIL' end;
  raise notice 'Self-test finished. Rolling back.';
end $t$;
rollback;
