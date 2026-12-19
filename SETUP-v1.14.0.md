# Setup — Mediary 1.14.0 (money rules: proration and optional automatic renewal)

You do these steps yourself. Never paste a secret into a chat.

## 1. Database (Supabase → SQL Editor)
1. Run `supabase/migrate-1.13-to-1.14.sql` (safe to run twice). It replaces the two-argument `billing_start_checkout` with a version that has an optional third argument, so run it BEFORE deploying the new code.
2. Run `supabase/grants.sql`, then `supabase/verify-database.sql` (every row `true`).
3. Optional, recommended: run `supabase/autorenew-selftest.sql` and `supabase/billing-selftest.sql`. They roll themselves back; every line must start with PASS.

## 2. Deploy
No new environment variables. 1.14.0 reuses `PAYSTACK_SECRET_KEY`, `BILLING_DB_SECRET`, `CRON_SECRET` and the daily job from 1.13.0 (`/api/cron-reminders`, 08:00 Lagos). Redeploy.

## 3. How it behaves (so you can explain it to customers)
- **Proration**: upgrading mid-period takes the paid time not yet used off the price of the new plan; the new period starts the day they pay. Credit is never more than the new price minus ₦100 (Paystack needs a real payment), and credit beyond that is not carried over; the review screen says so. The screen and the charge come from the same database function, so they cannot disagree.
- **Automatic renewal** is OFF unless the customer ticks "Renew automatically with this card" when paying. That payment is card-only. The card is kept only if Paystack says it is reusable. The browser only ever sees brand and last 4 digits; the card key stays in the database and the server.
- **The daily job** charges plans ending within the next 24 hours, at the plan's price (or the scheduled lower plan's price). It first asks Paystack about any earlier charge that never got an answer, so a missed webhook cannot cause a second charge. Each charge is confirmed by asking Paystack and letting the database check the amount, exactly like a checkout.
- **Failures**: the customer is told by email and in the app; the job tries again the next day, up to 3 times (inside the 7 grace days), then switches automatic renewal off. Nothing is deleted. A network problem on our side is not counted as a decline.
- **Reminders**: automatic accounts get "renews on DATE for ₦X" 3 days before. Others get the usual "renew by hand" reminders.
- **Remove card**: deletes it here, switches auto-renew off, and tells Paystack to deactivate it (immediately, or at the next daily run). Deleting an account does the same.
- Cancelling a plan stops automatic charges (a cancelled plan is never charged).

## 4. Paystack settings
- Settings → Preferences: tick **Google Pay** if you want it at checkout (no code needed; Visa/Mastercard only).
- Test mode first: pay Starter with the test card and tick the box; confirm the Plan page shows "Automatic renewal on" with the last 4 digits. To test a renewal without waiting a month: in the Supabase SQL Editor run `update public.subscriptions set current_period_end = now() + interval '2 hours' where account_id = '<your user id>';` then call the daily job once (`curl -H "Authorization: Bearer <CRON_SECRET>" https://yourdomain.com/api/cron-reminders`). A receipt "Renewed automatically…" should appear. Put the date back afterwards if you want.
- Paystack can only re-charge cards it marks reusable. If a card is not reusable the customer is told automatic renewal could not be turned on, and renews by hand.

## Not verified here
A real Paystack `charge_authorization` call, in test or live mode. The logic was tested against a fake Paystack and a real PostgreSQL 16; the test above is your first real run.
