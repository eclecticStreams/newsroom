-- Mediary 1.25.0 — Studio drafts and outlet templates self-test. Run in the Supabase SQL Editor AFTER the 1.25.0 migration.
-- Makes throw-away users, runs the rules, and ROLLS EVERYTHING BACK. Every NOTICE line starts with PASS or FAIL.
begin;
create or replace function pg_temp.as_(u uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u::text, true); perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
create temp table ids (k text primary key, v uuid);
grant select on ids to authenticated;
insert into ids select k, gen_random_uuid() from unnest(array['owner','ed','ed2','con','out','org']) k;
insert into auth.users (id, email) select v, v::text || '@example.invalid' from ids where k <> 'org';
insert into public.profiles (id, email) select v, v::text || '@example.invalid' from ids where k <> 'org' on conflict (id) do nothing;
select set_config('mediary.bypass_rules', '1', true);
insert into public.organizations (id, name, slug, owner_id) select v, 'Self test', 'selftest-' || left(v::text, 8), (select v from ids where k = 'owner') from ids where k = 'org';
insert into public.subscriptions (account_id, plan_id, status, source) select v, 'pro', 'active', 'admin' from ids where k = 'owner' on conflict (account_id) do update set plan_id = 'pro', source = 'admin', status = 'active', current_period_end = null;
insert into public.memberships (org_id, user_id, role) select (select v from ids where k = 'org'), v, case k when 'owner' then 'owner' when 'con' then 'contributor' else 'editor' end from ids where k in ('owner','ed','ed2','con');
set local role authenticated;
do $t$
declare
  o uuid := (select v from ids where k = 'org'); ow uuid := (select v from ids where k = 'owner'); ed uuid := (select v from ids where k = 'ed');
  ed2 uuid := (select v from ids where k = 'ed2'); con uuid := (select v from ids where k = 'con'); ot uuid := (select v from ids where k = 'out'); n int;
  ins text := 'insert into public.creative_items (org_id, id, type, name, shared, record, created_ms, updated_ms) values ($1, $2, $3, $4, $5, ''{}'', 1, 1) on conflict (org_id, id) do update set name = excluded.name, shared = excluded.shared, updated_ms = excluded.updated_ms + 1';
begin
  perform pg_temp.as_(ed);
  execute ins using o, 'priv', 'project', 'Private draft', false;
  execute ins using o, 'team', 'template', 'Team template', true;
  select count(*) into n from public.creative_items where org_id = o;
  raise notice '% an editor saves a draft and a template', case when n = 2 then 'PASS' else 'FAIL' end;

  perform pg_temp.as_(ed2);
  select count(*) into n from public.creative_items where org_id = o;
  raise notice '% another editor sees the team template, not the private draft', case when n = 1 then 'PASS' else 'FAIL' end;
  execute ins using o, 'team', 'template', 'Renamed by colleague', true;
  raise notice '% a colleague can update a team template and the creator stays', case when (select name = 'Renamed by colleague' and created_by = ed from public.creative_items where org_id = o and id = 'team') then 'PASS' else 'FAIL' end;
  delete from public.creative_items where org_id = o and id = 'team'; get diagnostics n = row_count;
  raise notice '% a colleague cannot delete it', case when n = 0 then 'PASS' else 'FAIL' end;
  begin execute ins using o, 'priv', 'project', 'Taken over', false; raise notice 'FAIL a colleague overwrote a private draft'; exception when others then raise notice 'PASS a colleague cannot overwrite a private draft'; end;
  insert into public.creative_items (org_id, id, type, name, shared, record, created_by, created_ms, updated_ms) values (o, 'claim', 'template', 'x', true, '{}', ow, 1, 1);
  raise notice '% nobody can save an item in someone else''s name', case when (select created_by = ed2 from public.creative_items where org_id = o and id = 'claim') then 'PASS' else 'FAIL' end;

  perform pg_temp.as_(con);
  select count(*) into n from public.creative_items where org_id = o;
  raise notice '% a contributor sees none', case when n = 0 then 'PASS' else 'FAIL' end;
  begin execute ins using o, 'c1', 'project', 'x', false; raise notice 'FAIL a contributor saved a draft'; exception when others then raise notice 'PASS a contributor cannot save one'; end;

  perform pg_temp.as_(ot);
  select count(*) into n from public.creative_items where org_id = o;
  raise notice '% someone outside the outlet sees none', case when n = 0 then 'PASS' else 'FAIL' end;
  begin execute ins using o, 'x1', 'template', 'x', true; raise notice 'FAIL an outsider saved into the outlet'; exception when others then raise notice 'PASS an outsider cannot save into it'; end;

  perform pg_temp.as_(ow);
  select count(*) into n from public.creative_items where org_id = o;
  raise notice '% the owner sees everything in the outlet', case when n = 3 then 'PASS' else 'FAIL' end;
  delete from public.creative_items where org_id = o and id = 'priv'; get diagnostics n = row_count;
  raise notice '% the owner can delete anyone''s item', case when n = 1 then 'PASS' else 'FAIL' end;
  raise notice '% the owner''s export includes drafts and templates', case when jsonb_array_length(public.outlet_export(o)->'drafts_and_templates') = 2 then 'PASS' else 'FAIL' end;
end $t$;
rollback;
