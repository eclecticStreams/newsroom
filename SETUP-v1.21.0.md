# Setup: Mediary 1.21.0 (support messages, contact, visit counts)

1. **Database first**: in the Supabase SQL Editor run `supabase/migrate-1.20-to-1.21.sql` (safe to run twice; nothing is deleted). Run the earlier migrations first if you have not (up to `migrate-1.18-to-1.19.sql`). Then `supabase/verify-database.sql` (all rows true). Optional: `supabase/support-selftest.sql` (every line PASS; it rolls itself back).
2. **Then the app**: unzip over your project and deploy; hard-refresh.
3. **Owner Console → Support**: type your support email and WhatsApp number and Save. (Or keep using `SUPPORT_EMAIL` / `SUPPORT_WHATSAPP` in Vercel; optional new `SUPPORT_HOURS`.)
4. Try it: sign in as a normal account, Help → Send us a message; then reply from Console → Support.
5. Visit counts start as soon as the app is deployed. They appear on the Console Overview under "Growth".
6. Replies and new-message alerts reach people by email through the existing daily job (`/api/cron-reminders`). Until Resend is set up they appear in the app's Notifications only.
