# Setup: Mediary 1.19.0 (server-side paging)

No new secrets or environment variables.

1. **Database first**: in the Supabase SQL Editor run `supabase/migrate-1.18-to-1.19.sql` (safe to run twice; nothing is deleted). Then `supabase/verify-database.sql` (all rows true). Optional: `supabase/paging-selftest.sql` (every line PASS; it rolls itself back).
2. **Then the app**: unzip over your project and deploy; hard-refresh. (Deploy the app only after the migration: the new Owner Console screens need the new functions.)
3. Check: Owner Console shows "Showing 1–25 of N" under Outlets, People, Accounts, Payments and Activity.
