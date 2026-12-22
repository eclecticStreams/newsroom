-- Mediary 1.17.0 — record a bank transfer by hand, and settle payments that were held for review.
-- Run in the Supabase SQL Editor after 1.16.x. One transaction; safe to run again. Nothing is deleted and no plan price is changed.
begin;

-- ---------- 1. what a manual payment remembers ----------
alter table public.payments add column if not exists manual_ref text;       -- the bank's own reference / narration for the transfer
alter table public.payments add column if not exists manual_by uuid references auth.users(id) on delete set null;
alter table public.payments add column if not exists manual_note text;
create unique index if not exists payments_manual_ref_uq on public.payments (lower(manual_ref)) where manual_ref is not null;   -- the same transfer cannot be recorded twice

-- ---------- 2. what the price would be for someone else (so the owner sees it before recording) ----------
create or replace function public.payment_manual_quote(acct uuid, plan text, cyc text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q jsonb;
begin
  perform public.assert_platform_admin();
  if not exists (select 1 from auth.users where id = acct) then raise exception 'That account does not exist'; end if;
  q := public.billing_quote_calc(acct, plan, cyc, null);
  return q || jsonb_build_object('email', (select email from public.profiles where id = acct));
end $$;

-- ---------- 3. record a transfer: it goes through the SAME confirmation as an online payment ----------
-- (period dates, receipt number, notification, Founding Partner and referral rules, trial conversion), so nothing can differ.
create or replace function public.payment_manual_record(acct uuid, plan text, cyc text, received_kobo bigint, bank_ref text, received_at timestamptz default null, note text default null, reason text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; pl public.plans; ref text; mail text; sec text; tmp boolean := false; res jsonb; br text := btrim(coalesce(bank_ref, ''));
begin
  perform public.assert_platform_admin();
  if not exists (select 1 from auth.users where id = acct) then raise exception 'That account does not exist'; end if;
  if char_length(br) < 4 or char_length(br) > 80 then raise exception 'Enter the bank reference or narration of the transfer (4 to 80 characters)'; end if;
  if coalesce(received_kobo, 0) <= 0 then raise exception 'Enter the amount received'; end if;
  if received_at is not null and received_at > now() + interval '1 day' then raise exception 'The date received cannot be in the future'; end if;
  if exists (select 1 from public.payments where lower(manual_ref) = lower(br)) then raise exception 'A transfer with that bank reference has already been recorded'; end if;
  q := public.billing_quote_calc(acct, plan, cyc, null);
  if q->>'kind' = 'downgrade' then raise exception 'That would be a downgrade. Downgrades are scheduled by the account holder from the Plan page, with nothing to pay.'; end if;
  if received_kobo <> (q->>'charge_kobo')::bigint and char_length(btrim(coalesce(reason, ''))) < 3 then
    raise exception 'The amount received differs from the price (% NGN). Give a reason; it is recorded in the activity log.', ((q->>'charge_kobo')::bigint / 100.0)::text; end if;
  select * into pl from public.plans where id = plan;
  select email into mail from public.profiles where id = acct; if mail is null then select email into mail from auth.users where id = acct; end if;
  ref := 'MED-BT' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 14));
  insert into public.payments (account_id, email, plan_id, cycle, kind, amount_kobo, credit_kobo, currency, reference, channel, provider, list_kobo, founding_kobo, reward_kobo, reward_use, manual_ref, manual_by, manual_note)
    values (acct, mail, pl.id, cyc, q->>'kind', received_kobo, (q->>'credit_kobo')::bigint, pl.currency, ref, 'bank_transfer', 'bank_transfer', (q->>'list_kobo')::bigint, (q->>'founding_kobo')::bigint, (q->>'reward_kobo')::bigint,
            case when (q->>'reward_kobo')::bigint > 0 then q->'reward_use' else null end, br, auth.uid(), left(btrim(concat_ws(' · ', nullif(btrim(coalesce(note, '')), ''), nullif(btrim(coalesce(reason, '')), '')) ), 300));
  select value into sec from public.billing_secrets where key = 'webhook';
  if sec is null then   -- online payment is not set up yet: use a throw-away secret that exists only inside this transaction and is removed before it ends
    sec := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); insert into public.billing_secrets (key, value) values ('webhook', sec); tmp := true; end if;
  res := public.billing_confirm_payment(sec, ref, received_kobo, pl.currency, 'success', 'bank_transfer', coalesce(received_at, now()));
  if tmp then delete from public.billing_secrets where key = 'webhook'; end if;
  if coalesce(res->>'status', '') <> 'success' then raise exception 'The payment could not be applied (%)', coalesce(res->>'status', 'unknown'); end if;
  perform public.platform_log('payment.manual', 'account', acct::text, mail, jsonb_build_object('summary', 'Bank transfer recorded: ' || pl.name || ' (' || cyc || '), ' || (received_kobo / 100.0)::text || ' ' || pl.currency || ', bank reference ' || br
      || case when received_kobo <> (q->>'charge_kobo')::bigint then ', differs from price ' || ((q->>'charge_kobo')::bigint / 100.0)::text || ': ' || btrim(reason) else '' end, 'reference', ref, 'receipt_no', res->>'receipt_no'));
  return jsonb_build_object('ok', true, 'reference', ref, 'receipt_no', res->>'receipt_no', 'period_end', res->'period_end', 'plan_name', pl.name, 'email', mail);
end $$;

-- ---------- 4. a payment held for review (Paystack reported a different amount) can be settled by the owner ----------
create or replace function public.payment_review_resolve(pid uuid, accept boolean, reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare py public.payments; sec text; tmp boolean := false; res jsonb; rs text := btrim(coalesce(reason, ''));
begin
  perform public.assert_platform_admin();
  if char_length(rs) < 3 then raise exception 'Give a reason; it is recorded in the activity log'; end if;
  select * into py from public.payments where id = pid for update;
  if not found then raise exception 'That payment no longer exists'; end if;
  if py.status <> 'review' then raise exception 'Only a payment that needs a check can be settled here'; end if;
  if not accept then
    update public.payments set status = 'failed', failure_reason = left('Rejected by Mediary: ' || rs, 200), updated_at = now() where id = pid;
    perform public.notify(py.account_id, 'payment_failed', 'receipt', 'Your payment was not accepted', 'We could not match this payment to your order, so your plan was not changed. Please contact the Mediary team with reference ' || py.reference || '.', '#plan', 'rejected:' || py.reference);
    perform public.platform_log('payment.reject', 'account', py.account_id::text, py.email, jsonb_build_object('summary', 'Payment held for review was rejected: ' || py.reference || '. ' || rs, 'reference', py.reference));
    return jsonb_build_object('ok', true, 'status', 'failed');
  end if;
  select value into sec from public.billing_secrets where key = 'webhook';
  if sec is null then sec := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); insert into public.billing_secrets (key, value) values ('webhook', sec); tmp := true; end if;
  res := public.billing_confirm_payment(sec, py.reference, py.amount_kobo, py.currency, 'success', coalesce(py.channel, 'review'), now());
  if tmp then delete from public.billing_secrets where key = 'webhook'; end if;
  if coalesce(res->>'status', '') <> 'success' then raise exception 'The payment could not be applied (%)', coalesce(res->>'status', 'unknown'); end if;
  update public.payments set manual_by = auth.uid(), manual_note = left(rs, 300) where id = pid;
  perform public.platform_log('payment.accept', 'account', py.account_id::text, py.email, jsonb_build_object('summary', 'Payment held for review was accepted: ' || py.reference || '. ' || rs, 'reference', py.reference, 'receipt_no', res->>'receipt_no'));
  return jsonb_build_object('ok', true, 'status', 'success', 'receipt_no', res->>'receipt_no');
end $$;

-- the owner's payment list also shows how each payment arrived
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
        'created_at', x.created_at, 'failure_reason', x.failure_reason, 'provider', x.provider, 'manual_ref', x.manual_ref, 'manual_note', x.manual_note) order by x.created_at desc)
      from (select py.*, pl.name plan_name, case when py.status = 'pending' and py.created_at < now() - interval '1 hour' then 'abandoned' else py.status end st
              from public.payments py join public.plans pl on pl.id = py.plan_id order by py.created_at desc limit greatest(1, least(coalesce(max_rows, 200), 500))) x), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('at', e.created_at, 'reference', e.reference, 'outcome', e.outcome, 'detail', e.detail) order by e.id desc)
      from (select * from public.billing_events where outcome <> 'activated' order by id desc limit 30) e), '[]'::jsonb));
end $$;

-- ---------- 5. privileges ----------
revoke all on function public.payment_manual_quote(uuid, text, text), public.payment_manual_record(uuid, text, text, bigint, text, timestamptz, text, text), public.payment_review_resolve(uuid, boolean, text) from public, anon;
grant execute on function public.payment_manual_quote(uuid, text, text), public.payment_manual_record(uuid, text, text, bigint, text, timestamptz, text, text), public.payment_review_resolve(uuid, boolean, text) to authenticated;   -- each checks for a platform owner itself

commit;
