-- Mediary 1.9.0 — Assignments, publication schedule, profiles.
-- Safe to run more than once. Nothing is dropped or deleted. Run it in the Supabase SQL Editor (no extra keys needed).
-- Run the earlier migrate-… files first if you have not (1.4→1.5, 1.5→1.6, 1.6→1.7). 1.8.x had no database change.

-- ---------- profiles: a short public-to-the-team profile ----------
alter table public.profiles add column if not exists bio text;
alter table public.profiles add column if not exists beat text;             -- e.g. "Politics reporter" or "Sports desk"
alter table public.profiles add column if not exists default_byline text;   -- pre-fills the byline of new stories
alter table public.profiles drop constraint if exists profiles_profile_text_len;
alter table public.profiles add constraint profiles_profile_text_len check (
  char_length(coalesce(bio, '')) <= 600 and char_length(coalesce(beat, '')) <= 80 and char_length(coalesce(default_byline, '')) <= 80 and char_length(coalesce(display_name, '')) <= 80);
-- people may change only these columns of their own row (the row-level rule "profiles update own name" already limits it to their own row)
revoke update on public.profiles from authenticated;
grant update (display_name, bio, beat, default_byline) on public.profiles to authenticated;

-- ---------- stories: the date an editor or writer plans to publish ----------
alter table public.stories add column if not exists planned_date date;
create index if not exists stories_org_planned on public.stories (org_id, planned_date) where planned_date is not null;
-- (visitors never see planned_date: the public column grants on stories are unchanged)

-- ---------- assignments ----------
create table if not exists public.assignments (
  org_id uuid not null references public.organizations(id) on delete cascade,
  id text not null,
  title text not null check (char_length(title) between 1 and 200),
  brief text check (char_length(coalesce(brief, '')) <= 4000),
  category text,
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  assignee_id uuid references auth.users(id) on delete set null,   -- null = open to anyone on the pitch board
  assignee_name text,
  due_date date,
  status text not null default 'open' check (status in ('open','accepted','declined','submitted','done','cancelled')),
  story_id text,                                                   -- the story written for this assignment
  editor_note text check (char_length(coalesce(editor_note, '')) <= 2000),
  response_note text check (char_length(coalesce(response_note, '')) <= 2000),
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text,
  created_ms bigint not null,
  updated_ms bigint not null,
  primary key (org_id, id)
);
create index if not exists assignments_org_assignee on public.assignments (org_id, assignee_id, status);
create index if not exists assignments_org_due on public.assignments (org_id, due_date);

-- an assignment can only be given to someone who belongs to the outlet
create or replace function public.assignment_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.assignee_id is not null and not exists (select 1 from public.memberships where org_id = new.org_id and user_id = new.assignee_id) then
    raise exception 'That person is not a member of this outlet';
  end if;
  return new;
end $$;
drop trigger if exists assignments_check on public.assignments;
create trigger assignments_check before insert or update on public.assignments for each row execute function public.assignment_check();

alter table public.assignments enable row level security;
drop policy if exists "assignments read" on public.assignments;
create policy "assignments read" on public.assignments for select to authenticated
  using (public.can_edit(org_id) or (public.is_member(org_id) and (assignee_id = auth.uid() or assignee_id is null)));
drop policy if exists "assignments insert" on public.assignments;
create policy "assignments insert" on public.assignments for insert to authenticated with check (public.can_edit(org_id));
drop policy if exists "assignments update" on public.assignments;
create policy "assignments update" on public.assignments for update to authenticated using (public.can_edit(org_id)) with check (public.can_edit(org_id));
drop policy if exists "assignments delete" on public.assignments;
create policy "assignments delete" on public.assignments for delete to authenticated using (public.can_edit(org_id));

-- Writers answer an assignment through this function: accept, decline, claim one from the pitch board, or link and submit their story.
-- Editors and owners may set any status. It never lets a writer touch the title, brief, assignee of someone else, or due date.
create or replace function public.respond_assignment(org uuid, aid text, new_status text, note text default null, story text default null) returns public.assignments
language plpgsql security definer set search_path = public as $$
declare a public.assignments; ed boolean := public.can_edit(org); me uuid := auth.uid(); now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if me is null or not public.is_member(org) then raise exception 'Sign in to this outlet first'; end if;
  if new_status not in ('open','accepted','declined','submitted','done','cancelled') then raise exception 'Unknown status'; end if;
  select * into a from public.assignments where org_id = org and id = aid for update;
  if not found then raise exception 'Assignment not found'; end if;
  if not ed then
    if a.assignee_id is not null and a.assignee_id <> me then raise exception 'This assignment belongs to someone else'; end if;
    if new_status not in ('accepted','declined','submitted') then raise exception 'Writers can accept, decline or submit an assignment'; end if;
    if a.status in ('done','cancelled') then raise exception 'This assignment is already closed'; end if;
    if story is not null and exists (select 1 from public.stories where org_id = org and id = story and author_id is distinct from me) then raise exception 'You can only link your own story'; end if;   -- a story that has not synced yet is allowed
    update public.assignments set assignee_id = coalesce(a.assignee_id, me), assignee_name = coalesce(a.assignee_name, (select display_name from public.profiles where id = me)),
      status = new_status, response_note = coalesce(note, a.response_note), story_id = coalesce(story, a.story_id), updated_ms = now_ms
      where org_id = org and id = aid returning * into a;
  else
    update public.assignments set status = new_status, response_note = coalesce(note, a.response_note), story_id = coalesce(story, a.story_id), updated_ms = now_ms
      where org_id = org and id = aid returning * into a;
  end if;
  return a;
end $$;

-- ---------- table privileges (the row-level rules above decide which rows) ----------
revoke all on public.assignments from anon;
grant select, insert, update, delete on public.assignments to authenticated;
revoke all on function public.respond_assignment(uuid, text, text, text, text), public.assignment_check() from public, anon;
grant execute on function public.respond_assignment(uuid, text, text, text, text) to authenticated;
