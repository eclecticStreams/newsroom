-- Mediary 1.30.0 — private video and render queue self-test. Run AFTER the 1.30.0 migration. Rolls everything back.
begin;
create or replace function pg_temp.as_(u uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u::text, true); perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
create temp table ids (k text primary key, v uuid);
grant select on ids to authenticated, anon;
insert into ids select k, gen_random_uuid() from unnest(array['owner','stranger','org']) k;
insert into auth.users (id, email) select v, v::text || '@example.invalid' from ids where k <> 'org';
insert into public.profiles (id, email) select v, v::text || '@example.invalid' from ids where k <> 'org' on conflict (id) do nothing;
select set_config('mediary.bypass_rules', '1', true);
insert into public.organizations (id, name, slug, owner_id) select v, 'Self test', 'selftest-' || left(v::text, 8), (select v from ids where k = 'owner') from ids where k = 'org';
insert into public.subscriptions (account_id, plan_id, status, source) select v, 'starter', 'active', 'admin' from ids where k = 'owner' on conflict (account_id) do update set plan_id = 'starter', source = 'admin', status = 'active', current_period_end = null;
insert into public.memberships (org_id, user_id, role) select (select v from ids where k = 'org'), v, 'owner' from ids where k = 'owner';
update public.plans set limits = limits || '{"max_video_seconds":60}'::jsonb where id = 'starter';
select public.set_render_secret('selftest-secret-selftest-secret-0000');
set local role authenticated;
do $t$
declare o uuid := (select v from ids where k = 'org'); ow uuid := (select v from ids where k = 'owner'); st uuid := (select v from ids where k = 'stranger');
  s text := 'selftest-secret-selftest-secret-0000'; ok boolean; r jsonb; f uuid; j uuid; j2 uuid; spec jsonb := '{"ratio":"9:16","res":"1080","fit":"cover"}';
begin
  perform pg_temp.as_(ow);
  begin perform 1 from public.video_files; ok := false; exception when insufficient_privilege then ok := true; end;
  raise notice '% video tables cannot be read directly', case when ok then 'PASS' else 'FAIL' end;
  begin perform public.set_render_secret('another-secret-another-secret-00000'); ok := false; exception when insufficient_privilege then ok := true; end;
  raise notice '% a signed-in person cannot set the render secret', case when ok then 'PASS' else 'FAIL' end;
  begin perform public.video_upload_request(o, 'a.exe', 'application/x-msdownload', 10); ok := false; exception when others then ok := true; end;
  raise notice '% only video, overlay and audio types are accepted', case when ok then 'PASS' else 'FAIL' end;
  f := (public.video_upload_request(o, 'clip.mp4', 'video/mp4', 5000)->>'id')::uuid;
  begin perform public.render_create(o, f, spec); ok := false; exception when others then ok := true; end;
  raise notice '% an unfinished upload cannot be rendered', case when ok then 'PASS' else 'FAIL' end;
  perform public.video_confirm(f, 4000);
  perform pg_temp.as_(st);
  begin perform public.render_create(o, f, spec); ok := false; exception when others then ok := true; end;
  raise notice '% a stranger cannot render, list or fetch', case when ok and public.video_for_signing(f) is null then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(ow);
  j := public.render_create(o, f, spec);
  begin perform public.video_delete(f); ok := false; exception when others then ok := true; end;
  raise notice '% a file in use cannot be deleted', case when ok then 'PASS' else 'FAIL' end;
  set local role anon;
  begin perform public.render_claim('wrong'); ok := false; exception when others then ok := true; end;
  raise notice '% a wrong secret gets nothing', case when ok then 'PASS' else 'FAIL' end;
  r := public.render_claim(s);
  raise notice '% the worker gets the job with the plan limit', case when r->>'job' = j::text and r->>'max_seconds' = '60' then 'PASS' else 'FAIL' end;
  raise notice '% a job is handed out once', case when public.render_claim(s) is null then 'PASS' else 'FAIL' end;
  raise notice '% a wrong ticket cannot finish it', case when not public.render_finish(s, j, gen_random_uuid(), 100) then 'PASS' else 'FAIL' end;
  raise notice '% the right ticket finishes it', case when public.render_finish(s, j, (r->>'lease')::uuid, 2000) then 'PASS' else 'FAIL' end;
  set local role authenticated;
  r := public.render_list(o)->0;
  raise notice '% the outlet sees a finished video that expires', case when r->>'status' = 'done' and r->>'output_id' is not null and (r->>'expires_at')::timestamptz > now() + interval '29 days' then 'PASS' else 'FAIL' end;
  j2 := public.render_create(o, f, spec);
  set local role anon;
  r := public.render_claim(s);
  perform public.render_fail(s, j2, (r->>'lease')::uuid, 'Too long');
  set local role authenticated;
  raise notice '% a failed video says why', case when exists (select 1 from jsonb_array_elements(public.render_list(o)) x where x->>'id' = j2::text and x->>'error' = 'Too long') then 'PASS' else 'FAIL' end;
  perform public.video_delete(f);
  set local role anon;
  raise notice '% deleted files are queued for removal', case when public.video_purge_list(s) @> jsonb_build_array(jsonb_build_object('id', f)) then 'PASS' else 'FAIL' end;
  set local role authenticated;
end $t$;
reset role;
-- 1.31.0
do $t$
declare o uuid := (select v from ids where k = 'org'); ow uuid := (select v from ids where k = 'owner'); s text := 'selftest-secret-selftest-secret-0000';
  f uuid; ov uuid; j uuid; r jsonb; ok boolean;
begin
  perform pg_temp.as_(ow);
  f := (public.video_upload_request(o, 'b.mp4', 'video/mp4', 500)->>'id')::uuid; perform public.video_confirm(f, 500);
  ov := (public.video_upload_request(o, 'o.png', 'image/png', 50)->>'id')::uuid; perform public.video_confirm(ov, 50);
  j := public.render_create(o, f, jsonb_build_object('name', 'Match day', 'ratio', '1:1', 'res', '720', 'overlays', jsonb_build_array(jsonb_build_object('id', ov))));
  raise notice '% the list shows the name', case when exists (select 1 from jsonb_array_elements(public.render_list(o)) x where x->>'id' = j::text and x->>'name' = 'Match day') then 'PASS' else 'FAIL' end;
  begin perform public.render_remove(j); ok := false; exception when others then ok := true; end;
  raise notice '% a video being made cannot be removed', case when ok then 'PASS' else 'FAIL' end;
  r := public.render_claim(s); perform public.render_finish(s, j, (r->>'lease')::uuid, 900);
  raise notice '% graphics are tidied up after the video is made', case when public.video_for_signing(ov) is null and public.video_for_signing(f) is not null then 'PASS' else 'FAIL' end;
  perform public.render_remove(j);
  raise notice '% removing frees the original and the finished copy', case when public.video_for_signing(f) is null and not public.render_list(o) @> jsonb_build_array(jsonb_build_object('id', j)) then 'PASS' else 'FAIL' end;
  perform set_config('mediary.bypass_rules', '1', true);
end $t$;
reset role;
insert into public.platform_config (key, value) values ('features_off', '["video"]') on conflict (key) do update set value = excluded.value;
do $t$
declare o uuid := (select v from ids where k = 'org'); ok boolean;
begin
  perform pg_temp.as_((select v from ids where k = 'owner'));
  begin perform public.video_upload_request(o, 'c.mp4', 'video/mp4', 10); ok := false; exception when others then ok := sqlerrm like '%switched off%'; end;
  raise notice '% switching Video Studio off stops uploads', case when ok then 'PASS' else 'FAIL' end;
end $t$;
-- 1.32.0
reset role;
update public.platform_config set value = '["meme"]' where key = 'features_off';
do $t$
declare o uuid := (select v from ids where k = 'org'); f uuid; ok boolean;
begin
  perform pg_temp.as_((select v from ids where k = 'owner'));
  f := (public.video_upload_request(o, 'm.mp4', 'video/mp4', 10)->>'id')::uuid; perform public.video_confirm(f, 10);
  begin perform public.render_create(o, f, '{"ratio":"1:1","res":"720","meme":true}'); ok := false; exception when others then ok := sqlerrm like '%Meme Studio is switched off%'; end;
  raise notice '% switching Meme Studio off stops video memes', case when ok then 'PASS' else 'FAIL' end;
end $t$;
select case when (select count(*) from public.export_log where org_id = (select v from ids where k = 'org') and kind = 'video') = 2
  then 'PASS' else 'FAIL' end || ' only finished videos count towards the month' as result;
rollback;
