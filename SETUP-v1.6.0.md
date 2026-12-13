# Setup for Mediary 1.6.0 (The Frontpage)
1. Supabase → SQL Editor → run `supabase/migrate-1.5-to-1.6.sql`. (If you have not yet run `migrate-1.4-to-1.5.sql`, run that first.)
2. Run `supabase/verify-database.sql`; every row should say true.
3. Redeploy on Vercel with the new source (`public/app.html` is rebuilt by `node build.js`).
Only the publishable key is used; nothing else is needed.
