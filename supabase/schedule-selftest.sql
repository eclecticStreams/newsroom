-- Mediary 1.18.0 — scheduled publishing self-test. Run in the Supabase SQL Editor AFTER the 1.18.0 migration.
-- Makes throw-away users and an outlet, runs the rules, and ROLLS EVERYTHING BACK. Every NOTICE line starts with PASS or FAIL.
begin;
create or replace function pg_temp.as_(u uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u::text, true); perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
do $t$
declare
  ed uuid := gen_random_uuid(); wr uuid := gen_random_uuid(); o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); ms bigint := (extract(epoch from now()) * 1000)::bigint; n int; s record; x jsonb;
begin
  insert into auth.users (id, email) select u, u::text || '@example.invalid' from unnest(array[ed, wr]) u;
  insert into public.profiles (id, email) select u, u::text || '@example.invalid' from unnest(array[ed, wr]) u on conflict (id) do nothing;
  insert into public.organizations (id, name, slug, created_by) values (o1, 'Sched One', 'sc-' || substr(md5(o1::text), 1, 8), ed), (o2, 'Sched Two', 'sc-' || substr(md5(o2::text), 1, 8), ed);
  insert into public.memberships (org_id, user_id, role) values (o1, ed, 'owner'), (o1, wr, 'contributor'), (o2, ed, 'owner');
  insert into public.stories (org_id, id, headline, status, created_ms, updated_ms, author_id, slug) values
    (o1, 'a1', 'Approved and scheduled', 'approved', ms, ms, wr, 'approved-and-scheduled-a1'), (o1, 'a2', 'Approved no schedule', 'approved', ms, ms, wr, 'approved-no-schedule-a2'),
    (o1, 'd1', 'A draft', 'draft', ms, ms, wr, 'a-draft-d1'), (o2, 'b1', 'Other outlet story', 'approved', ms, ms, ed, 'other-outlet-b1'), (o1, 'n1', 'Needs a slug', 'approved', ms, ms, wr, null);
  insert into public.story_private (org_id, story_id, history, updated_ms) select org_id, id, '[]', ms from public.stories where org_id in (o1, o2);

  -- A. who can schedule
  perform pg_temp.as_(wr);
  begin update public.stories set publish_at = now() + interval '1 day' where org_id = o1 and id = 'd1'; raise notice 'FAIL a contributor scheduled a story'; exception when others then raise notice 'PASS a contributor cannot schedule'; end;
  perform pg_temp.as_(ed);
  begin update public.stories set publish_at = now() + interval '1 day' where org_id = o1 and id = 'd1'; raise notice 'FAIL a draft was scheduled'; exception when others then raise notice '% only an approved story can be scheduled: %', case when sqlerrm = 'Only an approved story can be scheduled' then 'PASS' else 'FAIL' end, sqlerrm; end;
  begin update public.stories set publish_at = now() - interval '1 hour' where org_id = o1 and id = 'a1'; raise notice 'FAIL a past time was accepted'; exception when others then raise notice '% a time in the past is refused', case when sqlerrm = 'Pick a time in the future' then 'PASS' else 'FAIL' end; end;
  update public.stories set publish_at = now() + interval '1 day' where org_id = o1 and id = 'a1';
  raise notice '% an editor can schedule an approved story', case when (select publish_at from public.stories where org_id = o1 and id = 'a1') is not null then 'PASS' else 'FAIL' end;
  update public.stories set body = 'edited text', updated_ms = updated_ms + 1 where org_id = o1 and id = 'a1';
  raise notice '% editing a scheduled story keeps its schedule', case when (select publish_at from public.stories where org_id = o1 and id = 'a1') is not null then 'PASS' else 'FAIL' end;
  update public.stories set status = 'draft' where org_id = o1 and id = 'a1';
  raise notice '% sending it back to draft ends the schedule', case when (select publish_at from public.stories where org_id = o1 and id = 'a1') is null then 'PASS' else 'FAIL' end;
  update public.stories set status = 'approved' where org_id = o1 and id = 'a1';
  update public.stories set publish_at = now() + interval '1 day' where org_id = o1 and id = 'a1';
  update public.stories set publish_at = null where org_id = o1 and id = 'a1';
  raise notice '% an editor can unschedule', case when (select publish_at from public.stories where org_id = o1 and id = 'a1') is null and (select status from public.stories where org_id = o1 and id = 'a1') = 'approved' then 'PASS' else 'FAIL' end;
  update public.stories set publish_at = now() + interval '1 day' where org_id = o1 and id = 'a1';
  update public.stories set status = 'published' where org_id = o1 and id = 'a2';
  raise notice '% publishing by hand leaves no schedule behind', case when (select publish_at from public.stories where org_id = o1 and id = 'a2') is null then 'PASS' else 'FAIL' end;
  update public.stories set status = 'approved' where org_id = o1 and id = 'a2';

  -- B. before the time comes
  perform pg_temp.as_(ed);
  update public.stories set publish_at = now() + interval '2 days' where org_id = o2 and id = 'b1';
  n := public.publish_due_stories();
  raise notice '% nothing is published before its time', case when n = 0 and (select status from public.stories where org_id = o1 and id = 'a1') = 'approved' then 'PASS' else 'FAIL' end;

  -- C. time passes (the test moves the clock by editing the due time as the job would see it)
  perform set_config('mediary.flip', '1', true);
  update public.stories set publish_at = now() - interval '30 minutes' where (org_id = o1 and id in ('a1', 'n1')) or (org_id = o2 and id = 'b1');
  update public.stories set publish_at = now() - interval '5 minutes' where org_id = o1 and id = 'n1';
  perform set_config('mediary.flip', '', true);
  update public.organizations set status = 'suspended' where id = o2;
  perform pg_temp.as_(wr);   -- anyone can ask, even a plain member; here as a contributor
  n := public.publish_due_stories();
  raise notice '% two due stories were published (the suspended outlet was skipped)', case when n = 2 then 'PASS' else 'FAIL (' || n || ')' end;
  select * into s from public.stories where org_id = o1 and id = 'a1';
  raise notice '% the story is now Published with the scheduled date and no schedule', case when s.status = 'published' and s.publish_at is null and s.pub_date = ((now() - interval '30 minutes') at time zone 'Africa/Lagos')::date then 'PASS' else 'FAIL' end;
  raise notice '% published_ms is the scheduled moment, not "now"', case when s.published_ms < (extract(epoch from now()) * 1000)::bigint - 600000 then 'PASS' else 'FAIL' end;
  raise notice '% a slug exists so the public page works', case when s.slug is not null and (select slug from public.stories where org_id = o1 and id = 'n1') like 'needs-a-slug-%' then 'PASS' else 'FAIL' end;
  raise notice '% clients will notice the change (updated_ms moved forward)', case when s.updated_ms > ms then 'PASS' else 'FAIL' end;
  raise notice '% the history records the scheduler', case when (select history from public.story_private where org_id = o1 and story_id = 'a1')::text like '%Scheduler%' then 'PASS' else 'FAIL' end;
  raise notice '% the author is told', case when exists (select 1 from public.notifications where account_id = wr and kind = 'story_published') then 'PASS' else 'FAIL' end;
  raise notice '% a suspended outlet is not published', case when (select status from public.stories where org_id = o2 and id = 'b1') = 'approved' then 'PASS' else 'FAIL' end;
  raise notice '% an approved story with no schedule is left alone', case when (select status from public.stories where org_id = o1 and id = 'a2') = 'approved' then 'PASS' else 'FAIL' end;
  raise notice '% a second run publishes nothing more', case when public.publish_due_stories() = 0 then 'PASS' else 'FAIL' end;
  update public.organizations set status = 'active' where id = o2;
  n := public.publish_due_stories();
  raise notice '% when the outlet is active again its story goes out', case when n = 1 and (select status from public.stories where org_id = o2 and id = 'b1') = 'published' then 'PASS' else 'FAIL' end;
  raise notice '% visitors cannot read the schedule column', case when not has_column_privilege('anon', 'public.stories', 'publish_at', 'select') then 'PASS' else 'FAIL' end;
  raise notice 'Self-test finished. Rolling back.';
end $t$;
rollback;
