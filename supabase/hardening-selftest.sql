-- Mediary 1.22.0 — request limits, outlet export and health summary self-test. Run in the Supabase SQL Editor AFTER the 1.22.0 migration.
-- Makes throw-away users, checks the rules, and ROLLS EVERYTHING BACK. Every NOTICE line starts with PASS or FAIL.
begin;
create or replace function pg_temp.as_(u uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true); perform set_config('request.jwt.claims', case when u is null then '{}' else json_build_object('sub', u, 'role', 'authenticated')::text end, true); end $$;
do $t$
declare
  own uuid := gen_random_uuid(); ed uuid := gen_random_uuid(); out uuid := gen_random_uuid(); org uuid := gen_random_uuid(); org2 uuid := gen_random_uuid();
  x jsonb; i int; ok boolean; sec text := 'selftest-secret-' || md5(random()::text);
begin
  insert into auth.users (id, email) values (own, 'hd-own-' || own || '@example.invalid'), (ed, 'hd-ed-' || ed || '@example.invalid'), (out, 'hd-out-' || out || '@example.invalid');
  insert into public.organizations (id, name, slug, created_by, owner_id) values (org, 'Export Test', 'hd-' || substr(md5(org::text), 1, 8), own, own), (org2, 'Other Outlet', 'hd2-' || substr(md5(org2::text), 1, 8), out, out);
  set local session_replication_role = replica;   -- plan limits (editor role, monthly stories) are not what this test is about
  insert into public.memberships (org_id, user_id, role) values (org, own, 'owner'), (org, ed, 'editor'), (org2, out, 'owner');
  insert into public.stories (org_id, id, headline, status, created_ms, updated_ms) values (org, 's1', 'Mine one', 'draft', 1, 1), (org, 's2', 'Mine two', 'published', 2, 2), (org2, 's9', 'Theirs only', 'draft', 3, 3);
  set local session_replication_role = origin;
  insert into public.story_private (org_id, story_id, verification_notes, updated_ms) values (org, 's1', 'checked with clerk', 1);
  insert into public.graphics (org_id, id, kind, title, created_ms, thumb, record) values (org, 'g1', 'individual', 'G one', 1, 'data:image/png;base64,AAAA', '{"x":1}');
  insert into public.settings (org_id, key, value, updated_ms) values (org, 'brand', '{"outletName":"Export Test"}', 1);

  -- A. request limits
  perform pg_temp.as_(own);
  ok := public.rate_limit_me('probe', 3, 60) and public.rate_limit_me('probe', 3, 60) and public.rate_limit_me('probe', 3, 60);
  raise notice '% the first three calls in the window are allowed', case when ok then 'PASS' else 'FAIL' end;
  raise notice '% the fourth call in the window is refused', case when public.rate_limit_me('probe', 3, 60) = false then 'PASS' else 'FAIL' end;
  raise notice '% a different key is counted separately', case when public.rate_limit_me('other', 3, 60) then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(ed);
  raise notice '% another person is counted separately', case when public.rate_limit_me('probe', 3, 60) then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(own);
  update public.rate_hits set at = now() - interval '2 minutes' where uid = own and k = 'probe';
  raise notice '% calls older than the window stop counting', case when public.rate_limit_me('probe', 3, 60) then 'PASS' else 'FAIL' end;
  begin perform public.rate_limit_me('', 3, 60); raise notice 'FAIL an empty key was accepted'; exception when others then raise notice 'PASS an empty key is refused'; end;
  begin perform public.rate_limit_me('x', 0, 60); raise notice 'FAIL a zero maximum was accepted'; exception when others then raise notice 'PASS a zero maximum is refused'; end;
  begin perform public.rate_limit_me('x', 3, 999999); raise notice 'FAIL a silly window was accepted'; exception when others then raise notice 'PASS a silly window is refused'; end;
  perform pg_temp.as_(null);
  begin perform public.rate_limit_me('x', 3, 60); raise notice 'FAIL a signed-out visitor used the limiter'; exception when others then raise notice 'PASS a signed-out visitor cannot use the limiter'; end;

  -- B. export
  perform pg_temp.as_(own);
  x := public.outlet_export(org);
  raise notice '% the owner export holds both stories of the outlet', case when jsonb_array_length(x->'stories') = 2 then 'PASS' else 'FAIL' end;
  raise notice '% the export holds nothing of another outlet', case when position('Theirs only' in x::text) = 0 then 'PASS' else 'FAIL' end;
  raise notice '% the private story note is included', case when x->'story_notes'->0->>'verification_notes' = 'checked with clerk' then 'PASS' else 'FAIL' end;
  raise notice '% graphics come with their data but without the preview picture', case when jsonb_array_length(x->'graphics') = 1 and not (x->'graphics'->0 ? 'thumb') and x->'graphics'->0->'record'->>'x' = '1' then 'PASS' else 'FAIL' end;
  raise notice '% the team and the settings are included', case when jsonb_array_length(x->'team') = 2 and x->'settings'->'brand'->>'outletName' = 'Export Test' then 'PASS' else 'FAIL' end;
  raise notice '% the export says what it is', case when x->>'app' = 'mediary-outlet-export' and x->'outlet'->>'name' = 'Export Test' then 'PASS' else 'FAIL' end;
  for i in 1..4 loop perform public.outlet_export(org); end loop;
  begin perform public.outlet_export(org); raise notice 'FAIL a sixth export within the hour went through'; exception when others then raise notice '% a sixth export within the hour is refused', case when sqlerrm like '%several times%' then 'PASS' else 'FAIL' end; end;
  perform pg_temp.as_(ed);
  begin perform public.outlet_export(org); raise notice 'FAIL an editor exported everything'; exception when others then raise notice '% an editor cannot export everything', case when sqlerrm like '%owner%' then 'PASS' else 'FAIL' end; end;
  perform pg_temp.as_(out);
  begin perform public.outlet_export(org); raise notice 'FAIL a person from another outlet exported'; exception when others then raise notice '% a person from another outlet cannot export', case when sqlerrm like '%owner%' then 'PASS' else 'FAIL' end; end;
  perform pg_temp.as_(null);
  begin perform public.outlet_export(org); raise notice 'FAIL a signed-out visitor exported'; exception when others then raise notice 'PASS a signed-out visitor cannot export'; end;

  -- C. health summary
  delete from public.billing_secrets where key = 'webhook'; insert into public.billing_secrets (key, value) values ('webhook', sec);
  begin perform public.ops_digest('wrong'); raise notice 'FAIL the health summary accepted a wrong secret'; exception when others then raise notice 'PASS the health summary refuses a wrong secret'; end;
  x := public.ops_digest(sec);
  raise notice '% the health summary has every number', case when x ?& array['open_tickets','oldest_open_hours','failed_payments_24h','stuck_payments','payments_for_review','emails_failed_24h','upload_errors_24h','new_signups_24h'] then 'PASS' else 'FAIL' end;
  raise notice '% the health summary counts the new sign-ups', case when (x->>'new_signups_24h')::int >= 3 then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(ed); perform public.support_submit('other', 'Needs a look', 'Something is odd here today', org);
  x := public.ops_digest(sec);
  raise notice '% an open support message shows in the summary', case when (x->>'open_tickets')::int >= 1 then 'PASS' else 'FAIL' end;
end $t$;
rollback;
