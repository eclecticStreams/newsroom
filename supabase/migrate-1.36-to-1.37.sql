-- Mediary 1.36.0 -> 1.37.0 : "Report this story" (run once in the Supabase SQL editor; safe to run again).

create table if not exists public.story_reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  story_id text not null,
  story_slug text not null,
  headline text not null default '',
  reason text not null check (reason in ('inaccurate','offensive','privacy','copyright','other')),
  details text not null default '' check (char_length(details) <= 1000),
  contact text not null default '' check (char_length(contact) <= 120),
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by uuid references auth.users(id) on delete set null
);
create index if not exists story_reports_org on public.story_reports (org_id, status, created_at desc);
create index if not exists story_reports_story on public.story_reports (org_id, story_id, created_at desc);
alter table public.story_reports enable row level security;   -- no policies: reached only through the functions below
revoke all on public.story_reports from anon, authenticated;

-- a reader (no account) reports a published story. Limits live here because anyone can call it.
create or replace function public.report_story(org_slug text, slug_of text, why text, more text default '', reach text default '') returns text
language plpgsql security definer set search_path = public as $$
declare o record; s record; r text; m record; label text;
begin
  select id, name into o from public.organizations where slug = lower(org_slug) and coalesce(status, 'active') = 'active';
  if not found then return 'gone'; end if;
  select id, slug, headline into s from public.stories where org_id = o.id and slug = lower(slug_of) and status = 'published';
  if not found then return 'gone'; end if;
  r := case when why in ('inaccurate','offensive','privacy','copyright','other') then why else 'other' end;
  if (select count(*) from public.story_reports x where x.org_id = o.id and x.story_id = s.id and x.status = 'open') >= 20
     or (select count(*) from public.story_reports x where x.org_id = o.id and x.created_at > now() - interval '1 hour') >= 30
     or (select count(*) from public.story_reports x where x.org_id = o.id and x.created_at > now() - interval '24 hours') >= 150 then
    return 'busy';
  end if;
  insert into public.story_reports (org_id, story_id, story_slug, headline, reason, details, contact)
    values (o.id, s.id, s.slug, left(coalesce(s.headline, ''), 300), r, left(btrim(coalesce(more, '')), 1000), left(btrim(coalesce(reach, '')), 120));
  label := case r when 'inaccurate' then 'Inaccurate information' when 'offensive' then 'Offensive or harmful' when 'privacy' then 'Privacy' when 'copyright' then 'Copyright' else 'Something else' end;
  -- one notification per person, per story, per day, so a flood of reports is not a flood of email
  for m in select user_id from public.memberships where org_id = o.id and role in ('owner','editor') loop
    perform public.notify(m.user_id, 'story_report', 'activity', 'A reader reported a story', left(s.headline, 200) || E'\nReason: ' || label, '#reports', 'report:' || o.id || ':' || s.id || ':' || current_date);
  end loop;
  perform public.notify_admins('story_report', 'Story report at ' || o.name, left(s.headline, 200) || ' (' || label || ')', '#reports', 'preport:' || o.id || ':' || s.id || ':' || current_date);
  return 'ok';
end $$;

-- editors see their outlet's reports; the platform owner may pass no outlet and see all of them
create or replace function public.story_reports_list(org uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if org is null then perform public.assert_platform_admin();
  elsif not (coalesce(public.can_edit(org), false) or public.is_platform_admin()) then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by (q.status = 'open') desc, q.created_at desc) from (
    select r.id, r.org_id, o.name as outlet, o.slug as outlet_slug, r.story_id, r.story_slug, r.headline, r.reason, r.details, r.contact, r.status, r.note, r.created_at, r.handled_at
    from public.story_reports r join public.organizations o on o.id = r.org_id
    where story_reports_list.org is null or r.org_id = story_reports_list.org
    order by (r.status = 'open') desc, r.created_at desc limit 200) q), '[]'::jsonb);
end $$;

create or replace function public.story_report_set(report uuid, new_status text, new_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare r public.story_reports;
begin
  select * into r from public.story_reports where id = report;
  if not found or auth.uid() is null or not (coalesce(public.can_edit(r.org_id), false) or public.is_platform_admin()) then raise exception 'Not allowed'; end if;
  if new_status not in ('open','resolved','dismissed') then raise exception 'Unknown status'; end if;
  update public.story_reports set status = new_status, note = left(btrim(coalesce(new_note, '')), 500),
    handled_at = case when new_status = 'open' then null else now() end, handled_by = case when new_status = 'open' then null else auth.uid() end where id = report;
end $$;

revoke all on function public.report_story(text, text, text, text, text), public.story_reports_list(uuid), public.story_report_set(uuid, text, text) from public, anon, authenticated;
grant execute on function public.report_story(text, text, text, text, text) to anon, authenticated;
grant execute on function public.story_reports_list(uuid), public.story_report_set(uuid, text, text) to authenticated;
