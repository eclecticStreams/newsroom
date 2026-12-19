# Setup: Mediary 1.16.0 (free trials + promo codes)

No new environment variables and no new secrets.

1. **Database**: in the Supabase SQL Editor run `supabase/migrate-1.15-to-1.16.sql` (safe to run twice; nothing is deleted). Then run `supabase/verify-database.sql`: every row should be true (the "at least one platform owner exists" row is only false on a database with no owner yet). Optionally run `supabase/offers-selftest.sql`: every line should start with PASS (it rolls itself back).
2. **App**: unzip over your project and deploy (push to GitHub; Vercel builds). Hard-refresh the app.
3. **Free trials are ON by default** (14 days of Starter) the moment the database is updated, for every account that has never paid. To change or switch off: Owner Console → Trials & codes → Free trial.
4. **Promo codes**: Owner Console → Trials & codes → Promo codes → New code. Codes work on a person's first payment only.
5. The daily job (already in `vercel.json`) now also sends trial reminders: no change needed.
6. Try it: sign up a test account, start the trial on the Plan page, then pay with a test code on the Paystack test keys.

Not included: charging automatically when a trial ends (there is no card, by design), second-account detection.
