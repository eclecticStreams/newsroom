# Setup: Mediary 1.17.0 (bank transfers recorded by hand)

No new environment variables and no new secrets.

1. **Database**: in the Supabase SQL Editor run `supabase/migrate-1.16-to-1.17.sql` (safe to run twice; nothing is deleted). Then `supabase/verify-database.sql` (all rows true). Optional: `supabase/transfer-selftest.sql` (every line PASS; it rolls itself back).
2. **App**: unzip over your project and deploy; hard-refresh.
3. **Use it**: Owner Console → Payments → Record bank transfer. Only after you have seen the money in your bank. Keep the bank reference exactly as on your statement.
4. Payments marked "Needs a check" now show Accept / Reject.

Reminder about the billing secret: it must be at least 24 characters, set in Vercel as BILLING_DB_SECRET and in the database (see SETUP-v1.12.0.md). Never paste it into chat.
