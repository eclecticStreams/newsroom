# Mediary v1.4.0 setup: public newsroom

## 1. Database (Supabase SQL Editor)
1. Run `supabase/migrate-1.3-to-1.4.sql`. The last query lists any existing outlet whose address is now reserved (normally an empty result).
2. Run `supabase/schema.sql` (safe to re-run).
3. Run `supabase/verify-database.sql`. Every row should say `true` (failures are listed first).
Note: step 1 runs `revoke all on all tables in schema public from anon`. If this Supabase project holds other tables that the public must read, grant them back afterwards.

## 2. Vercel
1. Import the repository (or upload this folder). `vercel.json` already sets build command `node build.js` and output folder `public`. Framework preset: Other.
2. Add your domain in Vercel > Settings > Domains.
3. No environment variables are required (the publishable key is built in). Optional: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `PUBLIC_BASE_URL`. Never add the service_role key.
4. The newsroom app is now at `yourdomain.com/app` (it was the site root before). The root `/` is a small Mediary page.

## 3. Each outlet
Brand Settings > Public site address: `https://yourdomain.com`. The newsroom is then `yourdomain.com/<outlet address>`; the Dashboard shows the link. Publish a story, wait for the sync badge to say synced, then use "View ↗".

## 4. First live checks (nothing here could be tried from the build sandbox)
- `yourdomain.com/<outlet>` loads; a published story opens; a draft's address gives "not available".
- `yourdomain.com/article/<slug>` of an older graphic redirects.
- Upload a large photo: the saved file should be about 1600px wide and a few hundred KB.
- Unpublish a story: its page disappears within about 2 minutes (edge cache).
- Supabase > Logs: public visits should mostly be served from Vercel's cache.

## Known limits
- No sitemap.xml/RSS, tag pages or search yet. Pages cache for 2 minutes. Photos already uploaded before 1.4.0 are not recompressed. Photos inside graphics still use the earlier 1800px setting.
