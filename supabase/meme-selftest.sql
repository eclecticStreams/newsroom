-- Mediary 1.26.0 — meme library self-test. Run in the Supabase SQL Editor AFTER the 1.26.0 migration.
-- Makes throw-away users, runs the rules, and ROLLS EVERYTHING BACK. Every NOTICE line starts with PASS or FAIL.
begin;
create or replace function pg_temp.as_(u uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u::text, true); perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
create temp table ids (k text primary key, v uuid);
grant select on ids to authenticated;
insert into ids select k, gen_random_uuid() from unnest(array['admin','owner','ed','con','out','org']) k;
insert into auth.users (id, email) select v, v::text || '@example.invalid' from ids where k <> 'org';
insert into public.profiles (id, email) select v, v::text || '@example.invalid' from ids where k <> 'org' on conflict (id) do nothing;
update public.profiles set is_platform_admin = true where id = (select v from ids where k = 'admin');
select set_config('mediary.bypass_rules', '1', true);
insert into public.organizations (id, name, slug, owner_id) select v, 'Self test', 'selftest-' || left(v::text, 8), (select v from ids where k = 'owner') from ids where k = 'org';
insert into public.subscriptions (account_id, plan_id, status, source) select v, 'starter', 'active', 'admin' from ids where k = 'owner' on conflict (account_id) do update set plan_id = 'starter', source = 'admin', status = 'active', current_period_end = null;
insert into public.memberships (org_id, user_id, role) select (select v from ids where k = 'org'), v, case k when 'owner' then 'owner' when 'con' then 'contributor' else 'editor' end from ids where k in ('owner','ed','con');
set local role authenticated;
do $t$
declare
  o uuid := (select v from ids where k = 'org'); ad uuid := (select v from ids where k = 'admin'); ed uuid := (select v from ids where k = 'ed');
  con uuid := (select v from ids where k = 'con'); ot uuid := (select v from ids where k = 'out'); a uuid; b uuid; r jsonb; ok boolean; cat text;
begin
  perform pg_temp.as_(ed);
  begin perform public.platform_library_save(null, 'x', 'sports', '{}', null, 'own'); ok := false; exception when others then ok := true; end;
  raise notice '% an outlet editor cannot add to the library', case when ok then 'PASS' else 'FAIL' end;
  begin perform count(*) from public.library_templates; ok := false; exception when insufficient_privilege then ok := true; end;
  raise notice '% the library table cannot be read directly', case when ok then 'PASS' else 'FAIL' end;

  perform pg_temp.as_(ad);
  begin perform public.platform_library_save(null, 'No source', 'sports', '{}', null, ' '); ok := false; exception when others then ok := true; end;
  raise notice '% a template without a licence or source is refused', case when ok then 'PASS' else 'FAIL' end;
  a := public.platform_library_save(null, 'Free one', 'sports', '{"w":1}', null, 'Own artwork');
  b := public.platform_library_save(null, 'Paid one', 'sports', '{"w":2}', null, 'Own artwork');

  perform pg_temp.as_(ed);
  r := public.meme_library(o);
  raise notice '% drafts are invisible to outlets', case when jsonb_array_length(r->'templates') = 0 and jsonb_array_length(r->'categories') = 12 then 'PASS' else 'FAIL' end;

  perform pg_temp.as_(ad);
  perform public.platform_library_set(a, 'published', true, '{}', 'Free one', 'sports');
  perform public.platform_library_set(b, 'published', false, '{pro}', 'Paid one', 'sports');

  perform pg_temp.as_(ed);
  r := public.meme_library(o);
  raise notice '% published templates show, the paid one locked on Starter', case when jsonb_array_length(r->'templates') = 2 and (r->'templates'->0->>'allowed')::boolean and not (r->'templates'->1->>'allowed')::boolean then 'PASS' else 'FAIL' end;
  r := public.meme_template_use(o, a);
  raise notice '% an editor opens an allowed template', case when r->'scene'->>'w' = '1' then 'PASS' else 'FAIL' end;
  begin perform public.meme_template_use(o, b); ok := false; exception when others then ok := sqlerrm like '%not included%'; end;
  raise notice '% the database refuses the paid template on Starter', case when ok then 'PASS' else 'FAIL' end;

  perform pg_temp.as_(con);
  begin perform public.meme_template_use(o, a); ok := false; exception when others then ok := true; end;
  raise notice '% a contributor cannot open library templates', case when ok then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(ot);
  begin perform public.meme_library(o); ok := false; exception when others then ok := true; end;
  raise notice '% someone outside the outlet sees nothing', case when ok then 'PASS' else 'FAIL' end;

  perform pg_temp.as_(ad);
  begin perform public.platform_library_delete(a); ok := false; exception when others then ok := true; end;
  raise notice '% a used template cannot be deleted', case when ok then 'PASS' else 'FAIL' end;
  perform public.platform_library_delete(b);
  perform public.platform_library_save(a, 'Free one', 'sports', '{"w":3}', null, 'Own artwork');
  r := public.platform_library();
  raise notice '% changing the design makes a new version, unused one deleted', case when jsonb_array_length(r->'templates') = 1 and r->'templates'->0->>'version' = '2' and r->'templates'->0->>'use_count' = '1' then 'PASS' else 'FAIL' end;
  perform public.platform_meme_category('sports', 'Football', 7, false);
  cat := public.platform_library()->'categories'->6->>'name';
  perform pg_temp.as_(ed);
  r := public.meme_library(o);
  raise notice '% a renamed, hidden category disappears with its templates', case when cat = 'Football' and jsonb_array_length(r->'templates') = 0 and jsonb_array_length(r->'categories') = 11 then 'PASS' else 'FAIL' end;
end $t$;
rollback;
