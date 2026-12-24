-- Optional. Run once in the Supabase SQL editor to rename the outlet that early versions created.
-- The public address changes from /pulsepoint to /mediary-news ('mediary' itself is reserved), so old shared links to that address stop working.
update public.organizations set name = 'Mediary', slug = 'mediary-news' where slug = 'pulsepoint';
update public.settings set value = value || '{"outletName":"Mediary"}'::jsonb, updated_ms = (extract(epoch from now()) * 1000)::bigint
  where key = 'brand' and value->>'outletName' ilike 'pulsepoint%';
select name, slug from public.organizations order by created_at;
