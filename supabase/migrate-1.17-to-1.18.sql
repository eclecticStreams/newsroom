-- Mediary 1.18.0 — scheduled publishing.
-- Run in the Supabase SQL Editor after 1.17.x. One transaction; safe to run again. Nothing is deleted.
begin;

-- ---------- 1. the time an editor chose ----------
alter table public.stories add column if not exists publish_at timestamptz;     -- set only on an Approved story; the story goes live when this time passes
create index if not exists stories_publish_due on public.stories (publish_at) where publish_at is not null;
-- (visitors never see publish_at: the public column grants on stories are unchanged, and only Published stories are public)

-- ---------- 2. who may schedule, and when a schedule is cleared ----------
create or replace function public.trg_story_schedule() returns trigger
language plpgsql security definer set search_path = public as $$
declare changed boolean;
begin
  if coalesce(current_setting('mediary.flip', true), '') = '1' then return new; end if;   -- the publishing job itself
  changed := case when tg_op = 'INSERT' then new.publish_at is not null else new.publish_at is distinct from old.publish_at end;
  if changed and new.publish_at is not null then
    if not public.can_edit(new.org_id) then raise exception 'Only an editor can schedule a story'; end if;
    if new.status <> 'approved' then raise exception 'Only an approved story can be scheduled'; end if;
    if new.publish_at < now() - interval '2 minutes' then raise exception 'Pick a time in the future'; end if;
  end if;
  if new.status <> 'approved' then new.publish_at := null; end if;   -- sending a story back, publishing it by hand or archiving it ends its schedule
  return new;
end $$;
drop trigger if exists stories_schedule on public.stories;
create trigger stories_schedule before insert or update on public.stories for each row execute function public.trg_story_schedule();

-- ---------- 3. publish what is due ----------
-- Anyone may call it (public site visits, an editor opening the app, the daily job, an outside timer): it takes no input and only
-- publishes stories an editor already scheduled whose time has passed, in outlets that are active. Safe to run any number of times.
create or replace function public.publish_due_stories() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; nowms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  perform set_config('mediary.flip', '1', true);
  for r in select org_id, id, headline, author_id, publish_at from public.stories
            where status = 'approved' and publish_at is not null and publish_at <= now() and public.org_active(org_id)
            order by publish_at limit 50 for update skip locked loop
    update public.stories set status = 'published', published_ms = (extract(epoch from r.publish_at) * 1000)::bigint, pub_date = (r.publish_at at time zone 'Africa/Lagos')::date, publish_at = null,
        slug = coalesce(nullif(slug, ''), left(btrim(regexp_replace(lower(headline), '[^a-z0-9]+', '-', 'g'), '-'), 60) || '-' || right(id, 5)),
        updated_ms = greatest(nowms, updated_ms + 1)
      where org_id = r.org_id and id = r.id;
    update public.story_private set history = coalesce(history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', nowms, 'by', 'Scheduler', 'to', 'published', 'note', 'Published on schedule')), updated_ms = greatest(nowms, updated_ms + 1)
      where org_id = r.org_id and story_id = r.id;
    perform public.notify(r.author_id, 'story_published', 'activity', 'Your story was published on schedule', left(r.headline, 120), '#news', 'sp:' || r.org_id || ':' || r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.trg_story_schedule() from public, anon, authenticated;
revoke all on function public.publish_due_stories() from public;
grant execute on function public.publish_due_stories() to anon, authenticated;

commit;
