# Setup — Mediary 1.15.0 (Founding Media Partners + footer)

You do these steps yourself. Never paste a secret into a chat.

## 1. Database (Supabase → SQL Editor)
1. Run `supabase/migrate-1.14-to-1.15.sql` (safe to run twice). Run it BEFORE deploying the new app: checkout and the plan page now use the new price functions.
2. Run `supabase/grants.sql`, then `supabase/verify-database.sql` (every row `true`).
3. Optional, recommended: run `supabase/founding-selftest.sql`. It rolls itself back; every line must start with PASS.

## 2. Deploy
No new environment variables. Redeploy. The daily job (`/api/cron-reminders`) now also runs the founding sweep.

## 3. Switch it on (Owner Console → Founding Partners → Settings)
1. Footer attribution: **enter the official Eclectic Visuals website address.** No address exists in the project, so until you do, the footer shows its text without a link.
2. Check the discount (20% for 6 months), places (10), reward (10% off the next payment) and the wording. Read the terms text: it is a draft and needs your review.
3. Set Status to **Active**. Until then the programme is a draft and nobody sees it.
4. People apply from the "Founding Partner" menu item or `/partners`. Approve them under Partners.

## 4. Things to know
- Applying changes nothing. Approving starts the discount window (or the next payment does, if you pick that rule).
- The listed price of a plan is never touched. The discount is taken off each payment inside the window; an annual payment gets only the share of the year inside the window.
- A plan that already has its own promo price does not also get the founding discount unless you allow combining.
- Referral link: `https://YOUR-DOMAIN/register?ref=CODE`. Make sure your custom domain is attached on Vercel before sharing it.
- Raising the target after recruitment auto-closed: set Status back to Active.

## Not verified here
A real Paystack payment through the referral reward loop, and the terms wording. Logic is tested against PostgreSQL 16 and a simulated server.
