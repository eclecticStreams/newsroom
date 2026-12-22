-- ===== Mediary 1.21.0 — support messages and privacy-friendly visit counts.
-- Safe to run more than once. Nothing is dropped or deleted. Run it in the Supabase SQL Editor (no extra keys needed).
-- (1.20.0 had no database change, so this follows migrate-1.18-to-1.19.sql.) =====

-- ---------- 1. support messages ----------
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references auth.users(id) on delete set null,
  email text not null,
  org_id uuid references public.organizations(id) on delete set null,
  org_name text,
  topic text not null default 'other' check (topic in ('payment','account','stories','graphics','site','other')),
  subject text not null check (char_length(subject) between 3 and 120),
  body text not null check (char_length(body) between 10 and 4000),
  status text not null default 'open' check (status in ('open','answered','closed')),
  reply text,
  replied_at timestamptz,
  replied_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_tickets_status_idx on public.support_tickets (status, created_at desc);
create index if not exists support_tickets_account_idx on public.support_tickets (account_id, created_at desc);
alter table public.support_tickets enable row level security;       -- no policies: reachable only through the functions below
revoke all on public.support_tickets from anon, authenticated;

-- a signed-in person sends a message (at most 5 a day, so the inbox cannot be flooded)
create or replace function public.support_submit(topic text, subject text, body text, org uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); mail text; oname text; tid uuid; t text := lower(coalesce(topic, 'other')); adm record;
begin
  if uid is null then raise exception 'Sign in to contact support'; end if;
  select email into mail from public.profiles where id = uid;
  if mail is null then raise exception 'Your account has no email address'; end if;
  if t not in ('payment','account','stories','graphics','site','other') then t := 'other'; end if;
  if char_length(trim(coalesce(subject, ''))) < 3 then raise exception 'Please add a short subject'; end if;
  if char_length(trim(coalesce(subject, ''))) > 120 then raise exception 'Please keep the subject under 120 characters'; end if;
  if char_length(trim(coalesce(body, ''))) < 10 then raise exception 'Please describe the problem in a sentence or two'; end if;
  if char_length(trim(coalesce(body, ''))) > 4000 then raise exception 'Please keep the message under 4000 characters'; end if;
  if (select count(*) from public.support_tickets where account_id = uid and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'You have sent several messages today. Please wait for our reply, or try again tomorrow.'; end if;
  if org is not null then
    select name into oname from public.organizations where id = org and exists (select 1 from public.memberships m where m.org_id = org and m.user_id = uid);
    if oname is null then org := null; end if;     -- only an outlet the sender belongs to
  end if;
  insert into public.support_tickets (account_id, email, org_id, org_name, topic, subject, body) values (uid, mail, org, oname, t, left(trim(subject), 120), left(trim(body), 4000)) returning id into tid;
  for adm in select id from public.profiles where is_platform_admin loop
    perform public.notify(adm.id, 'support_new', 'activity', 'New support message: ' || left(trim(subject), 80), left(trim(body), 240) || ' (from ' || mail || ')', '#console/support', 'ticket-' || tid);
  end loop;
  return tid;
end $$;

-- the sender sees their own messages and any reply
create or replace function public.support_mine() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'topic', t.topic, 'subject', t.subject, 'body', t.body, 'status', t.status, 'reply', t.reply, 'replied_at', t.replied_at, 'created_at', t.created_at, 'org_name', t.org_name) order by t.created_at desc), '[]'::jsonb)
  from (select * from public.support_tickets where account_id = auth.uid() order by created_at desc limit 20) t
$$;

-- the owner's inbox: one page at a time
create or replace function public.platform_support_page(st text default '', q text default '', lim int default 25, off int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare qq text := lower(trim(coalesce(q, ''))); l int := greatest(1, least(coalesce(lim, 25), 200)); o int := greatest(0, coalesce(off, 0)); total bigint; rows jsonb;
begin
  perform public.assert_platform_admin();
  select count(*) into total from public.support_tickets t where (coalesce(st, '') = '' or t.status = st) and (qq = '' or position(qq in lower(t.email || ' ' || t.subject || ' ' || t.body || ' ' || coalesce(t.org_name, ''))) > 0);
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id), '[]'::jsonb) into rows
    from (select t.* from public.support_tickets t where (coalesce(st, '') = '' or t.status = st) and (qq = '' or position(qq in lower(t.email || ' ' || t.subject || ' ' || t.body || ' ' || coalesce(t.org_name, ''))) > 0)
          order by t.created_at desc, t.id offset o limit l) x;
  return jsonb_build_object('total', total, 'rows', rows, 'open_n', (select count(*) from public.support_tickets where status = 'open'));
end $$;

-- reply (the sender is notified, and emailed if their notification settings allow) and optionally close
create or replace function public.platform_support_reply(tid uuid, msg text, close boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.support_tickets;
begin
  perform public.assert_platform_admin();
  if char_length(trim(coalesce(msg, ''))) < 2 then raise exception 'Write a reply first'; end if;
  select * into t from public.support_tickets where id = tid for update;
  if not found then raise exception 'That message no longer exists'; end if;
  update public.support_tickets set reply = left(trim(msg), 4000), replied_at = now(), replied_by = auth.uid(), status = case when close then 'closed' else 'answered' end, updated_at = now() where id = tid;
  perform public.notify(t.account_id, 'support_reply', 'activity', 'Reply to your message: ' || left(t.subject, 80), left(trim(msg), 1000), '#help', 'reply-' || tid || '-' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
  perform public.platform_log('support.reply', 'support', tid::text, t.email, jsonb_build_object('summary', 'Replied to ' || t.email || ': ' || left(t.subject, 80)));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.platform_support_status(tid uuid, st text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.support_tickets;
begin
  perform public.assert_platform_admin();
  if st not in ('open','answered','closed') then raise exception 'Unknown status'; end if;
  select * into t from public.support_tickets where id = tid for update;
  if not found then raise exception 'That message no longer exists'; end if;
  update public.support_tickets set status = st, updated_at = now() where id = tid;
  perform public.platform_log('support.status', 'support', tid::text, t.email, jsonb_build_object('summary', 'Marked a message from ' || t.email || ' as ' || st));
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 2. support contact details (editable by the owner; Vercel settings still win when set) ----------
create or replace function public.support_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.platform_config where key = 'support'), '{}'::jsonb)
$$;

create or replace function public.platform_support_config_save(email text, whatsapp text, hours text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(coalesce(email, ''))); w text := regexp_replace(coalesce(whatsapp, ''), '[^0-9]', '', 'g'); h text := left(trim(coalesce(hours, '')), 140);
begin
  perform public.assert_platform_admin();
  if e <> '' and e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That email address does not look right'; end if;
  if w <> '' and char_length(w) not between 8 and 15 then raise exception 'WhatsApp number: use digits with the country code, for example 2348012345678'; end if;
  insert into public.platform_config (key, value, updated_at) values ('support', jsonb_build_object('email', e, 'whatsapp', w, 'hours', h), now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  perform public.platform_log('support.settings', 'config', 'support', 'Support contact', jsonb_build_object('summary', 'Support contact updated'));
  return public.support_public();
end $$;

-- ---------- 3. visit counts without cookies or personal data ----------
create table if not exists public.site_stats (
  day date not null,
  key text not null check (key in ('landing','pricing','partners','signup_start')),
  n bigint not null default 0,
  primary key (day, key)
);
alter table public.site_stats enable row level security;
revoke all on public.site_stats from anon, authenticated;

-- adds 1 to today's (Lagos) count for a known page or step. Stores no address, device or person.
create or replace function public.track(k text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if k is null or k not in ('landing','pricing','partners','signup_start') then return; end if;
  insert into public.site_stats (day, key, n) values ((now() at time zone 'Africa/Lagos')::date, k, 1)
    on conflict (day, key) do update set n = public.site_stats.n + 1;
end $$;

-- the owner's growth view: visits, sign-ups and what people went on to do
create or replace function public.platform_funnel(days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d int := greatest(1, least(coalesce(days, 30), 365)); today date := (now() at time zone 'Africa/Lagos')::date; since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(days, 30), 365)));
begin
  perform public.assert_platform_admin();
  return jsonb_build_object('days', d,
    'views', jsonb_build_object(
      'landing', coalesce((select sum(n) from public.site_stats where key = 'landing' and day > today - d), 0), 'pricing', coalesce((select sum(n) from public.site_stats where key = 'pricing' and day > today - d), 0),
      'partners', coalesce((select sum(n) from public.site_stats where key = 'partners' and day > today - d), 0), 'signup_start', coalesce((select sum(n) from public.site_stats where key = 'signup_start' and day > today - d), 0)),
    'signups', (select count(*) from public.profiles where created_at >= since),
    'outlets', (select count(*) from public.organizations where created_at >= since),
    'with_story', (select count(*) from public.organizations o where o.created_at >= since and exists (select 1 from public.stories s where s.org_id = o.id)),
    'with_published', (select count(*) from public.organizations o where o.created_at >= since and exists (select 1 from public.stories s where s.org_id = o.id and s.status = 'published')),
    'trials_started', (select count(*) from public.account_trials where started_at >= since),
    'first_payments', (select count(*) from (select account_id, min(coalesce(paid_at, created_at)) f from public.payments where status = 'success' group by account_id) x where x.f >= since),
    'revenue_kobo', coalesce((select sum(amount_kobo) from public.payments where status = 'success' and coalesce(paid_at, created_at) >= since), 0),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', g.day, 'landing', coalesce(v.n, 0), 'signups', coalesce(s.n, 0)) order by g.day), '[]'::jsonb)
              from generate_series(today - (d - 1), today, interval '1 day') as gs(day0)
              cross join lateral (select gs.day0::date as day) g
              left join (select day, n from public.site_stats where key = 'landing') v on v.day = g.day
              left join (select (created_at at time zone 'Africa/Lagos')::date as day, count(*) n from public.profiles where created_at >= since group by 1) s on s.day = g.day));
end $$;

-- ---------- 4. privileges ----------
revoke all on function public.support_submit(text, text, text, uuid), public.support_mine(), public.platform_support_page(text, text, int, int), public.platform_support_reply(uuid, text, boolean),
  public.platform_support_status(uuid, text), public.platform_support_config_save(text, text, text), public.platform_funnel(int) from public, anon;
grant execute on function public.support_submit(text, text, text, uuid), public.support_mine(), public.platform_support_page(text, text, int, int), public.platform_support_reply(uuid, text, boolean),
  public.platform_support_status(uuid, text), public.platform_support_config_save(text, text, text), public.platform_funnel(int) to authenticated;   -- the platform_* ones check for a platform owner themselves
revoke all on function public.support_public(), public.track(text) from public;
grant execute on function public.support_public(), public.track(text) to anon, authenticated;     -- read-only contact details, and a counter that accepts only four known names
