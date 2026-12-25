-- Self-test for 1.37.0 (run in the SQL editor; it rolls itself back and leaves nothing behind)
begin;
do $$
declare uid uuid := gen_random_uuid(); oid uuid; n int; r text; rid uuid;
begin
  insert into auth.users (id, email) values (uid, 'reports-selftest@example.test');
  insert into public.organizations (name, slug, created_by, owner_id) values ('Report Test', 'report-selftest', uid, uid) returning id into oid;
  insert into public.memberships (org_id, user_id, role) values (oid, uid, 'owner') on conflict do nothing;
  insert into public.stories (org_id, id, headline, category, status, slug, created_ms, updated_ms, author_id, body, published_ms) values (oid, 'rs1', 'A story', 'Politics', 'published', 'a-story', 1, 1, uid, 'x', 1), (oid, 'rs2', 'A draft', 'Politics', 'draft', 'a-draft', 1, 1, uid, 'x', null);
  r := public.report_story('report-selftest', 'a-story', 'privacy', 'names me', 'me@example.test'); assert r = 'ok', 'a published story can be reported';
  assert public.report_story('report-selftest', 'a-draft', 'other') = 'gone', 'a draft cannot be reported';
  assert public.report_story('report-selftest', 'a-story', 'nonsense') = 'ok', 'an unknown reason becomes other';
  select count(*) into n from public.notifications where account_id = uid and kind = 'story_report'; assert n = 1, 'one notification per story per day';
  for i in 1..25 loop r := public.report_story('report-selftest', 'a-story', 'other'); end loop; assert r = 'busy', 'a flood is stopped';
  perform set_config('request.jwt.claim.sub', uid::text, true);
  assert jsonb_array_length(public.story_reports_list(oid)) = 20, 'the editor sees them';
  select id into rid from public.story_reports where org_id = oid limit 1;
  perform public.story_report_set(rid, 'resolved', 'fixed'); assert (select status from public.story_reports where id = rid) = 'resolved', 'resolve';
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  begin perform public.story_reports_list(oid); raise exception 'leak'; exception when others then assert sqlerrm = 'Not allowed', 'a stranger cannot read reports: ' || sqlerrm; end;
  raise notice 'PASS report a published story only; flood limits; editors only';
end $$;
rollback;
