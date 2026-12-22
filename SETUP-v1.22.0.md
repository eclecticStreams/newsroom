# Setup: Mediary 1.22.0 (alerts, limits, full export)

1. **Database first**: in the Supabase SQL Editor run `supabase/migrate-1.21-to-1.22.sql` (safe to run twice; nothing is deleted). Run the earlier migrations first if you have not (up to `migrate-1.20-to-1.21.sql`).
2. **Then the app**: unzip over your project and deploy; hard-refresh.
3. **Vercel settings**: add `ALERT_EMAIL` (the address that should receive alerts; it falls back to `SUPPORT_EMAIL`). Email must already be set up (`RESEND_API_KEY`, `EMAIL_FROM`).
4. Check the database: run `supabase/verify-database.sql` (all rows true), then `supabase/hardening-selftest.sql` (every line PASS; it rolls back).
5. Try the export: sign in as an outlet owner, Settings → Storage & backup → Download everything (owner).
6. Test the alert path once: open `/api/cron-reminders` with your CRON_SECRET (Authorization: Bearer ...). On a healthy, quiet day no email is sent; that is correct.
7. Recommended in Vercel: turn on the Firewall rate limiting for `/api/t`, `/api/site` and `/api/media` (public endpoints are not limited by the app).
