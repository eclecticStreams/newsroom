-- Mediary 1.12.0 — Billing with Paystack (payments, checkout, renewal, cancel, scheduled downgrade, receipts, owner reporting).
-- Run in the Supabase SQL Editor after 1.11.x. One transaction; safe to run again. Nothing is deleted.
-- It EXTENDS the 1.10.0 subscriptions table and plan functions; there is no second subscription system.
begin;

-- ---------- 1. tables ----------
alter table public.subscriptions add column if not exists pending_plan_id text references public.plans(id);   -- a downgrade chosen by the person; applies when the paid period ends
alter table public.subscriptions add column if not exists pending_cycle text check (pending_cycle in ('monthly','annual'));
alter table public.subscriptions add column if not exists cancelled_at timestamptz;
alter table public.subscriptions add column if not exists last_payment_id uuid;

create sequence if not exists public.receipt_seq;
create table if not exists public.payments (            -- one row per checkout; money is kept as whole kobo, never decimals
  id uuid primary key default gen_random_uuid(),
  account_id uuid references auth.users(id) on delete set null,   -- payment history is kept even if the account is removed
  email text,
  plan_id text not null references public.plans(id),
  cycle text not null check (cycle in ('monthly','annual')),
  kind text not null check (kind in ('new','renewal','upgrade')),
  amount_kobo bigint not null check (amount_kobo > 0),
  currency text not null default 'NGN',
  status text not null default 'pending' check (status in ('pending','success','failed','abandoned','review')),
  provider text not null default 'paystack',
  reference text not null unique,
  channel text,
  paid_at timestamptz,
  period_start timestamptz,
  period_end timestamptz,
  receipt_no text unique,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists payments_account_created on public.payments (account_id, created_at desc);
create index if not exists payments_status_created on public.payments (status, created_at desc);
create table if not exists public.billing_events (      -- what the payment server told the database (one line per confirmation attempt)
  id bigserial primary key,
  event_key text unique,                                -- set only for a successful activation, so the same payment can never be applied twice
  reference text,
  outcome text not null,
  detail text,
  created_at timestamptz not null default now()
);
create table if not exists public.billing_secrets (     -- the shared secret between the payment server and the database; only you set it, in the SQL Editor
  key text primary key,
  value text not null check (char_length(value) >= 24),
  updated_at timestamptz not null default now()
);
alter table public.payments enable row level security;
alter table public.billing_events enable row level security;
alter table public.billing_secrets enable row level security;
drop policy if exists "payments read own" on public.payments;
create policy "payments read own" on public.payments for select to authenticated using (account_id = auth.uid());

-- ---------- 2. which plan applies: a cancelled plan lasts to the end of the paid period; a scheduled downgrade starts when it ends ----------
create or replace function public.account_plan_id(acct uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select
      case when s.pending_plan_id is not null and s.current_period_end is not null and now() > s.current_period_end then s.pending_plan_id else s.plan_id end
    from public.subscriptions s
    where s.account_id = acct and s.status in ('active','cancelled','past_due')
      and (s.current_period_end is null
           or now() <= s.current_period_end + make_interval(days => case when s.status = 'cancelled' then 0 else s.grace_days end))), 'free')
$$;

-- ---------- 3. helpers ----------
create or replace function public.billing_price(p public.plans, cyc text) returns bigint
language sql immutable as $$
  select case when cyc = 'annual' then coalesce(p.promo_annual_kobo, p.price_annual_kobo) else coalesce(p.promo_monthly_kobo, p.price_monthly_kobo) end
$$;
create or replace function public.billing_sub_status(s public.subscriptions) returns text
language sql stable as $$
  select case
    when s.status in ('active','past_due') and s.current_period_end is not null and now() > s.current_period_end + make_interval(days => s.grace_days) then 'expired'
    when s.status in ('active','past_due') and s.current_period_end is not null and now() > s.current_period_end then 'past_due'
    when s.status = 'cancelled' and s.current_period_end is not null and now() > s.current_period_end then 'expired'
    else s.status end
$$;
create or replace function public.billing_secret_ok(secret text) returns boolean
language sql stable security definer set search_path = public as $$
  select secret is not null and exists (select 1 from public.billing_secrets where key = 'webhook' and value = secret)
$$;

-- ---------- 4. what the signed-in person sees: their subscription, what is scheduled, their payments ----------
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
      'pending_plan_id', s.pending_plan_id, 'pending_plan_name', (select name from public.plans where id = s.pending_plan_id), 'pending_cycle', s.pending_cycle,
      'complimentary', (s.source = 'admin' and s.current_period_end is null and s.status = 'active'));
  end if;
  return jsonb_build_object('subscription', sub, 'online_payment', exists (select 1 from public.billing_secrets where key = 'webhook'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'reference', x.reference, 'plan_id', x.plan_id, 'plan_name', x.plan_name, 'cycle', x.cycle, 'kind', x.kind,
        'amount_kobo', x.amount_kobo, 'currency', x.currency, 'status', x.st, 'channel', x.channel, 'receipt_no', x.receipt_no, 'paid_at', x.paid_at,
        'period_start', x.period_start, 'period_end', x.period_end, 'created_at', x.created_at, 'email', x.email, 'failure_reason', x.failure_reason) order by x.created_at desc)
      from (select py.*, pl.name plan_name, case when py.status = 'pending' and py.created_at < now() - interval '1 hour' then 'abandoned' else py.status end st
              from public.payments py join public.plans pl on pl.id = py.plan_id where py.account_id = uid order by py.created_at desc limit 50) x), '[]'::jsonb));
end $$;

-- ---------- 5. choosing a plan ----------
-- Upgrade or first purchase or renewal: a payment record is created (the amount comes from the plan row, never from the browser) and the payment server takes it to Paystack.
-- Downgrade while a paid period is running: nothing is charged; the change is scheduled for the end of the period.
create or replace function public.billing_start_checkout(plan text, cyc text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); p public.plans; cur public.plans; s public.subscriptions; amt bigint; k text; ref text; mail text; eff text;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  if cyc not in ('monthly','annual') then raise exception 'Choose monthly or annual'; end if;
  select * into p from public.plans where id = plan;
  if not found or not p.active or not p.listed then raise exception 'That plan cannot be bought online'; end if;
  amt := public.billing_price(p, cyc);
  if coalesce(amt, 0) <= 0 then raise exception 'That plan is free. To move to it, cancel your paid plan.'; end if;
  select * into s from public.subscriptions where account_id = uid;
  if s.account_id is not null and s.source = 'admin' and s.current_period_end is null and s.status = 'active' then
    raise exception 'Your account has complimentary access set by the Mediary team, so there is nothing to pay. Contact us to change it.'; end if;
  eff := public.account_plan_id(uid);
  select * into cur from public.plans where id = eff;
  if s.account_id is not null and eff <> 'free' then
    if p.id = s.plan_id then k := 'renewal';
    elsif p.sort > cur.sort then k := 'upgrade';
    elsif s.current_period_end is not null and now() <= s.current_period_end and s.status in ('active','cancelled') then
      update public.subscriptions set pending_plan_id = p.id, pending_cycle = cyc, status = 'active', cancelled_at = null, updated_at = now() where account_id = uid;
      perform public.platform_log('billing.downgrade_scheduled', 'account', uid::text, (select email from public.profiles where id = uid),
        jsonb_build_object('summary', 'Downgrade to ' || p.name || ' (' || cyc || ') scheduled for ' || to_char(s.current_period_end at time zone 'Africa/Lagos', 'DD Mon YYYY'), 'plan', p.id));
      return jsonb_build_object('scheduled', true, 'plan_id', p.id, 'plan_name', p.name, 'cycle', cyc, 'effective', s.current_period_end);
    else k := 'new'; end if;
  else k := 'new'; end if;
  if (select count(*) from public.payments where account_id = uid and status = 'pending' and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Too many unfinished payments. Please wait a few minutes.'; end if;
  update public.payments set status = 'abandoned', updated_at = now() where account_id = uid and status = 'pending' and created_at < now() - interval '1 hour';
  select email into mail from public.profiles where id = uid;
  if mail is null then select email into mail from auth.users where id = uid; end if;
  ref := 'MED-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 18));
  insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, currency, reference) values (uid, mail, p.id, cyc, k, amt, p.currency, ref);
  return jsonb_build_object('scheduled', false, 'reference', ref, 'amount_kobo', amt, 'currency', p.currency, 'email', mail, 'plan_id', p.id, 'plan_name', p.name, 'cycle', cyc, 'kind', k);
end $$;

-- cancel: keep everything until the paid period ends, then Free limits apply (nothing is deleted)
create or replace function public.billing_cancel() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.subscriptions;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select * into s from public.subscriptions where account_id = uid for update;
  if not found or public.account_plan_id(uid) = 'free' then raise exception 'There is no paid plan to cancel'; end if;
  if s.source = 'admin' and s.current_period_end is null then raise exception 'Your access is complimentary, so there is nothing to cancel. Contact us to change it.'; end if;
  update public.subscriptions set status = 'cancelled', cancelled_at = now(), pending_plan_id = null, pending_cycle = null, updated_at = now() where account_id = uid;
  perform public.platform_log('billing.cancel', 'account', uid::text, (select email from public.profiles where id = uid),
    jsonb_build_object('summary', 'Cancelled; access continues until ' || coalesce(to_char(s.current_period_end at time zone 'Africa/Lagos', 'DD Mon YYYY'), 'the end of the period')));
  return jsonb_build_object('ok', true, 'access_until', s.current_period_end);
end $$;
-- undo a cancellation or a scheduled downgrade while the paid period is still running
create or replace function public.billing_resume() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.subscriptions;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select * into s from public.subscriptions where account_id = uid for update;
  if not found then raise exception 'There is no subscription'; end if;
  if s.current_period_end is not null and now() > s.current_period_end then raise exception 'This period has ended. Choose a plan to renew.'; end if;
  update public.subscriptions set status = 'active', cancelled_at = null, pending_plan_id = null, pending_cycle = null, updated_at = now() where account_id = uid;
  perform public.platform_log('billing.resume', 'account', uid::text, (select email from public.profiles where id = uid), jsonb_build_object('summary', 'Cancellation or scheduled downgrade removed'));
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 6. confirming a payment (called ONLY by the payment server, after it has asked Paystack itself) ----------
-- It needs the shared secret, is idempotent on the payment reference, and activates only when the paid amount and currency equal what was recorded at checkout.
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
    return jsonb_build_object('ok', false, 'status', case when prov_status = 'abandoned' then 'abandoned' else 'failed' end);
  end if;
  if paid_kobo is distinct from py.amount_kobo or upper(coalesce(cur, '')) <> py.currency then
    update public.payments set status = 'review', failure_reason = left('Paid ' || coalesce(paid_kobo::text, '?') || ' ' || coalesce(cur, '?') || ' but ' || py.amount_kobo || ' ' || py.currency || ' was expected', 200), updated_at = now() where id = py.id;
    insert into public.billing_events (reference, outcome, detail) values (ref, 'amount_mismatch', 'paid ' || coalesce(paid_kobo::text, '?') || ' ' || coalesce(cur, '?') || ', expected ' || py.amount_kobo || ' ' || py.currency);
    return jsonb_build_object('ok', false, 'status', 'review');
  end if;
  if py.account_id is null then update public.payments set status = 'review', failure_reason = 'The account no longer exists', updated_at = now() where id = py.id; return jsonb_build_object('ok', false, 'status', 'review'); end if;
  select * into p from public.plans where id = py.plan_id;
  select * into s from public.subscriptions where account_id = py.account_id for update;
  iv := case when py.cycle = 'annual' then interval '1 year' else interval '1 month' end;
  base := now();
  if py.kind = 'renewal' and s.account_id is not null and s.plan_id = py.plan_id and s.current_period_end is not null and s.current_period_end > now() then base := s.current_period_end; end if;   -- renewing early adds time; it never loses any
  pend := base + iv;
  rcpt := 'MED-' || lpad(nextval('public.receipt_seq')::text, 6, '0');
  insert into public.subscriptions as x (account_id, plan_id, cycle, status, source, current_period_end, grace_days, reason, updated_at, pending_plan_id, pending_cycle, cancelled_at, last_payment_id)
    values (py.account_id, py.plan_id, py.cycle, 'active', 'paystack', pend, coalesce(s.grace_days, 7), 'Paid online (' || ref || ')', now(), null, null, null, py.id)
    on conflict (account_id) do update set plan_id = excluded.plan_id, cycle = excluded.cycle, status = 'active', source = 'paystack', current_period_end = excluded.current_period_end,
      reason = excluded.reason, updated_at = now(), pending_plan_id = null, pending_cycle = null, cancelled_at = null, last_payment_id = excluded.last_payment_id;
  update public.payments set status = 'success', channel = left(chan, 40), paid_at = coalesce(paid_when, now()), period_start = base, period_end = pend, receipt_no = rcpt, failure_reason = null, updated_at = now() where id = py.id;
  insert into public.billing_events (event_key, reference, outcome, detail) values ('paid:' || ref, ref, 'activated', rcpt || ' ' || py.plan_id || ' ' || py.cycle) on conflict (event_key) do nothing;
  insert into public.platform_audit (actor, actor_email, action, target_type, target_id, target_name, detail)
    values (null, py.email, 'billing.payment', 'account', py.account_id::text, py.email,
      jsonb_build_object('summary', 'Payment received: ' || p.name || ' (' || py.cycle || ') ' || (py.amount_kobo / 100.0)::text || ' ' || py.currency || ', receipt ' || rcpt || ', plan active to ' || to_char(pend at time zone 'Africa/Lagos', 'DD Mon YYYY'), 'reference', ref, 'kind', py.kind));
  return jsonb_build_object('ok', true, 'status', 'success', 'duplicate', false, 'receipt_no', rcpt, 'plan_id', py.plan_id, 'period_end', pend);
end $$;

-- ---------- 7. Owner Console ----------
create or replace function public.platform_payments(max_rows int default 200) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object(
    'online_payment', exists (select 1 from public.billing_secrets where key = 'webhook'),
    'totals', jsonb_build_object(
      'revenue_month_kobo', coalesce((select sum(amount_kobo) from public.payments where status = 'success' and paid_at >= public.month_start()), 0),
      'revenue_total_kobo', coalesce((select sum(amount_kobo) from public.payments where status = 'success'), 0),
      'success', (select count(*) from public.payments where status = 'success'),
      'failed', (select count(*) from public.payments where status in ('failed','abandoned') or (status = 'pending' and created_at < now() - interval '1 hour')),
      'review', (select count(*) from public.payments where status = 'review'),
      'pending', (select count(*) from public.payments where status = 'pending' and created_at >= now() - interval '1 hour')),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'reference', x.reference, 'email', x.email, 'plan_id', x.plan_id, 'plan_name', x.plan_name, 'cycle', x.cycle, 'kind', x.kind,
        'amount_kobo', x.amount_kobo, 'currency', x.currency, 'status', x.st, 'channel', x.channel, 'receipt_no', x.receipt_no, 'paid_at', x.paid_at, 'period_end', x.period_end,
        'created_at', x.created_at, 'failure_reason', x.failure_reason) order by x.created_at desc)
      from (select py.*, pl.name plan_name, case when py.status = 'pending' and py.created_at < now() - interval '1 hour' then 'abandoned' else py.status end st
              from public.payments py join public.plans pl on pl.id = py.plan_id order by py.created_at desc limit greatest(1, least(coalesce(max_rows, 200), 500))) x), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('at', e.created_at, 'reference', e.reference, 'outcome', e.outcome, 'detail', e.detail) order by e.id desc)
      from (select * from public.billing_events where outcome <> 'activated' order by id desc limit 30) e), '[]'::jsonb));
end $$;

-- ---------- 8. privileges ----------
revoke all on public.payments, public.billing_events, public.billing_secrets from anon;
revoke all on public.billing_events, public.billing_secrets from authenticated;
revoke insert, update, delete on public.payments from authenticated;
grant select on public.payments to authenticated;
revoke all on sequence public.receipt_seq from anon, authenticated;
revoke all on sequence public.billing_events_id_seq from anon, authenticated;
revoke all on function public.billing_price(public.plans, text), public.billing_sub_status(public.subscriptions), public.billing_secret_ok(text), public.account_plan_id(uuid) from public, anon, authenticated;
revoke all on function public.my_billing(), public.billing_start_checkout(text, text), public.billing_cancel(), public.billing_resume(), public.platform_payments(int) from public, anon;
grant execute on function public.my_billing(), public.billing_start_checkout(text, text), public.billing_cancel(), public.billing_resume(), public.platform_payments(int) to authenticated;
revoke all on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz) from public;
grant execute on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz) to anon, authenticated;   -- guarded by the shared secret

commit;
