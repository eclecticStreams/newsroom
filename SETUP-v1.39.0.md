# Mediary 1.39.0 — setup

1. **Supabase > SQL Editor.** Run, in this order (safe to run again):
   1. any earlier migration you have not run yet, oldest first;
   2. `supabase/migrate-1.36-to-1.37.sql`
   3. `supabase/migrate-1.37-to-1.38.sql`
   Then run `supabase/verify-database.sql` and check every row passes.
2. **Deploy** the new files to Vercel as usual. No new environment variables, no new serverless functions.
3. **Email** (reports, greetings, birthdays) uses your existing setup: `RESEND_API_KEY`, `EMAIL_FROM`, `BILLING_DB_SECRET`, `CRON_SECRET`. Without these, notifications still show in the app but no email is sent.

## Things to know
- Emails wait in a queue. Some go at once; the rest go with the daily job (08:00 Lagos).
- There is a daily email limit (`EMAIL_DAILY_CAP`, 90 unless you changed it). A greeting to more people than that goes out over several days, and is dropped after 10 days. Check your Resend plan's limits before emailing a large list.
- Birthdays are day and month only.
- The temporary logo changes the logo inside Mediary and on its sign-in screen. It does not change the installed app icon.
- The bells show inside the app and site. They are not phone push alerts.
