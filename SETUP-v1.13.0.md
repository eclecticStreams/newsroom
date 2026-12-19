# Setup — Mediary 1.13.0 (launch readiness)

You do these steps yourself. Never paste a secret into a chat: secrets go only into Vercel or Supabase settings.

## 1. Database (Supabase → SQL Editor)
1. Run `supabase/migrate-1.12-to-1.13.sql` (safe to run twice).
2. Run `supabase/grants.sql`, then `supabase/verify-database.sql` (every row must be `true`).
3. Optional: run `supabase/notifications-selftest.sql`. It rolls itself back. Every line must start with PASS.

## 2. Email (Resend, from your own domain)
1. Create a free Resend account, add your domain (e.g. `yourdomain.com`), and add the DNS records Resend shows you (SPF, DKIM; add a DMARC record too). Wait until Resend says "Verified".
2. Create an API key in Resend (sending access).
3. In Vercel → Settings → Environment Variables add: `RESEND_API_KEY`, `EMAIL_FROM` (e.g. `Mediary <hello@yourdomain.com>`), optional `EMAIL_REPLY_TO`.
4. Redeploy. Owner Console → Payments shows whether email is set up.
5. **Supabase's own sign-up/reset emails**: Supabase's built-in sender allows 2 emails an hour and is for testing only. In Supabase → Authentication → SMTP Settings switch on custom SMTP with Resend's SMTP details (host `smtp.resend.com`, port 465, user `resend`, password = your API key, sender = your address). Without this, real users will not get confirmation emails.
Free Resend allows 100 emails a day; Mediary stops at 90 a day and sends the rest the next day (receipts first).

## 3. Daily reminders
1. Add `CRON_SECRET` in Vercel (a random string of 16+ characters).
2. `vercel.json` already contains the daily job (07:00 UTC = 08:00 Lagos). Redeploy. Check Vercel → Settings → Cron Jobs shows it. On the Hobby plan Vercel runs it once a day, which is what Mediary needs.
3. Test once: `curl -H "Authorization: Bearer <CRON_SECRET>" https://yourdomain.com/api/cron-reminders` returns `{"reminders_created":…,"email":{…}}`.

## 4. Support and company details (shown on Help, Terms, Privacy, Refunds)
Vercel variables: `SUPPORT_EMAIL`, `SUPPORT_WHATSAPP` (digits with country code, e.g. 2348012345678), `COMPANY_LEGAL_NAME`, `COMPANY_ADDRESS`.
The Terms, Privacy and Refund pages are a **draft** and show a "Draft" banner. Have a Nigerian lawyer read them, edit `lib/site-pages.js` if needed, then set `LEGAL_REVIEWED=yes` to remove the banner. Do not launch with the banner unless you accept that.

## 5. Optional bot check (Cloudflare Turnstile)
1. Cloudflare → Turnstile → add a widget for your domain; copy the site key and secret key.
2. Vercel: `CAPTCHA_SITE_KEY` = the site key.
3. Supabase → Authentication → Attack Protection → enable CAPTCHA, provider Turnstile, paste the **secret** key there (only there).
Set both or neither: if Supabase enforces it but the site key is missing, nobody can sign in.

## 6. Custom domain checklist (do this before launch, in this order)
1. Vercel → Domains: add your domain, follow its DNS instructions, wait for the certificate.
2. Vercel variable `PUBLIC_APP_URL` = `https://yourdomain.com` (no slash); also `PUBLIC_BASE_URL` if you set it earlier. Redeploy.
3. Supabase → Authentication → URL Configuration: Site URL = `https://yourdomain.com`; add `https://yourdomain.com/**` to Redirect URLs. (Reset and confirmation links use these.)
4. Paystack → Settings → API & Webhooks: webhook URL = `https://yourdomain.com/api/paystack-webhook`; callback URL as in SETUP-v1.12.0.md. Switch to live keys only after Paystack approves your business.
5. Cloudflare R2 → bucket → CORS: allow origin `https://yourdomain.com`.
6. Email DNS from step 2 is on the same domain: keep it.
7. Sign-ins are remembered per web address. People who used the `.vercel.app` address will have to sign in again on the new one, and anything saved only in their old browser storage does not follow them. Tell your test users.
8. Optional: in Paystack → Settings → Preferences, tick Google Pay so it appears at checkout (no code needed).

## 7. Launch test (10 minutes)
Sign up with a new email → confirm email arrives → create an outlet → pay Starter in Paystack test mode → receipt email arrives and the bell shows "Payment received" → open `/pricing`, `/terms`, `/help` → download your data from Profile.

## Not verified here
A real Resend, Turnstile, Paystack or Vercel Cron run. All logic was tested against simulated services and a real PostgreSQL 16; the steps above are your first real run.
