-- Mediary 1.28.0 — feature switches and video length self-test. Run AFTER the 1.28.0 migration. Rolls everything back.
begin;
create or replace function pg_temp.as_(u uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u::text, true); perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
create temp table ids (k text primary key, v uuid);
grant select on ids to authenticated;
insert into ids select k, gen_random_uuid() from unnest(array['admin','owner','org']) k;
insert into auth.users (id, email) select v, v::text || '@example.invalid' from ids where k <> 'org';
insert into public.profiles (id, email) select v, v::text || '@example.invalid' from ids where k <> 'org' on conflict (id) do nothing;
update public.profiles set is_platform_admin = true where id = (select v from ids where k = 'admin');
select set_config('mediary.bypass_rules', '1', true);
insert into public.organizations (id, name, slug, owner_id) select v, 'Self test', 'selftest-' || left(v::text, 8), (select v from ids where k = 'owner') from ids where k = 'org';
insert into public.subscriptions (account_id, plan_id, status, source) select v, 'starter', 'active', 'admin' from ids where k = 'owner' on conflict (account_id) do update set plan_id = 'starter', source = 'admin', status = 'active', current_period_end = null;
insert into public.memberships (org_id, user_id, role) select (select v from ids where k = 'org'), v, 'owner' from ids where k = 'owner';
set local role authenticated;
do $t$
declare o uuid := (select v from ids where k = 'org'); ad uuid := (select v from ids where k = 'admin'); ow uuid := (select v from ids where k = 'owner'); ok boolean; r jsonb;
begin
  perform pg_temp.as_(ow);
  begin perform public.platform_set_feature('meme', false); ok := false; exception when others then ok := true; end;
  raise notice '% an outlet owner cannot switch features', case when ok then 'PASS' else 'FAIL' end;
  begin perform public.platform_set_video_limit('starter', 3600); ok := false; exception when others then ok := true; end;
  raise notice '% an outlet owner cannot change video length', case when ok then 'PASS' else 'FAIL' end;
  perform public.record_export(o, 'meme');
  perform pg_temp.as_(ad);
  perform public.platform_set_feature('meme', false);
  perform public.platform_set_feature('studio', false);
  perform pg_temp.as_(ow);
  r := public.org_entitlements(o);
  raise notice '% the outlet is told what is off', case when r->'switched_off' ? 'meme' and r->'features'->>'studio' = 'false' then 'PASS' else 'FAIL' end;
  begin perform public.record_export(o, 'meme'); ok := false; exception when others then ok := sqlerrm like '%switched off%'; end;
  raise notice '% the database refuses a switched-off export', case when ok then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(ad);
  perform public.platform_set_feature('meme', true);
  perform public.platform_set_feature('studio', true);
  perform public.platform_set_video_limit('starter', 90);
  perform pg_temp.as_(ow);
  perform public.record_export(o, 'meme');
  r := public.org_entitlements(o);
  raise notice '% switching back on restores it', case when jsonb_array_length(r->'switched_off') = 0 then 'PASS' else 'FAIL' end;
  raise notice '% the outlet gets its plan''s video length', case when r->'limits'->>'max_video_seconds' = '90' then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(ad);
  perform public.platform_set_video_limit('starter', null);
  raise notice '% an empty box means no limit', case when (select x->'max_video_seconds' from jsonb_array_elements(public.platform_features()->'plans') x where x->>'id' = 'starter') = 'null'::jsonb then 'PASS' else 'FAIL' end;
end $t$;
rollback;
