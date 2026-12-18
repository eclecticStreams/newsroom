# Setting up Mediary 1.12.0 (billing with Paystack)

**Read this first.** The billing code was tested against a simulated Paystack and a simulated server, and the new SQL was run on a real PostgreSQL 16 (migration, a second run, 30 self-test checks). It has **not** been tried with a real Paystack account. Do the test-mode run in section D before taking real money. Nothing here asks you to paste a secret in chat: secrets go only into Vercel and your Supabase SQL Editor.

Do this after 1.11.x is in place (`migrate-1.10-to-1.11.sql`, with `verify-database.sql` all true).

## A. Database
1. Back up (Supabase, Database, Backups).
2. SQL Editor: run `supabase/migrate-1.11-to-1.12.sql`. Safe to run twice.
3. Run `supabase/grants.sql`, then `verify-database.sql` (every row true), then `billing-selftest.sql` (every NOTICE starts with PASS; it rolls back and keeps nothing).
4. **Create the shared payment secret** (this is what switches online payment ON). Think of a long random phrase of at least 24 characters, and run this once, with your own phrase instead of the example:
```sql
insert into public.billing_secrets (key, value) values ('webhook', 'PUT-YOUR-OWN-LONG-RANDOM-PHRASE-HERE')
on conflict (key) do update set value = excluded.value, updated_at = now();
```
Keep the phrase; you need it again in B3. Until this is run, the Plan page says online payment is not switched on and nothing can be bought.

## B. Paystack and Vercel
1. Paystack dashboard: create or open your account. Start in **Test mode** (Settings, API Keys & Webhooks). Note the **Secret key** (`sk_test_...`).
2. Same page, Webhook URL: `https://YOUR-APP-ADDRESS/api/paystack-webhook`. (If your dashboard offers a webhook signing secret, `whsec_...`, copy it for the next step; it is optional.)
3. Vercel, Project, Settings, Environment Variables (never in the app code), then **Redeploy**:
   - `PAYSTACK_SECRET_KEY` = the secret key from step 1
   - `BILLING_DB_SECRET` = the exact phrase you used in A4
   - `PAYSTACK_WEBHOOK_SECRET` = the `whsec_...` value (optional)
   - `PUBLIC_APP_URL` = `https://YOUR-APP-ADDRESS` (optional but recommended)
4. Open the Owner Console, **Payments** tab. The four ticks under "Online payment status" should be green (the webhook signing secret one is optional).

## C. Where things are
- Customers: **Plan & usage** shows "Your subscription", the plan cards with Upgrade/Renew buttons, payment history and receipts.
- You: Owner Console, **Payments** (revenue, failed, needs a check, CSV) and **Accounts** (grants, extensions, complimentary access still work).

## D. Test-mode run (do this before live)
1. Sign in as a second, ordinary account (not your owner account). On Plan & usage choose Starter monthly. Review, then pay with Paystack's test card shown in their docs.
2. You return to the app and should see "Payment received". The Plan page shows Starter, an end date and a receipt. The Console Payments tab shows the payment with its receipt number.
3. In Paystack's dashboard, check the webhook log for that payment: it should show a 200 response from your app. If it shows 401, tell me: the signature check is rejecting it (the return page still activates the plan, so nothing is lost, but I need to adjust).
4. Try Renew (an end date moves a month on), an Upgrade to Pro, a downgrade (scheduled, nothing charged) and Cancel (then "Keep my plan").
5. Only then switch Paystack to Live mode and replace `PAYSTACK_SECRET_KEY` (and `PAYSTACK_WEBHOOK_SECRET`) with the live values, and redeploy.

## E. Rules customers see
- One payment buys one month or one year. Mediary does **not** charge a card automatically; there is a Renew button and a clear end date. After an end date there are 7 days to renew; then Free limits apply. Nothing is deleted.
- Upgrade starts today (unused time on the old plan is not credited). Downgrade starts when the paid period ends. Cancel keeps the plan to the end.
- If a payment amount does not match the order, nothing is activated and it appears under "Needs a check" in your Console.
- Existing outlets stay on their grandfathered Founding plan (complimentary): they cannot be charged by accident.
