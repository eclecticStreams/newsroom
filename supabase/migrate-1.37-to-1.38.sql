-- Mediary 1.37.0 -> 1.38.0 : occasions (scheduled logo, dashboard banner, greetings) and birthdays (run once in the Supabase SQL editor; safe to run again). Run 1.36-to-1.37 first.

alter table public.notifications drop constraint if exists notifications_class_check;
alter table public.notifications add constraint notifications_class_check check (class in ('receipt','reminder','activity','info','announcement'));
alter table public.notification_prefs add column if not exists email_announcements boolean not null default true;

create table if not exists public.platform_occasions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  logo text check (logo is null or (char_length(logo) <= 250000 and logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$')),
  theme text not null default 'celebration' check (theme in ('christmas','newyear','celebration','notice')),
  title text not null default '' check (char_length(title) <= 120),
  body text not null default '' check (char_length(body) <= 600),
  notify boolean not null default false,
  email boolean not null default false,
  delivered_at timestamptz,
  created_at timestamptz not null default now()
);
-- day and month only (no year, so no ages). Kept apart from profiles so teammates cannot see it.
create table if not exists public.birthdays (
  account_id uuid primary key references auth.users(id) on delete cascade,
  day int not null check (day between 1 and 31),
  month int not null check (month between 1 and 12),
  updated_at timestamptz not null default now()
);
create table if not exists public.birthday_wishes (
  account_id uuid not null references auth.users(id) on delete cascade,
  year int not null,
  title text not null,
  body text not null default '',
  shows_until timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (account_id, year)
);
alter table public.platform_occasions enable row level security;
alter table public.birthdays enable row level security;
alter table public.birthday_wishes enable row level security;
revoke all on public.platform_occasions, public.birthdays, public.birthday_wishes from anon, authenticated;

-- internal: one announcement to one person, emailed when asked and the person has not switched it off
create or replace function public.announce(acct uuid, k text, ttl text, bod text, dedupe text, mail boolean) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (account_id, kind, class, title, body, link, dedupe_key, email_status)
  select p.id, k, 'announcement', left(ttl, 200), coalesce(bod, ''), '#dashboard', dedupe,
    case when mail and p.email is not null and coalesce((select email_announcements from public.notification_prefs n where n.account_id = p.id), true) then 'pending' else 'none' end
  from public.profiles p where p.id = acct and not coalesce(p.suspended, false)
  on conflict (account_id, dedupe_key) where dedupe_key is not null do nothing
$$;

create or replace function public.birthday_config() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('auto', true, 'email', true, 'title', 'Happy birthday, {name}!', 'body', 'Everyone at Mediary wishes you a wonderful year ahead.')
    || coalesce((select value from public.platform_config where key = 'birthday'), '{}'::jsonb)
$$;

create or replace function public.birthday_give(acct uuid, ttl text, bod text, mail boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Africa/Lagos')::date; yr int; who text; t text; b text; n int;
begin
  yr := extract(year from today)::int;
  select split_part(coalesce(nullif(btrim(display_name), ''), 'friend'), ' ', 1) into who from public.profiles where id = acct and not coalesce(suspended, false);
  if not found then return false; end if;
  t := left(replace(ttl, '{name}', who), 120); b := left(replace(coalesce(bod, ''), '{name}', who), 600);
  insert into public.birthday_wishes (account_id, year, title, body, shows_until) values (acct, yr, t, b, ((today + 3)::timestamp at time zone 'Africa/Lagos'))
    on conflict (account_id, year) do nothing;
  get diagnostics n = row_count;
  if n = 0 then return false; end if;
  perform public.announce(acct, 'birthday', t, b, 'bday:' || yr, mail);
  return true;
end $$;

-- internal: send whatever is due now. Safe to call any number of times.
create or replace function public.occasions_deliver() returns int
language plpgsql security definer set search_path = public as $$
declare o record; p record; c jsonb; today date := (now() at time zone 'Africa/Lagos')::date; d int; m int; leap boolean; sent int := 0;
begin
  for o in update public.platform_occasions set delivered_at = now() where notify and delivered_at is null and starts_at <= now() and ends_at > now() returning * loop
    for p in select id from public.profiles where not coalesce(suspended, false) loop
      perform public.announce(p.id, 'occasion', coalesce(nullif(o.title, ''), o.name), o.body, 'occ:' || o.id, o.email); sent := sent + 1;
    end loop;
  end loop;
  c := public.birthday_config();
  if (c->>'auto')::boolean then
    d := extract(day from today)::int; m := extract(month from today)::int;
    leap := extract(day from make_date(extract(year from today)::int, 3, 1) - 1) = 29;
    for p in select b.account_id from public.birthdays b
             where ((b.month = m and b.day = d) or (not leap and m = 2 and d = 28 and b.month = 2 and b.day = 29))
               and not exists (select 1 from public.birthday_wishes w where w.account_id = b.account_id and w.year = extract(year from today)::int) loop
      if public.birthday_give(p.account_id, c->>'title', c->>'body', (c->>'email')::boolean) then sent := sent + 1; end if;
    end loop;
  end if;
  return sent;
end $$;

create or replace function public.occasions_sweep(secret text) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  return public.occasions_deliver();
end $$;

-- what the app shows right now. Visitors (the sign-in screen) get the logo only.
create or replace function public.current_occasion() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); lg record; res jsonb;
begin
  if uid is not null then perform public.occasions_deliver(); end if;
  select logo, ends_at into lg from public.platform_occasions where logo is not null and starts_at <= now() and ends_at > now() order by starts_at desc, created_at desc limit 1;
  res := jsonb_build_object('logo', lg.logo, 'logo_until', lg.ends_at, 'banners', '[]'::jsonb, 'birthday', null);
  if uid is null then return res; end if;
  return res || jsonb_build_object(
    'banners', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'theme', o.theme, 'title', o.title, 'body', o.body, 'until', o.ends_at) order by o.starts_at desc) from public.platform_occasions o where o.title <> '' and o.starts_at <= now() and o.ends_at > now()), '[]'::jsonb),
    'birthday', (select jsonb_build_object('title', w.title, 'body', w.body, 'until', w.shows_until) from public.birthday_wishes w where w.account_id = uid and w.shows_until > now() order by w.year desc limit 1));
end $$;

-- a person's own birthday
create or replace function public.my_birthday() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('day', (select day from public.birthdays where account_id = auth.uid()), 'month', (select month from public.birthdays where account_id = auth.uid()))
$$;
create or replace function public.birthday_store(acct uuid, d int, m int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if d is null and m is null then delete from public.birthdays where account_id = acct; return; end if;
  if d is null or m is null or m not between 1 and 12 or d < 1 or d > (array[31,29,31,30,31,30,31,31,30,31,30,31])[m] then raise exception 'That is not a real date'; end if;
  insert into public.birthdays (account_id, day, month) values (acct, d, m) on conflict (account_id) do update set day = excluded.day, month = excluded.month, updated_at = now();
end $$;
create or replace function public.set_my_birthday(d int, m int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  perform public.birthday_store(auth.uid(), d, m);
end $$;
create or replace function public.set_announcement_email(on_off boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into public.notification_prefs (account_id, email_announcements) values (auth.uid(), coalesce(on_off, true))
    on conflict (account_id) do update set email_announcements = excluded.email_announcements, updated_at = now();
end $$;

-- Owner Console
create or replace function public.platform_occasions_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  return coalesce((select jsonb_agg(to_jsonb(o) order by o.starts_at desc) from (select * from public.platform_occasions order by starts_at desc limit 40) o), '[]'::jsonb);
end $$;
create or replace function public.platform_occasion_save(item jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare oid uuid := nullif(item->>'id', '')::uuid; lg text := nullif(item->>'logo', ''); t text := btrim(coalesce(item->>'title', '')); nm text := btrim(coalesce(item->>'name', ''));
  s timestamptz := (item->>'starts_at')::timestamptz; e timestamptz := (item->>'ends_at')::timestamptz; nt boolean := coalesce((item->>'notify')::boolean, false);
begin
  perform public.assert_platform_admin();
  if nm = '' then raise exception 'Give it a name'; end if;
  if s is null or e is null or e <= s then raise exception 'The end must be after the start'; end if;
  if lg is not null and (char_length(lg) > 250000 or lg !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$') then raise exception 'That logo file is too large or not a PNG, JPG or WebP'; end if;
  if lg is null and t = '' and not nt then raise exception 'Add a logo, a banner or a notification'; end if;
  if nt and t = '' then raise exception 'A notification needs a title'; end if;
  if oid is null then
    insert into public.platform_occasions (name, starts_at, ends_at, logo, theme, title, body, notify, email)
      values (nm, s, e, lg, coalesce(item->>'theme', 'celebration'), t, btrim(coalesce(item->>'body', '')), nt, nt and coalesce((item->>'email')::boolean, false)) returning id into oid;
  else
    update public.platform_occasions set name = nm, starts_at = s, ends_at = e, logo = lg, theme = coalesce(item->>'theme', 'celebration'), title = t, body = btrim(coalesce(item->>'body', '')), notify = nt, email = nt and coalesce((item->>'email')::boolean, false) where id = oid;
    if not found then raise exception 'That occasion no longer exists'; end if;
  end if;
  insert into public.platform_audit (actor, actor_email, action, target_type, target_id, target_name, detail) values (auth.uid(), coalesce(auth.jwt()->>'email', ''), 'occasion.save', 'platform', oid::text, nm, '{}'::jsonb);
  perform public.occasions_deliver();
  return oid;
end $$;
create or replace function public.platform_occasion_delete(occasion uuid) returns void
language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  perform public.assert_platform_admin();
  delete from public.platform_occasions where id = occasion returning name into nm;
  if nm is not null then insert into public.platform_audit (actor, actor_email, action, target_type, target_id, target_name, detail) values (auth.uid(), coalesce(auth.jwt()->>'email', ''), 'occasion.delete', 'platform', occasion::text, nm, '{}'::jsonb); end if;
end $$;
create or replace function public.platform_birthdays() returns jsonb
language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Africa/Lagos')::date; yr int;
begin
  perform public.assert_platform_admin();
  perform public.occasions_deliver();
  yr := extract(year from today)::int;
  return jsonb_build_object('settings', public.birthday_config(),
    'people', coalesce((select jsonb_agg(to_jsonb(q) order by q.days_until, q.name) from (
      select b.account_id, p.display_name as name, p.email, b.day, b.month, (x.next - today) as days_until,
        exists (select 1 from public.birthday_wishes w where w.account_id = b.account_id and w.year = yr) as sent
      from public.birthdays b join public.profiles p on p.id = b.account_id
      cross join lateral (select case when c.this >= today then c.this else c.later end as next from (select
          make_date(yr, b.month, least(b.day, extract(day from (make_date(yr, b.month, 1) + interval '1 month - 1 day'))::int)) as this,
          make_date(yr + 1, b.month, least(b.day, extract(day from (make_date(yr + 1, b.month, 1) + interval '1 month - 1 day'))::int)) as later) c) x
      order by (x.next - today) limit 200) q), '[]'::jsonb));
end $$;
create or replace function public.platform_birthday_settings(auto_on boolean, ttl text, bod text, mail boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  if btrim(coalesce(ttl, '')) = '' then raise exception 'Write a title'; end if;
  insert into public.platform_config (key, value) values ('birthday', jsonb_build_object('auto', coalesce(auto_on, true), 'email', coalesce(mail, true), 'title', left(btrim(ttl), 120), 'body', left(btrim(coalesce(bod, '')), 600)))
    on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;
create or replace function public.platform_birthday_set(person_email text, d int, m int) returns void
language plpgsql security definer set search_path = public as $$
declare a uuid;
begin
  perform public.assert_platform_admin();
  select id into a from public.profiles where lower(email) = lower(btrim(person_email));
  if a is null then raise exception 'No account uses that email'; end if;
  perform public.birthday_store(a, d, m);
end $$;
create or replace function public.platform_birthday_send(person uuid, ttl text, bod text, mail boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_platform_admin();
  if btrim(coalesce(ttl, '')) = '' then raise exception 'Write a title'; end if;
  if not public.birthday_give(person, ttl, bod, coalesce(mail, true)) then raise exception 'This person has already had birthday wishes this year'; end if;
end $$;

-- the email queue: greetings wait longer (the daily email limit) and never hold up receipts
create or replace function public.notifications_claim_email(secret text, max_n int default 25, daily_cap int default 90) returns jsonb
language plpgsql security definer set search_path = public as $$
declare room int; take int; res jsonb;
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  update public.notifications set email_status = 'none', email_error = 'Not sent: waited too long' where email_status = 'pending' and created_at < now() - case when class = 'announcement' then interval '10 days' else interval '3 days' end;
  update public.notifications set email_status = 'pending' where email_status = 'sending' and email_claimed_at < now() - interval '15 minutes';
  room := greatest(0, coalesce(daily_cap, 90) - (select count(*) from public.notifications where email_status = 'sent' and email_sent_at > now() - interval '24 hours')::int);
  take := least(greatest(coalesce(max_n, 25), 0), room);
  with c as (select id from public.notifications where email_status = 'pending' order by (class = 'receipt') desc, (class = 'announcement'), created_at limit take for update skip locked),
      u as (update public.notifications n set email_status = 'sending', email_claimed_at = now() from c where n.id = c.id returning n.*)
    select jsonb_agg(jsonb_build_object('id', u.id, 'kind', u.kind, 'class', u.class, 'title', u.title, 'body', u.body, 'link', u.link,
      'email', (select email from public.profiles where id = u.account_id), 'name', (select display_name from public.profiles where id = u.account_id)) order by (u.class = 'receipt') desc, u.created_at) into res from u;
  return coalesce(res, '[]'::jsonb);
end $$;

create or replace function public.my_notifications(lim int default 40) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  return jsonb_build_object('unread', (select count(*) from public.notifications where account_id = uid and read_at is null),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'title', x.title, 'body', x.body, 'link', x.link, 'created_at', x.created_at, 'read_at', x.read_at) order by x.created_at desc)
      from (select * from public.notifications where account_id = uid order by created_at desc limit greatest(1, least(coalesce(lim, 40), 100))) x), '[]'::jsonb),
    'prefs', jsonb_build_object('email_reminders', coalesce((select email_reminders from public.notification_prefs where account_id = uid), true), 'email_activity', coalesce((select email_activity from public.notification_prefs where account_id = uid), true), 'email_announcements', coalesce((select email_announcements from public.notification_prefs where account_id = uid), true)));
end $$;

create or replace function public.export_my_data() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  return jsonb_build_object('exported_at', now(), 'note', 'A copy of the personal data Mediary holds about your account. Story text and graphics live in your outlets; ask your outlet owner for those.',
    'birthday', (select jsonb_build_object('day', b.day, 'month', b.month) from public.birthdays b where b.account_id = uid),
    'account', (select to_jsonb(p) - 'is_platform_admin' from public.profiles p where p.id = uid),
    'subscription', (select to_jsonb(s) from public.subscriptions s where s.account_id = uid),
    'outlet_memberships', coalesce((select jsonb_agg(jsonb_build_object('outlet', o.name, 'address', o.slug, 'role', m.role)) from public.memberships m join public.organizations o on o.id = m.org_id where m.user_id = uid), '[]'::jsonb),
    'outlets_owned', coalesce((select jsonb_agg(jsonb_build_object('outlet', o.name, 'address', o.slug, 'created_at', o.created_at)) from public.organizations o where o.owner_id = uid), '[]'::jsonb),
    'stories_written', coalesce((select jsonb_agg(jsonb_build_object('headline', x.headline, 'status', x.status, 'category', x.category, 'updated_ms', x.updated_ms)) from (select headline, status, category, updated_ms from public.stories where author_id = uid order by updated_ms desc limit 5000) x), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('title', a.title, 'status', a.status, 'due_date', a.due_date, 'role', case when a.assignee_id = uid then 'assignee' else 'creator' end)) from public.assignments a where a.assignee_id = uid or a.created_by = uid), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('reference', py.reference, 'plan', py.plan_id, 'cycle', py.cycle, 'amount_kobo', py.amount_kobo, 'currency', py.currency, 'status', py.status, 'receipt_no', py.receipt_no, 'paid_at', py.paid_at) order by py.created_at desc) from public.payments py where py.account_id = uid), '[]'::jsonb),
    'notifications', coalesce((select jsonb_agg(jsonb_build_object('title', n.title, 'body', n.body, 'created_at', n.created_at, 'read_at', n.read_at) order by n.created_at desc) from (select * from public.notifications where account_id = uid order by created_at desc limit 500) n), '[]'::jsonb));
end $$;

revoke all on function public.announce(uuid, text, text, text, text, boolean), public.birthday_config(), public.birthday_give(uuid, text, text, boolean), public.occasions_deliver(), public.birthday_store(uuid, int, int) from public, anon, authenticated;
revoke all on function public.occasions_sweep(text), public.current_occasion(), public.my_birthday(), public.set_my_birthday(int, int), public.set_announcement_email(boolean), public.platform_occasions_list(), public.platform_occasion_save(jsonb), public.platform_occasion_delete(uuid), public.platform_birthdays(), public.platform_birthday_settings(boolean, text, text, boolean), public.platform_birthday_set(text, int, int), public.platform_birthday_send(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.occasions_sweep(text) to anon, authenticated;
grant execute on function public.current_occasion() to anon, authenticated;
grant execute on function public.my_birthday(), public.set_my_birthday(int, int), public.set_announcement_email(boolean), public.platform_occasions_list(), public.platform_occasion_save(jsonb), public.platform_occasion_delete(uuid), public.platform_birthdays(), public.platform_birthday_settings(boolean, text, text, boolean), public.platform_birthday_set(text, int, int), public.platform_birthday_send(uuid, text, text, boolean) to authenticated;
