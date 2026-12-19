-- Mediary 1.16.0 — 14-day free trials (no card, once per account) and promo codes (first payment only).
-- Run in the Supabase SQL Editor after 1.15.x. One transaction; safe to run again. Nothing is deleted and no plan price is ever changed.
begin;

-- ---------- 1. a trial is a subscription whose source is 'trial' ----------
alter table public.subscriptions drop constraint if exists subscriptions_source_check;
alter table public.subscriptions add constraint subscriptions_source_check check (source in ('free','admin','paystack','trial'));

create table if not exists public.account_trials (            -- one row per account, ever: the primary key is what makes a trial once-per-account
  account_id uuid primary key references auth.users(id) on delete cascade,
  plan_id text not null references public.plans(id),
  days int not null check (days between 1 and 60),
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  status text not null default 'active' check (status in ('active','ended','converted')),
  converted_at timestamptz
);
alter table public.account_trials enable row level security;

-- ---------- 2. promo codes ----------
create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'),
  description text,
  kind text not null check (kind in ('percent','fixed','months')),   -- percent off · fixed naira off · free months (taken off the first payment)
  value bigint not null check (value > 0),                            -- percent 1–100 · kobo · months 1–12
  plan_ids text[] not null default '{}',                              -- empty = every plan
  cycle text not null default 'any' check (cycle in ('any','monthly','annual')),
  starts_at timestamptz,
  expires_at timestamptz,
  max_uses int check (max_uses is null or max_uses > 0),
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind <> 'percent' or value <= 100),
  check (kind <> 'months' or value <= 12)
);
create unique index if not exists promo_codes_code_uq on public.promo_codes (upper(code));
create table if not exists public.promo_redemptions (          -- written only when a verified payment succeeds
  id uuid primary key default gen_random_uuid(),
  promo_id uuid not null references public.promo_codes(id) on delete restrict,
  account_id uuid not null references auth.users(id) on delete cascade,
  payment_id uuid not null unique references public.payments(id) on delete cascade,
  kobo bigint not null,
  created_at timestamptz not null default now(),
  unique (promo_id, account_id)
);
alter table public.promo_codes enable row level security;
alter table public.promo_redemptions enable row level security;
revoke all on public.account_trials, public.promo_codes, public.promo_redemptions from anon, authenticated;

alter table public.payments add column if not exists promo_id uuid references public.promo_codes(id) on delete set null;
alter table public.payments add column if not exists promo_kobo bigint not null default 0;
alter table public.payments add column if not exists promo_code text;

-- ---------- 3. trial rules ----------
create or replace function public.trial_config() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('enabled', coalesce((v->>'enabled')::boolean, true), 'days', coalesce((v->>'days')::int, 14), 'plan_id', coalesce(nullif(v->>'plan_id', ''), 'starter'))
  from (select (select value from public.platform_config where key = 'trial') v) q
$$;

create or replace function public.trial_eligible(acct uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c jsonb := public.trial_config(); p public.plans;
begin
  if not (c->>'enabled')::boolean then return jsonb_build_object('ok', false, 'reason', 'Free trials are not available right now'); end if;
  select * into p from public.plans where id = c->>'plan_id';
  if not found or not p.active or p.id = 'free' or coalesce(p.price_monthly_kobo, 0) <= 0 then return jsonb_build_object('ok', false, 'reason', 'Free trials are not available right now'); end if;
  if exists (select 1 from public.account_trials where account_id = acct) then return jsonb_build_object('ok', false, 'reason', 'This account has already had its free trial'); end if;
  if exists (select 1 from public.payments where account_id = acct and status = 'success') then return jsonb_build_object('ok', false, 'reason', 'Free trials are for accounts that have not paid yet'); end if;
  if public.account_plan_id(acct) <> 'free' then return jsonb_build_object('ok', false, 'reason', 'You already have a plan'); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.trial_start() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e jsonb; c jsonb := public.trial_config(); p public.plans; endt timestamptz; d int;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  perform pg_advisory_xact_lock(hashtext('trial:' || uid::text));
  e := public.trial_eligible(uid);
  if not (e->>'ok')::boolean then raise exception '%', e->>'reason'; end if;
  select * into p from public.plans where id = c->>'plan_id';
  d := (c->>'days')::int; endt := now() + make_interval(days => d);
  insert into public.account_trials (account_id, plan_id, days, started_at, ends_at) values (uid, p.id, d, now(), endt);
  insert into public.subscriptions as x (account_id, plan_id, cycle, status, source, current_period_end, grace_days, reason, updated_at)
    values (uid, p.id, 'monthly', 'active', 'trial', endt, 0, 'Free trial', now())
    on conflict (account_id) do update set plan_id = excluded.plan_id, cycle = 'monthly', status = 'active', source = 'trial', current_period_end = excluded.current_period_end,
      grace_days = 0, reason = 'Free trial', updated_at = now(), pending_plan_id = null, pending_cycle = null, cancelled_at = null, auto_renew = false, auto_renew_failures = 0, next_charge_try = null;
  perform public.notify(uid, 'trial_started', 'activity', 'Your ' || d || '-day free trial of ' || p.name || ' has started',
    'Everything in ' || p.name || ' is open until ' || to_char(endt at time zone 'Africa/Lagos', 'DD Mon YYYY') || '. No card was taken and nothing is charged automatically. When it ends you simply return to Free; nothing is deleted.', '#plan', 'trial:start');
  perform public.platform_log('trial.start', 'account', uid::text, (select email from public.profiles where id = uid), jsonb_build_object('summary', 'Started a ' || d || '-day free trial of ' || p.name, 'plan', p.id, 'ends_at', endt));
  return jsonb_build_object('ok', true, 'plan_id', p.id, 'plan_name', p.name, 'days', d, 'ends_at', endt);
end $$;

-- ---------- 4. promo code rules (one function; the review screen and checkout both use it, so they cannot disagree) ----------
create or replace function public.promo_check(acct uuid, raw text, p public.plans, cyc text, price bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.promo_codes; used int; k bigint; cap bigint; lbl text; mn bigint := public.billing_min_charge();
begin
  select * into c from public.promo_codes where upper(code) = upper(btrim(coalesce(raw, '')));
  if not found or not c.active then raise exception 'That code is not valid'; end if;
  if c.starts_at is not null and c.starts_at > now() then raise exception 'That code is not active yet'; end if;
  if c.expires_at is not null and c.expires_at <= now() then raise exception 'That code has expired'; end if;
  if cardinality(c.plan_ids) > 0 and not (p.id = any (c.plan_ids)) then raise exception 'That code does not apply to the % plan', p.name; end if;
  if c.cycle <> 'any' and c.cycle <> cyc then raise exception 'That code is for % payments only', c.cycle; end if;
  if p.promo_monthly_kobo is not null or p.promo_annual_kobo is not null then raise exception 'This plan already has a promotional price, so a code cannot be added'; end if;
  if exists (select 1 from public.payments where account_id = acct and status = 'success') or exists (select 1 from public.promo_redemptions where promo_id = c.id and account_id = acct) then
    raise exception 'Codes can only be used on your first payment'; end if;
  if c.max_uses is not null then
    select (select count(*) from public.promo_redemptions where promo_id = c.id)
         + (select count(distinct account_id) from public.payments where promo_id = c.id and status = 'pending' and created_at > now() - interval '1 hour' and account_id <> acct) into used;
    if used >= c.max_uses then raise exception 'That code has been fully used'; end if;
  end if;
  k := case c.kind when 'percent' then floor(price * c.value / 100.0)::bigint
                   when 'fixed' then least(c.value, price)
                   else floor(price * least(c.value, case when cyc = 'annual' then 12 else 1 end) / (case when cyc = 'annual' then 12 else 1 end)::numeric)::bigint end;
  cap := greatest(price - mn, 0);
  k := least(k, cap);
  if k <= 0 then raise exception 'That code gives no discount on this plan'; end if;
  lbl := case c.kind when 'percent' then c.value || '% off' when 'fixed' then (c.value / 100.0)::text || ' NGN off' else c.value || ' free month' || case when c.value > 1 then 's' else '' end end;
  return jsonb_build_object('ok', true, 'id', c.id, 'code', c.code, 'kobo', k, 'label', lbl);
end $$;

-- ---------- 5. billing uses them (the plan price itself is never modified) ----------
drop function if exists public.billing_quote_calc(uuid, text, text);
drop function if exists public.billing_quote(text, text);
drop function if exists public.billing_start_checkout(text, text, boolean);

create or replace function public.billing_quote_calc(uid uuid, plan text, cyc text, promo text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.plans; cur public.plans; s public.subscriptions; price bigint; list bigint; k text; eff text; cr bigint := 0; ch bigint; ps timestamptz := now(); fp jsonb; fd bigint; rw bigint; rem bigint; istrial boolean := false; pm jsonb; pk bigint := 0;
begin
  if cyc not in ('monthly','annual') then raise exception 'Choose monthly or annual'; end if;
  select * into p from public.plans where id = plan;
  if not found or not p.active or not p.listed then raise exception 'That plan cannot be bought online'; end if;
  price := public.billing_price(p, cyc);
  list := case when cyc = 'annual' then p.price_annual_kobo else p.price_monthly_kobo end;
  if coalesce(price, 0) <= 0 then raise exception 'That plan is free. To move to it, cancel your paid plan.'; end if;
  select * into s from public.subscriptions where account_id = uid;
  istrial := coalesce(s.source = 'trial', false);   -- paying during a trial is a new purchase: it starts today, the unused trial days are not added
  if s.account_id is not null and s.source = 'admin' and s.current_period_end is null and s.status = 'active' then
    raise exception 'Your account has complimentary access set by the Mediary team, so there is nothing to pay. Contact us to change it.'; end if;
  eff := public.account_plan_id(uid);
  select * into cur from public.plans where id = eff;
  k := 'new';
  if s.account_id is not null and eff <> 'free' and not istrial then
    if p.id = s.plan_id then k := 'renewal';
    elsif p.sort > cur.sort then k := 'upgrade';
    elsif s.current_period_end is not null and now() <= s.current_period_end and s.status in ('active','cancelled') then k := 'downgrade';
    end if;
  end if;
  if k = 'renewal' and s.current_period_end is not null and s.current_period_end > now() then ps := s.current_period_end; end if;   -- same rule the payment uses: renewing early adds time
  fd := 0; rw := 0; fp := jsonb_build_object('reward_use', '[]'::jsonb);
  if k <> 'downgrade' then
    fp := public.founding_price_calc(uid, p, cyc, price, ps);
    fd := (fp->>'founding_kobo')::bigint; rw := (fp->>'reward_kobo')::bigint;
  end if;
  if promo is not null and btrim(promo) <> '' then
    if k <> 'new' then raise exception 'Codes can only be used on your first payment'; end if;
    if fd > 0 or rw > 0 then raise exception 'A code cannot be combined with another discount on your account'; end if;
    pm := public.promo_check(uid, promo, p, cyc, price);
    pk := (pm->>'kobo')::bigint;
  end if;
  rem := price - fd - rw - pk; ch := rem;
  if k = 'upgrade' then
    cr := least(public.billing_credit(uid), greatest(rem - public.billing_min_charge(), 0));
    ch := rem - cr;
  end if;
  return jsonb_build_object('kind', k, 'plan_id', p.id, 'plan_name', p.name, 'cycle', cyc, 'currency', p.currency, 'price_kobo', price, 'list_kobo', list,
    'founding_kobo', fd, 'founding_pct', coalesce((fp->>'founding_pct')::int, 0), 'reward_kobo', rw, 'reward_use', fp->'reward_use', 'discount_note', fp->>'note',
    'promo_kobo', pk, 'promo_id', pm->>'id', 'promo_code', pm->>'code', 'promo_label', pm->>'label', 'from_trial', istrial, 'credit_kobo', cr, 'charge_kobo', case when k = 'downgrade' then 0 else ch end,
    'effective', case when k = 'downgrade' then s.current_period_end else null end);
end $$;

create or replace function public.billing_quote(plan text, cyc text, promo text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  return public.billing_quote_calc(auth.uid(), plan, cyc, promo);
end $$;

create or replace function public.billing_start_checkout(plan text, cyc text, auto_renew boolean default false, promo text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); q jsonb; s public.subscriptions; ref text; mail text; pl public.plans;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  q := public.billing_quote_calc(uid, plan, cyc, promo);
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
  insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, credit_kobo, currency, reference, save_card, list_kobo, founding_kobo, reward_kobo, reward_use, promo_id, promo_kobo, promo_code)
    values (uid, mail, pl.id, cyc, q->>'kind', (q->>'charge_kobo')::bigint, (q->>'credit_kobo')::bigint, pl.currency, ref, coalesce(auto_renew, false),
            (q->>'list_kobo')::bigint, (q->>'founding_kobo')::bigint, (q->>'reward_kobo')::bigint, case when (q->>'reward_kobo')::bigint > 0 then q->'reward_use' else null end,
            nullif(q->>'promo_id', '')::uuid, coalesce((q->>'promo_kobo')::bigint, 0), q->>'promo_code');
  return jsonb_build_object('scheduled', false, 'reference', ref, 'amount_kobo', (q->>'charge_kobo')::bigint, 'credit_kobo', (q->>'credit_kobo')::bigint, 'currency', pl.currency, 'email', mail,
    'plan_id', pl.id, 'plan_name', pl.name, 'cycle', cyc, 'kind', q->>'kind', 'auto_renew', coalesce(auto_renew, false),
    'list_kobo', (q->>'list_kobo')::bigint, 'founding_kobo', (q->>'founding_kobo')::bigint, 'reward_kobo', (q->>'reward_kobo')::bigint, 'promo_kobo', coalesce((q->>'promo_kobo')::bigint, 0));
end $$;

create or replace function public.my_billing() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.subscriptions; st text; sub jsonb := null; nxt jsonb := null; pl public.plans; cyc text; price bigint; ps timestamptz; fp jsonb; list bigint; tr public.account_trials; te jsonb; tc jsonb;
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
    if s.source = 'paystack' and s.plan_id <> 'free' then
      select * into pl from public.plans where id = coalesce(s.pending_plan_id, s.plan_id); cyc := coalesce(s.pending_cycle, s.cycle);
      if found then
        price := public.billing_price(pl, cyc); list := case when cyc = 'annual' then pl.price_annual_kobo else pl.price_monthly_kobo end;
        ps := case when s.current_period_end > now() then s.current_period_end else now() end;
        fp := public.founding_price_calc(uid, pl, cyc, price, ps);
        nxt := jsonb_build_object('plan_name', pl.name, 'cycle', cyc, 'currency', pl.currency, 'list_kobo', list, 'price_kobo', price, 'founding_kobo', (fp->>'founding_kobo')::bigint, 'founding_pct', (fp->>'founding_pct')::int,
          'reward_kobo', (fp->>'reward_kobo')::bigint, 'net_kobo', price - (fp->>'founding_kobo')::bigint - (fp->>'reward_kobo')::bigint, 'note', fp->>'note');
      end if;
    end if;
  end if;
  select * into tr from public.account_trials where account_id = uid;
  te := public.trial_eligible(uid); tc := public.trial_config();
  return jsonb_build_object('trial', jsonb_build_object('available', coalesce((te->>'ok')::boolean, false), 'reason', te->>'reason', 'days', (tc->>'days')::int, 'plan_id', tc->>'plan_id',
      'plan_name', (select name from public.plans where id = tc->>'plan_id'), 'started_at', tr.started_at, 'ends_at', tr.ends_at,
      'status', case when tr.account_id is null then null when tr.status = 'active' and tr.ends_at <= now() then 'ended' else tr.status end,
      'on_trial', coalesce(s.source = 'trial', false) and tr.account_id is not null and tr.ends_at > now()),
    'subscription', sub, 'next_charge', nxt, 'online_payment', exists (select 1 from public.billing_secrets where key = 'webhook'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'reference', x.reference, 'plan_id', x.plan_id, 'plan_name', x.plan_name, 'cycle', x.cycle, 'kind', x.kind,
        'amount_kobo', x.amount_kobo, 'currency', x.currency, 'status', x.st, 'channel', x.channel, 'receipt_no', x.receipt_no, 'paid_at', x.paid_at,
        'period_start', x.period_start, 'period_end', x.period_end, 'created_at', x.created_at, 'email', x.email, 'failure_reason', x.failure_reason, 'auto', x.auto, 'credit_kobo', x.credit_kobo,
        'list_kobo', x.list_kobo, 'founding_kobo', x.founding_kobo, 'reward_kobo', x.reward_kobo, 'promo_kobo', x.promo_kobo, 'promo_code', x.promo_code) order by x.created_at desc)
      from (select py.*, pl2.name plan_name, case when py.status = 'pending' and py.created_at < now() - interval '1 hour' then 'abandoned' else py.status end st
              from public.payments py join public.plans pl2 on pl2.id = py.plan_id where py.account_id = uid order by py.created_at desc limit 50) x), '[]'::jsonb));
end $$;

-- the renewal reminders skip trials (a trial has its own reminders)
create or replace function public.notifications_sweep(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s record; d numeric; th int; endtxt text; t0 timestamptz := clock_timestamp(); fresh int; graceend timestamptz;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  update public.subscriptions x set status = public.billing_sub_status(x), updated_at = now() where x.status in ('active','past_due','cancelled') and public.billing_sub_status(x) <> x.status;
  for s in select sb.*, p.name plan_name from public.subscriptions sb join public.plans p on p.id = sb.plan_id
            where sb.current_period_end is not null and sb.source <> 'trial' and sb.plan_id <> 'founding' and sb.status in ('active','past_due','cancelled','expired')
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

-- ---------- 6. after a payment is verified: record the code used, mark a trial converted. Never blocks a payment. ----------
create or replace function public.trg_payment_offers() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if new.account_id is null then return new; end if;
    if new.promo_id is not null and coalesce(new.promo_kobo, 0) > 0 then
      insert into public.promo_redemptions (promo_id, account_id, payment_id, kobo) values (new.promo_id, new.account_id, new.id, new.promo_kobo) on conflict do nothing;
    end if;
    update public.account_trials set status = 'converted', converted_at = now() where account_id = new.account_id and status in ('active','ended');
  exception when others then
    insert into public.billing_events (reference, outcome, detail) values (new.reference, 'offers_error', left(sqlerrm, 200));
  end;
  return new;
end $$;
drop trigger if exists payments_offers on public.payments;
create trigger payments_offers after update of status on public.payments for each row
  when (old.status is distinct from 'success' and new.status = 'success') execute function public.trg_payment_offers();

-- ---------- 7. trial reminders and ending (daily job, secret-guarded like the others) ----------
create or replace function public.trial_sweep(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t record; d numeric; n_soon int := 0; n_end int := 0; th int; nm text;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  for t in select a.*, s.source sub_source from public.account_trials a left join public.subscriptions s on s.account_id = a.account_id where a.status = 'active' loop
    select name into nm from public.plans where id = t.plan_id;
    d := extract(epoch from (t.ends_at - now())) / 86400.0;
    if d > 0 and d <= 3 and t.sub_source = 'trial' then
      th := case when d <= 1 then 1 else 3 end;
      perform public.notify(t.account_id, 'trial_ending', 'reminder', 'Your free trial of ' || nm || ' ends on ' || to_char(t.ends_at at time zone 'Africa/Lagos', 'DD Mon YYYY'),
        'Choose a plan on the Plan page to keep ' || nm || '. If you do nothing you return to Free, and nothing is deleted. No card is on file, so nothing is charged.', '#plan', 'tre:' || th); n_soon := n_soon + 1;
    elsif d <= 0 then
      update public.account_trials set status = 'ended' where account_id = t.account_id;
      update public.subscriptions set status = 'expired', updated_at = now() where account_id = t.account_id and source = 'trial' and status = 'active';
      perform public.notify(t.account_id, 'trial_ended', 'reminder', 'Your free trial of ' || nm || ' has ended',
        'You are back on Free limits. Your outlets, stories and files are all still here. Choose a plan on the Plan page whenever you are ready.', '#plan', 'tre:end'); n_end := n_end + 1;
    end if;
  end loop;
  return jsonb_build_object('ending_soon', n_soon, 'ended', n_end);
end $$;

-- ---------- 8. owner console: trial settings and promo codes ----------
create or replace function public.trial_admin_get() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object('config', public.trial_config(),
    'stats', jsonb_build_object('started', (select count(*) from public.account_trials), 'active', (select count(*) from public.account_trials where status = 'active' and ends_at > now()),
      'converted', (select count(*) from public.account_trials where status = 'converted'), 'ended', (select count(*) from public.account_trials where status = 'ended' or (status = 'active' and ends_at <= now()))),
    'recent', coalesce((select jsonb_agg(x order by x.started_at desc) from (select t.account_id, pr.email, t.plan_id, t.started_at, t.ends_at,
        case when t.status = 'active' and t.ends_at <= now() then 'ended' else t.status end status
        from public.account_trials t left join public.profiles pr on pr.id = t.account_id order by t.started_at desc limit 50) x), '[]'::jsonb));
end $$;

create or replace function public.trial_admin_save(enabled boolean, days int, plan_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.plans;
begin
  perform public.assert_platform_admin();
  if days is null or days < 1 or days > 60 then raise exception 'A trial can last 1 to 60 days'; end if;
  select * into p from public.plans where id = plan_id;
  if not found or not p.active or p.id = 'free' or coalesce(p.price_monthly_kobo, 0) <= 0 then raise exception 'Choose an active paid plan for the trial'; end if;
  insert into public.platform_config (key, value, updated_at) values ('trial', jsonb_build_object('enabled', coalesce(enabled, true), 'days', days, 'plan_id', p.id), now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  perform public.platform_log('trial.settings', 'config', 'trial', 'Free trial', jsonb_build_object('summary', 'Free trial ' || case when coalesce(enabled, true) then 'on' else 'off' end || ': ' || days || ' days of ' || p.name));
  return public.trial_config();
end $$;

create or replace function public.trial_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('enabled', (c->>'enabled')::boolean and p.id is not null and p.active and coalesce(p.price_monthly_kobo, 0) > 0, 'days', (c->>'days')::int, 'plan_id', c->>'plan_id', 'plan_name', p.name)
  from (select public.trial_config() c) q left join public.plans p on p.id = q.c->>'plan_id'
$$;

create or replace function public.promo_admin_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'description', c.description, 'kind', c.kind, 'value', c.value, 'plan_ids', c.plan_ids, 'cycle', c.cycle,
      'starts_at', c.starts_at, 'expires_at', c.expires_at, 'max_uses', c.max_uses, 'active', c.active, 'created_at', c.created_at,
      'used', (select count(*) from public.promo_redemptions r where r.promo_id = c.id), 'given_kobo', coalesce((select sum(kobo) from public.promo_redemptions r where r.promo_id = c.id), 0),
      'state', case when not c.active then 'paused' when c.expires_at is not null and c.expires_at <= now() then 'expired' when c.starts_at is not null and c.starts_at > now() then 'scheduled'
                    when c.max_uses is not null and (select count(*) from public.promo_redemptions r where r.promo_id = c.id) >= c.max_uses then 'used up' else 'live' end) order by c.created_at desc)
    from public.promo_codes c), '[]'::jsonb);
end $$;

create or replace function public.promo_admin_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cid uuid := nullif(p->>'id', '')::uuid; cd text := upper(btrim(coalesce(p->>'code', ''))); k text := p->>'kind'; v bigint := nullif(p->>'value', '')::bigint; cy text := coalesce(nullif(p->>'cycle', ''), 'any');
  plans text[] := coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p->'plan_ids', '[]'::jsonb)) x), '{}'); mu int := nullif(p->>'max_uses', '')::int;
  sa timestamptz := nullif(p->>'starts_at', '')::timestamptz; ea timestamptz := nullif(p->>'expires_at', '')::timestamptz; old public.promo_codes; used int := 0; nid uuid;
begin
  perform public.assert_platform_admin();
  if cd !~ '^[A-Z0-9][A-Z0-9_-]{2,31}$' then raise exception 'A code is 3 to 32 letters, numbers, - or _'; end if;
  if k not in ('percent','fixed','months') then raise exception 'Choose the kind of discount'; end if;
  if v is null or v <= 0 then raise exception 'Enter the discount amount'; end if;
  if k = 'percent' and v > 100 then raise exception 'A percentage cannot be above 100'; end if;
  if k = 'months' and v > 12 then raise exception 'Free months can be 1 to 12'; end if;
  if cy not in ('any','monthly','annual') then raise exception 'Choose monthly, annual or any'; end if;
  if mu is not null and mu <= 0 then raise exception 'Maximum uses must be above zero (or empty for no limit)'; end if;
  if sa is not null and ea is not null and ea <= sa then raise exception 'The end date must be after the start date'; end if;
  if exists (select 1 from unnest(plans) x where not exists (select 1 from public.plans where id = x)) then raise exception 'One of the chosen plans does not exist'; end if;
  if cid is null then
    if exists (select 1 from public.promo_codes where upper(code) = cd) then raise exception 'That code already exists'; end if;
    insert into public.promo_codes (code, description, kind, value, plan_ids, cycle, starts_at, expires_at, max_uses, active, created_by)
      values (cd, left(nullif(btrim(p->>'description'), ''), 200), k, v, plans, cy, sa, ea, mu, coalesce((p->>'active')::boolean, true), auth.uid()) returning id into nid;
    perform public.platform_log('promo.create', 'promo', nid::text, cd, jsonb_build_object('summary', 'Created promo code ' || cd));
    return jsonb_build_object('id', nid);
  end if;
  select * into old from public.promo_codes where id = cid for update;
  if not found then raise exception 'That code no longer exists'; end if;
  select count(*) into used from public.promo_redemptions where promo_id = cid;
  if used > 0 and (old.code <> cd or old.kind <> k or old.value <> v) then raise exception 'This code has been used, so its name and discount are locked. Pause it and create a new one instead.'; end if;
  if cd <> old.code and exists (select 1 from public.promo_codes where upper(code) = cd and id <> cid) then raise exception 'That code already exists'; end if;
  if mu is not null and mu < used then raise exception 'Maximum uses cannot be below the % already used', used; end if;
  update public.promo_codes set code = cd, description = left(nullif(btrim(p->>'description'), ''), 200), kind = k, value = v, plan_ids = plans, cycle = cy, starts_at = sa, expires_at = ea, max_uses = mu,
    active = coalesce((p->>'active')::boolean, active), updated_at = now() where id = cid;
  perform public.platform_log('promo.update', 'promo', cid::text, cd, jsonb_build_object('summary', 'Edited promo code ' || cd));
  return jsonb_build_object('id', cid);
end $$;

create or replace function public.promo_admin_set_active(cid uuid, on_ boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cd text;
begin
  perform public.assert_platform_admin();
  update public.promo_codes set active = coalesce(on_, false), updated_at = now() where id = cid returning code into cd;
  if cd is null then raise exception 'That code no longer exists'; end if;
  perform public.platform_log('promo.toggle', 'promo', cid::text, cd, jsonb_build_object('summary', 'Promo code ' || cd || case when on_ then ' resumed' else ' paused' end));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.promo_admin_delete(cid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cd text;
begin
  perform public.assert_platform_admin();
  select code into cd from public.promo_codes where id = cid;
  if cd is null then raise exception 'That code no longer exists'; end if;
  if exists (select 1 from public.promo_redemptions where promo_id = cid) or exists (select 1 from public.payments where promo_id = cid and status in ('pending','success','review')) then
    raise exception 'This code has been used, so it cannot be deleted. Pause it instead.'; end if;
  delete from public.promo_codes where id = cid;
  perform public.platform_log('promo.delete', 'promo', cid::text, cd, jsonb_build_object('summary', 'Deleted promo code ' || cd));
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 9. privileges ----------
revoke all on function public.trial_config(), public.trial_eligible(uuid), public.promo_check(uuid, text, public.plans, text, bigint), public.trg_payment_offers(), public.billing_quote_calc(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.trial_start(), public.billing_quote(text, text, text), public.billing_start_checkout(text, text, boolean, text), public.my_billing() from public, anon;
grant execute on function public.trial_start(), public.billing_quote(text, text, text), public.billing_start_checkout(text, text, boolean, text), public.my_billing() to authenticated;
revoke all on function public.trial_public() from public;
grant execute on function public.trial_public() to anon, authenticated;
revoke all on function public.trial_admin_get(), public.trial_admin_save(boolean, int, text), public.promo_admin_list(), public.promo_admin_save(jsonb), public.promo_admin_set_active(uuid, boolean), public.promo_admin_delete(uuid) from public, anon;
grant execute on function public.trial_admin_get(), public.trial_admin_save(boolean, int, text), public.promo_admin_list(), public.promo_admin_save(jsonb), public.promo_admin_set_active(uuid, boolean), public.promo_admin_delete(uuid) to authenticated;   -- each checks for a platform owner itself
revoke all on function public.trial_sweep(text), public.notifications_sweep(text) from public;
grant execute on function public.trial_sweep(text), public.notifications_sweep(text) to anon, authenticated;     -- guarded by the shared secret

commit;
