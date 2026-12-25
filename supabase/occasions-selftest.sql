-- Self-test for 1.38.0 (run in the SQL editor; it rolls itself back and leaves nothing behind)
begin;
do $$
declare adm uuid := gen_random_uuid(); u uuid := gen_random_uuid(); oid uuid; j jsonb; n int; today date := (now() at time zone 'Africa/Lagos')::date;
begin
  insert into auth.users (id, email) values (adm, 'occ-admin@example.test'), (u, 'occ-user@example.test');
  insert into public.profiles (id, email, display_name) values (adm, 'occ-admin@example.test', 'Boss') on conflict (id) do nothing;
  insert into public.profiles (id, email, display_name) values (u, 'occ-user@example.test', 'Ada Obi') on conflict (id) do update set display_name = 'Ada Obi';
  update public.profiles set is_platform_admin = true where id = adm;
  perform set_config('request.jwt.claim.sub', u::text, true);
  begin perform public.platform_occasion_save('{}'::jsonb); raise exception 'leak'; exception when others then assert sqlerrm <> 'leak', 'only the owner'; end;
  begin perform public.set_my_birthday(31, 2); raise exception 'leak'; exception when others then assert sqlerrm = 'That is not a real date', 'bad date: ' || sqlerrm; end;
  perform public.set_my_birthday(extract(day from today)::int, extract(month from today)::int);
  j := public.current_occasion(); assert j->'birthday'->>'title' = 'Happy birthday, Ada!', 'automatic wishes on the day: ' || j::text;
  perform public.current_occasion();
  select count(*) into n from public.notifications where account_id = u and kind = 'birthday'; assert n = 1, 'wished once';
  assert (select email_status from public.notifications where account_id = u and kind = 'birthday') = 'pending', 'and queued for email';
  perform public.set_announcement_email(false);
  perform set_config('request.jwt.claim.sub', adm::text, true);
  oid := public.platform_occasion_save(jsonb_build_object('name', 'Xmas', 'starts_at', now() - interval '1 minute', 'ends_at', now() + interval '1 day', 'logo', 'data:image/png;base64,AAAA', 'theme', 'christmas', 'title', 'Merry Christmas', 'body', 'Hello', 'notify', true, 'email', true));
  assert (select email_status from public.notifications where account_id = u and dedupe_key = 'occ:' || oid) = 'none', 'no email once switched off';
  assert (select email_status from public.notifications where account_id = adm and dedupe_key = 'occ:' || oid) = 'pending', 'email to others';
  perform set_config('request.jwt.claim.sub', '', true);
  j := public.current_occasion(); assert j->>'logo' = 'data:image/png;base64,AAAA' and jsonb_array_length(j->'banners') = 0, 'visitors get the logo only';
  perform set_config('request.jwt.claim.sub', adm::text, true);
  assert jsonb_array_length(public.platform_birthdays()->'people') >= 1, 'owner sees birthdays';
  begin perform public.platform_birthday_send(u, 'Again', '', true); raise exception 'leak'; exception when others then assert sqlerrm like '%already had%', sqlerrm; end;
  update public.platform_occasions set starts_at = now() - interval '2 days', ends_at = now() - interval '1 day' where id = oid;
  assert (public.current_occasion()->>'logo') is distinct from 'data:image/png;base64,AAAA', 'the logo goes back by itself';
  perform public.platform_occasion_delete(oid);
  raise notice 'PASS birthdays once a year, occasions on schedule, email choice respected, logo reverts';
end $$;
rollback;
