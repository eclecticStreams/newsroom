-- Mediary 1.14.0 — proration and automatic renewal self-test. Run in the Supabase SQL Editor AFTER the 1.14.0 migration.
-- Makes throw-away users and a throw-away secret, runs the money rules, and ROLLS EVERYTHING BACK. Every NOTICE line starts with PASS or FAIL.
begin;
do $t$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); sec text := 'selftest-secret-0123456789abcdef-xyz';
  r jsonb; r2 jsonb; q jsonb; ref text; n int; s public.subscriptions; pay public.payments; sp bigint; pp bigint; pm bigint; pa bigint; end0 timestamptz; code text; j jsonb;
begin
  delete from public.billing_secrets where key = 'webhook';
  insert into public.billing_secrets (key, value) values ('webhook', sec);
  insert into auth.users (id, email) values (a, 'ar-a@example.invalid'), (b, 'ar-b@example.invalid'), (c, 'ar-c@example.invalid');
  insert into public.profiles (id, email) values (a, 'ar-a@example.invalid'), (b, 'ar-b@example.invalid'), (c, 'ar-c@example.invalid') on conflict (id) do nothing;
  update public.plans set active = true, listed = true, promo_monthly_kobo = null, promo_annual_kobo = null where id in ('starter','pro');
  select price_annual_kobo into sp from public.plans where id = 'starter'; select price_monthly_kobo into pm from public.plans where id = 'pro'; select price_annual_kobo into pa from public.plans where id = 'pro'; select price_monthly_kobo into pp from public.plans where id = 'starter';
  perform set_config('request.jwt.claim.sub', a::text, true); perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);

  -- A. proration
  raise notice '% a brand-new account gets no credit', case when public.billing_credit(a) = 0 then 'PASS' else 'FAIL' end;
  r := public.billing_start_checkout('starter', 'annual', true); ref := r->>'reference';
  raise notice '% the card choice is recorded on the payment', case when (select save_card from public.payments where reference = ref) then 'PASS' else 'FAIL' end;
  perform public.billing_confirm_payment(sec, ref, sp, 'NGN', 'success', 'card');
  update public.payments set paid_at = now() - interval '6 months', period_start = now() - interval '6 months', period_end = now() + interval '6 months' where reference = ref;   -- (paid six months ago)
  update public.subscriptions set current_period_end = now() + interval '6 months' where account_id = a;
  q := public.billing_quote('pro', 'annual');
  raise notice '% upgrade quote: credit is about half of what was paid (%), charge + credit = price', case when q->>'kind' = 'upgrade' and (q->>'credit_kobo')::bigint between sp/2 - 20000 and sp/2 + 20000 and (q->>'charge_kobo')::bigint + (q->>'credit_kobo')::bigint = pa then 'PASS' else 'FAIL' end, q->>'credit_kobo';
  q := public.billing_quote('pro', 'monthly');
  raise notice '% when credit exceeds the price, you still pay the minimum charge', case when (q->>'charge_kobo')::bigint = public.billing_min_charge() and (q->>'credit_kobo')::bigint = pm - public.billing_min_charge() then 'PASS' else 'FAIL' end;
  q := public.billing_quote('starter', 'monthly');
  raise notice '% same plan again is a renewal with no credit', case when q->>'kind' = 'renewal' and (q->>'credit_kobo')::bigint = 0 and (q->>'charge_kobo')::bigint = pp then 'PASS' else 'FAIL' end;
  r := public.billing_start_checkout('pro', 'annual'); ref := r->>'reference';
  q := public.billing_quote('pro', 'annual');
  raise notice '% checkout charges exactly what the quote said (the review screen cannot disagree)', case when (r->>'amount_kobo')::bigint = (q->>'charge_kobo')::bigint and (r->>'credit_kobo')::bigint = (q->>'credit_kobo')::bigint and (select amount_kobo + credit_kobo from public.payments where reference = ref) = pa then 'PASS' else 'FAIL' end;
  perform public.billing_confirm_payment(sec, ref, pa, 'NGN', 'success');
  raise notice '% paying the full price when a credit was quoted is held for review, not activated', case when (select status from public.payments where reference = ref) = 'review' and public.account_plan_id(a) = 'starter' then 'PASS' else 'FAIL' end;
  r := public.billing_start_checkout('pro', 'annual'); ref := r->>'reference';
  r2 := public.billing_confirm_payment(sec, ref, (r->>'amount_kobo')::bigint, 'NGN', 'success', 'card');
  raise notice '% paying the quoted amount activates Pro', case when r2->>'status' = 'success' and public.account_plan_id(a) = 'pro' then 'PASS' else 'FAIL' end;
  raise notice '% the old plan no longer counts toward credit after an upgrade (credit now only from the new payment, about a full year)', case when public.billing_credit(a) between pa - 100000 and pa then 'PASS' else 'FAIL' end;
  q := public.billing_quote('starter', 'monthly');
  raise notice '% a lower plan is a scheduled downgrade: nothing charged, no credit', case when q->>'kind' = 'downgrade' and (q->>'charge_kobo')::bigint = 0 then 'PASS' else 'FAIL' end;

  -- B. the saved card
  begin perform public.billing_save_method('wrong-secret-wrong-secret-wrong', ref, 'AUTH_x', 'ar-a@example.invalid', true); raise notice 'FAIL saved a card with a wrong secret'; exception when others then raise notice 'PASS saving a card needs the secret'; end;
  r2 := public.billing_save_method(sec, ref, 'AUTH_abc123', 'AR-A@example.invalid', true, 'visa', '4081', '09', '2030', 'Test Bank');
  raise notice '% a card is not kept for a payment where the person did not tick "renew automatically"', case when (r2->>'saved')::boolean is false and not exists (select 1 from public.payment_methods where account_id = a) then 'PASS' else 'FAIL' end;
  r := public.billing_start_checkout('pro', 'monthly', true); ref := r->>'reference';
  update public.payments set status = 'success', paid_at = now() where reference = ref;      -- stand-in for a confirmed payment
  r2 := public.billing_save_method(sec, ref, 'AUTH_notreusable', 'ar-a@example.invalid', false);
  raise notice '% a card Paystack says is not reusable is not saved, and the person is told', case when not (r2->>'saved')::boolean and not exists (select 1 from public.payment_methods where account_id = a)
    and exists (select 1 from public.notifications where account_id = a and kind = 'autorenew_unavailable') then 'PASS' else 'FAIL' end;
  r2 := public.billing_save_method(sec, ref, 'AUTH_abc123', 'AR-A@example.invalid', true, 'visa', '4081', '09', '2030', 'Test Bank');
  select * into s from public.subscriptions where account_id = a;
  raise notice '% a reusable card is saved and automatic renewal switches on', case when (r2->>'saved')::boolean and s.auto_renew and (select customer_email from public.payment_methods where account_id = a) = 'ar-a@example.invalid' then 'PASS' else 'FAIL' end;
  j := public.my_billing();
  raise notice '% the person sees brand and last 4 digits but never the card key', case when j->'subscription'->'method'->>'last4' = '4081' and (j->'subscription'->>'auto_renew')::boolean and j::text not like '%AUTH_abc123%' and not (j::text like '%auth_code%') then 'PASS' else 'FAIL' end;
  set local role authenticated;
  begin perform count(*) from public.payment_methods; raise notice 'FAIL a person can read the card table'; exception when others then raise notice 'PASS people cannot read the card table'; end;
  begin perform public.billing_due_charges('x'); raise notice 'FAIL'; exception when others then raise notice 'PASS (secret needed) the charge list is closed to people without the secret'; end;
  reset role;

  -- C. switching auto-renew
  perform public.billing_set_auto_renew(false);
  raise notice '% the person can switch auto-renew off', case when not (select auto_renew from public.subscriptions where account_id = a) then 'PASS' else 'FAIL' end;
  perform public.billing_set_auto_renew(true);
  raise notice '% and on again while a card is saved', case when (select auto_renew from public.subscriptions where account_id = a) then 'PASS' else 'FAIL' end;
  perform set_config('request.jwt.claim.sub', b::text, true); perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  begin perform public.billing_set_auto_renew(true); raise notice 'FAIL auto-renew on with no card'; exception when others then raise notice 'PASS auto-renew cannot be switched on without a saved card'; end;
  perform set_config('request.jwt.claim.sub', a::text, true); perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);

  -- D. the renewal job
  select * into s from public.subscriptions where account_id = a; end0 := s.current_period_end;
  j := public.billing_due_charges(sec, 50);
  raise notice '% nothing is charged while the plan has plenty of time left', case when jsonb_array_length(j) = 0 then 'PASS' else 'FAIL' end;
  update public.subscriptions set current_period_end = now() + interval '3 hours' where account_id = a; end0 := now() + interval '3 hours';
  j := public.billing_due_charges(sec, 50);
  raise notice '% a plan ending within a day is charged at its own price', case when jsonb_array_length(j) = 1 and (j->0->>'amount_kobo')::bigint = pa and j->0->>'auth_code' = 'AUTH_abc123' and j->0->>'email' = 'ar-a@example.invalid' then 'PASS' else 'FAIL' end;
  raise notice '% a second run does not charge the same renewal twice', case when jsonb_array_length(public.billing_due_charges(sec, 50)) = 0 then 'PASS' else 'FAIL' end;
  ref := j->0->>'reference';
  r2 := public.billing_confirm_payment(sec, ref, pa, 'NGN', 'success', 'card');
  select * into s from public.subscriptions where account_id = a;
  raise notice '% a confirmed automatic renewal adds a year from the old end date, keeps auto-renew on, and clears failures', case when r2->>'status' = 'success' and s.current_period_end between end0 + interval '364 days' and end0 + interval '367 days' and s.auto_renew and s.auto_renew_failures = 0 then 'PASS' else 'FAIL' end;
  raise notice '% the receipt notification says it was automatic', case when exists (select 1 from public.notifications where account_id = a and kind = 'payment_received' and body like 'Renewed automatically%') then 'PASS' else 'FAIL' end;

  -- E. who is NOT charged
  update public.subscriptions set current_period_end = now() + interval '2 hours', next_charge_try = null where account_id = a;
  update public.subscriptions set cancelled_at = now(), status = 'cancelled' where account_id = a;
  raise notice '% a cancelled plan is never charged', case when jsonb_array_length(public.billing_due_charges(sec, 50)) = 0 then 'PASS' else 'FAIL' end;
  update public.subscriptions set cancelled_at = null, status = 'active', auto_renew = false where account_id = a;
  raise notice '% a plan with auto-renew off is never charged', case when jsonb_array_length(public.billing_due_charges(sec, 50)) = 0 then 'PASS' else 'FAIL' end;
  update public.subscriptions set auto_renew = true, auto_renew_failures = 3 where account_id = a;
  raise notice '% after 3 failed tries it stops', case when jsonb_array_length(public.billing_due_charges(sec, 50)) = 0 then 'PASS' else 'FAIL' end;
  update public.subscriptions set auto_renew_failures = 0, pending_plan_id = 'starter', pending_cycle = 'monthly' where account_id = a;
  j := public.billing_due_charges(sec, 50);
  raise notice '% a scheduled downgrade is charged at the lower plan price, not the old one', case when jsonb_array_length(j) = 1 and (j->0->>'amount_kobo')::bigint = pp and j->0->>'plan_name' = (select name from public.plans where id = 'starter') then 'PASS' else 'FAIL' end;
  ref := j->0->>'reference';

  -- F. failed charges
  begin perform public.billing_charge_failed('wrong-secret-wrong-secret-wrong', ref, 'x'); raise notice 'FAIL'; exception when others then raise notice 'PASS reporting a failed charge needs the secret'; end;
  r2 := public.billing_charge_failed(sec, ref, 'Insufficient funds');
  select * into s from public.subscriptions where account_id = a;
  raise notice '% a declined charge is recorded, the person is told, and it is retried tomorrow', case when (r2->>'failures')::int = 1 and s.next_charge_try > now() + interval '20 hours' and s.auto_renew
    and (select status from public.payments where reference = ref) = 'failed' and exists (select 1 from public.notifications where account_id = a and kind = 'autorenew_failed' and email_status = 'pending') then 'PASS' else 'FAIL' end;
  r2 := public.billing_charge_failed(sec, ref, 'Insufficient funds');
  raise notice '% reporting the same failed charge twice counts it once', case when not (r2->>'changed')::boolean and (select auto_renew_failures from public.subscriptions where account_id = a) = 1 then 'PASS' else 'FAIL' end;
  update public.subscriptions set auto_renew_failures = 2, next_charge_try = null where account_id = a;
  j := public.billing_due_charges(sec, 50); ref := j->0->>'reference';
  r2 := public.billing_charge_failed(sec, ref, 'Card expired');
  raise notice '% the third failure switches auto-renew off and says so', case when not (select auto_renew from public.subscriptions where account_id = a) and (select title from public.notifications where account_id = a and kind = 'autorenew_failed' order by created_at desc limit 1) is not null
    and exists (select 1 from public.notifications where account_id = a and kind = 'autorenew_failed' and body like '%switched automatic renewal off%') then 'PASS' else 'FAIL' end;

  -- G. reminders before an automatic charge
  update public.subscriptions set auto_renew = true, auto_renew_failures = 0, next_charge_try = null, pending_plan_id = null, pending_cycle = null, current_period_end = now() + interval '2 days' where account_id = a;
  perform public.notifications_sweep(sec);
  raise notice '% an auto-renew account is told the date and amount, not "renew by hand"', case when exists (select 1 from public.notifications where account_id = a and kind = 'autorenew_upcoming' and body like '%saved card%')
    and not exists (select 1 from public.notifications where account_id = a and kind = 'renewal_due') then 'PASS' else 'FAIL' end;

  -- H. removing the card
  perform public.billing_remove_method();
  raise notice '% removing the card deletes it here and switches auto-renew off', case when not exists (select 1 from public.payment_methods where account_id = a) and not (select auto_renew from public.subscriptions where account_id = a) then 'PASS' else 'FAIL' end;
  raise notice '% the card key is queued so Paystack can be told to deactivate it', case when jsonb_array_length(public.billing_retired_methods(sec)) >= 1 and public.billing_retired_methods(sec)::text like '%AUTH_abc123%' then 'PASS' else 'FAIL' end;
  perform public.billing_retired_done(sec, (public.billing_retired_methods(sec)->0->>'id')::uuid);
  raise notice '% once Paystack has been told, it leaves the queue', case when public.billing_retired_methods(sec)::text not like '%AUTH_abc123%' then 'PASS' else 'FAIL' end;
  begin perform public.billing_retired_methods('wrong-secret-wrong-secret-wrong'); raise notice 'FAIL'; exception when others then raise notice 'PASS the queue needs the secret'; end;
  raise notice '% removing the card never touches the plan itself', case when public.account_plan_id(a) = 'pro' then 'PASS' else 'FAIL' end;

  -- I. deleting an account also retires its card
  insert into public.payment_methods (account_id, auth_code, customer_email, last4) values (c, 'AUTH_gone', 'ar-c@example.invalid', '1111');
  perform set_config('request.jwt.claim.sub', c::text, true); perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  perform public.delete_my_account();
  raise notice '% deleting an account queues its saved card for deactivation', case when public.billing_retired_methods(sec)::text like '%AUTH_gone%' and not exists (select 1 from public.payment_methods where account_id = c) then 'PASS' else 'FAIL' end;
  raise notice 'Self-test finished. Rolling back.';
end $t$;
rollback;
