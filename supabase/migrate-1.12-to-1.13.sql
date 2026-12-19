-- Mediary 1.13.0 — launch readiness: notifications (in-app + email queue), renewal reminders, account tools (export / delete), public pricing feed.
-- Run in the Supabase SQL Editor after 1.12.x. One transaction; safe to run again. Nothing is deleted.
begin;

-- ---------- 1. notifications ----------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,                                    -- payment_received, payment_failed, renewal_due, grace_started, plan_ended, assignment_new, welcome …
  class text not null default 'info' check (class in ('receipt','reminder','activity','info')),   -- receipt: always emailed; reminder / activity: emailed unless switched off; info: in-app only
  title text not null check (char_length(title) between 1 and 200),
  body text not null default '',
  link text,                                             -- an in-app address such as #plan
  dedupe_key text,                                       -- the same event never makes two notifications
  created_at timestamptz not null default now(),
  read_at timestamptz,
  email_status text not null default 'none' check (email_status in ('none','pending','sending','sent','failed')),
  email_attempts int not null default 0,
  email_claimed_at timestamptz,
  email_sent_at timestamptz,
  email_error text
);
create unique index if not exists notifications_dedupe on public.notifications (account_id, dedupe_key) where dedupe_key is not null;
create index if not exists notifications_account_created on public.notifications (account_id, created_at desc);
create index if not exists notifications_email_queue on public.notifications (email_status, created_at) where email_status in ('pending','sending');
create table if not exists public.notification_prefs (
  account_id uuid primary key references auth.users(id) on delete cascade,
  email_reminders boolean not null default true,          -- renewal / plan-ending reminders
  email_activity boolean not null default true,           -- assignments and team activity
  updated_at timestamptz not null default now()
);
alter table public.notifications enable row level security;        -- no policies: people only reach their own rows through the functions below
alter table public.notification_prefs enable row level security;

-- internal: add one notification (and queue its email when the person's settings allow it)
create or replace function public.notify(acct uuid, k text, cls text, ttl text, bod text, lnk text default null, dedupe text default null) returns void
language plpgsql security definer set search_path = public as $$
declare mail text; pr public.notification_prefs; st text := 'none';
begin
  if acct is null then return; end if;
  select email into mail from public.profiles where id = acct;
  select * into pr from public.notification_prefs where account_id = acct;
  if mail is not null then
    st := case when cls = 'receipt' then 'pending' when cls = 'reminder' and coalesce(pr.email_reminders, true) then 'pending' when cls = 'activity' and coalesce(pr.email_activity, true) then 'pending' else 'none' end;
  end if;
  insert into public.notifications (account_id, kind, class, title, body, link, dedupe_key, email_status) values (acct, k, cls, left(ttl, 200), coalesce(bod, ''), lnk, dedupe, st)
    on conflict (account_id, dedupe_key) where dedupe_key is not null do nothing;
end $$;
create or replace function public.notify_admins(k text, ttl text, bod text, lnk text default null, dedupe text default null) returns void
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  for a in select id from public.profiles where is_platform_admin loop
    perform public.notify(a.id, k, 'info', ttl, bod, lnk, case when dedupe is null then null else dedupe || ':' || a.id end);
  end loop;
end $$;

-- ---------- 2. what a signed-in person can do ----------
create or replace function public.my_notifications(lim int default 40) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  return jsonb_build_object('unread', (select count(*) from public.notifications where account_id = uid and read_at is null),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'title', x.title, 'body', x.body, 'link', x.link, 'created_at', x.created_at, 'read_at', x.read_at) order by x.created_at desc)
      from (select * from public.notifications where account_id = uid order by created_at desc limit greatest(1, least(coalesce(lim, 40), 100))) x), '[]'::jsonb),
    'prefs', jsonb_build_object('email_reminders', coalesce((select email_reminders from public.notification_prefs where account_id = uid), true), 'email_activity', coalesce((select email_activity from public.notification_prefs where account_id = uid), true)));
end $$;
create or replace function public.mark_notifications_read(ids uuid[] default null) returns int
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); n int;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  update public.notifications set read_at = now() where account_id = uid and read_at is null and (ids is null or id = any (ids));
  get diagnostics n = row_count; return n;
end $$;
create or replace function public.set_notification_prefs(reminders boolean, activity boolean) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  insert into public.notification_prefs (account_id, email_reminders, email_activity) values (uid, coalesce(reminders, true), coalesce(activity, true))
    on conflict (account_id) do update set email_reminders = excluded.email_reminders, email_activity = excluded.email_activity, updated_at = now();
end $$;

-- ---------- 3. the daily sweep (called by the scheduled job with the shared secret): renewal reminders, grace, plan ended ----------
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
    if s.status = 'active' and d > 0 and d <= 7 then
      th := case when d <= 1 then 1 when d <= 3 then 3 else 7 end;
      perform public.notify(s.account_id, 'renewal_due', 'reminder', 'Your ' || s.plan_name || ' plan ends on ' || endtxt,
        case when s.pending_plan_id is not null then 'You chose to switch to another plan when this period ends. Nothing is charged until then; you pay for the new plan at that point.'
             else 'Mediary does not charge you automatically. Renew from the Plan page before this date to keep ' || s.plan_name || '. If it ends, Free limits apply and nothing is deleted.' end,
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

-- ---------- 4. email queue (the server claims rows, sends them, reports back) ----------
create or replace function public.notifications_claim_email(secret text, max_n int default 25, daily_cap int default 90) returns jsonb
language plpgsql security definer set search_path = public as $$
declare room int; take int; res jsonb;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  update public.notifications set email_status = 'none', email_error = 'Not sent: older than 3 days' where email_status = 'pending' and created_at < now() - interval '3 days';
  update public.notifications set email_status = 'pending' where email_status = 'sending' and email_claimed_at < now() - interval '15 minutes';
  room := greatest(0, coalesce(daily_cap, 90) - (select count(*) from public.notifications where email_status = 'sent' and email_sent_at > now() - interval '24 hours')::int);
  take := least(greatest(coalesce(max_n, 25), 0), room);
  with c as (select id from public.notifications where email_status = 'pending' order by (class = 'receipt') desc, created_at limit take for update skip locked),
      u as (update public.notifications n set email_status = 'sending', email_claimed_at = now() from c where n.id = c.id returning n.*)
    select jsonb_agg(jsonb_build_object('id', u.id, 'kind', u.kind, 'class', u.class, 'title', u.title, 'body', u.body, 'link', u.link,
      'email', (select email from public.profiles where id = u.account_id), 'name', (select display_name from public.profiles where id = u.account_id)) order by (u.class = 'receipt') desc, u.created_at) into res from u;
  return coalesce(res, '[]'::jsonb);
end $$;
create or replace function public.notifications_email_result(secret text, nid uuid, ok boolean, err text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  if ok then update public.notifications set email_status = 'sent', email_sent_at = now(), email_error = null where id = nid;
  else update public.notifications set email_attempts = email_attempts + 1, email_status = case when email_attempts + 1 >= 3 then 'failed' else 'pending' end, email_error = left(coalesce(err, 'Send failed'), 300) where id = nid; end if;
end $$;
-- ---------- 5. billing now tells people what happened (the 1.12.0 function, with notifications added; the rules are unchanged) ----------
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
  if py.kind = 'renewal' and s.account_id is not null and s.plan_id = py.plan_id and s.current_period_end is not null and s.current_period_end > now() then base := s.current_period_end; end if;   -- renewing early adds time; it never loses any
  pend := base + iv;
  rcpt := 'MED-' || lpad(nextval('public.receipt_seq')::text, 6, '0');
  insert into public.subscriptions as x (account_id, plan_id, cycle, status, source, current_period_end, grace_days, reason, updated_at, pending_plan_id, pending_cycle, cancelled_at, last_payment_id)
    values (py.account_id, py.plan_id, py.cycle, 'active', 'paystack', pend, coalesce(s.grace_days, 7), 'Paid online (' || ref || ')', now(), null, null, null, py.id)
    on conflict (account_id) do update set plan_id = excluded.plan_id, cycle = excluded.cycle, status = 'active', source = 'paystack', current_period_end = excluded.current_period_end,
      reason = excluded.reason, updated_at = now(), pending_plan_id = null, pending_cycle = null, cancelled_at = null, last_payment_id = excluded.last_payment_id;
  update public.payments set status = 'success', channel = left(chan, 40), paid_at = coalesce(paid_when, now()), period_start = base, period_end = pend, receipt_no = rcpt, failure_reason = null, updated_at = now() where id = py.id;
  insert into public.billing_events (event_key, reference, outcome, detail) values ('paid:' || ref, ref, 'activated', rcpt || ' ' || py.plan_id || ' ' || py.cycle) on conflict (event_key) do nothing;
  perform public.notify(py.account_id, 'payment_received', 'receipt', 'Payment received: receipt ' || rcpt, p.name || ' (' || py.cycle || '), ' || (py.amount_kobo / 100.0)::text || ' ' || py.currency || '. Your plan is active until ' || to_char(pend at time zone 'Africa/Lagos', 'DD Mon YYYY') || '. You can open or print the receipt on the Plan page.', '#plan', 'paid:' || ref);
  insert into public.platform_audit (actor, actor_email, action, target_type, target_id, target_name, detail)
    values (null, py.email, 'billing.payment', 'account', py.account_id::text, py.email,
      jsonb_build_object('summary', 'Payment received: ' || p.name || ' (' || py.cycle || ') ' || (py.amount_kobo / 100.0)::text || ' ' || py.currency || ', receipt ' || rcpt || ', plan active to ' || to_char(pend at time zone 'Africa/Lagos', 'DD Mon YYYY'), 'reference', ref, 'kind', py.kind));
  return jsonb_build_object('ok', true, 'status', 'success', 'duplicate', false, 'receipt_no', rcpt, 'plan_id', py.plan_id, 'period_end', pend);
end $$;
-- ---------- 6. automatic notifications for assignments and new accounts ----------
create or replace function public.trg_assignment_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) and new.assignee_id is distinct from me then
    perform public.notify(new.assignee_id, 'assignment_new', 'activity', 'New assignment: ' || new.title, left(coalesce(new.brief, ''), 200), '#assignments', 'asg:' || new.org_id || ':' || new.id || ':assigned:' || new.assignee_id);
  end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status in ('accepted','declined','submitted') and new.created_by is not null and new.created_by is distinct from me then
      perform public.notify(new.created_by, 'assignment_update', 'activity', 'Assignment ' || new.status || ': ' || new.title, coalesce(new.assignee_name, 'A contributor') || ' ' || new.status || ' this assignment.', '#assignments', 'asg:' || new.org_id || ':' || new.id || ':' || new.status);
    elsif new.status in ('done','cancelled') and new.assignee_id is not null and new.assignee_id is distinct from me then
      perform public.notify(new.assignee_id, 'assignment_update', 'activity', 'Assignment marked ' || new.status || ': ' || new.title, '', '#assignments', 'asg:' || new.org_id || ':' || new.id || ':' || new.status);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists assignments_notify on public.assignments;
create trigger assignments_notify after insert or update of status, assignee_id on public.assignments for each row execute function public.trg_assignment_notify();

create or replace function public.trg_profile_welcome() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify(new.id, 'welcome', 'info', 'Welcome to Mediary', 'Create your media outlet, or open the one you were invited to. The Plan page shows what your plan includes.', '#dashboard', 'welcome');
  return new;
end $$;
drop trigger if exists profiles_welcome on public.profiles;
create trigger profiles_welcome after insert on public.profiles for each row execute function public.trg_profile_welcome();

-- ---------- 7. account tools: a copy of your data, and deleting your account ----------
create or replace function public.export_my_data() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  return jsonb_build_object('exported_at', now(), 'note', 'A copy of the personal data Mediary holds about your account. Story text and graphics live in your outlets; ask your outlet owner for those.',
    'account', (select to_jsonb(p) - 'is_platform_admin' from public.profiles p where p.id = uid),
    'subscription', (select to_jsonb(s) from public.subscriptions s where s.account_id = uid),
    'outlet_memberships', coalesce((select jsonb_agg(jsonb_build_object('outlet', o.name, 'address', o.slug, 'role', m.role)) from public.memberships m join public.organizations o on o.id = m.org_id where m.user_id = uid), '[]'::jsonb),
    'outlets_owned', coalesce((select jsonb_agg(jsonb_build_object('outlet', o.name, 'address', o.slug, 'created_at', o.created_at)) from public.organizations o where o.owner_id = uid), '[]'::jsonb),
    'stories_written', coalesce((select jsonb_agg(jsonb_build_object('headline', x.headline, 'status', x.status, 'category', x.category, 'updated_ms', x.updated_ms)) from (select headline, status, category, updated_ms from public.stories where author_id = uid order by updated_ms desc limit 5000) x), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('title', a.title, 'status', a.status, 'due_date', a.due_date, 'role', case when a.assignee_id = uid then 'assignee' else 'creator' end)) from public.assignments a where a.assignee_id = uid or a.created_by = uid), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('reference', py.reference, 'plan', py.plan_id, 'cycle', py.cycle, 'amount_kobo', py.amount_kobo, 'currency', py.currency, 'status', py.status, 'receipt_no', py.receipt_no, 'paid_at', py.paid_at) order by py.created_at desc) from public.payments py where py.account_id = uid), '[]'::jsonb),
    'notifications', coalesce((select jsonb_agg(jsonb_build_object('title', n.title, 'body', n.body, 'created_at', n.created_at, 'read_at', n.read_at) order by n.created_at desc) from (select * from public.notifications where account_id = uid order by created_at desc limit 500) n), '[]'::jsonb));
end $$;

create or replace function public.delete_my_account() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); mail text; adm boolean; n int;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select email, is_platform_admin into mail, adm from public.profiles where id = uid;
  if adm then raise exception 'A platform owner account cannot be deleted here'; end if;
  select count(*) into n from public.organizations where owner_id = uid;
  if n > 0 then raise exception 'You own % outlet(s). Outlets are never deleted automatically: ask the Mediary team to transfer or remove them first, then delete your account.', n; end if;
  insert into public.platform_audit (actor, actor_email, action, target_type, target_id, target_name, detail) values (null, mail, 'account.deleted', 'account', uid::text, mail, jsonb_build_object('summary', 'Account deleted by its owner'));
  delete from auth.users where id = uid;   -- memberships, subscription, notifications go with it; payment records stay (money records), with the account link removed
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 8. the public pricing page reads this (visitors have no other way to see plans) ----------
create or replace function public.public_plans() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'tagline', tagline, 'description', description, 'currency', currency, 'price_monthly_kobo', price_monthly_kobo, 'price_annual_kobo', price_annual_kobo,
    'promo_monthly_kobo', promo_monthly_kobo, 'promo_annual_kobo', promo_annual_kobo, 'promo_label', promo_label, 'limits', limits, 'features', features, 'templates', templates) order by sort), '[]'::jsonb)
  from public.plans where active and listed
$$;

-- more words that can never be an outlet address (they are page addresses now)
create or replace function public.reserved_outlet_slugs() returns text[]
language sql immutable as $$
  select array['app','api','article','articles','assets','static','admin','administrator','www','mediary','login','signin','signup','sign-in','sign-up',
               'register','account','accounts','settings','dashboard','help','support','about','contact','terms','privacy','billing','pricing','status',
               'blog','news','story','stories','category','categories','search','feed','rss','sitemap','robots','favicon','public','private','null','undefined','new',
               'refunds','refund','cookies','legal','notifications','security','careers','press','docs','cron']
$$;

-- ---------- 9. Owner Console: how email is doing ----------
create or replace function public.platform_email_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object('pending', (select count(*) from public.notifications where email_status in ('pending','sending')),
    'sent_24h', (select count(*) from public.notifications where email_status = 'sent' and email_sent_at > now() - interval '24 hours'),
    'sent_7d', (select count(*) from public.notifications where email_status = 'sent' and email_sent_at > now() - interval '7 days'),
    'failed_7d', (select count(*) from public.notifications where email_status = 'failed' and created_at > now() - interval '7 days'),
    'last_error', (select email_error from public.notifications where email_error is not null order by created_at desc limit 1));
end $$;

-- ---------- 10. privileges ----------
revoke all on public.notifications, public.notification_prefs from anon, authenticated;
revoke all on function public.notify(uuid, text, text, text, text, text, text), public.notify_admins(text, text, text, text, text), public.trg_assignment_notify(), public.trg_profile_welcome() from public, anon, authenticated;
revoke all on function public.my_notifications(int), public.mark_notifications_read(uuid[]), public.set_notification_prefs(boolean, boolean), public.export_my_data(), public.delete_my_account(), public.platform_email_status() from public, anon;
grant execute on function public.my_notifications(int), public.mark_notifications_read(uuid[]), public.set_notification_prefs(boolean, boolean), public.export_my_data(), public.delete_my_account(), public.platform_email_status() to authenticated;
revoke all on function public.notifications_sweep(text), public.notifications_claim_email(text, int, int), public.notifications_email_result(text, uuid, boolean, text) from public;
grant execute on function public.notifications_sweep(text), public.notifications_claim_email(text, int, int), public.notifications_email_result(text, uuid, boolean, text) to anon, authenticated;   -- guarded by the shared secret
revoke all on function public.public_plans() from public;
grant execute on function public.public_plans() to anon, authenticated;
revoke all on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz) from public;
grant execute on function public.billing_confirm_payment(text, text, bigint, text, text, text, timestamptz) to anon, authenticated;

commit;
