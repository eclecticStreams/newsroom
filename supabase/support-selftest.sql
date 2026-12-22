-- Mediary 1.21.0 — support messages and visit counts self-test. Run in the Supabase SQL Editor AFTER the 1.21.0 migration.
-- Makes throw-away users, sends messages, checks the rules, and ROLLS EVERYTHING BACK. Every NOTICE line starts with PASS or FAIL.
begin;
create or replace function pg_temp.as_(u uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true); perform set_config('request.jwt.claims', case when u is null then '{}' else json_build_object('sub', u, 'role', 'authenticated')::text end, true); end $$;
do $t$
declare
  adm uuid := gen_random_uuid(); ann uuid := gen_random_uuid(); bob uuid := gen_random_uuid(); org uuid := gen_random_uuid(); org2 uuid := gen_random_uuid();
  tid uuid; x jsonb; y jsonb; i int; n0 bigint; n1 bigint; ok boolean;
begin
  insert into auth.users (id, email) values (adm, 'sup-adm-' || adm || '@example.invalid'), (ann, 'sup-ann-' || ann || '@example.invalid'), (bob, 'sup-bob-' || bob || '@example.invalid');
  update public.profiles set is_platform_admin = true where id = adm;
  insert into public.organizations (id, name, slug, created_by, owner_id) values (org, 'Sup Outlet', 'sup-' || substr(md5(org::text), 1, 8), ann, ann), (org2, 'Other Outlet', 'sup-' || substr(md5(org2::text), 1, 8), bob, bob);
  insert into public.memberships (org_id, user_id, role) values (org, ann, 'owner'), (org2, bob, 'owner');

  -- A. sending
  perform pg_temp.as_(null);
  begin perform public.support_submit('payment', 'Hello there', 'This is long enough text', null); raise notice 'FAIL a signed-out visitor sent a message'; exception when others then raise notice 'PASS signed-out visitors cannot send a message'; end;
  perform pg_temp.as_(ann);
  begin perform public.support_submit('payment', 'x', 'This is long enough text', null); raise notice 'FAIL a 1-letter subject was accepted'; exception when others then raise notice 'PASS a too-short subject is refused'; end;
  begin perform public.support_submit('payment', 'Payment problem', 'short', null); raise notice 'FAIL a 5-letter message was accepted'; exception when others then raise notice 'PASS a too-short message is refused'; end;
  begin perform public.support_submit('payment', 'Payment problem', repeat('a', 4001), null); raise notice 'FAIL a 4001-character message was accepted'; exception when others then raise notice 'PASS an over-long message is refused'; end;
  tid := public.support_submit('weird-topic', '  My plan did not change  ', 'I paid yesterday but my plan is still Free.', org);
  select to_jsonb(t) into x from public.support_tickets t where t.id = tid;
  raise notice '% the message is saved: unknown topic becomes other, spaces trimmed, status open, outlet remembered', case when (x->>'topic') = 'other' and (x->>'subject') = 'My plan did not change' and (x->>'status') = 'open' and (x->>'org_name') = 'Sup Outlet' and (x->>'email') like 'sup-ann-%' then 'PASS' else 'FAIL' end;
  tid := public.support_submit('site', 'Another one', 'Trying to attach a stranger''s outlet here.', org2);
  raise notice '% an outlet the sender does not belong to is ignored', case when (select org_id is null and org_name is null from public.support_tickets where id = tid) then 'PASS' else 'FAIL' end;
  perform public.support_submit('other', 'Third message', 'Third message body is here.', null); perform public.support_submit('other', 'Fourth message', 'Fourth message body is here.', null); perform public.support_submit('other', 'Fifth message', 'Fifth message body is here.', null);
  begin perform public.support_submit('other', 'Sixth message', 'Sixth message body is here.', null); raise notice 'FAIL a sixth message in a day was accepted'; exception when others then raise notice 'PASS the sixth message in 24 hours is refused'; end;
  raise notice '% the owner is notified of each new message (and can be emailed by the usual pipeline)', case when (select count(*) from public.notifications where account_id = adm and kind = 'support_new') = 5 then 'PASS' else 'FAIL' end;

  -- B. privacy
  perform pg_temp.as_(bob);
  y := public.support_mine();
  raise notice '% another person sees none of Ann''s messages', case when jsonb_array_length(y) = 0 then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(ann); y := public.support_mine();
  raise notice '% Ann sees her own 5 messages', case when jsonb_array_length(y) = 5 then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(bob);
  begin perform public.platform_support_page('', '', 10, 0); raise notice 'FAIL a normal user read the inbox'; exception when others then raise notice 'PASS a normal user cannot read the inbox'; end;
  begin perform public.platform_support_reply(tid, 'hello', false); raise notice 'FAIL a normal user replied'; exception when others then raise notice 'PASS a normal user cannot reply'; end;
  begin perform public.platform_funnel(30); raise notice 'FAIL a normal user read the growth numbers'; exception when others then raise notice 'PASS a normal user cannot read the growth numbers'; end;
  begin perform public.platform_support_config_save('a@b.co', '', ''); raise notice 'FAIL a normal user changed the support contact'; exception when others then raise notice 'PASS a normal user cannot change the support contact'; end;
  set local role authenticated;
  begin perform 1 from public.support_tickets limit 1; raise notice 'FAIL a signed-in user can read the tickets table directly'; exception when insufficient_privilege then raise notice 'PASS the tickets table cannot be read directly'; end;
  reset role;

  -- C. owner inbox
  perform pg_temp.as_(adm);
  x := public.platform_support_page('', '', 3, 0);
  raise notice '% inbox: total 5, a page of 3, 5 open', case when (x->>'total')::int = 5 and jsonb_array_length(x->'rows') = 3 and (x->>'open_n')::int = 5 then 'PASS' else 'FAIL' end;
  x := public.platform_support_page('open', 'plan did not change', 10, 0);
  raise notice '% inbox search finds the message by its subject', case when (x->>'total')::int = 1 then 'PASS' else 'FAIL' end;
  tid := (x->'rows'->0->>'id')::uuid;
  begin perform public.platform_support_reply(tid, ' ', false); raise notice 'FAIL an empty reply was accepted'; exception when others then raise notice 'PASS an empty reply is refused'; end;
  perform public.platform_support_reply(tid, 'Thanks Ann, we have checked and your plan is now active.', false);
  raise notice '% a reply marks it answered and keeps the text', case when (select status = 'answered' and reply like 'Thanks Ann%' and replied_at is not null from public.support_tickets where id = tid) then 'PASS' else 'FAIL' end;
  raise notice '% the sender is notified of the reply', case when (select count(*) from public.notifications where account_id = ann and kind = 'support_reply') = 1 then 'PASS' else 'FAIL' end;
  perform public.platform_support_reply(tid, 'One more thing: please hard-refresh.', true);
  raise notice '% a second reply (and close) works and notifies again', case when (select status = 'closed' from public.support_tickets where id = tid) and (select count(*) from public.notifications where account_id = ann and kind = 'support_reply') = 2 then 'PASS' else 'FAIL' end;
  perform public.platform_support_status(tid, 'open');
  raise notice '% a closed message can be reopened', case when (select status from public.support_tickets where id = tid) = 'open' then 'PASS' else 'FAIL' end;
  begin perform public.platform_support_status(tid, 'banana'); raise notice 'FAIL an unknown status was accepted'; exception when others then raise notice 'PASS an unknown status is refused'; end;
  begin perform public.platform_support_reply(gen_random_uuid(), 'hello there', false); raise notice 'FAIL replied to a message that does not exist'; exception when others then raise notice 'PASS a missing message gives a clear error'; end;
  raise notice '% replies are written to the activity log', case when (select count(*) from public.platform_audit where action = 'support.reply' and actor = adm) = 2 then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(ann); y := public.support_mine();
  raise notice '% Ann sees the reply on her message', case when exists (select 1 from jsonb_array_elements(y) e where e->>'reply' like 'One more thing%') then 'PASS' else 'FAIL' end;

  -- D. support contact
  perform pg_temp.as_(adm);
  begin perform public.platform_support_config_save('not-an-email', '', ''); raise notice 'FAIL a bad email was accepted'; exception when others then raise notice 'PASS a bad email is refused'; end;
  begin perform public.platform_support_config_save('help@mediary.test', '12', ''); raise notice 'FAIL a 2-digit WhatsApp number was accepted'; exception when others then raise notice 'PASS a bad WhatsApp number is refused'; end;
  x := public.platform_support_config_save(' Help@Mediary.Test ', '+234 801 234 5678', 'Mon-Fri, 9am-5pm');
  raise notice '% contact saved and tidied (lower-case email, digits only)', case when x->>'email' = 'help@mediary.test' and x->>'whatsapp' = '2348012345678' and x->>'hours' = 'Mon-Fri, 9am-5pm' then 'PASS' else 'FAIL' end;
  set local role anon;
  x := public.support_public();
  raise notice '% anyone can read the public contact details', case when x->>'email' = 'help@mediary.test' then 'PASS' else 'FAIL' end;
  reset role;

  -- E. visit counts
  select coalesce(sum(n), 0) into n0 from public.site_stats where key = 'landing';
  set local role anon;
  perform public.track('landing'); perform public.track('landing'); perform public.track('pricing'); perform public.track('not-a-page'); perform public.track(null); perform public.track('signup_start; drop table x');
  begin perform 1 from public.site_stats limit 1; raise notice 'FAIL anonymous visitors can read the counts directly'; exception when insufficient_privilege then raise notice 'PASS visitors cannot read the counts directly'; end;
  reset role;
  select coalesce(sum(n), 0) into n1 from public.site_stats where key = 'landing';
  raise notice '% anonymous visitors can add to a known counter', case when n1 - n0 = 2 then 'PASS' else 'FAIL' end;
  raise notice '% unknown names are ignored (nothing stored under them)', case when (select count(*) from public.site_stats where key not in ('landing','pricing','partners','signup_start')) = 0 and (select count(*) from public.site_stats) <= 2 + (select count(*) from public.site_stats where key not in ('landing','pricing')) then 'PASS' else 'FAIL' end;
  perform pg_temp.as_(adm); x := public.platform_funnel(30);
  raise notice '% growth numbers: views, sign-ups and outlets are counted', case when (x->'views'->>'landing')::int >= 2 and (x->>'signups')::int >= 3 and (x->>'outlets')::int >= 2 and jsonb_array_length(x->'daily') = 30 then 'PASS' else 'FAIL ' || x::text end;
  raise notice '% growth: outlets without a story are not counted as having one', case when (x->>'with_story')::int = (select count(*) from public.organizations o where o.created_at >= now() - interval '30 days' and exists (select 1 from public.stories s where s.org_id = o.id)) then 'PASS' else 'FAIL' end;
  x := public.platform_funnel(100000);
  raise notice '% a silly number of days is limited to 365', case when (x->>'days')::int = 365 and jsonb_array_length(x->'daily') = 365 then 'PASS' else 'FAIL' end;
end $t$;
rollback;
