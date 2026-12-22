-- ===== Mediary 1.22.0 — launch hardening: request limits, a complete outlet export, and a daily health summary for the owner.
-- Safe to run more than once. Nothing is dropped or deleted. Run it in the Supabase SQL Editor (no extra keys needed). =====

-- ---------- 1. request limits (per signed-in person) ----------
create table if not exists public.rate_hits (
  uid uuid not null,
  k text not null check (char_length(k) between 1 and 40),
  at timestamptz not null default now()
);
create index if not exists rate_hits_uid_k_at on public.rate_hits (uid, k, at desc);
alter table public.rate_hits enable row level security;   -- no policies: only the functions below touch it

/* true = go ahead (and the call is counted); false = too many calls in the window */
create or replace function public.rate_limit_me(k text, max_n int, window_s int) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if k is null or char_length(k) not between 1 and 40 or max_n not between 1 and 1000 or window_s not between 1 and 86400 then raise exception 'Bad limit settings'; end if;
  delete from public.rate_hits h where h.uid = me and h.at < now() - interval '1 day';
  select count(*) into n from public.rate_hits h where h.uid = me and h.k = rate_limit_me.k and h.at > now() - make_interval(secs => window_s);
  if n >= max_n then return false; end if;
  insert into public.rate_hits (uid, k) values (me, rate_limit_me.k);
  return true;
end $$;

-- ---------- 2. outlet export (the owner takes everything with them) ----------
create or replace function public.outlet_export(org uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); res jsonb;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if not public.is_org_owner(org) then raise exception 'Only the outlet owner can export everything'; end if;
  if not public.rate_limit_me('export', 5, 3600) then raise exception 'You have exported several times in the last hour. Please try again later.'; end if;
  select jsonb_build_object(
    'app', 'mediary-outlet-export', 'format', 1, 'exported_at', now(),
    'outlet', (select jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'created_at', o.created_at) from public.organizations o where o.id = org),
    'team', coalesce((select jsonb_agg(jsonb_build_object('name', p.display_name, 'email', p.email, 'role', m.role, 'joined', m.created_at) order by m.created_at)
                        from public.memberships m left join public.profiles p on p.id = m.user_id where m.org_id = org), '[]'::jsonb),
    'stories', coalesce((select jsonb_agg(to_jsonb(s) order by s.created_ms) from public.stories s where s.org_id = org), '[]'::jsonb),
    'story_notes', coalesce((select jsonb_agg(to_jsonb(sp)) from public.story_private sp where sp.org_id = org), '[]'::jsonb),
    'graphics', coalesce((select jsonb_agg((to_jsonb(g) - 'thumb') order by g.created_ms) from public.graphics g where g.org_id = org), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(to_jsonb(a)) from public.assignments a where a.org_id = org), '[]'::jsonb),
    'settings', coalesce((select jsonb_object_agg(st.key, st.value) from public.settings st where st.org_id = org), '{}'::jsonb)
  ) into res;
  return res;
end $$;

-- ---------- 3. daily health summary (read by the daily job with the shared secret) ----------
create or replace function public.ops_digest(secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.billing_secret_ok(secret) then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'open_tickets', (select count(*) from public.support_tickets where status = 'open'),
    'oldest_open_hours', (select coalesce(round(extract(epoch from now() - min(created_at)) / 3600), 0) from public.support_tickets where status = 'open'),
    'failed_payments_24h', (select count(*) from public.payments where status = 'failed' and updated_at > now() - interval '1 day'),
    'stuck_payments', (select count(*) from public.payments where status = 'pending' and created_at < now() - interval '2 hours' and created_at > now() - interval '3 days'),
    'payments_for_review', (select count(*) from public.payments where status = 'review'),
    'emails_failed_24h', (select count(*) from public.notifications where email_status = 'failed' and created_at > now() - interval '1 day'),
    'upload_errors_24h', (select count(*) from public.media_errors where created_at > now() - interval '1 day'),
    'new_signups_24h', (select count(*) from public.profiles where created_at > now() - interval '1 day')
  );
end $$;

-- ---------- 4. privileges ----------
revoke all on table public.rate_hits from public, anon, authenticated;
revoke all on function public.rate_limit_me(text, int, int), public.outlet_export(uuid) from public, anon;
grant execute on function public.rate_limit_me(text, int, int), public.outlet_export(uuid) to authenticated;   -- export checks for the outlet owner itself
revoke all on function public.ops_digest(text) from public;
grant execute on function public.ops_digest(text) to anon, authenticated;   -- guarded by the shared secret, like the other daily-job functions
