-- Mediary 1.15.0 — Founding Media Partners programme + the shared "Powered by" attribution footer.
-- Run in the Supabase SQL Editor after 1.14.x. One transaction; safe to run again. Nothing is deleted and no plan price is ever changed.
begin;

-- ---------- 1. what each payment records about discounts (amount_kobo stays "what was actually charged") ----------
alter table public.payments add column if not exists list_kobo bigint;                          -- the plan's regular price for that cycle, before any promotion
alter table public.payments add column if not exists founding_kobo bigint not null default 0;   -- Founding Partner discount applied
alter table public.payments add column if not exists reward_kobo bigint not null default 0;     -- referral reward applied
alter table public.payments add column if not exists reward_use jsonb;                          -- which rewards were reserved: [{id, kobo}]. Only marked used when the payment succeeds.

-- ---------- 2. the programme (one row of settings, owner-edited) ----------
create table if not exists public.founding_programme (
  id int primary key default 1 check (id = 1),
  name text not null default 'Mediary Founding Media Partners',
  description text not null default 'We are recruiting the first media organisations to build Mediary with us. Founding Partners get a launch discount, priority onboarding and a direct line to the team.',
  status text not null default 'draft' check (status in ('draft','active','paused','closed')),
  target int not null default 10 check (target between 1 and 1000),
  auto_close boolean not null default true,                 -- close recruitment automatically when the target is reached
  application_open boolean not null default true,
  deadline timestamptz,
  show_promo boolean not null default true,                 -- the public page and in-app invitation
  discount_pct int not null default 20 check (discount_pct between 1 and 100),
  discount_months int not null default 6 check (discount_months between 1 and 36),
  start_rule text not null default 'approval' check (start_rule in ('approval','next_payment')),   -- when the discount window starts
  eligible_plans text[] not null default '{}',              -- empty = every paid plan
  combine_promos boolean not null default false,            -- may the discount stack with a plan's own promotional price?
  allow_cancelled boolean not null default false,           -- does a cancelled-but-not-yet-ended subscription still qualify?
  on_lapse text not null default 'keep' check (on_lapse in ('keep','suspend')),   -- subscription ended / unpaid: keep the partner, or suspend benefits
  ref_enabled boolean not null default true,
  ref_type text not null default 'percent' check (ref_type in ('percent','credit')),
  ref_amount bigint not null default 10 check (ref_amount >= 0),   -- percent, or kobo for credit
  ref_expiry_days int not null default 180 check (ref_expiry_days between 1 and 1095),
  ref_max int not null default 0 check (ref_max >= 0),            -- rewards per partner; 0 = no limit
  ref_plans text[] not null default '{}',                         -- plans the referred outlet must buy for the referral to count; empty = any paid plan
  ref_min_kobo bigint not null default 0 check (ref_min_kobo >= 0),
  ref_combine_founding boolean not null default true,
  ref_combine_promos boolean not null default false,
  ref_attach_hours int not null default 72 check (ref_attach_hours between 1 and 720),   -- a referral link only counts for accounts created this recently
  ref_pending_days int not null default 30 check (ref_pending_days between 1 and 365),
  promo_headline text not null default 'Become One of Mediary''s First 10 Media Partners',
  promo_body text not null default 'Join the first ten paying media organisations and help shape the platform. Founding Partners receive a launch discount, priority onboarding, a direct feedback channel, public recognition and rewards for referring other outlets.',
  cta_label text not null default 'Apply to become a Founding Partner',
  full_message text not null default 'Our founding partner recruitment is currently full.',
  requirements text not null default E'An active paid Mediary subscription.\nA registered media outlet on Mediary.\nApproval by the Mediary team: applying does not by itself grant any benefit.',
  terms text not null default E'Founding Partner status is granted only after approval by Mediary.\nThe discount applies to subscription payments made inside the discount period and never changes the listed price of any plan.\nThe discount cannot be applied twice to the same organisation, and changing plans does not restart it.\nMediary may suspend or revoke status for misuse, including self-referral or fake referrals.\nThese terms are a draft and should be reviewed before launch.',
  announcement text not null default '',
  recognition_title text not null default 'Mediary Founding Media Partner',
  recognition_message text not null default 'Thank you for being one of the first media organisations to build Mediary with us.',
  show_badge boolean not null default true,
  updated_at timestamptz not null default now(),
  constraint founding_ref_pct check (ref_type = 'credit' or ref_amount <= 100)
);
insert into public.founding_programme (id) values (1) on conflict (id) do nothing;

-- ---------- 3. applications, enrolments, the discount ledger, referrals, rewards, feedback ----------
create table if not exists public.partner_applications (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references auth.users(id) on delete cascade,
  org_id uuid references public.organizations(id) on delete set null,
  org_name text not null,
  contact_name text, contact_email text, contact_phone text, message text,
  status text not null default 'pending' check (status in ('pending','approved','rejected','withdrawn')),
  decision_note text, decided_by uuid references auth.users(id) on delete set null, decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists partner_apps_one_open on public.partner_applications (account_id) where status in ('pending','approved');
create index if not exists partner_apps_status on public.partner_applications (status, created_at desc);

create table if not exists public.partner_enrolments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null unique references auth.users(id) on delete cascade,     -- one enrolment per paying account: this is what makes a second discount impossible
  org_id uuid references public.organizations(id) on delete set null,
  org_name text not null,
  application_id uuid references public.partner_applications(id) on delete set null,
  status text not null default 'active' check (status in ('active','suspended','revoked')),
  recognised boolean not null default true,                                       -- recognition and discount are separate: the discount ending never clears this
  suspend_reason text,
  discount_pct int not null check (discount_pct between 1 and 100),               -- snapshot at enrolment, so later programme edits never change a partner's deal
  discount_months int not null check (discount_months between 1 and 36),
  discount_start timestamptz, discount_end timestamptz,                           -- null until the window starts (start rule "first payment")
  ref_code text not null unique,
  enrolled_at timestamptz not null default now(), enrolled_by uuid references auth.users(id) on delete set null,
  suspended_at timestamptz, revoked_at timestamptz, revoke_reason text,
  updated_at timestamptz not null default now()
);
create table if not exists public.partner_discounts (          -- every discount ever applied: one row per payment per kind
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null references public.partner_enrolments(id) on delete cascade,
  account_id uuid not null references auth.users(id) on delete cascade,
  payment_id uuid not null references public.payments(id) on delete cascade,
  kind text not null check (kind in ('founding','referral_reward')),
  pct int, list_kobo bigint, discount_kobo bigint not null,
  period_start timestamptz, period_end timestamptz,
  created_at timestamptz not null default now(),
  unique (payment_id, kind)
);
create table if not exists public.partner_referrals (
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null references public.partner_enrolments(id) on delete cascade,
  referrer_account uuid not null references auth.users(id) on delete cascade,
  referred_account uuid not null unique references auth.users(id) on delete cascade,   -- an account can be referred once
  code text not null,
  status text not null default 'pending' check (status in ('pending','qualified','rejected','expired')),
  reason text,
  payment_id uuid references public.payments(id) on delete set null,
  created_at timestamptz not null default now(), qualified_at timestamptz,
  check (referrer_account <> referred_account)
);
create index if not exists partner_referrals_enrol on public.partner_referrals (enrolment_id, created_at desc);
create table if not exists public.partner_rewards (
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null references public.partner_enrolments(id) on delete cascade,
  account_id uuid not null references auth.users(id) on delete cascade,
  referral_id uuid not null unique references public.partner_referrals(id) on delete cascade,   -- one reward per referral, ever
  kind text not null check (kind in ('percent','credit')),
  amount bigint not null, remaining_kobo bigint not null default 0,
  status text not null default 'available' check (status in ('available','used','expired','void')),
  expires_at timestamptz not null,
  used_payment_id uuid references public.payments(id) on delete set null, used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists partner_rewards_acct on public.partner_rewards (account_id, status, expires_at);
create table if not exists public.partner_feedback (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references auth.users(id) on delete cascade,
  enrolment_id uuid references public.partner_enrolments(id) on delete set null,
  org_name text not null,
  category text not null check (category in ('feature','bug','usability','suggestion','idea')),
  subject text not null check (char_length(subject) between 3 and 140),
  description text not null check (char_length(description) between 3 and 4000),
  status text not null default 'new' check (status in ('new','review','planned','progress','resolved','declined')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists partner_feedback_acct on public.partner_feedback (account_id, created_at desc);
create table if not exists public.partner_feedback_replies (
  id uuid primary key default gen_random_uuid(),
  feedback_id uuid not null references public.partner_feedback(id) on delete cascade,
  author uuid references auth.users(id) on delete set null,
  body text not null check (char_length(body) between 1 and 4000),
  internal boolean not null default false,                 -- internal notes are never shown to the partner
  created_at timestamptz not null default now()
);
create table if not exists public.partner_notes (
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null references public.partner_enrolments(id) on delete cascade,
  author uuid references auth.users(id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
-- row-level security on, no policies: people and the browser reach these only through the guarded functions below
alter table public.founding_programme enable row level security;
alter table public.partner_applications enable row level security;
alter table public.partner_enrolments enable row level security;
alter table public.partner_discounts enable row level security;
alter table public.partner_referrals enable row level security;
alter table public.partner_rewards enable row level security;
alter table public.partner_feedback enable row level security;
alter table public.partner_feedback_replies enable row level security;
alter table public.partner_notes enable row level security;
revoke all on public.founding_programme, public.partner_applications, public.partner_enrolments, public.partner_discounts, public.partner_referrals, public.partner_rewards,
  public.partner_feedback, public.partner_feedback_replies, public.partner_notes from anon, authenticated;

-- ---------- 4. helpers (internal) ----------
create or replace function public.founding_slots_used() returns int
language sql stable security definer set search_path = public as $$ select count(*)::int from public.partner_enrolments where status <> 'revoked' $$;

create or replace function public.mask_email(e text) returns text
language sql immutable as $$ select case when e is null or position('@' in e) < 2 then '' else left(e, 1) || '***' || substr(e, position('@' in e)) end $$;

-- can this account hold Founding Partner status right now? Only an active, paid, online subscription qualifies (never complimentary or free).
create or replace function public.founding_eligible(acct uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pr public.founding_programme; s public.subscriptions; st text;
begin
  select * into pr from public.founding_programme where id = 1;
  select * into s from public.subscriptions where account_id = acct;
  if not found or s.source <> 'paystack' or s.plan_id = 'free' then return jsonb_build_object('ok', false, 'reason', 'An active paid subscription is required'); end if;
  st := public.billing_sub_status(s);
  if cardinality(pr.eligible_plans) > 0 and not (s.plan_id = any (pr.eligible_plans)) then return jsonb_build_object('ok', false, 'reason', 'This plan is not part of the programme'); end if;
  if st = 'active' then return jsonb_build_object('ok', true); end if;
  if st = 'cancelled' and s.current_period_end > now() and pr.allow_cancelled then return jsonb_build_object('ok', true); end if;
  return jsonb_build_object('ok', false, 'reason', case st when 'past_due' then 'The subscription payment is overdue' when 'expired' then 'The subscription has ended' when 'cancelled' then 'The subscription is cancelled' else 'The subscription is not active' end);
end $$;

-- the discounts for one prospective payment. Order: plan price → founding discount (only for the part of the new period inside the discount window) → referral reward.
-- Used by the review screen, by checkout and by the automatic renewal job, so they can never disagree.
create or replace function public.founding_price_calc(acct uuid, pl public.plans, cyc text, price bigint, ps timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pr public.founding_programme; en public.partner_enrolments; has_en boolean := false; promo boolean; iv interval; pe timestamptz; ws timestamptz; we timestamptz; ov numeric;
  fd bigint := 0; rw bigint := 0; use jsonb := '[]'::jsonb; rem bigint; r record; pctdone boolean := false; x bigint; note text; mn bigint := public.billing_min_charge();
begin
  select * into pr from public.founding_programme where id = 1;
  promo := case when cyc = 'annual' then pl.promo_annual_kobo is not null else pl.promo_monthly_kobo is not null end;
  iv := case when cyc = 'annual' then interval '1 year' else interval '1 month' end; pe := ps + iv;
  select * into en from public.partner_enrolments where account_id = acct and status = 'active'; has_en := found;
  if has_en then
    if promo and not pr.combine_promos then note := 'This plan already has a promotional price, so the founding discount is not added.';
    elsif cardinality(pr.eligible_plans) > 0 and not (pl.id = any (pr.eligible_plans)) then note := 'The founding discount does not apply to this plan.';
    else
      ws := coalesce(en.discount_start, ps); we := coalesce(en.discount_end, ws + make_interval(months => en.discount_months));
      if we > ps and ws < pe then
        ov := extract(epoch from (least(pe, we) - greatest(ps, ws))) / extract(epoch from (pe - ps));
        fd := least(floor(price * en.discount_pct / 100.0 * ov)::bigint, greatest(price - mn, 0));
      end if;
    end if;
  end if;
  if not (promo and not pr.ref_combine_promos) and not (fd > 0 and not pr.ref_combine_founding) then
    rem := greatest(price - fd - mn, 0);
    for r in select * from public.partner_rewards where account_id = acct and status = 'available' and expires_at > now() order by expires_at, created_at loop
      exit when rem <= 0;
      if r.kind = 'percent' then
        if pctdone then continue; end if;
        x := least(floor(price * r.amount / 100.0)::bigint, rem); pctdone := true;
      else x := least(r.remaining_kobo, rem); end if;
      if x <= 0 then continue; end if;
      rw := rw + x; rem := rem - x; use := use || jsonb_build_array(jsonb_build_object('id', r.id, 'kobo', x));
    end loop;
  end if;
  return jsonb_build_object('founding_kobo', fd, 'founding_pct', case when fd > 0 then en.discount_pct else 0 end, 'reward_kobo', rw, 'reward_use', use, 'note', note);
end $$;

-- ---------- 5. billing uses it (the plan price itself is never modified) ----------
create or replace function public.billing_quote_calc(uid uuid, plan text, cyc text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.plans; cur public.plans; s public.subscriptions; price bigint; list bigint; k text; eff text; cr bigint := 0; ch bigint; ps timestamptz := now(); fp jsonb; fd bigint; rw bigint; rem bigint;
begin
  if cyc not in ('monthly','annual') then raise exception 'Choose monthly or annual'; end if;
  select * into p from public.plans where id = plan;
  if not found or not p.active or not p.listed then raise exception 'That plan cannot be bought online'; end if;
  price := public.billing_price(p, cyc);
  list := case when cyc = 'annual' then p.price_annual_kobo else p.price_monthly_kobo end;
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
  if k = 'renewal' and s.current_period_end is not null and s.current_period_end > now() then ps := s.current_period_end; end if;   -- same rule the payment uses: renewing early adds time
  fd := 0; rw := 0; fp := jsonb_build_object('reward_use', '[]'::jsonb);
  if k <> 'downgrade' then
    fp := public.founding_price_calc(uid, p, cyc, price, ps);
    fd := (fp->>'founding_kobo')::bigint; rw := (fp->>'reward_kobo')::bigint;
  end if;
  rem := price - fd - rw; ch := rem;
  if k = 'upgrade' then
    cr := least(public.billing_credit(uid), greatest(rem - public.billing_min_charge(), 0));
    ch := rem - cr;
  end if;
  return jsonb_build_object('kind', k, 'plan_id', p.id, 'plan_name', p.name, 'cycle', cyc, 'currency', p.currency, 'price_kobo', price, 'list_kobo', list,
    'founding_kobo', fd, 'founding_pct', coalesce((fp->>'founding_pct')::int, 0), 'reward_kobo', rw, 'reward_use', fp->'reward_use', 'discount_note', fp->>'note',
    'credit_kobo', cr, 'charge_kobo', case when k = 'downgrade' then 0 else ch end,
    'effective', case when k = 'downgrade' then s.current_period_end else null end);
end $$;

drop function if exists public.billing_start_checkout(text, text, boolean);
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
  insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, credit_kobo, currency, reference, save_card, list_kobo, founding_kobo, reward_kobo, reward_use)
    values (uid, mail, pl.id, cyc, q->>'kind', (q->>'charge_kobo')::bigint, (q->>'credit_kobo')::bigint, pl.currency, ref, coalesce(auto_renew, false),
            (q->>'list_kobo')::bigint, (q->>'founding_kobo')::bigint, (q->>'reward_kobo')::bigint, case when (q->>'reward_kobo')::bigint > 0 then q->'reward_use' else null end);
  return jsonb_build_object('scheduled', false, 'reference', ref, 'amount_kobo', (q->>'charge_kobo')::bigint, 'credit_kobo', (q->>'credit_kobo')::bigint, 'currency', pl.currency, 'email', mail,
    'plan_id', pl.id, 'plan_name', pl.name, 'cycle', cyc, 'kind', q->>'kind', 'auto_renew', coalesce(auto_renew, false),
    'list_kobo', (q->>'list_kobo')::bigint, 'founding_kobo', (q->>'founding_kobo')::bigint, 'reward_kobo', (q->>'reward_kobo')::bigint);
end $$;

create or replace function public.billing_due_charges(secret text, max_n int default 20) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s record; pl public.plans; cyc text; price bigint; amt bigint; ref text; res jsonb := '[]'::jsonb; ps timestamptz; fp jsonb; fd bigint; rw bigint; list bigint;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  for s in select sb.*, pm.auth_code, pm.customer_email, pm.last4 from public.subscriptions sb join public.payment_methods pm on pm.account_id = sb.account_id
            where sb.auto_renew and sb.source = 'paystack' and sb.cancelled_at is null and sb.status in ('active','past_due') and sb.current_period_end is not null
              and sb.current_period_end <= now() + interval '24 hours' and sb.current_period_end > now() - make_interval(days => sb.grace_days)
              and (sb.next_charge_try is null or sb.next_charge_try <= now()) and sb.auto_renew_failures < 3
              and not exists (select 1 from public.payments py where py.account_id = sb.account_id and py.auto and py.status = 'pending' and py.created_at > now() - interval '24 hours')
            order by sb.current_period_end limit greatest(least(coalesce(max_n, 20), 100), 1) for update of sb skip locked loop
    select * into pl from public.plans where id = coalesce(s.pending_plan_id, s.plan_id);
    if not found or not pl.active then continue; end if;
    cyc := coalesce(s.pending_cycle, s.cycle);
    price := public.billing_price(pl, cyc);
    if coalesce(price, 0) <= 0 then continue; end if;
    list := case when cyc = 'annual' then pl.price_annual_kobo else pl.price_monthly_kobo end;
    ps := case when s.current_period_end > now() then s.current_period_end else now() end;
    fp := public.founding_price_calc(s.account_id, pl, cyc, price, ps);
    fd := (fp->>'founding_kobo')::bigint; rw := (fp->>'reward_kobo')::bigint; amt := price - fd - rw;
    ref := 'MED-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 18));
    insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, currency, reference, auto, list_kobo, founding_kobo, reward_kobo, reward_use)
      values (s.account_id, s.customer_email, pl.id, cyc, 'renewal', amt, pl.currency, ref, true, list, fd, rw, case when rw > 0 then fp->'reward_use' else null end);
    update public.subscriptions set next_charge_try = now() + interval '6 hours' where account_id = s.account_id;
    res := res || jsonb_build_array(jsonb_build_object('reference', ref, 'amount_kobo', amt, 'currency', pl.currency, 'email', s.customer_email, 'auth_code', s.auth_code, 'account_id', s.account_id, 'plan_name', pl.name));
  end loop;
  return res;
end $$;

-- what the person's plan page needs, plus the discount lines of each payment
create or replace function public.my_billing() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.subscriptions; st text; sub jsonb := null; nxt jsonb := null; pl public.plans; cyc text; price bigint; ps timestamptz; fp jsonb; list bigint;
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
  return jsonb_build_object('subscription', sub, 'next_charge', nxt, 'online_payment', exists (select 1 from public.billing_secrets where key = 'webhook'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'reference', x.reference, 'plan_id', x.plan_id, 'plan_name', x.plan_name, 'cycle', x.cycle, 'kind', x.kind,
        'amount_kobo', x.amount_kobo, 'currency', x.currency, 'status', x.st, 'channel', x.channel, 'receipt_no', x.receipt_no, 'paid_at', x.paid_at,
        'period_start', x.period_start, 'period_end', x.period_end, 'created_at', x.created_at, 'email', x.email, 'failure_reason', x.failure_reason, 'auto', x.auto, 'credit_kobo', x.credit_kobo,
        'list_kobo', x.list_kobo, 'founding_kobo', x.founding_kobo, 'reward_kobo', x.reward_kobo) order by x.created_at desc)
      from (select py.*, pl2.name plan_name, case when py.status = 'pending' and py.created_at < now() - interval '1 hour' then 'abandoned' else py.status end st
              from public.payments py join public.plans pl2 on pl2.id = py.plan_id where py.account_id = uid order by py.created_at desc limit 50) x), '[]'::jsonb));
end $$;

-- ---------- 6. after a payment is verified and recorded: ledger, discount window, rewards used, referral qualified ----------
-- Runs inside the same transaction as billing_confirm_payment. If anything in here fails, the payment still succeeds and the problem is logged.
create or replace function public.trg_payment_founding() returns trigger
language plpgsql security definer set search_path = public as $$
declare pr public.founding_programme; en public.partner_enrolments; rf public.partner_referrals; ren public.partner_enrolments; u jsonb; n int; rid uuid; plan_ok boolean;
begin
  begin
    if new.account_id is null then return new; end if;
    select * into pr from public.founding_programme where id = 1;
    select * into en from public.partner_enrolments where account_id = new.account_id;
    if found then
      if en.status = 'active' and en.discount_start is null and new.period_start is not null then
        update public.partner_enrolments set discount_start = new.period_start, discount_end = new.period_start + make_interval(months => discount_months), updated_at = now() where id = en.id;
        perform public.notify(en.account_id, 'founding_discount_started', 'activity', 'Your Founding Partner discount has started', en.discount_pct || '% off for ' || en.discount_months || ' months, starting with this payment.', '#founding', 'fds:' || en.id);
      end if;
      if coalesce(new.founding_kobo, 0) > 0 then
        insert into public.partner_discounts (enrolment_id, account_id, payment_id, kind, pct, list_kobo, discount_kobo, period_start, period_end)
          values (en.id, new.account_id, new.id, 'founding', en.discount_pct, coalesce(new.list_kobo, new.amount_kobo + new.founding_kobo + new.reward_kobo), new.founding_kobo, new.period_start, new.period_end) on conflict (payment_id, kind) do nothing;
      end if;
    end if;
    if coalesce(new.reward_kobo, 0) > 0 then
      for u in select * from jsonb_array_elements(coalesce(new.reward_use, '[]'::jsonb)) loop
        update public.partner_rewards set remaining_kobo = greatest(remaining_kobo - (u->>'kobo')::bigint, 0),
            status = case when kind = 'percent' or remaining_kobo - (u->>'kobo')::bigint <= 0 then 'used' else status end,
            used_payment_id = new.id, used_at = now()
          where id = (u->>'id')::uuid and status = 'available';
      end loop;
      select * into en from public.partner_enrolments where account_id = new.account_id;
      if found then
        insert into public.partner_discounts (enrolment_id, account_id, payment_id, kind, list_kobo, discount_kobo, period_start, period_end)
          values (en.id, new.account_id, new.id, 'referral_reward', coalesce(new.list_kobo, new.amount_kobo + new.founding_kobo + new.reward_kobo), new.reward_kobo, new.period_start, new.period_end) on conflict (payment_id, kind) do nothing;
      end if;
    end if;
    -- a referral counts only now: a verified payment by the referred account
    select * into rf from public.partner_referrals where referred_account = new.account_id and status = 'pending' for update;
    if found then
      select * into ren from public.partner_enrolments where id = rf.enrolment_id;
      plan_ok := cardinality(pr.ref_plans) = 0 or new.plan_id = any (pr.ref_plans);
      if not pr.ref_enabled or ren.status <> 'active' then
        update public.partner_referrals set status = 'rejected', reason = 'The referring partner is not active', payment_id = new.id where id = rf.id;
      elsif rf.created_at < now() - make_interval(days => pr.ref_pending_days) then
        update public.partner_referrals set status = 'expired', reason = 'The referral window had passed' where id = rf.id;
      elsif not plan_ok or new.amount_kobo < pr.ref_min_kobo then
        null;   -- this payment is too small or for another plan: stay pending, a later payment can still qualify it
      else
        select count(*) into n from public.partner_rewards where enrolment_id = ren.id and status <> 'void';
        update public.partner_referrals set status = 'qualified', qualified_at = now(), payment_id = new.id,
            reason = case when pr.ref_max > 0 and n >= pr.ref_max then 'Reward limit reached' else null end where id = rf.id;
        if not (pr.ref_max > 0 and n >= pr.ref_max) and pr.ref_amount > 0 then
          insert into public.partner_rewards (enrolment_id, account_id, referral_id, kind, amount, remaining_kobo, expires_at)
            values (ren.id, ren.account_id, rf.id, pr.ref_type, pr.ref_amount, case when pr.ref_type = 'credit' then pr.ref_amount else 0 end, now() + make_interval(days => pr.ref_expiry_days))
            on conflict (referral_id) do nothing returning id into rid;
          if rid is not null then
            perform public.notify(ren.account_id, 'referral_reward', 'activity', 'A referral paid: you earned a reward',
              case when pr.ref_type = 'percent' then pr.ref_amount || '% off your next payment' else (pr.ref_amount / 100.0)::text || ' NGN credit' end || ' is waiting on your Founding Partner page.', '#founding', 'rw:' || rf.id);
          end if;
        else
          perform public.notify(ren.account_id, 'referral_qualified', 'activity', 'A referral paid', 'A new outlet you referred has paid. No reward was added: the reward limit has been reached.', '#founding', 'rq:' || rf.id);
        end if;
      end if;
    end if;
  exception when others then
    insert into public.billing_events (reference, outcome, detail) values (new.reference, 'founding_error', left(sqlerrm, 200));
  end;
  return new;
end $$;
drop trigger if exists payments_founding on public.payments;
create trigger payments_founding after update of status on public.payments for each row
  when (old.status is distinct from 'success' and new.status = 'success') execute function public.trg_payment_founding();

-- ---------- 7. the public invitation and the person's own view ----------
create or replace function public.founding_public() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pr public.founding_programme; used int; isopen boolean;
begin
  select * into pr from public.founding_programme where id = 1;
  used := public.founding_slots_used();
  isopen := pr.status = 'active' and pr.application_open and (pr.deadline is null or pr.deadline > now()) and used < pr.target;
  return jsonb_build_object('enabled', pr.status <> 'draft' and pr.show_promo, 'status', pr.status, 'name', pr.name, 'description', pr.description,
    'target', pr.target, 'enrolled', used, 'remaining', greatest(pr.target - used, 0), 'open', isopen, 'full', used >= pr.target,
    'discount_pct', pr.discount_pct, 'discount_months', pr.discount_months, 'start_rule', pr.start_rule, 'deadline', pr.deadline,
    'headline', pr.promo_headline, 'body', pr.promo_body, 'cta', pr.cta_label, 'full_message', pr.full_message, 'requirements', pr.requirements, 'terms', pr.terms,
    'announcement', pr.announcement, 'recognition_title', pr.recognition_title, 'recognition_message', pr.recognition_message, 'show_badge', pr.show_badge,
    'ref_enabled', pr.ref_enabled, 'ref_type', pr.ref_type, 'ref_amount', pr.ref_amount, 'ref_expiry_days', pr.ref_expiry_days);
end $$;

create or replace function public.founding_my() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); en public.partner_enrolments; ap public.partner_applications; pr public.founding_programme; st text; enj jsonb := null; refj jsonb := null; mine jsonb;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select * into pr from public.founding_programme where id = 1;
  select * into ap from public.partner_applications where account_id = uid order by created_at desc limit 1;
  select * into en from public.partner_enrolments where account_id = uid;
  if en.id is not null then
    st := case when en.status = 'revoked' then 'revoked' when en.status = 'suspended' then 'paused' when en.discount_start is null then 'waiting'
               when now() < en.discount_start then 'upcoming' when now() >= en.discount_end then 'ended' else 'active' end;
    enj := jsonb_build_object('id', en.id, 'status', en.status, 'recognised', en.recognised and en.status <> 'revoked', 'org_name', en.org_name, 'enrolled_at', en.enrolled_at, 'discount_pct', en.discount_pct, 'discount_months', en.discount_months,
      'discount_start', en.discount_start, 'discount_end', en.discount_end, 'discount_state', st, 'code', en.ref_code, 'suspend_reason', en.suspend_reason);
    refj := jsonb_build_object('enabled', pr.ref_enabled and en.status = 'active',
      'total', (select count(*) from public.partner_referrals where enrolment_id = en.id),
      'pending', (select count(*) from public.partner_referrals where enrolment_id = en.id and status = 'pending'),
      'successful', (select count(*) from public.partner_referrals where enrolment_id = en.id and status = 'qualified'),
      'rewards_earned', (select count(*) from public.partner_rewards where enrolment_id = en.id and status <> 'void'),
      'rewards_used', (select count(*) from public.partner_rewards where enrolment_id = en.id and status = 'used'),
      'available_credit_kobo', coalesce((select sum(remaining_kobo) from public.partner_rewards where enrolment_id = en.id and status = 'available' and kind = 'credit' and expires_at > now()), 0),
      'available_percent', coalesce((select max(amount) from public.partner_rewards where enrolment_id = en.id and status = 'available' and kind = 'percent' and expires_at > now()), 0),
      'available_count', (select count(*) from public.partner_rewards where enrolment_id = en.id and status = 'available' and expires_at > now()),
      'list', coalesce((select jsonb_agg(jsonb_build_object('who', coalesce(nullif(pf.display_name, ''), public.mask_email(pf.email)), 'status', r.status, 'reason', r.reason, 'created_at', r.created_at, 'qualified_at', r.qualified_at) order by r.created_at desc)
                         from public.partner_referrals r left join public.profiles pf on pf.id = r.referred_account where r.enrolment_id = en.id), '[]'::jsonb),
      'rewards', coalesce((select jsonb_agg(jsonb_build_object('kind', w.kind, 'amount', w.amount, 'remaining_kobo', w.remaining_kobo, 'status', case when w.status = 'available' and w.expires_at <= now() then 'expired' else w.status end, 'expires_at', w.expires_at, 'created_at', w.created_at) order by w.created_at desc)
                         from public.partner_rewards w where w.enrolment_id = en.id), '[]'::jsonb));
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name)), '[]'::jsonb) into mine
    from public.organizations o join public.memberships m on m.org_id = o.id and m.user_id = uid and m.role = 'owner' where o.status = 'active';
  return jsonb_build_object('programme', public.founding_public(), 'eligible', public.founding_eligible(uid), 'enrolment', enj, 'referrals', refj, 'my_orgs', mine,
    'application', case when ap.id is null then null else jsonb_build_object('id', ap.id, 'status', ap.status, 'org_name', ap.org_name, 'created_at', ap.created_at, 'decided_at', ap.decided_at, 'decision_note', ap.decision_note) end,
    'discounts', coalesce((select jsonb_agg(jsonb_build_object('kind', d.kind, 'pct', d.pct, 'list_kobo', d.list_kobo, 'discount_kobo', d.discount_kobo, 'created_at', d.created_at) order by d.created_at desc)
                  from (select * from public.partner_discounts where account_id = uid order by created_at desc limit 24) d), '[]'::jsonb));
end $$;

create or replace function public.founding_apply(org uuid, contact_name text, contact_phone text, message text, accept_terms boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pr public.founding_programme; o public.organizations; el jsonb; mail text; aid uuid;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  perform pg_advisory_xact_lock(15001);
  select * into pr from public.founding_programme where id = 1;
  if pr.status <> 'active' or not pr.application_open or (pr.deadline is not null and pr.deadline <= now()) then raise exception 'Applications are not open right now'; end if;
  if public.founding_slots_used() >= pr.target then raise exception '%', pr.full_message; end if;
  if not coalesce(accept_terms, false) then raise exception 'Please accept the programme terms'; end if;
  select * into o from public.organizations where id = org and status = 'active';
  if not found or not exists (select 1 from public.memberships where org_id = org and user_id = uid and role = 'owner') then raise exception 'Choose an outlet that you own'; end if;
  el := public.founding_eligible(uid);
  if not (el->>'ok')::boolean then raise exception '%', coalesce(el->>'reason', 'An active paid subscription is required'); end if;
  if exists (select 1 from public.partner_enrolments where account_id = uid and status <> 'revoked') then raise exception 'You are already a Founding Partner'; end if;
  if exists (select 1 from public.partner_applications where account_id = uid and status = 'pending') then raise exception 'Your application is already waiting for review'; end if;
  if (select count(*) from public.partner_applications where account_id = uid) >= 3 then raise exception 'You have already applied. Contact support if something changed.'; end if;
  if char_length(trim(coalesce(contact_name, ''))) < 2 then raise exception 'Enter a contact name'; end if;
  select email into mail from public.profiles where id = uid;
  insert into public.partner_applications (account_id, org_id, org_name, contact_name, contact_email, contact_phone, message)
    values (uid, o.id, o.name, left(trim(contact_name), 80), mail, left(trim(coalesce(contact_phone, '')), 40), left(trim(coalesce(message, '')), 1500)) returning id into aid;
  perform public.notify_admins('founding_application', 'New Founding Partner application', o.name || ' applied to become a Founding Partner.', '#console/founding', 'fa:' || aid);
  perform public.notify(uid, 'founding_applied', 'activity', 'We received your application', 'Thank you. The Mediary team will review it and reply here. Applying does not change your plan or price until you are approved.', '#founding', 'fapp:' || aid);
  return jsonb_build_object('ok', true, 'id', aid);
end $$;

create or replace function public.founding_feedback_submit(category text, subject text, description text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); en public.partner_enrolments; fid uuid;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select * into en from public.partner_enrolments where account_id = uid and status = 'active';
  if not found then raise exception 'The feedback channel is for active Founding Partners'; end if;
  if category not in ('feature','bug','usability','suggestion','idea') then raise exception 'Choose a category'; end if;
  if (select count(*) from public.partner_feedback where account_id = uid and created_at > now() - interval '1 day') >= 10 then raise exception 'You have sent a lot today. Please try again tomorrow.'; end if;
  insert into public.partner_feedback (account_id, enrolment_id, org_name, category, subject, description) values (uid, en.id, en.org_name, category, left(trim(subject), 140), left(trim(description), 4000)) returning id into fid;
  perform public.notify_admins('founding_feedback', 'New partner feedback', en.org_name || ': ' || left(trim(subject), 80), '#console/founding', 'ff:' || fid);
  return jsonb_build_object('ok', true, 'id', fid);
end $$;

create or replace function public.founding_my_feedback() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'category', f.category, 'subject', f.subject, 'description', f.description, 'status', f.status, 'created_at', f.created_at, 'updated_at', f.updated_at,
      'replies', coalesce((select jsonb_agg(jsonb_build_object('body', r.body, 'created_at', r.created_at) order by r.created_at) from public.partner_feedback_replies r where r.feedback_id = f.id and not r.internal), '[]'::jsonb)) order by f.created_at desc)
    from public.partner_feedback f where f.account_id = auth.uid()), '[]'::jsonb);
end $$;

-- called once after sign-up with the ?ref= code from the link. Quietly does nothing when a rule is not met (so it cannot be used to probe codes).
create or replace function public.referral_attach(code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pr public.founding_programme; en public.partner_enrolments; made timestamptz; c text := upper(trim(coalesce(code, '')));
begin
  if uid is null then raise exception 'Sign in first'; end if;
  if c !~ '^[A-Z0-9]{4,20}$' then return jsonb_build_object('ok', false); end if;
  select * into pr from public.founding_programme where id = 1;
  if not pr.ref_enabled then return jsonb_build_object('ok', false); end if;
  select * into en from public.partner_enrolments where ref_code = c and status = 'active';
  if not found then return jsonb_build_object('ok', false); end if;
  if en.account_id = uid then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  if exists (select 1 from public.partner_referrals where referred_account = uid) then return jsonb_build_object('ok', true, 'already', true); end if;
  select created_at into made from public.profiles where id = uid;
  if made is null or made < now() - make_interval(hours => pr.ref_attach_hours) then return jsonb_build_object('ok', false, 'reason', 'old_account'); end if;
  if exists (select 1 from public.payments where account_id = uid and status = 'success') then return jsonb_build_object('ok', false, 'reason', 'already_paid'); end if;
  if exists (select 1 from public.memberships a join public.memberships b on a.org_id = b.org_id where a.user_id = uid and b.user_id = en.account_id) then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  insert into public.partner_referrals (enrolment_id, referrer_account, referred_account, code) values (en.id, en.account_id, uid, c) on conflict (referred_account) do nothing;
  perform public.notify(en.account_id, 'referral_signup', 'activity', 'Someone signed up with your link', 'It counts as a successful referral once they make a verified payment.', '#founding', 'rs:' || uid);
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 8. owner tools ----------
create or replace function public.founding_enrol_internal(acct uuid, org uuid, appid uuid, by uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare pr public.founding_programme; en public.partner_enrolments; el jsonb; oname text; code text; eid uuid; st timestamptz;
begin
  perform pg_advisory_xact_lock(15001);
  select * into pr from public.founding_programme where id = 1;
  el := public.founding_eligible(acct);
  if not (el->>'ok')::boolean then raise exception 'Not eligible: %', coalesce(el->>'reason', 'no active paid subscription'); end if;
  select name into oname from public.organizations where id = org;
  if oname is null then raise exception 'Choose an outlet'; end if;
  select * into en from public.partner_enrolments where account_id = acct;
  if found and en.status <> 'revoked' then raise exception 'This account is already enrolled'; end if;
  if public.founding_slots_used() >= pr.target then raise exception 'All % founding places are taken. Raise the target first.', pr.target; end if;
  if found then   -- a revoked partner returns on the same record: the old discount window stays, it is never restarted
    update public.partner_enrolments set status = 'active', recognised = true, suspend_reason = null, suspended_at = null, revoked_at = null, revoke_reason = null,
      org_id = org, org_name = oname, application_id = coalesce(appid, application_id), enrolled_by = by, enrolled_at = now(), updated_at = now() where id = en.id returning id into eid;
  else
    loop
      code := 'MED' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
      exit when not exists (select 1 from public.partner_enrolments where ref_code = code);
    end loop;
    st := case when pr.start_rule = 'approval' then now() else null end;
    insert into public.partner_enrolments (account_id, org_id, org_name, application_id, discount_pct, discount_months, discount_start, discount_end, ref_code, enrolled_by)
      values (acct, org, oname, appid, pr.discount_pct, pr.discount_months, st, case when st is not null then st + make_interval(months => pr.discount_months) end, code, by) returning id into eid;
  end if;
  if pr.auto_close and pr.status = 'active' and public.founding_slots_used() >= pr.target then
    update public.founding_programme set status = 'closed', updated_at = now() where id = 1;
    perform public.platform_log('founding.auto_closed', 'programme', '1', pr.name, jsonb_build_object('summary', 'Recruitment closed automatically: the target of ' || pr.target || ' was reached'));
  end if;
  perform public.notify(acct, 'founding_enrolled', 'activity', 'You are a ' || pr.recognition_title, pr.discount_pct || '% off for ' || pr.discount_months || ' months, a referral link and a direct feedback channel are on your Founding Partner page.', '#founding', 'fe:' || eid || ':' || extract(epoch from now())::bigint);
  return eid;
end $$;

create or replace function public.founding_admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pr public.founding_programme;
begin
  perform public.assert_platform_admin();
  select * into pr from public.founding_programme where id = 1;
  return jsonb_build_object('programme', to_jsonb(pr), 'stats', jsonb_build_object(
    'target', pr.target, 'enrolled', public.founding_slots_used(), 'remaining', greatest(pr.target - public.founding_slots_used(), 0),
    'applications', (select count(*) from public.partner_applications), 'pending', (select count(*) from public.partner_applications where status = 'pending'),
    'approved', (select count(*) from public.partner_applications where status = 'approved'), 'rejected', (select count(*) from public.partner_applications where status = 'rejected'),
    'active_partners', (select count(*) from public.partner_enrolments where status = 'active'), 'suspended', (select count(*) from public.partner_enrolments where status = 'suspended'), 'revoked', (select count(*) from public.partner_enrolments where status = 'revoked'),
    'discounts_active', (select count(*) from public.partner_enrolments where status = 'active' and discount_start is not null and now() >= discount_start and now() < discount_end),
    'discounts_expired', (select count(*) from public.partner_enrolments where discount_end is not null and now() >= discount_end),
    'discount_given_kobo', coalesce((select sum(discount_kobo) from public.partner_discounts where kind = 'founding'), 0),
    'referrals_total', (select count(*) from public.partner_referrals), 'referrals_successful', (select count(*) from public.partner_referrals where status = 'qualified'),
    'referrals_pending', (select count(*) from public.partner_referrals where status = 'pending'),
    'rewards_issued', (select count(*) from public.partner_rewards where status <> 'void'), 'rewards_used', (select count(*) from public.partner_rewards where status = 'used'),
    'feedback_total', (select count(*) from public.partner_feedback),
    'feedback', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.partner_feedback group by status) q), '{}'::jsonb)));
end $$;

create or replace function public.founding_admin_save(s jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr public.founding_programme; used int; newtarget int;
begin
  perform public.assert_platform_admin();
  if jsonb_typeof(s) <> 'object' then raise exception 'Nothing to save'; end if;
  select * into pr from public.founding_programme where id = 1 for update;
  used := public.founding_slots_used();
  newtarget := case when s ? 'target' then (s->>'target')::int else pr.target end;
  if newtarget < used then raise exception 'The target cannot be lower than the % partners already enrolled', used; end if;
  update public.founding_programme set
    name = case when s ? 'name' and char_length(trim(s->>'name')) between 3 and 80 then trim(s->>'name') else name end,
    description = case when s ? 'description' then left(s->>'description', 1000) else description end,
    status = case when s ? 'status' then s->>'status' else status end,
    target = newtarget,
    auto_close = case when s ? 'auto_close' then (s->>'auto_close')::boolean else auto_close end,
    application_open = case when s ? 'application_open' then (s->>'application_open')::boolean else application_open end,
    deadline = case when s ? 'deadline' then nullif(s->>'deadline', '')::timestamptz else deadline end,
    show_promo = case when s ? 'show_promo' then (s->>'show_promo')::boolean else show_promo end,
    discount_pct = case when s ? 'discount_pct' then (s->>'discount_pct')::int else discount_pct end,
    discount_months = case when s ? 'discount_months' then (s->>'discount_months')::int else discount_months end,
    start_rule = case when s ? 'start_rule' then s->>'start_rule' else start_rule end,
    eligible_plans = case when s ? 'eligible_plans' then coalesce((select array_agg(x) from jsonb_array_elements_text(s->'eligible_plans') x), '{}') else eligible_plans end,
    combine_promos = case when s ? 'combine_promos' then (s->>'combine_promos')::boolean else combine_promos end,
    allow_cancelled = case when s ? 'allow_cancelled' then (s->>'allow_cancelled')::boolean else allow_cancelled end,
    on_lapse = case when s ? 'on_lapse' then s->>'on_lapse' else on_lapse end,
    ref_enabled = case when s ? 'ref_enabled' then (s->>'ref_enabled')::boolean else ref_enabled end,
    ref_type = case when s ? 'ref_type' then s->>'ref_type' else ref_type end,
    ref_amount = case when s ? 'ref_amount' then (s->>'ref_amount')::bigint else ref_amount end,
    ref_expiry_days = case when s ? 'ref_expiry_days' then (s->>'ref_expiry_days')::int else ref_expiry_days end,
    ref_max = case when s ? 'ref_max' then (s->>'ref_max')::int else ref_max end,
    ref_plans = case when s ? 'ref_plans' then coalesce((select array_agg(x) from jsonb_array_elements_text(s->'ref_plans') x), '{}') else ref_plans end,
    ref_min_kobo = case when s ? 'ref_min_kobo' then (s->>'ref_min_kobo')::bigint else ref_min_kobo end,
    ref_combine_founding = case when s ? 'ref_combine_founding' then (s->>'ref_combine_founding')::boolean else ref_combine_founding end,
    ref_combine_promos = case when s ? 'ref_combine_promos' then (s->>'ref_combine_promos')::boolean else ref_combine_promos end,
    ref_attach_hours = case when s ? 'ref_attach_hours' then (s->>'ref_attach_hours')::int else ref_attach_hours end,
    ref_pending_days = case when s ? 'ref_pending_days' then (s->>'ref_pending_days')::int else ref_pending_days end,
    promo_headline = case when s ? 'promo_headline' then left(s->>'promo_headline', 160) else promo_headline end,
    promo_body = case when s ? 'promo_body' then left(s->>'promo_body', 1500) else promo_body end,
    cta_label = case when s ? 'cta_label' then left(s->>'cta_label', 60) else cta_label end,
    full_message = case when s ? 'full_message' then left(s->>'full_message', 300) else full_message end,
    requirements = case when s ? 'requirements' then left(s->>'requirements', 2000) else requirements end,
    terms = case when s ? 'terms' then left(s->>'terms', 8000) else terms end,
    announcement = case when s ? 'announcement' then left(s->>'announcement', 600) else announcement end,
    recognition_title = case when s ? 'recognition_title' then left(s->>'recognition_title', 80) else recognition_title end,
    recognition_message = case when s ? 'recognition_message' then left(s->>'recognition_message', 400) else recognition_message end,
    show_badge = case when s ? 'show_badge' then (s->>'show_badge')::boolean else show_badge end,
    updated_at = now()
  where id = 1;
  perform public.platform_log('founding.settings', 'programme', '1', pr.name, jsonb_build_object('summary', 'Founding programme settings changed: ' || (select string_agg(k, ', ') from jsonb_object_keys(s) k), 'keys', (select jsonb_agg(k) from jsonb_object_keys(s) k)));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.founding_admin_partners() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(x order by x->>'sort_at' desc) from (
    select jsonb_build_object('kind', 'enrolment', 'id', e.id, 'enrolment_id', e.id, 'account_id', e.account_id, 'org_id', e.org_id, 'org_name', e.org_name,
      'logo', (select case when length(st.value->>'logoPrimary') < 80000 then st.value->>'logoPrimary' end from public.settings st where st.org_id = e.org_id and st.key = 'brand'),
      'contact_name', coalesce(a.contact_name, pf.display_name), 'email', coalesce(a.contact_email, pf.email), 'plan', (select p.name from public.subscriptions sb join public.plans p on p.id = sb.plan_id where sb.account_id = e.account_id),
      'sub_status', (select public.billing_sub_status(sb) from public.subscriptions sb where sb.account_id = e.account_id),
      'applied_at', a.created_at, 'approved_at', e.enrolled_at, 'founding_status', e.status, 'recognised', e.recognised and e.status <> 'revoked',
      'discount_start', e.discount_start, 'discount_end', e.discount_end, 'discount_pct', e.discount_pct,
      'discount_state', case when e.status = 'revoked' then 'revoked' when e.status = 'suspended' then 'paused' when e.discount_start is null then 'waiting' when now() < e.discount_start then 'upcoming' when now() >= e.discount_end then 'ended' else 'active' end,
      'referrals', (select count(*) from public.partner_referrals r where r.enrolment_id = e.id and r.status = 'qualified'), 'referrals_all', (select count(*) from public.partner_referrals r where r.enrolment_id = e.id),
      'account_status', case when pf.suspended then 'suspended' else 'active' end, 'code', e.ref_code, 'suspend_reason', e.suspend_reason, 'sort_at', e.enrolled_at) x
    from public.partner_enrolments e left join public.partner_applications a on a.id = e.application_id left join public.profiles pf on pf.id = e.account_id
    union all
    select jsonb_build_object('kind', 'application', 'id', a.id, 'application_id', a.id, 'account_id', a.account_id, 'org_id', a.org_id, 'org_name', a.org_name,
      'logo', (select case when length(st.value->>'logoPrimary') < 80000 then st.value->>'logoPrimary' end from public.settings st where st.org_id = a.org_id and st.key = 'brand'),
      'contact_name', a.contact_name, 'email', a.contact_email, 'phone', a.contact_phone, 'message', a.message, 'plan', (select p.name from public.subscriptions sb join public.plans p on p.id = sb.plan_id where sb.account_id = a.account_id),
      'sub_status', (select public.billing_sub_status(sb) from public.subscriptions sb where sb.account_id = a.account_id),
      'applied_at', a.created_at, 'founding_status', case when a.status = 'pending' then 'pending' else a.status end, 'decision_note', a.decision_note, 'eligible', public.founding_eligible(a.account_id),
      'account_status', case when pf.suspended then 'suspended' else 'active' end, 'sort_at', a.created_at) x
    from public.partner_applications a left join public.profiles pf on pf.id = a.account_id
    where a.status in ('pending','rejected','withdrawn') and not exists (select 1 from public.partner_enrolments e where e.account_id = a.account_id and e.status <> 'revoked')
  ) q), '[]'::jsonb);
end $$;

create or replace function public.founding_admin_candidates() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('account_id', sb.account_id, 'email', pf.email, 'name', pf.display_name, 'plan', p.name,
      'orgs', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name)), '[]'::jsonb) from public.organizations o join public.memberships m on m.org_id = o.id and m.user_id = sb.account_id and m.role = 'owner'))
      order by pf.email)
    from public.subscriptions sb join public.profiles pf on pf.id = sb.account_id join public.plans p on p.id = sb.plan_id
    where (public.founding_eligible(sb.account_id)->>'ok')::boolean and not exists (select 1 from public.partner_enrolments e where e.account_id = sb.account_id and e.status <> 'revoked')), '[]'::jsonb);
end $$;

create or replace function public.founding_admin_decide(app uuid, approve boolean, note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.partner_applications; eid uuid; pr public.founding_programme;
begin
  perform public.assert_platform_admin();
  select * into a from public.partner_applications where id = app for update;
  if not found or a.status <> 'pending' then raise exception 'This application is not waiting for a decision'; end if;
  if approve then
    eid := public.founding_enrol_internal(a.account_id, a.org_id, a.id, auth.uid());
    update public.partner_applications set status = 'approved', decision_note = left(note, 500), decided_by = auth.uid(), decided_at = now() where id = a.id;
    perform public.platform_log('founding.approve', 'enrolment', eid::text, a.org_name, jsonb_build_object('summary', 'Approved ' || a.org_name || ' as a Founding Partner', 'note', note));
  else
    update public.partner_applications set status = 'rejected', decision_note = left(note, 500), decided_by = auth.uid(), decided_at = now() where id = a.id;
    perform public.notify(a.account_id, 'founding_rejected', 'activity', 'About your Founding Partner application', coalesce(nullif(trim(note), ''), 'We are not able to offer a Founding Partner place right now. Your plan and price are unchanged.'), '#founding', 'fr:' || a.id);
    perform public.platform_log('founding.reject', 'application', a.id::text, a.org_name, jsonb_build_object('summary', 'Rejected the Founding Partner application of ' || a.org_name, 'note', note));
  end if;
  return jsonb_build_object('ok', true, 'enrolment_id', eid);
end $$;

create or replace function public.founding_admin_enrol(acct uuid, org uuid default null, note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := org; eid uuid; nm text;
begin
  perform public.assert_platform_admin();
  if o is null then select m.org_id into o from public.memberships m where m.user_id = acct and m.role = 'owner' order by m.created_at limit 1; end if;
  eid := public.founding_enrol_internal(acct, o, null, auth.uid());
  select org_name into nm from public.partner_enrolments where id = eid;
  if note is not null and trim(note) <> '' then insert into public.partner_notes (enrolment_id, author, body) values (eid, auth.uid(), left(trim(note), 2000)); end if;
  perform public.platform_log('founding.enrol', 'enrolment', eid::text, nm, jsonb_build_object('summary', 'Enrolled ' || nm || ' as a Founding Partner', 'note', note));
  return jsonb_build_object('ok', true, 'enrolment_id', eid);
end $$;

create or replace function public.founding_admin_set_status(enrol uuid, action text, reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.partner_enrolments; pr public.founding_programme;
begin
  perform public.assert_platform_admin();
  select * into e from public.partner_enrolments where id = enrol for update;
  if not found then raise exception 'Partner not found'; end if;
  select * into pr from public.founding_programme where id = 1;
  if action = 'suspend' then
    if e.status <> 'active' then raise exception 'Only an active partner can be suspended'; end if;
    update public.partner_enrolments set status = 'suspended', suspend_reason = left(coalesce(nullif(trim(reason), ''), 'Suspended by the Mediary team'), 300), suspended_at = now(), updated_at = now() where id = e.id;
    perform public.notify(e.account_id, 'founding_suspended', 'activity', 'Your Founding Partner benefits are paused', coalesce(nullif(trim(reason), ''), 'The Mediary team paused your benefits. Contact us if you have questions.'), '#founding', 'fsp:' || e.id || ':' || extract(epoch from now())::bigint);
  elsif action = 'reinstate' then
    if e.status <> 'suspended' then raise exception 'Only a suspended partner can be reinstated'; end if;
    update public.partner_enrolments set status = 'active', suspend_reason = null, suspended_at = null, updated_at = now() where id = e.id;
    perform public.notify(e.account_id, 'founding_reinstated', 'activity', 'Your Founding Partner benefits are back', 'Your discount and referral link are active again.', '#founding', 'fre:' || e.id || ':' || extract(epoch from now())::bigint);
  elsif action = 'revoke' then
    if e.status = 'revoked' then raise exception 'Already revoked'; end if;
    update public.partner_enrolments set status = 'revoked', recognised = false, revoked_at = now(), revoke_reason = left(coalesce(nullif(trim(reason), ''), 'Revoked by the Mediary team'), 300), updated_at = now() where id = e.id;
    update public.partner_rewards set status = 'void' where enrolment_id = e.id and status = 'available';
    perform public.notify(e.account_id, 'founding_revoked', 'activity', 'Your Founding Partner status has ended', coalesce(nullif(trim(reason), ''), 'The Mediary team ended your Founding Partner status. Your plan and content are not affected.'), '#founding', 'frv:' || e.id || ':' || extract(epoch from now())::bigint);
  else raise exception 'Unknown action'; end if;
  perform public.platform_log('founding.' || action, 'enrolment', e.id::text, e.org_name, jsonb_build_object('summary', initcap(action) || ': ' || e.org_name, 'reason', reason));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.founding_admin_set_dates(enrol uuid, start_at timestamptz, end_at timestamptz, reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.partner_enrolments;
begin
  perform public.assert_platform_admin();
  select * into e from public.partner_enrolments where id = enrol for update;
  if not found then raise exception 'Partner not found'; end if;
  if e.status = 'revoked' then raise exception 'A revoked partner has no discount to edit'; end if;
  if start_at is null or end_at is null or end_at <= start_at then raise exception 'The end date must be after the start date'; end if;
  if end_at > start_at + interval '36 months' then raise exception 'The discount cannot run for more than 36 months'; end if;
  update public.partner_enrolments set discount_start = start_at, discount_end = end_at, updated_at = now() where id = e.id;
  perform public.platform_log('founding.dates', 'enrolment', e.id::text, e.org_name, jsonb_build_object('summary', 'Discount dates changed for ' || e.org_name, 'from', jsonb_build_array(e.discount_start, e.discount_end), 'to', jsonb_build_array(start_at, end_at), 'reason', reason));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.founding_admin_add_note(enrol uuid, body text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  if char_length(trim(coalesce(body, ''))) < 1 then raise exception 'Write a note first'; end if;
  insert into public.partner_notes (enrolment_id, author, body) values (enrol, auth.uid(), left(trim(body), 2000));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.founding_admin_partner(enrol uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e public.partner_enrolments;
begin
  perform public.assert_platform_admin();
  select * into e from public.partner_enrolments where id = enrol;
  if not found then raise exception 'Partner not found'; end if;
  return jsonb_build_object('enrolment', to_jsonb(e) - 'ref_code', 'code', e.ref_code, 'email', (select email from public.profiles where id = e.account_id),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('body', n.body, 'created_at', n.created_at, 'author', (select coalesce(display_name, email) from public.profiles where id = n.author)) order by n.created_at desc) from public.partner_notes n where n.enrolment_id = e.id), '[]'::jsonb),
    'referrals', coalesce((select jsonb_agg(jsonb_build_object('who', coalesce(pf.email, '—'), 'status', r.status, 'reason', r.reason, 'created_at', r.created_at, 'qualified_at', r.qualified_at) order by r.created_at desc) from public.partner_referrals r left join public.profiles pf on pf.id = r.referred_account where r.enrolment_id = e.id), '[]'::jsonb),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('kind', w.kind, 'amount', w.amount, 'status', w.status, 'expires_at', w.expires_at, 'created_at', w.created_at) order by w.created_at desc) from public.partner_rewards w where w.enrolment_id = e.id), '[]'::jsonb),
    'discounts', coalesce((select jsonb_agg(jsonb_build_object('kind', d.kind, 'pct', d.pct, 'list_kobo', d.list_kobo, 'discount_kobo', d.discount_kobo, 'created_at', d.created_at) order by d.created_at desc) from public.partner_discounts d where d.enrolment_id = e.id), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('action', a.action, 'summary', a.detail->>'summary', 'at', a.created_at) order by a.created_at desc) from (select * from public.platform_audit where target_type = 'enrolment' and target_id = e.id::text order by created_at desc limit 30) a), '[]'::jsonb));
end $$;

create or replace function public.founding_admin_feedback() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'org_name', f.org_name, 'email', (select email from public.profiles where id = f.account_id), 'category', f.category, 'subject', f.subject, 'description', f.description, 'status', f.status, 'created_at', f.created_at,
      'replies', coalesce((select jsonb_agg(jsonb_build_object('body', r.body, 'internal', r.internal, 'created_at', r.created_at) order by r.created_at) from public.partner_feedback_replies r where r.feedback_id = f.id), '[]'::jsonb)) order by f.created_at desc)
    from public.partner_feedback f), '[]'::jsonb);
end $$;

create or replace function public.founding_admin_feedback_update(fid uuid, new_status text default null, reply text default null, internal_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f public.partner_feedback;
begin
  perform public.assert_platform_admin();
  select * into f from public.partner_feedback where id = fid for update;
  if not found then raise exception 'Feedback not found'; end if;
  if new_status is not null and new_status not in ('new','review','planned','progress','resolved','declined') then raise exception 'Unknown status'; end if;
  if new_status is not null and new_status <> f.status then update public.partner_feedback set status = new_status, updated_at = now() where id = f.id; end if;
  if reply is not null and trim(reply) <> '' then
    insert into public.partner_feedback_replies (feedback_id, author, body, internal) values (f.id, auth.uid(), left(trim(reply), 4000), false);
    update public.partner_feedback set updated_at = now() where id = f.id;
    perform public.notify(f.account_id, 'founding_reply', 'activity', 'The Mediary team replied to your feedback', left(trim(reply), 160), '#founding', 'frp:' || f.id || ':' || extract(epoch from now())::bigint);
  elsif new_status is not null and new_status <> f.status then
    perform public.notify(f.account_id, 'founding_status', 'info', 'Your feedback is now: ' || new_status, left(f.subject, 100), '#founding', 'fst:' || f.id || ':' || new_status);
  end if;
  if internal_note is not null and trim(internal_note) <> '' then insert into public.partner_feedback_replies (feedback_id, author, body, internal) values (f.id, auth.uid(), left(trim(internal_note), 4000), true); end if;
  perform public.platform_log('founding.feedback', 'feedback', f.id::text, f.org_name, jsonb_build_object('summary', 'Feedback "' || left(f.subject, 60) || '" updated' || coalesce(' → ' || new_status, '')));
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 9. the "Powered by" footer (settings the owner edits; shown by one shared component in the app) ----------
create or replace function public.app_attribution() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('enabled', coalesce((v->>'enabled')::boolean, true), 'text', coalesce(nullif(trim(v->>'text'), ''), 'Powered by Eclectic Visuals'), 'url', coalesce(v->>'url', ''))
  from (select (select value from public.platform_config where key = 'attribution') v) q
$$;
create or replace function public.attribution_save(enabled boolean, txt text, url text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u text := trim(coalesce(url, '')); t text := trim(coalesce(txt, ''));
begin
  perform public.assert_platform_admin();
  if u <> '' and (u !~* '^https?://[^\s]+$' or char_length(u) > 300) then raise exception 'Enter a full web address starting with https://'; end if;
  if char_length(t) > 80 then raise exception 'Keep the footer text under 80 characters'; end if;
  insert into public.platform_config (key, value, updated_at) values ('attribution', jsonb_build_object('enabled', coalesce(enabled, true), 'text', t, 'url', u), now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  perform public.platform_log('attribution.save', 'config', 'attribution', 'Footer', jsonb_build_object('summary', 'Footer attribution ' || case when coalesce(enabled, true) then 'shown' else 'hidden' end || ': "' || t || '"' || case when u <> '' then ' → ' || u else ' (no link)' end));
  return public.app_attribution();
end $$;

-- ---------- 10. the daily sweep (called by the existing cron, secret-guarded like the other jobs) ----------
create or replace function public.founding_sweep(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr public.founding_programme; e record; n_susp int := 0; n_back int := 0; n_rw int := 0; n_rf int := 0; n_soon int := 0; n_end int := 0; el jsonb;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  select * into pr from public.founding_programme where id = 1;
  update public.partner_rewards set status = 'expired' where status = 'available' and expires_at <= now(); get diagnostics n_rw = row_count;
  update public.partner_referrals set status = 'expired', reason = 'The referral window passed without a payment' where status = 'pending' and created_at < now() - make_interval(days => pr.ref_pending_days); get diagnostics n_rf = row_count;
  for e in select * from public.partner_enrolments where status in ('active','suspended') loop
    el := public.founding_eligible(e.account_id);
    if pr.on_lapse = 'suspend' and e.status = 'active' and not (el->>'ok')::boolean then
      update public.partner_enrolments set status = 'suspended', suspend_reason = 'lapse', suspended_at = now(), updated_at = now() where id = e.id; n_susp := n_susp + 1;
      perform public.notify(e.account_id, 'founding_suspended', 'activity', 'Your Founding Partner benefits are paused', 'Your subscription is no longer active. Renew it and your benefits come back automatically.', '#plan', 'fsl:' || e.id || ':' || current_date);
      perform public.platform_log('founding.lapse', 'enrolment', e.id::text, e.org_name, jsonb_build_object('summary', 'Benefits paused automatically: ' || coalesce(el->>'reason', 'subscription not active')));
    elsif e.status = 'suspended' and e.suspend_reason = 'lapse' and (el->>'ok')::boolean then
      update public.partner_enrolments set status = 'active', suspend_reason = null, suspended_at = null, updated_at = now() where id = e.id; n_back := n_back + 1;
      perform public.notify(e.account_id, 'founding_reinstated', 'activity', 'Your Founding Partner benefits are back', 'Thanks for renewing. Your discount and referral link are active again.', '#founding', 'fbk:' || e.id || ':' || current_date);
    end if;
    if e.status = 'active' and e.discount_end is not null then
      if e.discount_end > now() and e.discount_end <= now() + interval '14 days' then
        perform public.notify(e.account_id, 'founding_discount_ending', 'reminder', 'Your Founding Partner discount ends on ' || to_char(e.discount_end at time zone 'Africa/Lagos', 'DD Mon YYYY'), 'After that date your plan renews at the regular price. You stay a Founding Media Partner.', '#founding', 'fde:' || e.id || ':' || e.discount_end::date); n_soon := n_soon + 1;
      elsif e.discount_end <= now() and e.discount_end > now() - interval '7 days' then
        perform public.notify(e.account_id, 'founding_discount_ended', 'activity', 'Your Founding Partner discount has ended', 'Your plan now renews at the regular price. Your Founding Partner recognition and referral link stay.', '#founding', 'fdx:' || e.id || ':' || e.discount_end::date); n_end := n_end + 1;
      end if;
    end if;
  end loop;
  return jsonb_build_object('rewards_expired', n_rw, 'referrals_expired', n_rf, 'suspended', n_susp, 'reinstated', n_back, 'ending_soon', n_soon, 'ended', n_end);
end $$;


-- the new public page address cannot be taken by an outlet
create or replace function public.reserved_outlet_slugs() returns text[]
language sql immutable as $$
  select array['app','api','article','articles','assets','static','admin','administrator','www','mediary','login','signin','signup','sign-in','sign-up',
               'register','account','accounts','settings','dashboard','help','support','about','contact','terms','privacy','refunds','billing','pricing','status','partners','founding',
               'blog','news','story','stories','category','categories','search','feed','rss','sitemap','robots','favicon','public','private','null','undefined','new']
$$;

-- ---------- 11. privileges ----------
revoke all on function public.founding_slots_used(), public.mask_email(text), public.founding_eligible(uuid), public.founding_price_calc(uuid, public.plans, text, bigint, timestamptz),
  public.trg_payment_founding(), public.founding_enrol_internal(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.billing_quote_calc(uuid, text, text) from public, anon, authenticated;
revoke all on function public.billing_start_checkout(text, text, boolean), public.my_billing() from public, anon;
grant execute on function public.billing_start_checkout(text, text, boolean), public.my_billing() to authenticated;
revoke all on function public.billing_due_charges(text, int) from public;
grant execute on function public.billing_due_charges(text, int) to anon, authenticated;     -- guarded by the shared secret
revoke all on function public.founding_public(), public.app_attribution() from public;
grant execute on function public.founding_public(), public.app_attribution() to anon, authenticated;
revoke all on function public.founding_my(), public.founding_apply(uuid, text, text, text, boolean), public.founding_feedback_submit(text, text, text), public.founding_my_feedback(), public.referral_attach(text) from public, anon;
grant execute on function public.founding_my(), public.founding_apply(uuid, text, text, text, boolean), public.founding_feedback_submit(text, text, text), public.founding_my_feedback(), public.referral_attach(text) to authenticated;
revoke all on function public.founding_admin_overview(), public.founding_admin_save(jsonb), public.founding_admin_partners(), public.founding_admin_candidates(), public.founding_admin_decide(uuid, boolean, text),
  public.founding_admin_enrol(uuid, uuid, text), public.founding_admin_set_status(uuid, text, text), public.founding_admin_set_dates(uuid, timestamptz, timestamptz, text), public.founding_admin_add_note(uuid, text),
  public.founding_admin_partner(uuid), public.founding_admin_feedback(), public.founding_admin_feedback_update(uuid, text, text, text), public.attribution_save(boolean, text, text) from public, anon;
grant execute on function public.founding_admin_overview(), public.founding_admin_save(jsonb), public.founding_admin_partners(), public.founding_admin_candidates(), public.founding_admin_decide(uuid, boolean, text),
  public.founding_admin_enrol(uuid, uuid, text), public.founding_admin_set_status(uuid, text, text), public.founding_admin_set_dates(uuid, timestamptz, timestamptz, text), public.founding_admin_add_note(uuid, text),
  public.founding_admin_partner(uuid), public.founding_admin_feedback(), public.founding_admin_feedback_update(uuid, text, text, text), public.attribution_save(boolean, text, text) to authenticated;   -- each one checks for a platform owner itself
revoke all on function public.founding_sweep(text) from public;
grant execute on function public.founding_sweep(text) to anon, authenticated;     -- guarded by the shared secret

commit;
