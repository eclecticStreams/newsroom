-- Mediary 1.11.0 — storage self-test. Run in the Supabase SQL Editor AFTER migrate-1.10-to-1.11.sql. It rolls itself back and keeps nothing.
-- Read the NOTICE lines: each starts with PASS or FAIL.
begin;
do $t$
declare a uuid := gen_random_uuid(); o public.organizations; r jsonb; hint text; msg text; sha1 text := repeat('a', 64); sha2 text := repeat('b', 64);
begin
  insert into auth.users (id, email, instance_id, aud, role) values (a, 'storage-selftest@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into public.profiles (id, email) values (a, 'storage-selftest@example.invalid') on conflict (id) do nothing;
  perform set_config('request.jwt.claim.sub', a::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  o := public.create_organization('Storage Selftest', 'storage-selftest-' || substr(a::text, 1, 6));

  r := public.request_upload(o.id, 'news-images', 'a.png', 'image/png', 1000, sha1);
  raise notice '% a valid upload is registered (provider %, path %)', case when (r->>'duplicate') = 'false' and (r->>'path') like o.id::text || '/news-images/%' then 'PASS' else 'FAIL' end, r->>'provider', r->>'path';
  r := public.request_upload(o.id, 'news-images', 'a.png', 'image/png', 1000, sha1);
  raise notice '% asking again before it finishes offers to resume (never a second record)', case when (r->>'resume') = 'true' and (select count(*) from public.media_files where org_id = o.id) = 1 then 'PASS' else 'FAIL' end;
  begin perform public.confirm_upload((r->>'id')::uuid); raise notice 'FAIL confirm succeeded although no file was uploaded';
  exception when others then raise notice 'PASS confirm refuses when the file never arrived'; end;
  update public.media_files set status = 'ready' where org_id = o.id;
  r := public.request_upload(o.id, 'news-images', 'a.png', 'image/png', 1000, sha1);
  raise notice '% a finished identical file is reused, not stored again', case when (r->>'duplicate') = 'true' then 'PASS' else 'FAIL' end;
  begin perform public.request_upload(o.id, 'news-images', 'x.exe', 'application/x-msdownload', 1000, sha2); raise notice 'FAIL a program file was accepted';
  exception when others then raise notice 'PASS a non-image type is refused'; end;
  begin perform public.request_upload(o.id, 'news-images', 'big.png', 'image/png', 11000000, sha2); raise notice 'FAIL an 11 MB file was accepted';
  exception when others then raise notice 'PASS a file over 10 MB is refused'; end;
  update public.organizations set limits = '{"storage_mb": 1}' where id = o.id;
  begin perform public.request_upload(o.id, 'news-images', 'c.png', 'image/png', 2000000, sha2); raise notice 'FAIL a file beyond the allowance was accepted';
  exception when others then get stacked diagnostics msg = message_text, hint = pg_exception_hint; raise notice '% the storage allowance is enforced (hint %)', case when hint like 'upgrade:%' or hint = 'contact' then 'PASS' else 'FAIL' end, hint; end;
  raise notice '% usage counts the one stored file', case when public.org_storage_bytes(o.id) = 1000 then 'PASS' else 'FAIL' end;
  raise notice 'Self-test finished. Rolling back.';
end $t$;
rollback;
