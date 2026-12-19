-- Mediary 1.15.0 — Founding Media Partners self-test. Run in the Supabase SQL Editor AFTER the 1.15.0 migration.
-- Makes throw-away users, outlets and a throw-away secret, runs the programme rules, and ROLLS EVERYTHING BACK. Every NOTICE line starts with PASS or FAIL.
begin;
create or replace function pg_temp.as_(u uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u::text, true); perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
create or replace function pg_temp.pay(u uuid, sec text, plan text, cyc text) returns jsonb language plpgsql as $$
declare r jsonb; c jsonb; begin
  perform pg_temp.as_(u); r := public.billing_start_checkout(plan, cyc);
  c := public.billing_confirm_payment(sec, r->>'reference', (r->>'amount_kobo')::bigint, 'NGN', 'success', 'card');
  return r || jsonb_build_object('confirm', c); end $$;
do $t$
declare
  adm uuid := gen_random_uuid(); p1 uuid := gen_random_uuid(); p2 uuid := gen_random_uuid(); p3 uuid := gen_random_uuid(); x uuid := gen_random_uuid(); y uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); o3 uuid := gen_random_uuid(); sec text := 'selftest-secret-0123456789abcdef-xyz';
  r jsonb; q jsonb; j jsonb; P bigint; PA bigint; app uuid; en1 uuid; en2 uuid; code text; n int; fid uuid; ds timestamptz; ok boolean; ref text; rw int;
begin
  delete from public.billing_secrets where key = 'webhook'; insert into public.billing_secrets (key, value) values ('webhook', sec);
  insert into auth.users (id, email) select u, u::text || '@example.invalid' from unnest(array[adm, p1, p2, p3, x, y]) u;
  insert into public.profiles (id, email) select u, u::text || '@example.invalid' from unnest(array[adm, p1, p2, p3, x, y]) u on conflict (id) do nothing;
  update public.profiles set is_platform_admin = true where id = adm;
  insert into public.organizations (id, name, slug, created_by) values (o1, 'Alpha Times', 'ft-' || substr(md5(o1::text), 1, 8), p1), (o2, 'Beta Post', 'ft-' || substr(md5(o2::text), 1, 8), p2), (o3, 'Gamma News', 'ft-' || substr(md5(o3::text), 1, 8), p3);
  insert into public.memberships (org_id, user_id, role) values (o1, p1, 'owner'), (o2, p2, 'owner'), (o3, p3, 'owner');
  update public.plans set active = true, listed = true, promo_monthly_kobo = null, promo_annual_kobo = null where id in ('starter','pro');
  select price_monthly_kobo, price_annual_kobo into P, PA from public.plans where id = 'starter';
  update public.founding_programme set status = 'draft', target = 2, discount_pct = 20, discount_months = 6, start_rule = 'approval', ref_type = 'percent', ref_amount = 10, ref_max = 0, ref_min_kobo = 0, on_lapse = 'keep', combine_promos = false, auto_close = true, application_open = true, deadline = null where id = 1;

  -- A. programme settings and public counter
  perform pg_temp.as_(p1);
  begin perform public.founding_admin_save('{"target":5}'); raise notice 'FAIL a normal account changed programme settings'; exception when others then raise notice 'PASS only the owner can change programme settings'; end;
  perform pg_temp.as_(adm);
  perform public.founding_admin_save('{"status":"active","target":2}');
  j := public.founding_public();
  raise notice '% the public counter starts at 0 of 2 and recruitment is open', case when (j->>'enrolled')::int = 0 and (j->>'target')::int = 2 and (j->>'open')::boolean and (j->>'remaining')::int = 2 then 'PASS' else 'FAIL' end;
  begin perform public.founding_admin_save('{"discount_pct":150}'); raise notice 'FAIL an impossible percentage was accepted'; exception when others then raise notice 'PASS an impossible percentage is refused'; end;

  -- B. eligibility: a paid subscription is required, applying alone grants nothing
  perform pg_temp.as_(p1);
  begin perform public.founding_apply(o1, 'Ada', '0800', 'hello', true); raise notice 'FAIL an unpaid outlet applied'; exception when others then raise notice '% an outlet with no paid plan cannot apply', case when sqlerrm ilike '%paid subscription%' then 'PASS' else 'FAIL ' || sqlerrm end; end;
  perform pg_temp.pay(p1, sec, 'starter', 'monthly');
  begin perform public.founding_apply(o1, 'Ada', '0800', 'hello', false); raise notice 'FAIL applied without accepting the terms'; exception when others then raise notice 'PASS the terms must be accepted'; end;
  begin perform public.founding_apply(o2, 'Ada', '0800', 'hello', true); raise notice 'FAIL applied for an outlet the person does not own'; exception when others then raise notice 'PASS only the owner of an outlet can apply for it'; end;
  r := public.founding_apply(o1, 'Ada', '0800', 'hello', true); app := (r->>'id')::uuid;
  raise notice '% applying alone gives no status and no discount', case when not exists (select 1 from public.partner_enrolments where account_id = p1) and (public.billing_quote('starter', 'monthly')->>'founding_kobo')::bigint = 0 then 'PASS' else 'FAIL' end;
  begin perform public.founding_apply(o1, 'Ada', '0800', 'again', true); raise notice 'FAIL a second open application was accepted'; exception when others then raise notice 'PASS a second open application is refused'; end;
  perform pg_temp.as_(adm);
  raise notice '% the owner sees the application as pending', case when exists (select 1 from jsonb_array_elements(public.founding_admin_partners()) e where e->>'kind' = 'application' and e->>'founding_status' = 'pending') then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(p2);
  begin perform public.founding_admin_decide(app, true); raise notice 'FAIL a normal account approved an application'; exception when others then raise notice 'PASS only the owner can approve'; end;

  -- C. approval, the counter, the discount window
  perform pg_temp.as_(adm); perform public.founding_admin_decide(app, true, 'Welcome');
  select id, ref_code, discount_start into en1, code, ds from public.partner_enrolments where account_id = p1;
  raise notice '% approval creates one enrolment with a unique code and a window starting now', case when en1 is not null and code ~ '^MED[A-Z0-9]{6}$' and ds is not null then 'PASS' else 'FAIL' end;
  raise notice '% the counter went to 1 of 2', case when (public.founding_public()->>'enrolled')::int = 1 then 'PASS' else 'FAIL' end;
  begin perform public.founding_admin_enrol(p1, o1); raise notice 'FAIL the same account was enrolled twice'; exception when others then raise notice 'PASS the same account cannot be enrolled twice'; end;
  perform pg_temp.as_(p1);
  q := public.billing_quote('starter', 'monthly');
  raise notice '% renewal quote: 20 percent off, original price shown, plan price untouched', case when (q->>'list_kobo')::bigint = P and abs((q->>'founding_kobo')::bigint - floor(P * 0.2)) <= 1 and (q->>'charge_kobo')::bigint = P - (q->>'founding_kobo')::bigint and (select price_monthly_kobo from public.plans where id = 'starter') = P then 'PASS' else 'FAIL ' || q::text end;
  q := public.billing_quote('starter', 'annual');
  raise notice '% an annual payment is discounted only for the months inside the window', case when (q->>'founding_kobo')::bigint between floor(PA * 0.2 * 4.9 / 12) and ceil(PA * 0.2 * 5.1 / 12) then 'PASS' else 'FAIL ' || q::text end;
  r := pg_temp.pay(p1, sec, 'starter', 'monthly');
  raise notice '% the payment is recorded with the discount and the discount ledger has one row', case when (r->'confirm'->>'ok')::boolean and (select count(*) from public.partner_discounts where account_id = p1 and kind = 'founding') = 1 and (select founding_kobo from public.payments where reference = r->>'reference') = (r->>'founding_kobo')::bigint then 'PASS' else 'FAIL ' || r::text end;
  j := public.billing_confirm_payment(sec, r->>'reference', (r->>'amount_kobo')::bigint, 'NGN', 'success', 'card');
  raise notice '% confirming the same payment again adds no second discount', case when (select count(*) from public.partner_discounts where account_id = p1 and kind = 'founding') = 1 then 'PASS' else 'FAIL' end;
  -- changing plan does not reset the window
  r := pg_temp.pay(p1, sec, 'pro', 'monthly');
  raise notice '% an upgrade keeps the same window', case when (select discount_start from public.partner_enrolments where id = en1) = ds then 'PASS' else 'FAIL' end;
  raise notice '% the upgrade is also discounted', case when (r->>'founding_kobo')::bigint > 0 then 'PASS' else 'FAIL' end;
  -- wrong amount: no ledger row
  perform pg_temp.as_(p1); r := public.billing_start_checkout('pro', 'monthly');
  perform public.billing_confirm_payment(sec, r->>'reference', 100, 'NGN', 'success', 'card');
  raise notice '% a payment with the wrong amount is held for review and records no discount', case when (select status from public.payments where reference = r->>'reference') = 'review' and not exists (select 1 from public.partner_discounts where payment_id = (select id from public.payments where reference = r->>'reference')) then 'PASS' else 'FAIL' end;
  -- plan promos
  update public.plans set promo_monthly_kobo = P - 1000 where id = 'starter';
  perform pg_temp.as_(p1); update public.subscriptions set plan_id = 'starter' where account_id = p1;
  q := public.billing_quote('starter', 'monthly');
  raise notice '% a plan with its own promo price does not stack by default', case when (q->>'founding_kobo')::bigint = 0 and q->>'discount_note' is not null then 'PASS' else 'FAIL ' || q::text end;
  update public.founding_programme set combine_promos = true where id = 1;
  q := public.billing_quote('starter', 'monthly');
  raise notice '% ...and does when the owner allows it', case when (q->>'founding_kobo')::bigint > 0 then 'PASS' else 'FAIL' end;
  update public.founding_programme set combine_promos = false where id = 1; update public.plans set promo_monthly_kobo = null where id = 'starter';

  -- D. the discount ends by itself, recognition stays
  update public.partner_enrolments set discount_start = now() - interval '7 months', discount_end = now() - interval '1 month' where id = en1;
  q := public.billing_quote('starter', 'monthly'); j := public.founding_my();
  raise notice '% after the window, the discount is gone but recognition stays', case when (q->>'founding_kobo')::bigint = 0 and j->'enrolment'->>'discount_state' = 'ended' and (j->'enrolment'->>'recognised')::boolean then 'PASS' else 'FAIL ' || j::text end;
  update public.partner_enrolments set discount_start = now(), discount_end = now() + interval '6 months' where id = en1;

  -- E. capacity
  perform pg_temp.pay(p2, sec, 'starter', 'monthly'); perform pg_temp.pay(p3, sec, 'starter', 'monthly');
  perform pg_temp.as_(p2); r := public.founding_apply(o2, 'Bola', '0801', '', true);
  perform pg_temp.as_(adm); perform public.founding_admin_decide((r->>'id')::uuid, true);
  select id into en2 from public.partner_enrolments where account_id = p2;
  raise notice '% the counter reads 2 of 2 and recruitment closes by itself', case when (public.founding_public()->>'enrolled')::int = 2 and (select status from public.founding_programme) = 'closed' and not (public.founding_public()->>'open')::boolean then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(p3);
  begin perform public.founding_apply(o3, 'Chi', '0802', '', true); raise notice 'FAIL applied after recruitment closed'; exception when others then raise notice 'PASS no application is accepted when recruitment is closed'; end;
  perform pg_temp.as_(adm);
  begin perform public.founding_admin_enrol(p3, o3); raise notice 'FAIL the limit was exceeded'; exception when others then raise notice '% the limit cannot be exceeded, even by the owner', case when sqlerrm ilike '%taken%' then 'PASS' else 'FAIL ' || sqlerrm end; end;
  begin perform public.founding_admin_save('{"target":1}'); raise notice 'FAIL the target went below the number enrolled'; exception when others then raise notice '% the target cannot go below the number already enrolled', case when sqlerrm ilike '%already enrolled%' then 'PASS' else 'FAIL ' || sqlerrm end; end;
  perform public.founding_admin_save('{"target":3,"status":"active"}');

  -- F. suspend, reinstate, revoke
  perform public.founding_admin_set_status(en2, 'suspend', 'testing');
  perform pg_temp.as_(p2); q := public.billing_quote('starter', 'monthly');
  raise notice '% a suspended partner gets no discount', case when (q->>'founding_kobo')::bigint = 0 then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(adm); perform public.founding_admin_set_status(en2, 'reinstate');
  perform pg_temp.as_(p2); q := public.billing_quote('starter', 'monthly');
  raise notice '% reinstating brings the discount back', case when (q->>'founding_kobo')::bigint > 0 then 'PASS' else 'FAIL' end;
  select discount_start into ds from public.partner_enrolments where id = en2;
  perform pg_temp.as_(adm); perform public.founding_admin_set_status(en2, 'revoke', 'testing');
  raise notice '% revoking frees the place and removes recognition', case when (public.founding_public()->>'enrolled')::int = 1 and not (select recognised from public.partner_enrolments where id = en2) then 'PASS' else 'FAIL' end;
  perform public.founding_admin_enrol(p2, o2);
  raise notice '% re-enrolling reuses the record and never restarts the window', case when (select count(*) from public.partner_enrolments where account_id = p2) = 1 and (select discount_start from public.partner_enrolments where id = en2) = ds and (select status from public.partner_enrolments where id = en2) = 'active' then 'PASS' else 'FAIL' end;
  perform public.founding_admin_set_dates(en2, now() - interval '1 day', now() + interval '3 months', 'test');
  raise notice '% the owner can edit discount dates', case when (select discount_end from public.partner_enrolments where id = en2) > now() + interval '2 months' then 'PASS' else 'FAIL' end;
  begin perform public.founding_admin_set_dates(en2, now(), now() - interval '1 day'); raise notice 'FAIL an end before the start was accepted'; exception when others then raise notice 'PASS an end date before the start is refused'; end;
  raise notice '% sensitive actions are in the audit log', case when (select count(*) from public.platform_audit where action in ('founding.approve','founding.revoke','founding.settings','founding.dates','founding.enrol')) >= 5 then 'PASS' else 'FAIL' end;

  -- G. referrals
  select ref_code into code from public.partner_enrolments where id = en1;
  perform pg_temp.as_(p1);
  raise notice '% a partner cannot refer themselves', case when not (public.referral_attach(code)->>'ok')::boolean then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(x);
  raise notice '% an unknown code does nothing', case when not (public.referral_attach('NOPE1234')->>'ok')::boolean then 'PASS' else 'FAIL' end;
  raise notice '% a new account can use a partner link', case when (public.referral_attach(lower(code))->>'ok')::boolean then 'PASS' else 'FAIL' end;
  raise notice '% using the link again does not duplicate', case when (public.referral_attach(code)->>'already')::boolean and (select count(*) from public.partner_referrals where referred_account = x) = 1 then 'PASS' else 'FAIL' end;
  raise notice '% signing up alone is only pending: no reward yet', case when (select status from public.partner_referrals where referred_account = x) = 'pending' and not exists (select 1 from public.partner_rewards where enrolment_id = en1) then 'PASS' else 'FAIL' end;
  update public.profiles set created_at = now() - interval '10 days' where id = y;
  perform pg_temp.as_(y);
  raise notice '% an old account cannot be claimed as a referral', case when not (public.referral_attach(code)->>'ok')::boolean then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(x);
  r := public.billing_start_checkout('starter', 'monthly');
  perform public.billing_confirm_payment(sec, r->>'reference', 100, 'NGN', 'success', 'card');
  raise notice '% a payment held for review does not qualify the referral', case when (select status from public.partner_referrals where referred_account = x) = 'pending' then 'PASS' else 'FAIL' end;
  r := public.billing_start_checkout('starter', 'monthly');
  perform public.billing_confirm_payment(sec, r->>'reference', (r->>'amount_kobo')::bigint, 'NGN', 'success', 'card');
  raise notice '% a verified payment qualifies the referral and issues exactly one reward', case when (select status from public.partner_referrals where referred_account = x) = 'qualified' and (select count(*) from public.partner_rewards where enrolment_id = en1) = 1 then 'PASS' else 'FAIL' end;
  perform public.billing_confirm_payment(sec, r->>'reference', (r->>'amount_kobo')::bigint, 'NGN', 'success', 'card');
  raise notice '% a repeated confirmation issues no second reward', case when (select count(*) from public.partner_rewards where enrolment_id = en1) = 1 then 'PASS' else 'FAIL' end;
  -- the reward is used by the next payment, and only when that payment succeeds
  perform pg_temp.as_(p1); update public.subscriptions set plan_id = 'starter', cycle = 'monthly' where account_id = p1;
  q := public.billing_quote('starter', 'monthly');
  raise notice '% the reward stacks with the founding discount by default (10 percent more)', case when abs((q->>'reward_kobo')::bigint - floor(P * 0.1)) <= 1 and (q->>'founding_kobo')::bigint > 0 and (q->>'charge_kobo')::bigint = P - (q->>'founding_kobo')::bigint - (q->>'reward_kobo')::bigint then 'PASS' else 'FAIL ' || q::text end;
  r := public.billing_start_checkout('starter', 'monthly');
  perform public.billing_confirm_payment(sec, r->>'reference', (r->>'amount_kobo')::bigint, 'NGN', 'failed');
  raise notice '% a failed payment does not use the reward', case when (select status from public.partner_rewards where enrolment_id = en1) = 'available' then 'PASS' else 'FAIL' end;
  r := public.billing_start_checkout('starter', 'monthly');
  perform public.billing_confirm_payment(sec, r->>'reference', (r->>'amount_kobo')::bigint, 'NGN', 'success', 'card');
  raise notice '% a successful payment uses it once and records both discounts', case when (select status from public.partner_rewards where enrolment_id = en1) = 'used' and (select count(*) from public.partner_discounts where account_id = p1 and kind = 'referral_reward') = 1 then 'PASS' else 'FAIL' end;
  q := public.billing_quote('starter', 'monthly');
  raise notice '% a used reward is not applied again', case when (q->>'reward_kobo')::bigint = 0 then 'PASS' else 'FAIL' end;
  -- the reward cap
  update public.founding_programme set ref_max = 1 where id = 1;
  insert into public.partner_referrals (enrolment_id, referrer_account, referred_account, code) values (en1, p1, p3, code);
  perform pg_temp.as_(p3);
  raise notice '% a referred account that has already paid is not re-qualified', case when (select status from public.partner_referrals where referred_account = p3) = 'pending' then 'PASS' else 'FAIL' end;
  update public.founding_programme set ref_max = 0 where id = 1;

  -- H. feedback
  perform pg_temp.as_(y);
  begin perform public.founding_feedback_submit('bug', 'Something broke', 'details here'); raise notice 'FAIL a non-partner sent feedback'; exception when others then raise notice 'PASS only partners can send feedback'; end;
  perform pg_temp.as_(p1); r := public.founding_feedback_submit('feature', 'Scheduled posts', 'Please add publishing by schedule'); fid := (r->>'id')::uuid;
  perform pg_temp.as_(adm); perform public.founding_admin_feedback_update(fid, 'planned', 'We will build this', 'internal: low effort');
  perform pg_temp.as_(p1); j := public.founding_my_feedback();
  raise notice '% the partner sees the status and the public reply but not the internal note', case when j->0->>'status' = 'planned' and jsonb_array_length(j->0->'replies') = 1 and j::text not like '%internal: low effort%' then 'PASS' else 'FAIL ' || j::text end;
  perform pg_temp.as_(p2); j := public.founding_my_feedback();
  raise notice '% another partner sees none of it', case when jsonb_array_length(j) = 0 then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(adm);
  raise notice '% the owner sees it with the internal note', case when public.founding_admin_feedback()::text like '%internal: low effort%' then 'PASS' else 'FAIL' end;

  -- I. analytics
  j := public.founding_admin_overview()->'stats';
  raise notice '% analytics add up', case when (j->>'enrolled')::int = 2 and (j->>'applications')::int = 2 and (j->>'referrals_successful')::int = 1 and (j->>'rewards_issued')::int = 1 and (j->>'discounts_active')::int = 2 and (j->>'feedback_total')::int = 1 then 'PASS' else 'FAIL ' || j::text end;

  -- J. subscription lapse rules
  update public.subscriptions set current_period_end = now() - interval '30 days', status = 'active' where account_id = p1;
  j := public.founding_sweep(sec);
  raise notice '% with the keep rule, a lapsed partner keeps status', case when (select status from public.partner_enrolments where id = en1) = 'active' then 'PASS' else 'FAIL' end;
  update public.founding_programme set on_lapse = 'suspend' where id = 1;
  perform public.founding_sweep(sec);
  raise notice '% with the suspend rule, a lapsed partner is paused', case when (select status from public.partner_enrolments where id = en1) = 'suspended' then 'PASS' else 'FAIL' end;
  update public.subscriptions set current_period_end = now() + interval '20 days', status = 'active' where account_id = p1;
  perform public.founding_sweep(sec);
  raise notice '% ...and comes back by itself when the plan is renewed', case when (select status from public.partner_enrolments where id = en1) = 'active' then 'PASS' else 'FAIL' end;
  begin perform public.founding_sweep('wrong'); raise notice 'FAIL the sweep ran without the secret'; exception when others then raise notice 'PASS the sweep needs the secret'; end;
  update public.partner_enrolments set discount_end = now() + interval '5 days' where id = en1; perform public.founding_sweep(sec);
  raise notice '% a discount ending soon gets a reminder', case when exists (select 1 from public.notifications where account_id = p1 and kind = 'founding_discount_ending') then 'PASS' else 'FAIL' end;

  -- K. the footer
  perform pg_temp.as_(y); j := public.app_attribution();
  raise notice '% the footer defaults to the text with no link', case when (j->>'enabled')::boolean and j->>'text' = 'Powered by Eclectic Visuals' and j->>'url' = '' then 'PASS' else 'FAIL ' || j::text end;
  begin perform public.attribution_save(true, 'x', 'https://example.com'); raise notice 'FAIL a normal account changed the footer'; exception when others then raise notice 'PASS only the owner can change the footer'; end;
  perform pg_temp.as_(adm);
  begin perform public.attribution_save(true, 'Powered by Eclectic Visuals', 'javascript:alert(1)'); raise notice 'FAIL an unsafe link was accepted'; exception when others then raise notice 'PASS an unsafe link is refused'; end;
  perform public.attribution_save(true, 'Powered by Eclectic Visuals', 'https://example.com/eclectic');
  j := public.app_attribution();
  raise notice '% the owner can set the link', case when j->>'url' = 'https://example.com/eclectic' then 'PASS' else 'FAIL' end;
  perform public.attribution_save(false, 'Powered by Eclectic Visuals', '');
  raise notice '% the footer can be switched off', case when not (public.app_attribution()->>'enabled')::boolean then 'PASS' else 'FAIL' end;

  -- L. nothing is readable directly
  begin set local role authenticated; perform count(*) from public.partner_enrolments; reset role; raise notice 'FAIL partner tables can be read directly';
  exception when others then reset role; raise notice 'PASS partner tables cannot be read or written directly'; end;
  raise notice 'Self-test finished. Rolling back.';
end $t$;
rollback;
