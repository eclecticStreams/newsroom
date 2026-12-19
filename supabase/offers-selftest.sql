-- Mediary 1.16.0 — trials and promo codes self-test. Run in the Supabase SQL Editor AFTER the 1.16.0 migration.
-- Makes throw-away users and a throw-away secret, runs the rules, and ROLLS EVERYTHING BACK. Every NOTICE line starts with PASS or FAIL.
begin;
create or replace function pg_temp.as_(u uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u::text, true); perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
create or replace function pg_temp.pay(u uuid, sec text, plan text, cyc text, promo text default null) returns jsonb language plpgsql as $$
declare r jsonb; c jsonb; begin
  perform pg_temp.as_(u); r := public.billing_start_checkout(plan, cyc, false, promo);
  c := public.billing_confirm_payment(sec, r->>'reference', (r->>'amount_kobo')::bigint, 'NGN', 'success', 'card');
  return r || jsonb_build_object('confirm', c); end $$;
do $t$
declare
  adm uuid := gen_random_uuid(); a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); d uuid := gen_random_uuid(); e uuid := gen_random_uuid(); f uuid := gen_random_uuid();
  sec text := 'selftest-secret-0123456789abcdef-xyz'; r jsonb; q jsonb; j jsonb; P bigint; PA bigint; n int; pid uuid; ok boolean; cd uuid; st text;
begin
  delete from public.billing_secrets where key = 'webhook'; insert into public.billing_secrets (key, value) values ('webhook', sec);
  insert into auth.users (id, email) select u, u::text || '@example.invalid' from unnest(array[adm, a, b, c, d, e, f]) u;
  insert into public.profiles (id, email) select u, u::text || '@example.invalid' from unnest(array[adm, a, b, c, d, e, f]) u on conflict (id) do nothing;
  update public.profiles set is_platform_admin = true where id = adm;
  update public.plans set active = true, listed = true, promo_monthly_kobo = null, promo_annual_kobo = null where id in ('starter','pro');
  select price_monthly_kobo, price_annual_kobo into P, PA from public.plans where id = 'starter';
  update public.founding_programme set status = 'draft';
  delete from public.platform_config where key = 'trial';

  -- A. trial settings
  perform pg_temp.as_(a);
  begin perform public.trial_admin_save(true, 14, 'starter'); raise notice 'FAIL a normal account changed trial settings'; exception when others then raise notice 'PASS only the owner can change trial settings'; end;
  perform pg_temp.as_(adm);
  begin perform public.trial_admin_save(true, 0, 'starter'); raise notice 'FAIL a 0-day trial was accepted'; exception when others then raise notice 'PASS a 0-day trial is refused'; end;
  begin perform public.trial_admin_save(true, 14, 'free'); raise notice 'FAIL a trial of the Free plan was accepted'; exception when others then raise notice 'PASS the trial must be of a paid plan'; end;
  j := public.trial_public();
  raise notice '% by default a 14-day Starter trial is offered', case when (j->>'enabled')::boolean and (j->>'days')::int = 14 and j->>'plan_id' = 'starter' then 'PASS' else 'FAIL' end;

  -- B. starting a trial
  perform pg_temp.as_(a);
  j := public.my_billing();
  raise notice '% a new account is offered the trial and is not on one', case when (j->'trial'->>'available')::boolean and not (j->'trial'->>'on_trial')::boolean then 'PASS' else 'FAIL' end;
  r := public.trial_start();
  j := public.my_billing();
  raise notice '% the trial starts with no payment and no card, on Starter', case when (j->'trial'->>'on_trial')::boolean and j->'subscription'->>'plan_id' = 'starter' and j->'subscription'->>'source' = 'trial'
    and not exists (select 1 from public.payments where account_id = a) and not exists (select 1 from public.payment_methods where account_id = a) then 'PASS' else 'FAIL' end;
  raise notice '% the account really has Starter while on trial', case when public.account_plan_id(a) = 'starter' then 'PASS' else 'FAIL' end;
  raise notice '% the trial lasts 14 days', case when abs(extract(epoch from ((j->'trial'->>'ends_at')::timestamptz - (j->'trial'->>'started_at')::timestamptz)) / 86400 - 14) < 0.01 then 'PASS' else 'FAIL' end;
  raise notice '% the person gets a notification', case when exists (select 1 from public.notifications where account_id = a and kind = 'trial_started') then 'PASS' else 'FAIL' end;
  begin perform public.trial_start(); raise notice 'FAIL a second trial was started'; exception when others then raise notice 'PASS a trial cannot be started twice'; end;
  raise notice '% a trial is not offered again', case when not (public.my_billing()->'trial'->>'available')::boolean then 'PASS' else 'FAIL' end;
  begin set local role authenticated; perform count(*) from public.account_trials; reset role; raise notice 'FAIL trial rows are readable directly';
  exception when others then reset role; raise notice 'PASS trial rows cannot be read directly'; end;
  perform pg_temp.as_(adm); perform public.trial_admin_save(false, 14, 'starter'); perform pg_temp.as_(b);
  begin perform public.trial_start(); raise notice 'FAIL a trial started while trials are switched off'; exception when others then raise notice 'PASS no trial while the owner has them switched off'; end;
  perform pg_temp.as_(adm); perform public.trial_admin_save(true, 7, 'starter');
  perform pg_temp.as_(b); r := public.trial_start();
  raise notice '% the owner can change the length (7 days)', case when (r->>'days')::int = 7 then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(adm); perform public.trial_admin_save(true, 14, 'starter');

  -- C. paying during a trial = a new purchase from today; trial converts
  perform pg_temp.as_(a);
  q := public.billing_quote('starter', 'monthly');
  raise notice '% paying during a trial is a "new" purchase at full price, with no credit', case when q->>'kind' = 'new' and (q->>'charge_kobo')::bigint = P and (q->>'credit_kobo')::bigint = 0 then 'PASS' else 'FAIL' end;
  r := pg_temp.pay(a, sec, 'pro', 'monthly');
  j := public.my_billing();
  raise notice '% after paying the subscription is a paid Pro plan and the trial is converted', case when j->'subscription'->>'source' = 'paystack' and j->'subscription'->>'plan_id' = 'pro'
    and (select status from public.account_trials where account_id = a) = 'converted' and not (j->'trial'->>'on_trial')::boolean then 'PASS' else 'FAIL' end;
  raise notice '% the paid period starts today (about a month, trial days not added)', case when (j->'subscription'->>'period_end')::timestamptz between now() + interval '27 days' and now() + interval '32 days' then 'PASS' else 'FAIL' end;

  -- D. who cannot have a trial
  perform pg_temp.as_(a);
  begin perform public.trial_start(); raise notice 'FAIL a paying account started a trial'; exception when others then raise notice 'PASS an account that has paid cannot start a trial'; end;
  update public.subscriptions set plan_id = 'pro', source = 'admin', status = 'active', current_period_end = null where account_id = c;
  insert into public.subscriptions (account_id, plan_id, cycle, status, source, current_period_end) values (c, 'pro', 'monthly', 'active', 'admin', null) on conflict (account_id) do update set plan_id = 'pro', source = 'admin', status = 'active', current_period_end = null;
  perform pg_temp.as_(c);
  begin perform public.trial_start(); raise notice 'FAIL a complimentary account started a trial'; exception when others then raise notice 'PASS an account that already has a plan cannot start a trial'; end;

  -- E. a trial that runs out
  perform pg_temp.as_(d); perform public.trial_start();
  update public.account_trials set ends_at = now() - interval '1 hour', started_at = now() - interval '14 days 1 hour' where account_id = d;
  update public.subscriptions set current_period_end = now() - interval '1 hour' where account_id = d;
  raise notice '% when the trial time is over the account is back on Free', case when public.account_plan_id(d) = 'free' then 'PASS' else 'FAIL' end;
  begin perform public.trial_sweep('wrong'); raise notice 'FAIL the sweep ran without the secret'; exception when others then raise notice 'PASS the trial sweep needs the secret'; end;
  j := public.trial_sweep(sec);
  raise notice '% the sweep marks the trial ended and tells the person', case when (select status from public.account_trials where account_id = d) = 'ended'
    and exists (select 1 from public.notifications where account_id = d and kind = 'trial_ended') then 'PASS' else 'FAIL' end;
  perform public.trial_sweep(sec);
  raise notice '% running the sweep again sends nothing twice', case when (select count(*) from public.notifications where account_id = d and kind = 'trial_ended') = 1 then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(d);
  raise notice '% an ended trial is not offered again', case when not (public.my_billing()->'trial'->>'available')::boolean and public.my_billing()->'trial'->>'status' = 'ended' then 'PASS' else 'FAIL' end;
  r := pg_temp.pay(d, sec, 'starter', 'monthly');
  raise notice '% an account whose trial ended can still buy a plan at full price', case when (r->>'amount_kobo')::bigint = P and r->>'kind' = 'new' then 'PASS' else 'FAIL' end;

  -- F. a trial about to end gets a reminder, once
  perform pg_temp.as_(e); perform public.trial_start();
  update public.account_trials set ends_at = now() + interval '2 days' where account_id = e; update public.subscriptions set current_period_end = now() + interval '2 days' where account_id = e;
  perform public.trial_sweep(sec); perform public.trial_sweep(sec);
  raise notice '% a trial with 2 days left gets one reminder', case when (select count(*) from public.notifications where account_id = e and kind = 'trial_ending') = 1 then 'PASS' else 'FAIL' end;
  perform public.notifications_sweep(sec);
  raise notice '% the normal renewal reminders do not touch a trial', case when not exists (select 1 from public.notifications where account_id = e and kind in ('renewal_due','autorenew_upcoming')) then 'PASS' else 'FAIL' end;

  -- G. promo codes: creating
  perform pg_temp.as_(f);
  begin perform public.promo_admin_save('{"code":"HELLO","kind":"percent","value":10}'); raise notice 'FAIL a normal account created a code'; exception when others then raise notice 'PASS only the owner can create codes'; end;
  perform pg_temp.as_(adm);
  begin perform public.promo_admin_save('{"code":"ab","kind":"percent","value":10}'); raise notice 'FAIL a 2-letter code was accepted'; exception when others then raise notice 'PASS a too-short code is refused'; end;
  begin perform public.promo_admin_save('{"code":"BIG","kind":"percent","value":120}'); raise notice 'FAIL 120 percent was accepted'; exception when others then raise notice 'PASS an impossible percentage is refused'; end;
  r := public.promo_admin_save('{"code":"launch20","kind":"percent","value":20,"description":"Launch","max_uses":2}'); cd := (r->>'id')::uuid;
  raise notice '% codes are stored in capitals', case when (select code from public.promo_codes where id = cd) = 'LAUNCH20' then 'PASS' else 'FAIL' end;
  begin perform public.promo_admin_save('{"code":"LAUNCH20","kind":"fixed","value":100000}'); raise notice 'FAIL a duplicate code was accepted'; exception when others then raise notice 'PASS a duplicate code is refused (any capitalisation)'; end;
  perform public.promo_admin_save('{"code":"TWOFREE","kind":"months","value":2,"plan_ids":["pro"]}');
  perform public.promo_admin_save('{"code":"NAIRA500","kind":"fixed","value":50000,"cycle":"annual"}');
  perform public.promo_admin_save('{"code":"OLD","kind":"percent","value":50,"expires_at":"2000-01-01T00:00:00Z"}');
  perform public.promo_admin_save('{"code":"SOON","kind":"percent","value":50,"starts_at":"2999-01-01T00:00:00Z"}');
  perform public.promo_admin_save('{"code":"PAUSED","kind":"percent","value":50,"active":false}');
  perform public.promo_admin_save('{"code":"HALF","kind":"percent","value":100}');

  -- H. promo codes: using them (new account b has no payments, but already had a 7-day trial: that is fine)
  perform pg_temp.as_(b);
  q := public.billing_quote('starter', 'monthly', ' launch20 ');
  raise notice '% a code is trimmed, case-insensitive, and takes 20 percent off', case when (q->>'promo_kobo')::bigint = P * 20 / 100 and (q->>'charge_kobo')::bigint = P - P * 20 / 100 and q->>'promo_code' = 'LAUNCH20' then 'PASS' else 'FAIL' end;
  raise notice '% the plan price itself is unchanged', case when (select price_monthly_kobo from public.plans where id = 'starter') = P then 'PASS' else 'FAIL' end;
  begin perform public.billing_quote('starter', 'monthly', 'NOPE'); raise notice 'FAIL an unknown code was accepted'; exception when others then raise notice '% unknown code: %', case when sqlerrm = 'That code is not valid' then 'PASS' else 'FAIL' end, sqlerrm; end;
  begin perform public.billing_quote('starter', 'monthly', 'OLD'); raise notice 'FAIL an expired code was accepted'; exception when others then raise notice '% expired code: %', case when sqlerrm = 'That code has expired' then 'PASS' else 'FAIL' end, sqlerrm; end;
  begin perform public.billing_quote('starter', 'monthly', 'SOON'); raise notice 'FAIL a not-yet-active code was accepted'; exception when others then raise notice '% scheduled code: %', case when sqlerrm = 'That code is not active yet' then 'PASS' else 'FAIL' end, sqlerrm; end;
  begin perform public.billing_quote('starter', 'monthly', 'PAUSED'); raise notice 'FAIL a paused code was accepted'; exception when others then raise notice 'PASS a paused code is refused'; end;
  begin perform public.billing_quote('starter', 'monthly', 'TWOFREE'); raise notice 'FAIL a Pro-only code worked on Starter'; exception when others then raise notice 'PASS a plan-restricted code is refused on another plan'; end;
  begin perform public.billing_quote('starter', 'monthly', 'NAIRA500'); raise notice 'FAIL an annual-only code worked on a monthly payment'; exception when others then raise notice 'PASS a cycle-restricted code is refused on the wrong cycle'; end;
  q := public.billing_quote('starter', 'annual', 'NAIRA500');
  raise notice '% a fixed code takes off its amount', case when (q->>'promo_kobo')::bigint = 50000 and (q->>'charge_kobo')::bigint = PA - 50000 then 'PASS' else 'FAIL' end;
  q := public.billing_quote('pro', 'monthly', 'TWOFREE');
  raise notice '% free months on a monthly payment cannot go below the minimum charge', case when (q->>'charge_kobo')::bigint = public.billing_min_charge() then 'PASS' else 'FAIL' end;
  select price_annual_kobo into PA from public.plans where id = 'pro';
  q := public.billing_quote('pro', 'annual', 'TWOFREE');
  raise notice '% two free months on an annual payment = 2/12 off', case when (q->>'promo_kobo')::bigint = floor(PA * 2 / 12.0) then 'PASS' else 'FAIL' end;
  q := public.billing_quote('starter', 'monthly', 'HALF');
  raise notice '% a 100 percent code still charges the minimum', case when (q->>'charge_kobo')::bigint = public.billing_min_charge() then 'PASS' else 'FAIL' end;
  update public.plans set promo_monthly_kobo = P - 1000 where id = 'starter';
  begin perform public.billing_quote('starter', 'monthly', 'LAUNCH20'); raise notice 'FAIL a code was stacked on a plan promo price'; exception when others then raise notice 'PASS a code cannot be added to a plan that has its own promo price'; end;
  update public.plans set promo_monthly_kobo = null where id = 'starter';

  -- I. checkout records and success redeems; failure never does
  select price_monthly_kobo into P from public.plans where id = 'starter';
  r := public.billing_start_checkout('starter', 'monthly', false, 'LAUNCH20');
  raise notice '% checkout stores the code and the discount', case when (select promo_kobo from public.payments where reference = r->>'reference') = P * 20 / 100 and (r->>'amount_kobo')::bigint = P - P * 20 / 100 and (select promo_code from public.payments where reference = r->>'reference') = 'LAUNCH20' then 'PASS' else 'FAIL' end;
  raise notice '% nothing is redeemed before the payment succeeds', case when not exists (select 1 from public.promo_redemptions where account_id = b) then 'PASS' else 'FAIL' end;
  j := public.billing_confirm_payment(sec, r->>'reference', 1, 'NGN', 'success', 'card');
  raise notice '% a wrong amount is held for review and the code is not used', case when j->>'status' = 'review' and not exists (select 1 from public.promo_redemptions where account_id = b) then 'PASS' else 'FAIL' end;
  r := public.billing_start_checkout('starter', 'monthly', false, 'LAUNCH20');
  j := public.billing_confirm_payment(sec, r->>'reference', (r->>'amount_kobo')::bigint, 'NGN', 'success', 'card');
  raise notice '% a verified payment redeems the code once', case when j->>'status' = 'success' and (select count(*) from public.promo_redemptions where account_id = b) = 1 then 'PASS' else 'FAIL' end;
  j := public.billing_confirm_payment(sec, r->>'reference', (r->>'amount_kobo')::bigint, 'NGN', 'success', 'card');
  raise notice '% the same payment confirmed again does not redeem twice', case when (select count(*) from public.promo_redemptions where account_id = b) = 1 then 'PASS' else 'FAIL' end;
  raise notice '% the receipt record shows the code and discount', case when exists (select 1 from jsonb_array_elements(public.my_billing()->'payments') x where x->>'promo_code' = 'LAUNCH20' and (x->>'promo_kobo')::bigint = P * 20 / 100) then 'PASS' else 'FAIL' end;
  begin perform public.billing_quote('starter', 'monthly', 'LAUNCH20'); raise notice 'FAIL a code was used on a later payment'; exception when others then raise notice '% a code cannot be used again: %', case when sqlerrm = 'Codes can only be used on your first payment' then 'PASS' else 'FAIL' end, sqlerrm; end;
  begin perform public.billing_quote('starter', 'monthly', 'LAUNCH20'); exception when others then null; end;

  -- J. a code is first-payment only: an account with an earlier payment is refused
  perform pg_temp.as_(a);
  begin perform public.billing_quote('pro', 'monthly', 'LAUNCH20'); raise notice 'FAIL a code worked for an account that already paid'; exception when others then raise notice 'PASS a code is refused once the account has paid'; end;

  -- K. maximum uses (2): b used one; f uses the second; the next is refused
  perform pg_temp.as_(f); r := pg_temp.pay(f, sec, 'starter', 'monthly', 'LAUNCH20');
  select count(*) into n from public.promo_redemptions where promo_id = cd;
  raise notice '% two uses recorded', case when n = 2 then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(adm);
  j := (select x from jsonb_array_elements(public.promo_admin_list()) x where x->>'code' = 'LAUNCH20');
  raise notice '% the list shows 2 uses, state "used up" and the money given', case when (j->>'used')::int = 2 and j->>'state' = 'used up' and (j->>'given_kobo')::bigint > 0 then 'PASS' else 'FAIL' end;
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000aa', 'late@example.invalid'); insert into public.profiles (id, email) values ('00000000-0000-0000-0000-0000000000aa', 'late@example.invalid') on conflict do nothing;
  perform pg_temp.as_('00000000-0000-0000-0000-0000000000aa');
  begin perform public.billing_quote('starter', 'monthly', 'LAUNCH20'); raise notice 'FAIL a used-up code was accepted'; exception when others then raise notice '% a used-up code is refused: %', case when sqlerrm = 'That code has been fully used' then 'PASS' else 'FAIL' end, sqlerrm; end;

  -- L. editing, pausing, deleting
  perform pg_temp.as_(adm);
  begin perform public.promo_admin_save(jsonb_build_object('id', cd, 'code', 'LAUNCH20', 'kind', 'percent', 'value', 30)); raise notice 'FAIL the discount of a used code was changed'; exception when others then raise notice 'PASS the discount of a used code is locked'; end;
  begin perform public.promo_admin_save(jsonb_build_object('id', cd, 'code', 'LAUNCH20', 'kind', 'percent', 'value', 20, 'max_uses', 1)); raise notice 'FAIL max uses set below the uses already made'; exception when others then raise notice 'PASS maximum uses cannot go below the uses already made'; end;
  perform public.promo_admin_save(jsonb_build_object('id', cd, 'code', 'LAUNCH20', 'kind', 'percent', 'value', 20, 'max_uses', 5, 'description', 'Launch, extended'));
  raise notice '% limits and wording of a used code can be edited', case when (select max_uses from public.promo_codes where id = cd) = 5 then 'PASS' else 'FAIL' end;
  begin perform public.promo_admin_delete(cd); raise notice 'FAIL a used code was deleted'; exception when others then raise notice 'PASS a used code cannot be deleted (pause it instead)'; end;
  perform public.promo_admin_set_active(cd, false);
  raise notice '% a used code can be paused', case when not (select active from public.promo_codes where id = cd) then 'PASS' else 'FAIL' end;
  perform public.promo_admin_delete((select id from public.promo_codes where code = 'HALF'));
  raise notice '% an unused code can be deleted', case when not exists (select 1 from public.promo_codes where code = 'HALF') then 'PASS' else 'FAIL' end;
  j := public.trial_admin_get();
  raise notice '% the owner sees trial counts and recent trials', case when (j->'stats'->>'started')::int >= 4 and (j->'stats'->>'converted')::int >= 1 and jsonb_array_length(j->'recent') >= 4 then 'PASS' else 'FAIL' end;
  raise notice '% actions are in the audit log', case when exists (select 1 from public.platform_audit where action in ('promo.create','trial.settings','trial.start')) then 'PASS' else 'FAIL' end;

  -- M. nothing is readable directly
  begin set local role authenticated; perform count(*) from public.promo_codes; reset role; raise notice 'FAIL promo codes can be read directly';
  exception when others then reset role; raise notice 'PASS promo codes cannot be read or listed directly (so they cannot be guessed from the browser)'; end;
  raise notice 'Self-test finished. Rolling back.';
end $t$;
rollback;
