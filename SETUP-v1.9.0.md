# Setup for Mediary 1.9.0 (assignments, schedule, profile)
1. Supabase → SQL Editor → run `supabase/migrate-1.8-to-1.9.sql` (run any earlier migrations you skipped first: 1.4→1.5, 1.5→1.6, 1.6→1.7). It only adds things and is safe to run twice. Version 1.8.x had no database change.
2. Run `supabase/verify-database.sql`; every row should say true (it now includes the assignment, schedule and profile checks).
3. Redeploy on Vercel with the new source and reload Mediary.
4. Try it: as an owner or editor open **Assignments** → **+ New assignment**; as a writer open **My Assignments**; everyone can open **Schedule** and **My Profile**.
Until step 1 is done, stories keep saving and syncing as before; Assignments shows a card naming the missing step, and profile fields beyond your name will not save.
Only the publishable key is used; no service_role key or database password is needed.
