-- Mediary 1.14.0 — money rules: proration, opt-in automatic renewal with a saved card, remove card.
-- Run in the Supabase SQL Editor after 1.13.x. One transaction; safe to run again. Nothing is deleted.
begin;

-- ---------- 1. columns and tables ----------
alter table public.subscriptions add column if not exists auto_renew boolean not null default false;          -- the person's choice; off unless they tick it at checkout
alter table public.subscriptions add column if not exists auto_renew_failures int not null default 0;
alter table public.subscriptions add column if not exists next_charge_try timestamptz;
alter table public.payments add column if not exists auto boolean not null default false;                    -- charged by the renewal job, not at a checkout
alter table public.payments add column if not exists credit_kobo bigint not null default 0;                  -- proration credit applied (amount_kobo is what was actually charged)
alter table public.payments add column if not exists save_card boolean not null default false;               -- the person ticked "renew automatically with this card"

-- the saved card. authorization_code is the key the renewal job uses at Paystack: it is NEVER returned to any browser; only the last 4 digits etc. are shown.
create table if not exists public.payment_methods (
  account_id uuid primary key references auth.users(id) on delete cascade,
  auth_code text not null,
  customer_email text not null,
  brand text, last4 text, exp_month text, exp_year text, bank text,
  created_at timestamptz not null default now()
);
alter table public.payment_methods enable row level security;      -- no policies: only the secret-guarded functions below can read it
-- a removed (or deleted-account) card is queued here so the server can also tell Paystack to deactivate it
create table if not exists public.payment_methods_retired (
  id uuid primary key default gen_random_uuid(),
  auth_code text not null,
  retired_at timestamptz not null default now(),
  done_at timestamptz
);
alter table public.payment_methods_retired enable row level security;
create or replace function public.trg_method_retire() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into public.payment_methods_retired (auth_code) values (old.auth_code); return old; end $$;
drop trigger if exists payment_methods_retire on public.payment_methods;
create trigger payment_methods_retire before delete on public.payment_methods for each row execute function public.trg_method_retire();

-- ---------- 2. proration ----------
-- Smallest amount we will ask Paystack to charge (an upgrade that is almost fully covered by credit still costs this much)
create or replace function public.billing_min_charge() returns bigint language sql immutable as $$ select 10000::bigint $$;

-- Credit for the paid time not yet used, on the current paid run: for every successful payment since the last new/upgrade purchase, the part of its period still ahead of now
create or replace function public.billing_credit(acct uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(floor(sum(
      (py.amount_kobo + py.credit_kobo)::numeric
      * extract(epoch from (py.period_end - greatest(now(), py.period_start)))
      / nullif(extract(epoch from (py.period_end - py.period_start)), 0)
    )), 0)::bigint
  from public.payments py
  where py.account_id = acct and py.status = 'success' and py.period_end > now() and py.period_start is not null
    and py.paid_at >= coalesce((select max(p2.paid_at) from public.payments p2 where p2.account_id = acct and p2.status = 'success' and p2.kind in ('new','upgrade')), '-infinity'::timestamptz)
    and exists (select 1 from public.subscriptions s where s.account_id = acct and s.source = 'paystack' and s.current_period_end > now())
$$;

-- What choosing a plan would do, without doing it (used by the review screen and by checkout itself, so they can never disagree)
create or replace function public.billing_quote_calc(uid uuid, plan text, cyc text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.plans; cur public.plans; s public.subscriptions; price bigint; k text; eff text; cr bigint := 0; ch bigint;
begin
  if cyc not in ('monthly','annual') then raise exception 'Choose monthly or annual'; end if;
  select * into p from public.plans where id = plan;
  if not found or not p.active or not p.listed then raise exception 'That plan cannot be bought online'; end if;
  price := public.billing_price(p, cyc);
  if coalesce(price, 0) <= 0 then raise exception 'That plan is free. To move to it, cancel your paid plan.'; end if;
  select * into s from public.subscriptions where account_id = uid;
  if s.account_id is not null and s.source = 'admin' and s.current_period_end is null and s.status = 'active' then
    raise exception 'Your account has complimentary access set by the Mediary team, so there is nothing to pay. Contact us to change it.'; end if;
  eff := public.account_plan_id(uid);
  select * into cur from public.plans where id = eff;
  k := 'new';
  if s.account_id is not null and eff <> 'free' then
    if p.id = s.plan_id then k := 'renewal';
    elsif p.sort > cur.sort then k := 'upgrade';
    elsif s.current_period_end is not null and now() <= s.current_period_end and s.status in ('active','cancelled') then k := 'downgrade';
    end if;
  end if;
  ch := price;
  if k = 'upgrade' then
    cr := least(public.billing_credit(uid), greatest(price - public.billing_min_charge(), 0));
    ch := price - cr;
  end if;
  return jsonb_build_object('kind', k, 'plan_id', p.id, 'plan_name', p.name, 'cycle', cyc, 'currency', p.currency, 'price_kobo', price, 'credit_kobo', cr, 'charge_kobo', case when k = 'downgrade' then 0 else ch end,
    'effective', case when k = 'downgrade' then s.current_period_end else null end);
end $$;

create or replace function public.billing_quote(plan text, cyc text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  return public.billing_quote_calc(auth.uid(), plan, cyc);
end $$;

-- replaces the 1.12 two-argument version (the third argument has a default, so an older server that sends two still works)
drop function if exists public.billing_start_checkout(text, text);
create or replace function public.billing_start_checkout(plan text, cyc text, auto_renew boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); q jsonb; s public.subscriptions; ref text; mail text; pl public.plans;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  q := public.billing_quote_calc(uid, plan, cyc);
  select * into pl from public.plans where id = plan;
  select * into s from public.subscriptions where account_id = uid;
  if q->>'kind' = 'downgrade' then
    update public.subscriptions set pending_plan_id = pl.id, pending_cycle = cyc, status = 'active', cancelled_at = null, updated_at = now() where account_id = uid;
    perform public.platform_log('billing.downgrade_scheduled', 'account', uid::text, (select email from public.profiles where id = uid),
      jsonb_build_object('summary', 'Downgrade to ' || pl.name || ' (' || cyc || ') scheduled for ' || to_char(s.current_period_end at time zone 'Africa/Lagos', 'DD Mon YYYY'), 'plan', pl.id));
    return jsonb_build_object('scheduled', true, 'plan_id', pl.id, 'plan_name', pl.name, 'cycle', cyc, 'effective', s.current_period_end);
  end if;
  if (select count(*) from public.payments where account_id = uid and status = 'pending' and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Too many unfinished payments. Please wait a few minutes.'; end if;
  update public.payments set status = 'abandoned', updated_at = now() where account_id = uid and status = 'pending' and created_at < now() - interval '1 hour';
  select email into mail from public.profiles where id = uid;
  if mail is null then select email into mail from auth.users where id = uid; end if;
  ref := 'MED-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 18));
  insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, credit_kobo, currency, reference, save_card)
    values (uid, mail, pl.id, cyc, q->>'kind', (q->>'charge_kobo')::bigint, (q->>'credit_kobo')::bigint, pl.currency, ref, coalesce(auto_renew, false));
  return jsonb_build_object('scheduled', false, 'reference', ref, 'amount_kobo', (q->>'charge_kobo')::bigint, 'credit_kobo', (q->>'credit_kobo')::bigint, 'currency', pl.currency, 'email', mail,
    'plan_id', pl.id, 'plan_name', pl.name, 'cycle', cyc, 'kind', q->>'kind', 'auto_renew', coalesce(auto_renew, false));
end $$;

-- ---------- 3. what the person sees: now with the saved card and the auto-renew switch ----------
create or replace function public.my_billing() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.subscriptions; st text; sub jsonb := null;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select * into s from public.subscriptions where account_id = uid;
  if found then
    st := public.billing_sub_status(s);
    if st <> s.status then update public.subscriptions set status = st, updated_at = now() where account_id = uid; s.status := st; end if;
    sub := jsonb_build_object('plan_id', s.plan_id, 'plan_name', (select name from public.plans where id = s.plan_id), 'cycle', s.cycle, 'status', s.status, 'source', s.source,
      'period_end', s.current_period_end, 'grace_days', s.grace_days, 'cancelled_at', s.cancelled_at,
      'pending_plan_id', s.pending_plan_id, 'pending_plan_name', (select name from public.plans where id = s.pending_plan_id), 'pending_cycle', s.pending_cycle, 'auto_renew', s.auto_renew and exists (select 1 from public.payment_methods pm where pm.account_id = uid), 'auto_failures', s.auto_renew_failures,
      'method', (select jsonb_build_object('brand', pm.brand, 'last4', pm.last4, 'exp_month', pm.exp_month, 'exp_year', pm.exp_year, 'bank', pm.bank) from public.payment_methods pm where pm.account_id = uid),
      'complimentary', (s.source = 'admin' and s.current_period_end is null and s.status = 'active'));
  end if;
  return jsonb_build_object('subscription', sub, 'online_payment', exists (select 1 from public.billing_secrets where key = 'webhook'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'reference', x.reference, 'plan_id', x.plan_id, 'plan_name', x.plan_name, 'cycle', x.cycle, 'kind', x.kind,
        'amount_kobo', x.amount_kobo, 'currency', x.currency, 'status', x.st, 'channel', x.channel, 'receipt_no', x.receipt_no, 'paid_at', x.paid_at,
        'period_start', x.period_start, 'period_end', x.period_end, 'created_at', x.created_at, 'email', x.email, 'failure_reason', x.failure_reason, 'auto', x.auto, 'credit_kobo', x.credit_kobo) order by x.created_at desc)
      from (select py.*, pl.name plan_name, case when py.status = 'pending' and py.created_at < now() - interval '1 hour' then 'abandoned' else py.status end st
              from public.payments py join public.plans pl on pl.id = py.plan_id where py.account_id = uid order by py.created_at desc limit 50) x), '[]'::jsonb));
end $$;

-- ---------- 4. the person's controls ----------
create or replace function public.billing_set_auto_renew(on_ boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.subscriptions;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select * into s from public.subscriptions where account_id = uid for update;
  if not found or s.source <> 'paystack' then raise exception 'Automatic renewal is for plans you paid for online'; end if;
  if coalesce(on_, false) and not exists (select 1 from public.payment_methods where account_id = uid) then
    raise exception 'There is no saved card yet. Tick "Renew automatically" the next time you pay by card.'; end if;
  update public.subscriptions set auto_renew = coalesce(on_, false), auto_renew_failures = 0, next_charge_try = null, updated_at = now() where account_id = uid;
  perform public.notify(uid, case when on_ then 'autorenew_on' else 'autorenew_off' end, 'activity', case when on_ then 'Automatic renewal is on' else 'Automatic renewal is off' end,
    case when on_ then 'Your plan will renew with your saved card when it ends. We email you 3 days before. You can switch this off any time on the Plan page.' else 'You will renew by hand from now on. Your plan stays active until its end date.' end, '#plan', 'ar:' || uid || ':' || extract(epoch from now())::bigint);
  return jsonb_build_object('ok', true, 'auto_renew', coalesce(on_, false));
end $$;

create or replace function public.billing_remove_method() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  delete from public.payment_methods where account_id = uid;
  update public.subscriptions set auto_renew = false, auto_renew_failures = 0, next_charge_try = null, updated_at = now() where account_id = uid;
  perform public.notify(uid, 'card_removed', 'activity', 'Your saved card was removed', 'Automatic renewal is off. Your plan stays active until its end date; renew by hand from the Plan page.', '#plan', 'cr:' || uid || ':' || extract(epoch from now())::bigint);
  insert into public.platform_audit (actor, actor_email, action, target_type, target_id, target_name, detail)
    values (uid, (select email from public.profiles where id = uid), 'billing.card_removed', 'account', uid::text, (select email from public.profiles where id = uid), jsonb_build_object('summary', 'Saved card removed by the account owner'));
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 5. the payment server (secret-guarded; same shared secret as billing_confirm_payment) ----------
-- after a verified payment: keep the card only if the person asked for it and Paystack says it can be charged again
create or replace function public.billing_save_method(secret text, ref text, auth_code text, cust_email text, reusable boolean, brand text default null, last4 text default null, exp_m text default null, exp_y text default null, bank_ text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare py public.payments;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  select * into py from public.payments where reference = ref;
  if not found or py.status <> 'success' or not py.save_card or py.account_id is null then return jsonb_build_object('ok', true, 'saved', false); end if;
  if not coalesce(reusable, false) or coalesce(auth_code, '') = '' or coalesce(cust_email, '') = '' then
    perform public.notify(py.account_id, 'autorenew_unavailable', 'activity', 'Automatic renewal could not be turned on', 'Your payment worked, but this card cannot be saved for automatic renewal. You can renew by hand from the Plan page, or try another card.', '#plan', 'arx:' || ref);
    return jsonb_build_object('ok', true, 'saved', false);
  end if;
  insert into public.payment_methods (account_id, auth_code, customer_email, brand, last4, exp_month, exp_year, bank)
    values (py.account_id, auth_code, lower(cust_email), left(brand, 30), left(last4, 4), left(exp_m, 2), left(exp_y, 4), left(bank_, 60))
    on conflict (account_id) do update set auth_code = excluded.auth_code, customer_email = excluded.customer_email, brand = excluded.brand, last4 = excluded.last4, exp_month = excluded.exp_month, exp_year = excluded.exp_year, bank = excluded.bank, created_at = now();
  update public.subscriptions set auto_renew = true, auto_renew_failures = 0, next_charge_try = null, updated_at = now() where account_id = py.account_id;
  perform public.notify(py.account_id, 'autorenew_on', 'activity', 'Automatic renewal is on', 'Your plan will renew with your ' || coalesce(brand, 'card') || coalesce(' ending ' || last4, '') || ' when it ends. We email you 3 days before. Switch it off any time on the Plan page.', '#plan', 'arOn:' || ref);
  return jsonb_build_object('ok', true, 'saved', true);
end $$;

-- which renewals are due now? Creates the payment record (amount from the plan row) and hands the server what it needs to charge. Never more than one open auto payment per account.
create or replace function public.billing_due_charges(secret text, max_n int default 20) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s record; pl public.plans; cyc text; amt bigint; ref text; res jsonb := '[]'::jsonb;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  for s in select sb.*, pm.auth_code, pm.customer_email, pm.last4 from public.subscriptions sb join public.payment_methods pm on pm.account_id = sb.account_id
            where sb.auto_renew and sb.source = 'paystack' and sb.cancelled_at is null and sb.status in ('active','past_due') and sb.current_period_end is not null
              and sb.current_period_end <= now() + interval '24 hours' and sb.current_period_end > now() - make_interval(days => sb.grace_days)
              and (sb.next_charge_try is null or sb.next_charge_try <= now()) and sb.auto_renew_failures < 3
              and not exists (select 1 from public.payments py where py.account_id = sb.account_id and py.auto and py.status = 'pending' and py.created_at > now() - interval '24 hours')
            order by sb.current_period_end limit greatest(least(coalesce(max_n, 20), 100), 1) for update of sb skip locked loop
    select * into pl from public.plans where id = coalesce(s.pending_plan_id, s.plan_id);
    cyc := coalesce(s.pending_cycle, s.cycle);
    amt := public.billing_price(pl, cyc);
    if not found or not pl.active or coalesce(amt, 0) <= 0 then continue; end if;
    ref := 'MED-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 18));
    insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, currency, reference, auto) values (s.account_id, s.customer_email, pl.id, cyc, 'renewal', amt, pl.currency, ref, true);
    update public.subscriptions set next_charge_try = now() + interval '6 hours' where account_id = s.account_id;
    res := res || jsonb_build_array(jsonb_build_object('reference', ref, 'amount_kobo', amt, 'currency', pl.currency, 'email', s.customer_email, 'auth_code', s.auth_code, 'account_id', s.account_id, 'plan_name', pl.name));
  end loop;
  return res;
end $$;

-- the charge did not go through: record it, tell the person, try again tomorrow (3 tries inside the grace days), then switch auto-renew off. Nothing is ever deleted.
create or replace function public.billing_charge_failed(secret text, ref text, reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare py public.payments; s public.subscriptions; f int; endtxt text;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  select * into py from public.payments where reference = ref and auto for update;
  if not found or py.status <> 'pending' then return jsonb_build_object('ok', true, 'changed', false); end if;
  update public.payments set status = 'failed', failure_reason = left(coalesce(reason, 'The card was not charged'), 200), updated_at = now() where id = py.id;
  select * into s from public.subscriptions where account_id = py.account_id for update;
  if not found then return jsonb_build_object('ok', true, 'changed', false); end if;
  f := s.auto_renew_failures + 1;
  update public.subscriptions set auto_renew_failures = f, next_charge_try = now() + interval '1 day', auto_renew = case when f >= 3 then false else auto_renew end, updated_at = now() where account_id = py.account_id;
  endtxt := to_char(s.current_period_end at time zone 'Africa/Lagos', 'DD Mon YYYY');
  perform public.notify(py.account_id, 'autorenew_failed', 'receipt', 'We could not renew your plan automatically',
    'Your card was not charged (' || coalesce(left(reason, 80), 'declined or needs approval') || '). ' || case when f >= 3 then 'We have switched automatic renewal off. ' else 'We will try again tomorrow. ' end ||
    'You can renew now from the Plan page, with this or another card. Your plan runs until ' || endtxt || ', then you have ' || s.grace_days || ' days of grace.', '#plan', 'arf:' || ref);
  insert into public.billing_events (reference, outcome, detail) values (ref, 'auto_charge_failed', left(coalesce(reason, ''), 120));
  return jsonb_build_object('ok', true, 'changed', true, 'failures', f);
end $$;

-- cards to deactivate at Paystack (removed by the person, or belonged to a deleted account)
create or replace function public.billing_retired_methods(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'auth_code', auth_code)) from (select * from public.payment_methods_retired where done_at is null order by retired_at limit 50) r), '[]'::jsonb);
end $$;
create or replace function public.billing_retired_done(secret text, rid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  update public.payment_methods_retired set done_at = now() where id = rid;
end $$;

-- automatic charges that Paystack has not answered yet (the server asks Paystack, so a missed webhook can never cause a second charge)
create or replace function public.billing_pending_auto(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(reference) from (select reference from public.payments where auto and status = 'pending' and created_at < now() - interval '30 minutes' and created_at > now() - interval '7 days' order by created_at limit 50) x), '[]'::jsonb);
end $$;

-- ---------- 6. confirm payment (1.13 version) + auto payments extend from the period end; success clears the failure count; receipts say what happened ----------
create or replace function public.billing_confirm_payment(secret text, ref text, paid_kobo bigint, cur text, prov_status text, chan text default null, paid_when timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare py public.payments; s public.subscriptions; base timestamptz; iv interval; pend timestamptz; rcpt text; p public.plans;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  select * into py from public.payments where reference = ref for update;
  if not found then
    insert into public.billing_events (reference, outcome, detail) values (left(coalesce(ref, ''), 80), 'unknown_reference', 'No checkout was recorded for this reference');
    return jsonb_build_object('ok', false, 'status', 'unknown');
  end if;
  if py.status = 'success' then
    insert into public.billing_events (reference, outcome, detail) values (ref, 'duplicate', 'Already applied; nothing changed');
    return jsonb_build_object('ok', true, 'status', 'success', 'duplicate', true, 'receipt_no', py.receipt_no, 'period_end', py.period_end);
  end if;
  if prov_status in ('pending','ongoing','processing','queued') then return jsonb_build_object('ok', true, 'status', 'pending'); end if;
  if prov_status <> 'success' then
    update public.payments set status = case when prov_status = 'abandoned' then 'abandoned' else 'failed' end, failure_reason = left('Paystack status: ' || coalesce(prov_status, 'unknown'), 200), updated_at = now() where id = py.id;
    insert into public.billing_events (reference, outcome, detail) values (ref, 'not_paid', left(coalesce(prov_status, ''), 80));
    perform public.notify(py.account_id, 'payment_failed', 'receipt', 'Your payment was not completed', 'Paystack did not complete this payment, so nothing changed on your plan. You can try again from the Plan page whenever you like.', '#plan', 'failed:' || ref);
    return jsonb_build_object('ok', false, 'status', case when prov_status = 'abandoned' then 'abandoned' else 'failed' end);
  end if;
  if paid_kobo is distinct from py.amount_kobo or upper(coalesce(cur, '')) <> py.currency then
    update public.payments set status = 'review', failure_reason = left('Paid ' || coalesce(paid_kobo::text, '?') || ' ' || coalesce(cur, '?') || ' but ' || py.amount_kobo || ' ' || py.currency || ' was expected', 200), updated_at = now() where id = py.id;
    insert into public.billing_events (reference, outcome, detail) values (ref, 'amount_mismatch', 'paid ' || coalesce(paid_kobo::text, '?') || ' ' || coalesce(cur, '?') || ', expected ' || py.amount_kobo || ' ' || py.currency);
    perform public.notify(py.account_id, 'payment_review', 'receipt', 'We are checking your payment', 'The amount Paystack reported does not match your order, so your plan was not changed. The Mediary team will look at it. Reference: ' || ref, '#plan', 'review:' || ref);
    perform public.notify_admins('payment_review', 'A payment needs a check', coalesce(py.email, 'An account') || ': ' || ref || ' does not match the order.', '#console/payments', 'review:' || ref);
    return jsonb_build_object('ok', false, 'status', 'review');
  end if;
  if py.account_id is null then update public.payments set status = 'review', failure_reason = 'The account no longer exists', updated_at = now() where id = py.id; return jsonb_build_object('ok', false, 'status', 'review'); end if;
  select * into p from public.plans where id = py.plan_id;
  select * into s from public.subscriptions where account_id = py.account_id for update;
  iv := case when py.cycle = 'annual' then interval '1 year' else interval '1 month' end;
  base := now();
  if py.kind = 'renewal' and s.account_id is not null and (s.plan_id = py.plan_id or py.auto) and s.current_period_end is not null and s.current_period_end > now() then base := s.current_period_end; end if;   -- renewing early adds time; it never loses any
  pend := base + iv;
  rcpt := 'MED-' || lpad(nextval('public.receipt_seq')::text, 6, '0');
  insert into public.subscriptions as x (account_id, plan_id, cycle, status, source, current_period_end, grace_days, reason, updated_at, pending_plan_id, pending_cycle, cancelled_at, last_payment_id)
    values (py.account_id, py.plan_id, py.cycle, 'active', 'paystack', pend, coalesce(s.grace_days, 7), 'Paid online (' || ref || ')', now(), null, null, null, py.id)
    on conflict (account_id) do update set plan_id = excluded.plan_id, cycle = excluded.cycle, status = 'active', source = 'paystack', current_period_end = excluded.current_period_end,
      reason = excluded.reason, updated_at = now(), pending_plan_id = null, pending_cycle = null, cancelled_at = null, last_payment_id = excluded.last_payment_id, auto_renew_failures = 0, next_charge_try = null;
  update public.payments set status = 'success', channel = left(chan, 40), paid_at = coalesce(paid_when, now()), period_start = base, period_end = pend, receipt_no = rcpt, failure_reason = null, updated_at = now() where id = py.id;
  insert into public.billing_events (event_key, reference, outcome, detail) values ('paid:' || ref, ref, 'activated', rcpt || ' ' || py.plan_id || ' ' || py.cycle) on conflict (event_key) do nothing;
  perform public.notify(py.account_id, 'payment_received', 'receipt', 'Payment received: receipt ' || rcpt, case when py.auto then 'Renewed automatically with your saved card. ' else '' end || p.name || ' (' || py.cycle || '), ' || (py.amount_kobo / 100.0)::text || ' ' || py.currency || case when py.credit_kobo > 0 then ' (after a credit of ' || (py.credit_kobo / 100.0)::text || ' for unused time on your previous plan)' else '' end || '. Your plan is active until ' || to_char(pend at time zone 'Africa/Lagos', 'DD Mon YYYY') || '. You can open or print the receipt on the Plan page.', '#plan', 'paid:' || ref);
  insert into public.platform_audit (actor, actor_email, action, target_type, target_id, target_name, detail)
    values (null, py.email, 'billing.payment', 'account', py.account_id::text, py.email,
      jsonb_build_object('summary', 'Payment received: ' || p.name || ' (' || py.cycle || ') ' || (py.amount_kobo / 100.0)::text || ' ' || py.currency || ', receipt ' || rcpt || ', plan active to ' || to_char(pend at time zone 'Africa/Lagos', 'DD Mon YYYY'), 'reference', ref, 'kind', py.kind, 'auto', py.auto, 'credit_kobo', py.credit_kobo));
  return jsonb_build_object('ok', true, 'status', 'success', 'duplicate', false, 'receipt_no', rcpt, 'plan_id', py.plan_id, 'period_end', pend);
end $$;

create or replace function public.notifications_sweep(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s record; d numeric; th int; endtxt text; t0 timestamptz := clock_timestamp(); fresh int; graceend timestamptz;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  update public.subscriptions x set status = public.billing_sub_status(x), updated_at = now() where x.status in ('active','past_due','cancelled') and public.billing_sub_status(x) <> x.status;
  for s in select sb.*, p.name plan_name from public.subscriptions sb join public.plans p on p.id = sb.plan_id
            where sb.current_period_end is not null and sb.plan_id <> 'founding' and sb.status in ('active','past_due','cancelled','expired')
              and sb.current_period_end > now() - make_interval(days => sb.grace_days + 3) loop
    endtxt := to_char(s.current_period_end at time zone 'Africa/Lagos', 'DD Mon YYYY');
    d := extract(epoch from (s.current_period_end - now())) / 86400.0;
    graceend := s.current_period_end + make_interval(days => s.grace_days);
    if s.status = 'active' and d > 0 and d <= 3 and s.auto_renew and exists (select 1 from public.payment_methods pm where pm.account_id = s.account_id) then
      perform public.notify(s.account_id, 'autorenew_upcoming', 'reminder', 'Your ' || coalesce((select name from public.plans where id = coalesce(s.pending_plan_id, s.plan_id)), s.plan_name) || ' plan renews automatically on ' || endtxt,
        'We will charge ' || coalesce((select (public.billing_price(pl, coalesce(s.pending_cycle, s.cycle)) / 100.0)::text || ' ' || pl.currency from public.plans pl where pl.id = coalesce(s.pending_plan_id, s.plan_id)), 'your plan price') || ' to your saved card. To stop this, switch off automatic renewal on the Plan page before that date.',
        '#plan', 'arn:' || s.current_period_end::date);
    elsif s.status = 'active' and d > 0 and d <= 7 and not (s.auto_renew and exists (select 1 from public.payment_methods pm where pm.account_id = s.account_id)) then
      th := case when d <= 1 then 1 when d <= 3 then 3 else 7 end;
      perform public.notify(s.account_id, 'renewal_due', 'reminder', 'Your ' || s.plan_name || ' plan ends on ' || endtxt,
        case when s.pending_plan_id is not null then 'You chose to switch to another plan when this period ends. Nothing is charged until then; you pay for the new plan at that point.'
             else 'Renew from the Plan page before this date to keep ' || s.plan_name || '. If it ends, Free limits apply and nothing is deleted.' end,
        '#plan', 'due:' || s.current_period_end::date || ':' || th);
    elsif s.status = 'cancelled' and d > 0 and d <= 3 then
      perform public.notify(s.account_id, 'plan_ending', 'reminder', 'Your cancelled ' || s.plan_name || ' plan ends on ' || endtxt, 'After this date Free limits apply. Your content stays. You can keep your plan from the Plan page until then.', '#plan', 'cancelend:' || s.current_period_end::date);
    elsif d <= 0 and s.status in ('active','past_due') and now() <= graceend then
      perform public.notify(s.account_id, 'grace_started', 'reminder', 'Your ' || s.plan_name || ' plan has ended: renew within ' || s.grace_days || ' days',
        'Everything still works for now. Renew from the Plan page by ' || to_char(graceend at time zone 'Africa/Lagos', 'DD Mon YYYY') || ' to keep ' || s.plan_name || '.', '#plan', 'grace:' || s.current_period_end::date);
      if now() > graceend - interval '1 day' then
        perform public.notify(s.account_id, 'grace_ending', 'reminder', 'Last day to renew your ' || s.plan_name || ' plan', 'After today Free limits apply. Your content stays safe; only new additions are limited.', '#plan', 'graceend:' || s.current_period_end::date);
      end if;
    elsif s.status = 'expired' or (d <= 0 and now() > graceend) or (s.status = 'cancelled' and d <= 0) then
      perform public.notify(s.account_id, 'plan_ended', 'reminder', 'Your ' || s.plan_name || ' plan has ended', 'Free limits now apply. Nothing was deleted: your outlets, stories and files are all still here. Choose a plan on the Plan page whenever you are ready.', '#plan', 'ended:' || s.current_period_end::date);
    end if;
  end loop;
  select count(*) into fresh from public.notifications where created_at >= t0;
  return jsonb_build_object('created', fresh);
end $$;

-- ---------- 7. privileges ----------
revoke all on function public.billing_min_charge(), public.billing_credit(uuid), public.billing_quote_calc(uuid, text, text), public.trg_method_retire() from public, anon, authenticated;
revoke all on function public.billing_quote(text, text), public.billing_start_checkout(text, text, boolean), public.my_billing(), public.billing_set_auto_renew(boolean), public.billing_remove_method() from public, anon;
grant execute on function public.billing_quote(text, text), public.billing_start_checkout(text, text, boolean), public.my_billing(), public.billing_set_auto_renew(boolean), public.billing_remove_method() to authenticated;
revoke all on function public.billing_save_method(text, text, text, text, boolean, text, text, text, text, text), public.billing_due_charges(text, int), public.billing_charge_failed(text, text, text), public.billing_retired_methods(text), public.billing_retired_done(text, uuid), public.billing_pending_auto(text) from public;
grant execute on function public.billing_save_method(text, text, text, text, boolean, text, text, text, text, text), public.billing_due_charges(text, int), public.billing_charge_failed(text, text, text), public.billing_retired_methods(text), public.billing_retired_done(text, uuid), public.billing_pending_auto(text) to anon, authenticated;   -- guarded by the shared secret
revoke all on public.payment_methods, public.payment_methods_retired from anon, authenticated;
revoke all on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz), public.notifications_sweep(text) from public;
grant execute on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz), public.notifications_sweep(text) to anon, authenticated;

commit;
