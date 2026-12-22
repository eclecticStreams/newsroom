# Setup: Mediary 1.18.0 (scheduled publishing)

No new secrets. One optional step for on-the-minute publishing.

1. **Database**: in the Supabase SQL Editor run `supabase/migrate-1.17-to-1.18.sql` (safe to run twice; nothing is deleted). Then `supabase/verify-database.sql` (all rows true). Optional: `supabase/schedule-selftest.sql` (every line PASS; it rolls itself back).
2. **App**: unzip over your project and deploy; hard-refresh.
3. **Use it**: open an Approved story, scroll to Publishing, pick the date and time (Lagos time), press Schedule.
4. **Optional, recommended before launch**: a free external timer. At cron-job.org create a job every 5 minutes, GET `https://YOUR-DOMAIN/api/publish-due`, header `Authorization: Bearer <your CRON_SECRET>` (CRON_SECRET is already set in Vercel for the daily job). Without it, stories publish when someone loads the public site, when an editor has the app open, and at the daily job.

Never paste CRON_SECRET or BILLING_DB_SECRET into chat.
