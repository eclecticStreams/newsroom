# Changelog
## 1.39.0
- A notification bell on every Mediary screen, with a list and a pop-up when something new arrives.
- A bell on every outlet's public site: editors' notices and the latest stories, with a count of what is new. Editors post notices under **Brand Settings > Reader notifications**.
- These show inside the app and site. They are not phone push alerts.
- Fixed: on unframed videos the logo could cover the title.
- No database change.

## 1.38.0
- **Owner Console > Occasions:** schedule a temporary Mediary logo, a dashboard banner and a greeting with a start and end (Lagos time). It goes back to normal by itself.
- Greetings can go to everyone's Notifications and email.
- **Birthdays:** people add day and month under My Profile (or the owner adds them). Wishes go automatically on the day, or by button, with a dashboard banner and email.
- New email choice: **greetings and announcements**.
- **Database update:** run `supabase/migrate-1.37-to-1.38.sql`.

## 1.37.0
- **Report this story** on every public story page. The reader picks a reason and can add details and a contact. No account and no scripts needed.
- Editors and the owner of the outlet are notified (and emailed), and handle reports under **Reader reports**. Nothing is taken down automatically.
- **Database update:** run `supabase/migrate-1.36-to-1.37.sql`.

## 1.36.0
- Readers and staff are now asked to install, without looking through a menu.
- **Square logo required** before graphics can be downloaded. New option: **My logo already includes our name**, so the name is not written twice.
- Installed app opens from its saved copy and no longer waits for web fonts before the first screen.
- News list fits phones. "Pulse" is now "Frontpage". The unused "Eligible for The Frontpage" switch is gone.
- Classic news graphic: short headlines now fill their column; the footer message is no longer printed twice.
- Sample greetings are signed with the outlet's name, not Mediary.
- No database change.

## 1.35.0
- Five new public-site styles (Broadsheet, Magazine, Wire, Night, Tabloid) beside Classic. Choose in **Brand Settings > Public site style**; **Preview** shows a style on the live site before choosing.
- No database change.

## 1.34.0
- Outlets can offer their public site as an installable app: **Brand Settings > Reader app**. Own app name, icon from the outlet logo, "Get the app" button (with iPhone instructions) and recently opened stories offline.
- Off by default. No database change.

## 1.33.0
- Android app support: inside the Play app (`/app?source=android`) there are no prices, plans, offers or buy links, as Google's payment rules require.
- New pages: `/help/delete-account` and `/.well-known/assetlinks.json` (set `ANDROID_CERT_SHA256` in Vercel).
- Store listing text, data safety answers and images in `play/`. Package steps in `SETUP-v1.33.0.md`.

## 1.32.1
- Fixed: Vercel refused to deploy (`vercel.json` had header rules nested inside two other rules).
- PulsePoint is now Mediary and Morning Pulse is now Frontpage, in the app, sample text and documents. Saved brand settings that still hold the old default masthead show "THE FRONTPAGE".
- Two internal storage names keep the old word on purpose, so data saved on a device and old backup files are not lost. They are never shown.
- `supabase/rename-old-outlet.sql` (optional) renames an outlet created by early versions.

## 1.32.0 — Video memes
- **Meme Studio → Video:** five original layouts, timed meme text (top, middle, bottom) or a white caption bar, trim, volume, replacement sound, small logo or own words, MP4 up to 1080p.
- Layouts follow the meme categories in Owner Console → Meme library (hide a category to hide its layout).
- Uses the Video Studio engine, so plan video length, monthly exports and the render setup apply. Either switch (Meme Studio or Video Studio) turns it off.
- Database: `supabase/migrate-1.31-to-1.32.sql`.
- Not included: video templates in the Mediary library, stickers or moving text by hand on video.
## 1.31.0 — Branded Video Studio
- New **Video Studio**: upload a video, choose 9:16, 1:1, 4:5 or 16:9 and 1080p or 720p, add a frame, logo, handle, title, QR code, timed captions and lower thirds; trim, set volume or replace the sound.
- Live preview using the same drawing as the finished video. Save frames for the team; drafts stay on the device.
- Your videos: progress, failure reason, download, cancel, remove.
- Owner Console can switch Video Studio off. Database: `supabase/migrate-1.30-to-1.31.sql`.
- Not included: moving or resizing the video by hand (three fixed frames), animated frames, several clips joined together.
## 1.30.0 — Private video storage and the render service
- Videos live in their own **private** R2 bucket; only short-lived links to single files are given out.
- Render queue: upload → waiting → being made → ready, with progress, failure reasons and one retry if the worker stops.
- `worker/` is a small FFmpeg program that runs on Cloud Run or any computer. It holds no database password or storage keys.
- Plan video length is enforced by the worker. A video counts as one export; a failed or cancelled one is given back. Finished videos expire after 30 days.
- Owner Console → Features shows the service's status. There is no video page for outlets yet (1.31.0).
- Database: `supabase/migrate-1.29-to-1.30.sql` (self-test `supabase/video-selftest.sql`).
## 1.29.0 — Social posts from a link
- Paste a link to a public **X** or **TikTok** post; the Social Post Studio fills in the author, handle, words and (X) date. No counts, pictures or anything else is added.
- Link slides are recreations: they say so, link back to the original and must be ticked as checked before download.
- Other platforms, private or deleted posts and failures fall back to screenshots.
- New server function `api/link.js`. No database change and no new key.
## 1.28.0 — Feature switches and video length per plan
- **Owner Console → Features:** switch Graphic Studio, The Frontpage, Meme Studio, Social Posts, news story graphics, Assignments or the publication schedule off for every outlet. Saved work is kept.
- **Video length per plan** (seconds). Stored now; used when the Video Studio is released.
- Meme Studio and Social Posts can also be switched per plan (Owner Console → Plans).
- Database: `supabase/migrate-1.27-to-1.28.sql` (self-test `supabase/switches-selftest.sql`).

## 1.27.0 — Social Post Studio from screenshots
- New **Social Posts**: one or more screenshots become up to 10 branded slides (4:5, 1:1, 9:16).
- **Faithful** slides show the screenshot itself: trim, cover details, pick out comments as separate parts.
- **Recreate** slides are typed or read on the device (English), start empty, must be ticked as checked, and always say they are recreations.
- Credit required on every slide; logo, handle, website, headline, QR and slide numbers. PNG per slide or one ZIP.
- Screenshots and post drafts stay on the device. Only saved frames (the look) are shared with the team.
- Not included: import from a link (1.28.0).

## 1.26.0 — Meme Studio and the Mediary meme library
- New **Meme Studio** (image memes): 13 original layouts across 12 categories, blank canvas, photos, text, captions, stickers, shapes, drag, crop/zoom, undo, four sizes.
- Branding per meme: none, logo watermark, complete branded frame, or your own words.
- PNG and JPEG downloads, counted against the plan's monthly exports. Drafts save themselves; outlet templates with versions.
- **Owner Console → Meme library:** create, edit, publish, unpublish, feature, archive, delete (unused only), limit by plan, manage categories. A licence or source is required.
- Database: `supabase/migrate-1.25-to-1.26.sql` (self-test `supabase/meme-selftest.sql`).
- Not included: video memes (planned for 1.31.0); meme downloads are not listed in the Graphics Library.

## 1.25.0 — Studio drafts and outlet templates
- Studio designs save themselves as drafts once you change something; resume them under Graphic Studio → Drafts.
- "Save as template" keeps a design as a starting point under "Our templates", with a name, category and team or private sharing.
- Using a template copies it. Editing it makes a new version; earlier versions can be brought back; work already made is not changed.
- Duplicate, archive, restore and delete. Owners and editors only (the same people who use the Studio).
- Backups and the owner's full export include them. File clean-up and the R2 move account for their photos.
- Database: run `supabase/migrate-1.24-to-1.25.sql` (new table `creative_items`).
- Not in this release: the Mediary-wide template library in the Owner Console (1.26), and layout editing (templates are saved versions of built-in designs).

## 1.24.0 — Installable app and phone navigation
- Mediary can be installed (Android and desktop Chrome/Edge prompt; iPhone via Safari "Add to Home Screen"). New icons including a maskable one.
- Opens without a connection once it has been loaded; an offline notice shows while disconnected.
- A new release shows "Reload" instead of reloading by itself.
- Only the app page, offline page, icons and fonts are cached. No API answers, database data or uploads.
- Phones: bottom bar (Home, News, Studio, Frontpage, More) instead of the long menu.
- Fixed: Brand Settings overlapped itself on narrow screens.
- No database change.

## 1.23.0 — Brand Kit expansion
- Brand icon (square mark) alongside the primary and alternative logos.
- Watermark (logo, icon or text) with position, size and opacity. Off by default.
- QR code colour (too-light colours fall back to black) and QR destination: a set address, the public website or a social profile.
- Social usernames for each platform.
- Studio: "Branding for this design" (logo, handle, primary colour, QR colour, watermark) without changing the Brand Kit. News and Frontpage editors can switch the watermark per graphic.
- Copy the look (logos, colours, fonts, QR colour, watermark) from another outlet you belong to.
- No database change. With default settings, graphics render exactly as before.
- Not included: intro/outro clips and video branding settings (they come with the video work).

## 1.22.1 — Database permission fix and upgrade test
- On Supabase projects that auto-grant new tables and functions, signed-in people kept rights the app never uses, including running `platform_log` (they could write false Activity log entries). Those rights are removed.
- Database: `migrate-1.22-to-1.22.1.sql` (also schema.sql, grants.sql, two new verify-database.sql checks).
- Tests: new `tests/db_upgrade_test.sh` (v1.3.2 database, every migration in order, verify, all self-tests); `db_test.sh` outdated "address taken" check repaired.
## 1.22.0 — Launch hardening: owner alerts, request limits, full outlet export
- **Owner alerts by email** (`lib/alerts.js`): you get an email when the payment service or the payment webhook hits a server error, or when a payment arrives that does not match what was recorded (held for review). The same kind of alert is sent at most once every 30 minutes; keys and tokens are stripped from the text. Set `ALERT_EMAIL` in Vercel (falls back to `SUPPORT_EMAIL`). Needs the existing Resend settings. A forged webhook (bad signature) does not email you.
- **Daily check** in the daily job: emails you only when something needs a look: a job that failed (renewals, founding sweep, trial sweep, scheduled publishing, email sending, the health summary itself), support messages waiting, payments held for review or pending over 2 hours, failed payments, failed emails, upload errors. A quiet day sends nothing.
- **Request limits** per signed-in person, counted by the database (`rate_limit_me`): checkout 10, verify 30 and card sync 10 per 10 minutes; answer 429 "Too many attempts" over the limit. If the limiter cannot answer (migration not run yet) payments still go ahead. Already in place before this release: 5 support messages a day, 5 full exports an hour, webhook signature check, CRON_SECRET on job endpoints, Turnstile on sign-up (if configured).
- **Download everything (owner)** on Settings → Storage & backup: one JSON file with every story (and private notes), graphics (without preview pictures), assignments, team list and settings, from the server. Outlet owner only, 5 an hour. Nothing is removed from Mediary.
- Database: `migrate-1.21-to-1.22.sql` (also schema.sql, grants.sql, verify-database.sql): private `rate_hits` table; `rate_limit_me`, `outlet_export` (signed-in only, owner checked inside), `ops_digest` (shared secret).
- Tests: `hardening-selftest.sql` (23 checks, real PostgreSQL 16, migrated and fresh), `tests/hardening_api.js` (25), `tests/hardening_e2e.py` (5).
- **Not built / not verified**: limits on public page loads, the visit pixel and photo uploads (use Vercel's firewall rate limiting for those); email delivery of alerts with a real Resend account; the export of very large outlets (tens of thousands of stories) was not load-tested; the export does not include uploaded photo files (they stay in storage; stories keep their photo links).
## 1.21.0 — Support messages, support contact and visit counts
- **Send us a message** on the in-app Help page: topic, subject and message (up to 5 a day). Messages are stored for you; replies appear on the same page and arrive as a notification (and email, under each person's existing notification settings).
- **Owner Console → Support**: an inbox (Open / Answered / Closed / All, search, 10 per page) with Send reply, Reply and close, Close and Reopen. Replies are written to the Activity log. New messages notify every platform owner (and email them under the usual notification rules).
- **Support contact is now editable** in the Console (email, WhatsApp, "when you reply" line). It shows on the public Help page, the landing page and the in-app Help page. Vercel settings (`SUPPORT_EMAIL`, `SUPPORT_WHATSAPP`, new `SUPPORT_HOURS`) still win if you set them.
- **Growth card** on the Console Overview (last 30 days): home page visits, pricing visits, sign-up form opens, sign-ups, outlets, outlets with a first story and a first published story, trials, first-time payers and revenue. Only the first three come from counters; the rest are counted from your real data.
- **Visit counts without cookies**: a one-pixel image on the home, pricing and partners pages and one call when the sign-up form opens add 1 to a per-day number. No address, device or person is stored; "Do Not Track" and Global Privacy Control are respected. The privacy page says so. Counts include page loads by search-engine robots, so treat them as approximate.
- Database: `migrate-1.20-to-1.21.sql` (1.20.0 had no database change; also schema.sql, grants.sql, verify-database.sql): `support_tickets` and `site_stats` (private, RLS on, no direct access); functions `support_submit`, `support_mine`, `support_public`, `track`, `platform_support_page`, `platform_support_reply`, `platform_support_status`, `platform_support_config_save`, `platform_funnel`.
- Tests: `support-selftest.sql` (36 checks, real PostgreSQL 16, migrated and fresh), `tests/support_e2e.py` (18), `tests/support_api.js` (14); older suites adjusted only where the Help menu item or new Console tab changed a list.
- **Not built**: attachments on messages, an email reply-by-mail inbox, per-outlet support staff. Visitors who are not signed in use the email or WhatsApp shown.
## 1.20.0 — Pre-launch polish
- **Landing page** at `/` (it was only a sign-in button): what Mediary is, Manage / Create / Publish, how it works, pricing teaser, Founding Media Partners link, FAQ. It describes only features that exist today. Written to be read on a phone.
- **Search and sharing**: page titles, descriptions, canonical addresses and share-preview (Open Graph / Twitter) tags on every public Mediary page, a 1200×630 share image, `sitemap.xml` and a `robots.txt` that points to it. Each outlet also gets `/<outlet>/sitemap.xml` (home, sections and up to 1,000 newest published stories). Canonical and image addresses use `PUBLIC_APP_URL`; set it in Vercel.
- **Get started card** on the owner/editor dashboard: brand, first story, first graphic, first publish tick themselves; "Invite your team" and "Open your public newsroom" tick when visited. "Hide this" removes it for that outlet on that browser.
- **Help** in the app menu (`#help`): the checklist, how-to answers (stories, publishing and scheduling in Lagos time, graphics, Frontpage, team roles, plans and payment, your data) and the support email and WhatsApp from your settings.
- Tests: `tests/guide_e2e.py` (11), three new sitemap/robots/landing checks in `tests/public_site.js`. No database change.
- **Not verified**: how Google and WhatsApp actually render the previews (check after deploy with a share-preview tool); the support contact shows only if `SUPPORT_EMAIL` / `SUPPORT_WHATSAPP` are set in Vercel.
## 1.19.0 — Server-side paging for the Owner Console
- **Outlets, People, Accounts, Payments and Activity** now ask the database for one page at a time (10 / 25 / 50 / 100 rows). Search, filters and sorting are done by the database too, so these lists stay fast with thousands of rows. "Showing 26–50 of 1,204" is the true total.
- **Payments** gained a search box (email, reference, receipt or bank reference). **Activity** gained a search box and is no longer limited to the latest 300 entries. The bank-transfer account search asks the server as you type.
- **CSV downloads** collect every page (200 rows at a time, up to 5,000 rows).
- **Overview**: "Needs attention" and "Busiest outlets" now come from a small database summary instead of downloading every outlet. One outlet opens from its own call.
- Database: `migrate-1.18-to-1.19.sql` (also schema.sql, grants.sql, verify-database.sql): `platform_outlets_page`, `platform_users_page`, `platform_accounts_page`, `platform_payments_page`, `platform_audit_page`, `platform_outlet_one`, `platform_overview_lists` (each checks for a platform owner) and a private helper `platform_outlet_row`. The old full-list functions stay, so nothing breaks if an old app talks to the new database.
- Tests: `paging-selftest.sql` (43 checks, real PostgreSQL 16, migrated and fresh), `tests/paging_e2e.py` (21: 121 outlets, 90 payments, 120 activity rows); older tests adjusted only for the half-second search delay.
- **Not paged on the server, by design**: Stories, Graphics library, Assignments and Founding Partner lists in each outlet. Outlet data is kept on the device so the app works offline; at newsroom scale this is fine. Revisit only if one outlet reaches many thousands of stories.
## 1.18.0 — Scheduled publishing
- **Schedule an approved story**: in the story's Publishing card an approved story shows "Publish automatically": pick a date and time (always **Lagos time**) and press Schedule. Change time and Unschedule are there too. Past times are refused. The story list, desk and Frontpage show a "Scheduled · Tue 22 Dec, 08:30" chip.
- **Only editors schedule**, and only an Approved story. Sending a story back, archiving it or publishing it by hand cancels the schedule. Writers cannot set a time.
- **How it goes live**: the database function `publish_due_stories()` publishes every due story (up to 50 at a time, only for outlets in good standing, one story is never published twice). It sets the published time to the scheduled moment, bumps the story so open apps refresh, writes "Scheduler" in the story history and notifies the author. It is triggered by: any public page being built, any editor's open app (every minute), the daily cron, and optionally an external timer calling `/api/publish-due`.
- **Honest limit**: Vercel Hobby runs the daily cron only once a day. A story is therefore guaranteed within minutes only if someone loads the public site or an editor has the app open. For on-the-minute publishing add a free timer (cron-job.org, every 5 minutes, GET `https://YOUR-DOMAIN/api/publish-due` with header `Authorization: Bearer <CRON_SECRET>`). Public pages are cached for a short time, so the story can appear a minute or two after the scheduled moment.
- Database: `migrate-1.17-to-1.18.sql` (also schema.sql, grants.sql, verify-database.sql): `stories.publish_at`, an index, a guard trigger, `publish_due_stories()`. Visitors cannot read `publish_at`.
- Tests: `schedule-selftest.sql` (21 checks, real PostgreSQL 16, migrated and fresh), `tests/schedule_e2e.py` (9), `tests/schedule_api.js` (6); all earlier suites re-run.
- **Not verified**: a real Vercel deployment with the external timer; behaviour across a very long offline period.
## 1.17.0 — Record a bank transfer; settle payments held for review
- **Owner Console → Payments → "Record bank transfer"**: pick the account (search by email), the plan and billing; the screen shows the price that account would pay (including any Founding Partner discount or upgrade credit) and fills the amount. Enter the amount received, the date, and the bank reference from your statement. One click activates the plan exactly like an online payment: same period dates, receipt number, email and notification to the person, Founding Partner / referral / trial-conversion rules. The receipt says "Bank transfer (confirmed by Mediary)".
- Safeguards: the same bank reference can never be recorded twice (any capitalisation); an amount different from the price needs a written reason (recorded in the activity log); the date cannot be in the future; downgrades are refused (the person schedules those, nothing to pay); only a platform owner can do it. It works even before online payment (the billing secret) is set up.
- **Payments held for review** (Paystack reported a different amount) now have **Accept** and **Reject** buttons with a required reason, both logged. Accept activates the plan exactly as ordered, so only use it after checking the money reached you. Reject leaves the plan unchanged and tells the person.
- Database: `migrate-1.16-to-1.17.sql` (also schema.sql, grants.sql, verify-database.sql): payments gain `manual_ref`, `manual_by`, `manual_note` (+ unique index on the reference); functions `payment_manual_quote`, `payment_manual_record`, `payment_review_resolve`; `platform_payments` also returns `provider`, `manual_ref`, `manual_note`. Audit actions `payment.manual`, `payment.accept`, `payment.reject`.
- Tests: `transfer-selftest.sql` (28 checks, real PostgreSQL 16, migrated and fresh), `tests/transfer_e2e.py` (21).
- **Not built**: a way for customers to say "I will pay by transfer" from the Plan page (you record it when the money arrives); automatic matching of bank statements.
## 1.16.0 — 14-day free trials and promo codes
- **Free trial**: a new account sees "Try Starter free for 14 days" on the Plan page. No card, no payment, once per account (the account is the key in the database, so it cannot be repeated). It gives the plan for real (same limits and features as paying for it). When it ends the account goes back to Free; nothing is deleted. Not offered to accounts that have paid, have a plan already (including complimentary access), or have had a trial. Switching it on or off, the length (1 to 60 days) and the plan it gives are Owner Console settings (Console → Trials & codes → Free trial). The Plan page shows the days left; a reminder goes out 3 days and 1 day before it ends (once each) and when it ends. The daily job (`trial_sweep`) does this; normal renewal reminders skip trials.
- **Paying during a trial** is a new purchase at the plan's full price starting today (the unused trial days are not added; the review screen says so). The trial is then marked converted.
- **Promo codes** (Console → Trials & codes → Promo codes): percent off, naira off, or free months (taken off the first payment: monthly = that month, annual = months ÷ 12). Per code: plans it applies to, monthly/annual/any, start and end dates, maximum uses, paused or live. Rules enforced in the database: first payment only, once per account, never added to a plan's own promotional price or to another discount (founding or referral), the charge never goes below the ₦100 minimum, a code cannot be listed or read by anyone but the owner. A code is counted only when the verified payment succeeds; while someone is part-way through paying with the last use, it is reserved for up to an hour. A used code's name and discount are locked; it can be paused but not deleted; maximum uses cannot go below the uses made.
- **Payment review**: a "Promo code" box (first payments only); a refused code shows its reason and the price stays; an applied code adds a line and a Remove link. Receipts show the plan price, the code and the discount.
- **Pricing page** announces the trial while it is on and explains codes.
- Database: `migrate-1.15-to-1.16.sql` (also schema.sql, grants.sql, verify-database.sql): `account_trials`, `promo_codes`, `promo_redemptions` (RLS on, no direct access); `subscriptions.source` may be `trial`; payments store `promo_id`, `promo_kobo`, `promo_code`; replaced `billing_quote_calc`, `billing_quote`, `billing_start_checkout` (new optional `promo` argument; the old versions are dropped, an older app that sends two arguments still works), `my_billing`, `notifications_sweep`. Audit log: `trial.*`, `promo.*`. Plan prices are never modified.
- Tests: `offers-selftest.sql` (65 checks, real PostgreSQL 16, migrated and fresh), `tests/offers_e2e.py` (47), API checks for the code pass-through and the daily trial job, pricing page checks; `tests/mock-offers.js`.
- **Not verified**: real Paystack with a discounted amount; real email delivery of the trial reminders. The trial and code wording on the legal pages still needs the legal review. One person can still make a second account with another email address and take a second trial; that cannot be prevented without a card or phone check.
## 1.15.1 — Pagination for long lists
- New shared pager (`src/pager.js`): page sizes 10 / 25 / 50 / 100, remembered per list in the browser, Prev / Next / first / last, "Showing 26–50 of 60". The bar is hidden when a list has 10 rows or fewer. Searching or changing a filter returns to page 1.
- Paged lists: Stories, Graphics library (24 per page), Assignments, Owner Console → Outlets, People, Accounts (replaces the old 200-row cut-off), Payments, Activity, Founding Partners (Partners, Feedback).
- **How it works (honest note)**: this slices data the app has already loaded. It makes long lists easy to use but is not server-side paging; Activity loads the latest 300 entries, and billing history on the Plan page is still capped at 50 by the server. No database, API or environment change.
- Tests: new `tests/pager_e2e.py`; console, desk, founding, billing, plans, storage, autorenew, notify and sync suites re-run and passing.
- Pagination moved from 1.13.1 to 1.15.1 (1.13.1 is already used). Trials and promo codes remain 1.16.0.
## 1.15.0 — Founding Media Partners + shared "Powered by" footer
- **Programme (Owner Console → Founding Partners → Settings)**: name, description, status Draft/Active/Paused/Closed, places (default 10, editable, never below the number already enrolled), application switch and deadline, discount % and months, when the period starts (on approval, or with the next payment), eligible plans, whether it may combine with a plan's own promo price, what happens when a subscription lapses (keep, or suspend until renewed), referral reward settings, public wording, terms, announcement, badge text. Everything persists.
- **Eligibility**: only an active paid online subscription qualifies (never free or complimentary). Applying grants nothing; the owner approves or rejects; approval needs a free place (checked under a lock) and still-eligible billing. Suspend, reinstate, revoke (frees the place, removes recognition, voids unused rewards), enrol directly, edit discount dates, internal notes, per-partner history. Recognition and discount are separate: the discount ending never removes recognition.
- **Discount is a billing rule, not a price change**: computed in the database for the review screen, checkout and automatic renewals alike. Order: plan price → founding discount → referral reward → upgrade credit (minimum charge kept). A payment only gets the part of the discount that falls inside the discount window (an annual payment made near the start gets ~half). One enrolment per account (unique), the window is a snapshot, so plan changes never restart it and a second discount is impossible. Every discount is recorded in `partner_discounts`; payments now store the original price, discount and reward.
- **Referrals**: each partner has a code and link (`/register?ref=CODE`, a new route that opens the sign-up form). The code is remembered across sign-up and attached once. Rules: no self-referral (including shared outlets), one referral per account, account must be new (default 72 h) and unpaid, expires if unpaid (default 30 days). A referral counts ONLY after a payment that the server verified; a held-for-review payment does nothing. One reward per referral (unique), cap per partner, minimum payment, eligible plans, percent or fixed credit, expiry. Rewards apply to the partner's next payment and are consumed only when that payment succeeds.
- **Partner experience**: new "Founding Partner" page for outlet owners (invitation with live counter and Apply, then badge, benefits, discount dates and days left, referral centre with copy button and stats, feedback centre with owner replies, announcements). Plan page shows original price → discount → next payment; payment review and receipts show the discount lines.
- **Owner Console → Founding Partners**: Partners table (organisation, logo, contact, plan, status, applied/approved dates, founding status, discount window, referrals, account status; confirmations for sensitive actions), Feedback (status, public reply, private note), Analytics (counts and simple bars), Settings.
- **Public page** `/partners`: counter "04/10", benefits, eligibility, terms; when full the button becomes the owner-editable "currently full" message. Reserved as an outlet address.
- **Footer**: one shared `#appfoot` element outside every view (organisation and Owner Console pages). Text, on/off and website address are Owner Console settings. With an address it opens in a new tab (`noopener`); without one the text is shown unlinked. **No Eclectic Visuals address exists anywhere in the project, so none was invented: enter it in Console → Founding Partners → Settings → Footer attribution.**
- Daily job also runs `founding_sweep`: expires rewards and stale referrals, applies the lapse rule, reminds 14 days before a discount ends and when it has ended.
- Database: `migrate-1.14-to-1.15.sql` (also schema.sql, grants.sql, verify-database.sql): 9 new tables (RLS on, no direct access), triggers on payments, replaced `billing_quote_calc`, `billing_start_checkout`, `billing_due_charges`, `my_billing`, `reserved_outlet_slugs`. Audit log uses `founding.*` actions.
- Tests: `founding-selftest.sql` (64 checks, real PostgreSQL 16, migrated and fresh), `tests/founding_e2e.py` (51), page checks in `tests/public_site.js`, `tests/mock-founding.js`.
- **Moved**: trials and promo codes are now 1.16.0; pagination stays 1.13.1.
- **Not verified**: the reward-then-payment loop with real Paystack; the terms text is a draft and needs legal review.
## 1.14.0 — Money rules: proration, optional automatic renewal, remove card
- **Proration on upgrades**: the paid time you have not used is taken off the new plan's price; the review screen shows plan price, credit and "To pay today". Same database function prices the checkout, so screen and charge cannot differ. Credit is capped so the charge is never below ₦100; credit beyond that is not carried over (the screen says so). Receipts show plan price, credit and amount paid.
- **Optional automatic renewal**: an unticked-by-default "Renew automatically with this card" box at checkout (card only). The saved card (brand, last 4 shown; key never sent to a browser) renews through Paystack `charge_authorization` from the daily job, 24 hours before the plan ends, at the plan's price (or the scheduled lower plan's price). Each charge is verified with Paystack and amount-checked by the database like any payment. A decline is reported by email and in the app and retried on the next days, up to 3 times, then automatic renewal switches off. Cancelled plans are never charged. Earlier unanswered charges are checked with Paystack first, so a missed webhook cannot cause a double charge.
- **Plan page**: shows the saved card, "Automatic renewal on", Turn off / Turn on, Remove saved card. Removing deletes the card here and has Paystack deactivate it (also when an account is deleted). Reminders for automatic accounts say the date and amount.
- Public pages (pricing, terms, privacy, refunds, help) updated to describe automatic renewal and proration honestly.
- Database: `migrate-1.13-to-1.14.sql` (also in schema.sql, grants.sql, verify-database.sql): `subscriptions.auto_renew/auto_renew_failures/next_charge_try`, `payments.auto/credit_kobo/save_card`, tables `payment_methods` and `payment_methods_retired` (row security, no policies), functions `billing_quote`, `billing_credit`, `billing_quote_calc`, `billing_set_auto_renew`, `billing_remove_method`, `billing_save_method`, `billing_due_charges`, `billing_charge_failed`, `billing_pending_auto`, `billing_retired_*`; `billing_start_checkout` gains an optional third argument (the two-argument version is replaced); `billing_confirm_payment`, `my_billing`, `notifications_sweep` extended.
- Tests: `autorenew-selftest.sql` (40 checks, real PostgreSQL 16, migrated and fresh), `tests/autorenew_api.js` (19), `tests/autorenew_e2e.py` (22); `billing-selftest.sql`, `billing_e2e.py` updated for prorated upgrades; all older suites rerun.
- **Not built**: trials and promo codes (1.15.0); pagination (1.13.1); Paystack Direct Debit; "mark bank transfer received".
- **Not verified**: a real Paystack `charge_authorization` (test or live). See SETUP-v1.14.0.md for the 10-minute test.
## 1.13.0 — Launch readiness: email, notifications, account tools, public pages
- **Notifications**: a bell/inbox (new menu item, unread badge) for payment received/failed/under review, renewal reminders (7, 3 and 1 day), plan ending, grace, plan ended, assignments and a welcome. The inbox is the source of truth; important ones are also emailed. Receipts are always emailed; reminders and assignment emails can be switched off.
- **Email through your own domain** (`lib/mailer.js`, Resend, provider-independent): receipts go out right after a verified payment; the rest are queued, capped at 90 a day (free Resend allows 100), receipts first, retried up to 3 times, dropped after 3 days instead of arriving late.
- **Daily job** `api/cron-reminders.js` (Vercel Cron, `CRON_SECRET`): makes the day's reminders (Lagos dates, skips the complimentary Founding plan, each event once) and sends waiting emails.
- **Account tools** on My Profile: download my data (JSON) and delete my account (type DELETE). Owners of outlets and platform owners are refused; outlets are never auto-deleted. Deletion is audit-logged; payment records are kept without the account link.
- **Public pages**: `/pricing` (live from your plan data, naira), `/terms`, `/privacy`, `/refunds`, `/help`, linked from the platform page and the app. Legal pages are a **draft** until `LEGAL_REVIEWED=yes`.
- **Optional Turnstile CAPTCHA** on sign-in, sign-up and reset (`CAPTCHA_SITE_KEY`).
- Custom-domain checklist and email DNS in SETUP-v1.13.0.md.
- Database: `migrate-1.12-to-1.13.sql` (also in schema.sql, grants.sql, verify-database.sql): `notifications`, `notification_prefs`, `notify*`, `my_notifications`, `mark_notifications_read`, `set_notification_prefs`, `notifications_sweep`, `notifications_claim_email`, `notifications_email_result`, `export_my_data`, `delete_my_account`, `public_plans`, `platform_email_status`; more reserved outlet addresses (refunds, cookies, legal…). `billing_confirm_payment` now also records notifications; its payment logic is unchanged.
- Tests: `notifications-selftest.sql` (31 checks, real PostgreSQL 16, on migrated and fresh databases), `tests/notify_api.js` (18), `tests/notify_e2e.py` (21), page checks added to `tests/public_site.js`; all older suites rerun. The contributor menu test now expects the Notifications item.
- **Not built / next**: pagination of long lists (planned 1.13.1); automatic re-charging, remove saved card, proration (1.14.0); trials and promo codes (1.15.0); browser push; scheduled publishing; "mark bank transfer received" admin action.
- **Not verified**: real Resend, Turnstile, Vercel Cron, Paystack.
## 1.12.0 — Billing with Paystack
- **Choose, pay, renew, cancel** on the Plan page: a review step (price, what happens, no hidden charges), then Paystack's own checkout. Starter and Pro, monthly or annual, at the prices in the plan table (promo prices respected). Prices are read from the database; the browser cannot set an amount.
- **A payment is believed only by the server.** `api/billing.js` (checkout, verify) and `api/paystack-webhook.js` (signed webhook) ask Paystack about the reference themselves; the database (`billing_confirm_payment`) then checks amount and currency against what it recorded at checkout, and applies each payment once (replays are harmless). A browser "success" page or a webhook body alone can never activate a plan.
- **Statuses and rules:** Free, Pending, Active, Past due, Cancelled, Expired, Suspended. Upgrade applies after payment (a fresh period from payment; unused time is not credited). Renewing early adds time to the end of the current period. Downgrade is scheduled and applies when the paid period ends. Cancel keeps the plan to the period's end (no grace). A period that ends without renewal gets 7 days' grace, then Free limits apply; nothing is ever deleted.
- **Payment history and receipts** (receipt numbers MED-000001…, printable) in the customer's Plan page; the Owner Console has a **Payments** tab: setup status, revenue, failed/not completed, "needs a check" (amount mismatch), CSV, recent server events. Console account grants (1.10) still work and are audited; complimentary access cannot be bought over or cancelled by accident. Payment actions are written to the audit log.
- **Not built (decided):** automatic card re-charging (renewal is manual: there is a Renew button and a clear end date; Paystack subscriptions/charge-authorization is a possible 1.13 step), Google Pay (not enabled; Paystack is the only gateway), trial periods, promo codes, proration, invoices/tax, email or push reminders (the Plan page shows the dates).
- Database: `migrate-1.11-to-1.12.sql` (also in schema.sql, grants.sql, verify-database.sql): tables `payments`, `billing_events`, `billing_secrets`; subscriptions gain `pending_plan_id`, `pending_cycle`, `cancelled_at`, `last_payment_id`; `account_plan_id` now honours cancel and scheduled downgrade. New `supabase/billing-selftest.sql` (30 checks, rolls back).
- Tests: `node tests/billing_api.js` (42: signatures, tamper, replay, wrong amount, wrong secret), `python3 tests/billing_e2e.py` (28 UI checks against the simulated server), `billing-selftest.sql` on real PostgreSQL 16 from a v1.3.2 database through every migration.
- **Not verified:** a real Paystack account (test or live), the real webhook delivery and the exact raw-body behaviour on Vercel. Do the test-mode run in SETUP-v1.12.0.md before going live.
## 1.11.1 — Fix: database check for photo uploads, and the 1.10.1 migration fix restored
- `verify-database.sql` reported **false** for "photo uploads are checked against the outlet storage allowance". Not a database fault: 1.11.0 moved the allowance check from the storage policy (`storage_ok`) into `request_upload()`, and the policy now only accepts files registered through it (`media_registered`). The check now looks for the 1.11 policy.
- The 1.11.0 package was built from 1.10.0 files and lost the 1.10.1 fix, so `migrate-1.9-to-1.10.sql` failed again with `42804 ... current_period_end ... timestamp with time zone but expression is of type text`. Restored (`null::timestamptz`) in that file and in `schema.sql`.
- Run on PostgreSQL 16 from a v1.3.2 database: every migration to 1.11 (each of the last two run twice), grants, verify-database (211 checks, 0 false), plans-selftest (13 pass), storage-selftest (8 pass), and a fresh schema.sql install. Cloudflare R2 itself is still untested.
## 1.11.0 — Storage service and Cloudflare R2
- Every image upload is now validated by the database (JPEG, PNG, WebP, GIF, SVG; up to 10 MB), counted against the outlet's plan allowance before upload, and stored once per outlet (identical pictures are reused). Large photos are shrunk to 2000 px.
- Cloudflare R2 support: the owner chooses where new photos go. Uploads use short-lived signed links made by a small server function; the R2 secret never reaches the browser.
- Owner Console, Storage: provider settings, a three-step move of existing photos to R2 (copy, point saved references at R2, delete old copies), unused-file finder, usage by provider, plan and outlet, and a log of upload problems.
- Every stored file now has a record (provider, path, size, uploader, date).
- Database: `migrate-1.10-to-1.11.sql`, `storage-selftest.sql`. Setup: SETUP-v1.11.0.md. The SQL was exercised in 1.11.1; real R2 has not been.
## 1.10.0 — Plans, usage limits and template access
- **Plans**: Free, Starter and Pro (prices, limits, features and template access are all editable data in the Owner Console, not code), plus a hidden complimentary **Founding** plan. Everyone who already owned an outlet, and every platform owner, is placed on Founding so nothing they use is limited. New accounts start on Free.
- **Limits enforced by the database**: outlets you own, contributors per outlet (invitations count), stories per month, graphic exports per month, Frontpage editions per month, storage per outlet. Editing existing content is never blocked; nothing is deleted when a plan changes.
- **Templates by plan**: News styles 3 / 12 / all, Frontpage styles 2 / 12 / all, and the Studio families get the same share of layouts (15 and 52 of 84). Locked templates stay visible with a 🔒 and an upgrade prompt, cannot be opened, saved or exported. Brand Kit is Basic (name, one logo, colours) or Full (alternative logo, fonts, tagline, contact details). Assignments and the Editor role follow the plan too.
- **Plan & usage** page (new menu item): current plan, this outlet's usage bars, what is included, and the plan comparison. Upgrade prompts name the next plan.
- **Owner Console**: new Plans, Templates (matrix with "fill by share"), Accounts (assign a plan, complimentary access, per-account overrides; a reason is required and logged), Usage and Storage tabs; each outlet page shows its plan and can override allowances. Every change is written to Activity.
- Database: `supabase/migrate-1.9-to-1.10.sql` (one transaction, safe to re-run), `plans-selftest.sql` (rolls itself back). **Not yet run against a real database** (see SETUP-v1.10.0.md).
- No payments yet: plans are assigned by the owner until online payment arrives (planned 1.12.0).
## 1.9.0 — Assignments, schedule, profile and contributor desk
- **Assignments** (new menu item; "My Assignments" for writers). Editors and owners create assignments with a title, brief, category, priority, writer, deadline and a note. Leave the writer empty to put it on the **pitch board** for any writer to claim.
- Writers accept, decline (with a reason) or claim assignments, then use "Write the story", which opens a new story pre-filled from the assignment. Saving links the story; submitting it marks the assignment *submitted*; an editor publishing it marks it *done*. Editors see a **Team workload** table (active, overdue, in review, published in 30 days).
- **Publication schedule** (new menu item for everyone, also in local-only mode): month calendar of planned stories, published stories and assignment deadlines; pick a day to plan a story or remove its date; "Due to publish" and "Ready but no date" lists. Stories have a new optional **Planned publish date**. Mediary does not publish automatically at that time; the date is the plan.
- **Dashboard**: editors get a "Today's desk" card (due to publish, waiting for review, overdue and declined assignments, pitch board). Writers get a new **contributor home**: their stories by status, editor's change requests, assignments and deadlines.
- **My Profile**: name, beat or role, default byline (pre-fills new stories), short bio, change password, and your own activity numbers.
- Database: `supabase/migrate-1.8-to-1.9.sql` adds `assignments`, `stories.planned_date`, `profiles.bio/beat/default_byline` and the `respond_assignment` function. Writers can only answer their own assignments through that function; they cannot edit titles, deadlines or other people's rows. Visitors cannot reach any of it. `schema.sql`, `grants.sql` and `verify-database.sql` are updated.
- The app keeps working before the migration is run: stories sync as before, and the new screens say exactly which step is missing.
- Known limit: assignments are read online (a saved copy opens offline, read-only). If a story is submitted while offline, its assignment catches up the next time the writer opens My Assignments.

## 1.8.5 — Frontpage PDF and 1+3 shortcut
- The Frontpage: "⬇ PDF" downloads the front page as a one-page PDF in the chosen size (portrait, story, square or landscape proportions).
- "Layout shortcut: 1 lead + 3 stories" sets the original Frontpage structure in one click (keeps the lead and picks up to 3 supporting stories, topping up from eligible stories).
- `exportPdf` now sizes the page to the artwork; A4 documents are unchanged. No database change.

## 1.8.4 — Per-template sizes, A4 documents
- A template can now offer only the sizes that suit it (`sizes` option on `defineLayout`). Templates without it keep the four image sizes.
- New A4 page size (210x297 mm). Press releases, rejoinders and memos are A4 only; their gallery cards show at A4 and the editor shows a fixed A4 size.
- A4 templates download as a one-page A4 PDF (and optionally as an image); "All 4 sizes" is hidden for them. Old saved statement graphics reopen at A4.
- No database change.

## 1.8.3 — Statements & memos
- New Studio family "Statements & memos": Press release, Rejoinder and Memo, three designs each (9 layouts x 4 tones = 36 templates; Studio now 336).
- Standard structures. Press release: FOR IMMEDIATE RELEASE, dateline, headline, body, key points, media contact and ###. Rejoinder: the statement being responded to, our position, numbered points, closing, signature and date. Memo: TO / FROM / DATE / REF block, subject, body, action items.
- Layouts: Press release (Classic, Sidebar, Banner); Rejoinder (Point by Point, Claim vs Response, Formal Letter); Memo (Classic, Boxed, Sidebar). Square and Landscape use two columns.
- Fields are relabelled per document (e.g. "Dateline (city)", "Statement responded to", "To", "Action items") via a new per-layout `labels` option. Existing Press Statement and Formal Notice layouts are unchanged. No database change.

## 1.8.3 — Statements & memos
- New Studio family "Statements & memos": Press release, Rejoinder and Memo, three designs each (9 layouts x 4 tones = 36 templates; Studio now 336).
- Standard structures. Press release: FOR IMMEDIATE RELEASE, dateline, headline, body, key points, media contact and ###. Rejoinder: the statement being responded to, our position, numbered points, closing, signature and date. Memo: TO / FROM / DATE / REF block, subject, body, action items.
- Layouts: Press release (Classic, Sidebar, Banner); Rejoinder (Point by Point, Claim vs Response, Formal Letter); Memo (Classic, Boxed, Sidebar). Square and Landscape use two columns.
- Fields are relabelled per document (e.g. "Dateline (city)", "Statement responded to", "To", "Action items") via a new per-layout `labels` option. Existing Press Statement and Formal Notice layouts are unchanged. No database change.

## 1.8.2 — Occasions & greetings flyers
- New Studio family "Occasions & greetings": Independence, Welcome back to school, New Year, Christmas, Congratulations and Birthday, three designed layouts each (18 layouts x 4 tones = 72 templates; Studio now has 300).
- Each occasion has its own festive palette; the tone (Dark / Light / Brand / Ink) switches the page between deep colour, paper, brand colour and near-black. Logo, footer, QR and contacts still come from the Brand Kit.
- All layouts adapt to Portrait, Story, Square and Landscape. Photo layouts (Independence arch, school photo wave, congratulations portrait, birthday photo) accept a photo; the rest work without one. New Year numerals and the birthday age badge use the "Big figure" field.
- Existing Festive Greeting, Photo Greeting and Congratulations layouts in Announcements & promo are unchanged. No database change.

## 1.8.1 — News graphics: 20 styles
- 10 new news-graphic styles (ids 10–19): Broadsheet Column, Bold Block, Sidebar, Quote Card, Photo Frame, Clean White, Roundel, Cover Story, Dispatch, Daily Date. Three sit on light paper.
- News graphics now have 20 styles, matching The Frontpage. Existing graphics and styles 0–9 are unchanged.
- No database change.

## 1.8.0 — 2026-12-13
**Frontpage: 20 styles, number switch, default icon** (first part of the design-polish list).
- Five new **newspaper-front styles** (15-19) that follow the page structure of traditional print fronts, using your own masthead and colours (no real newspaper's name or logo is copied): Daily Tabloid, Broadsheet, Sunday Front, Banner Front, Gazette. The Frontpage now has 20 styles x 4 tones x 4 sizes.
- **Story numbers on/off:** a "Show story numbers" switch in the Frontpage editor; it applies to every style.
- **Default icon:** until an outlet attaches its own logo, a Frontpage footer shows the Mediary icon and the outlet name.
- Still queued from your list (next releases): news templates to 20, flyer redesign (Independence, back to school, New Year, Christmas, congratulations, birthday; 3 styles each), press release / rejoinder / memo styles, Frontpage PDF.
## 1.7.0 — 2026-12-13
**Owner Console** — a dashboard for the platform owner (people with platform-owner access only).
- Overview: outlets, people, stories, graphics, sign-ups over 30 days, and a "needs attention" list (suspended outlets or people, outlets near a limit, outlets with no activity for 30 days).
- Outlets: search, sort, CSV; open any outlet to see its people and usage, **suspend or restore it** (with a reason the team sees), set **limits** (stories, people, saved graphics), choose which **Studio tones, families, individual layouts and Frontpage styles** it may use (with "Allow everything" and "Basic preset" shortcuts), and keep a private note.
- People: search, filter, CSV; suspend or restore a person; make or remove a platform owner.
- Activity: a log of every suspension, limit and permission change.
- Suspending an outlet or person is enforced by the database (row-level security), hides the outlet's public pages, and shows the team a clear screen. Limits are enforced by database triggers (editing existing items is never blocked). Tone/template choices shape the app's menus and are not a security boundary.
- The owner can open the console even without belonging to an outlet. Last-seen is recorded per person.
- **Database: run supabase/migrate-1.6-to-1.7.sql**, then verify-database.sql.
## 1.6.0 — 2026-12-13
**The Frontpage** replaces the earlier bulletin.
- One front page = 1 lead + 2 to 9 supporting stories, drawn in **15 styles**, 4 tones (Dark, Light, Brand, Ink) and all 4 Studio sizes (Portrait, Story, Square, Landscape). Layouts adapt to the number of stories chosen.
- Styles 0-9 are the ten Frontpage looks (same ids and names) rebuilt to adapt to story count and size: Classic, Breaking Redline, Editorial Prime, Global Desk, DataPoint, Frontline, Spotlight, Newsflash, Statement, Polaroid. They are re-creations, not pixel copies of the old 1149x1369 designs. New styles 10-14: Mosaic, Rundown, Magazine Cover, Split Page, Text Wire.
- Editor: style gallery with live thumbnails, tone and size buttons, headline override and photo adjust per story, move up/down, download this size or all 4 sizes, save to the Library.
- The nav item is now "The Frontpage"; the toggle on each story reads "Include in The Frontpage" (same stored setting). Existing drafts carry over.
- Saved Frontpage graphics are kept and still download with the original engine. "Edit / regenerate" on one opens it in The Frontpage with the same style, stories and date.
- New graphics kind `frontpage`. **Database: run supabase/migrate-1.5-to-1.6.sql** (widens the graphics kind check), then verify-database.sql.
## 1.5.3 — 2026-12-13
Graphic Studio: Announcements & promo family (80 templates). Studio now has **228 templates** (57 layouts x 4 tones) in four families, each at four sizes.
- 20 layouts x 4 tones. Notices: Formal Notice, Bold Announcement, Notice Banner, Advisory Card, Press Statement. Events: Event Poster, Date Block, Event Ticket, Event Overlay, Invitation. Hiring: Hiring Bold, Job Card, Vacancy List. Promo: Big Offer, Product Spotlight, Advert Split, Coupon. Greetings: Festive Greeting, Photo Greeting, Congratulations.
- New fields: Date & time, Button / call to action, Contact line. Call-to-action buttons and contact lines are drawn consistently across layouts.
- No database change (no migration needed).
## 1.5.2 — 2026-12-12
Graphic Studio: Sports, business & politics family (64 templates; Studio now has 148).
- 16 layouts x 4 tones. Sports: Score Hero, Score Split, Match Preview, Result Photo, Star Player, League Table. Business: Market Figure, Rates Board, Business Headline, Stat Card, Bar Chart. Politics and general: Election Result, Face-off, Decision Stamp, Live Timeline, Key Numbers.
- New fields: team/side A and B, scores or percentages, status/stamp, venue, big figure + label + change (green up / red down arrows), and a Rows box (one item per line, separated by |). Templates that need rows start with an example so the format is obvious.
- On landscape the label moves to the top right, giving the content more height.
- No database change (no migration needed).
## 1.5.1 — 2026-12-12
Graphic Studio: Quotes & people family (44 templates; Studio now has 84).
- 11 new layouts x 4 tones: Classic Quote, Portrait Quote, Split Quote, Overlay Quote, Bold Quote, Editorial Quote, Profile Card, Lower Third, Tribute (monochrome oval portrait), Appointment, Interview.
- New fields (Quote, Name, Role / title, Dates) appear in the editor only for templates that use them; switching layout swaps the fields and the default label.
- Gallery has a Family filter; layouts are grouped by family.
- Name/role blocks reserve their exact height so long titles never collide with the quote.
- No database change (no migration needed).
## 1.5.0 — 2026-12-12
Graphic Studio and Brand Kit v2 (stage 1: the engine and the News core family).
- New **Graphic Studio** page: 40 templates (10 layouts x 4 tones: Dark, Light, Brand, Ink), each adapts to four export sizes: Portrait 4:5 (1080x1350), Story 9:16 (1080x1920, keeps clear of app overlays), Square 1:1 (1080x1080), Landscape 16:9 (1920x1080).
- Gallery with live thumbnails in your brand, filter by layout / tone, preview with a chosen story. Editor with layout, tone and size switching, fill-from-story, photo zoom/pan, QR/handle/byline toggles, readability warnings.
- Download this size or **all 4 sizes** at once; Save to Library (new kind `studio`, versions kept, reopen from the Library).
- **Brand Kit v2** (Brand Settings): dark ink and light surface colours, social handle, corner style (sharp/soft/round), Studio export quality, and a live readability check of the four tones. All existing brand keys are unchanged (public site unaffected).
- News Manager: a Studio button on each story row.
- Database: `graphics.kind` now accepts `studio` (migrate-1.4-to-1.5.sql, schema.sql, verify-database.sql updated).
- Tests: tests/studio_render.py (40 templates x 4 sizes x 3 content cases), tests/studio_app.py (gallery, editor, save, library).
## 1.0.0 — 2026-12-09
Initial MVP: dashboard, News Manager, graphic editor, Frontpage generator, Graphics Library, Brand Settings, 6 styles x 2 formats, offline QR, IndexedDB storage with JSON backup.

## 1.1.0 — 2026-12-10
Cloud accounts and sync (Supabase).
- Sign up / sign in / forgot and reset password; roles: reader, staff, admin (first account is admin). Readers cannot enter the newsroom.
- Admin Team page to change roles.
- Two-way cloud sync of stories, graphics, Brand Settings and the Frontpage draft; photos and logos in cloud storage; offline queue; deletes propagate.
- One-time upload of existing local data on first sign-in.
- Per-story "Read More opens: our site article page / external link"; stable article slug; Brand Settings > Public site address.
- Database schema with row-level security (supabase/schema.sql), tested for admin/staff/reader/anonymous access.

## 1.2.0 — 2026-12-10
Mediary: the platform becomes multi-outlet. The first outlet is now one among many.
- Product renamed **Mediary** (title, sign-in, sidebar). Logo slot ready: drop the file at `src/assets/mediary-logo.png|svg|webp|jpg` and rebuild (text wordmark until then).
- Any media outlet can create an account and its own **outlet**: separate newsroom, team, brand settings, stories, graphics and Frontpage draft. Outlets cannot see each other's drafts or data.
- Outlet roles: **admin** (manages team) and **editor**. Invite people by email (they sign up or sign in with that email, then Join). Role changes, remove, leave; an outlet always keeps one admin.
- Outlet switcher in the sidebar; last-used outlet reopens automatically; each outlet has its own offline store in the browser.
- Cloud data, photo folders and sync are scoped per outlet (`org_id`). The first account is the platform admin.
- Default branding is generic: logo wordmark and "… UPDATE" label come from the outlet name; no Mediary contacts/links baked in. Graphics saved before 1.2 keep their original look.
- Existing local data can be copied into a new outlet when you create it.
- Schema v1.2 plus `migrate-1.1-to-1.2.sql` (moves v1.1 data into an outlet called "Mediary"; staff become editors, admins stay admins).
- Removed: the reader "Staff access only" screen (reader accounts return with the public site).

## 1.3.0 — 2026-12-10
Mediary identity, outlet roles and the story review workflow.
- Product name is **Mediary** (earlier notes say "Mediatry", a typo). Real logo from the brand guide on the sign-in screen, sidebar and browser tab; tagline MANAGE. CREATE. PUBLISH.; interface accent is now Mediary violet. Outlet branding inside graphics is unchanged.
- Roles are now **Owner / Editor / Contributor** (old "admin" becomes owner). Owners manage the team and roles; editors review, publish, edit brand and invite contributors; contributors write and submit their own stories.
- Story statuses: Draft, Pending review, Approved, Published, Archived. Submit, withdraw, approve, request changes (with a note the writer sees), publish, archive, restore. Status history per story.
- New story fields: tags, SEO title and description, Frontpage eligibility, private verification notes (stored in a separate team-only table), author.
- News Manager: status and author filters; contributors see "My Stories". Contributor menu: My Overview, My Stories, Graphics Library.
- Database: contributors cannot publish or approve, cannot edit once a story leaves draft/pending, cannot change brand settings; private notes never reach the public.
- `migrate-1.2-to-1.3.sql` + schema v1.3. Tests: 60 browser checks (two outlets, four roles) and 30+ database permission checks.
- Fixes found while testing: story history recorded against the wrong snapshot; the app no longer signs you out when a data request fails.

## 1.3.1 — 2026-12-11
Fix: "permission denied for table stories" when syncing.
- Some Supabase projects do not give new tables to the API roles automatically. `schema.sql` now grants exactly the access each role needs (row-level security still decides which rows). Added the one-off `fix-grants-v1.3.1.sql`.
- My earlier database tests ran with automatic grants switched on, which hid this. Tests now run on a locked-down database that reproduces the error without the grants (40 failures) and passes with them.

## 1.3.2 — 2026-12-11
Fixes and brand colours from the logo.
- **Fix: QR code never appeared on news graphics.** The QR function and the six styles passed their arguments in a different order (present since 1.0.0), so the code was drawn off-canvas while the "FOLLOW US" tag still showed.
- **Layout:** the Read More button and QR code now sit on one row above the footer in all six styles, with a "SCAN TO READ" caption, a larger white plate and a proper quiet zone, so the QR no longer overlaps the footer or the button. Summary blocks were resized to make room.
- Fix: Global Desk byline was off-centre and crowded the summary; Editorial Prime no longer draws the summary bar when there is no summary.
- **Brand Settings: colours from your logo.** After uploading a logo (or pressing "Find colours in my logo") Mediary reads the logo's main colours and lists them. Nothing changes until you choose a role (Primary, Secondary, Accent, Background) for each colour, or press "Apply suggested set". Background uses a dark version so white graphic text stays readable; a warning shows if a very light Primary is chosen.
- New test: tests/graphics_qr.py (QR drawn in every style, clear of the footer).

## 1.3.2 — 2026-12-11
QR fix and brand colours taken from the logo.

## 1.4.0 — 2026-12-11
Public newsroom: anyone can read an outlet's published stories without signing in.
- Pages (server-rendered, no JavaScript, mobile-first, in each outlet's own colours, fonts and logo): outlet homepage `/<outlet>` (lead story + grid, "Older stories" paging), category page `/<outlet>/category/<section>`, story page `/<outlet>/story/<slug>` (photo, byline, date, source, tags, related stories, share links, SEO title/description, share-card and NewsArticle data).
- "Read More" / QR codes now open `<site address>/<outlet>/story/<slug>`; stories set to an external link still send the Read More button to that link, and their public page shows a "Continue on …" button. Old graphics with `/article/<slug>` links keep working (redirected when the slug is unambiguous).
- Vercel: `vercel.json` (clean URLs, app moved to `/app`), one function `api/site.js`, edge caching (2 min, then serves stale while refreshing), security headers and a CSP that blocks all scripts. `/` is a small Mediary page.
- Only published stories are public. Visitors use the publishable key and the database now lets them read only named columns: no author account ids, no internal fields, never `story_private`, never the Frontpage draft.
- Outlet addresses are now web addresses, so names like `app`, `api`, `admin`, `www` are reserved (existing outlets using one are reported by the migration, not changed).
- Story photos are resized to 1600px and saved as JPEG (~80%) before upload; uploaded files are cached by browsers for a year (file names are content hashes).
- App: "Your public newsroom" card on the Dashboard, "View ↗" buttons for published stories, site-address hint shows the outlet path.
- Database: `migrate-1.3-to-1.4.sql`, schema v1.4.0 (reserved addresses, anon column grants, two partial indexes), `verify-database.sql` (read-only live check, 111 checks), `grants.sql` refreshed.
- Tests: `tests/public_site.js` (74 checks: routing, privacy, hostile content, caching), `tests/db_test.sh` (real PostgreSQL, 48 checks x 2 project modes), `tests/public_app.py` (app + public site in Chrome). Earlier suites still pass (60 + QR).
- Not live-tested (no network in the build sandbox): real Supabase and real Vercel. See SETUP-v1.4.0.md.

## 1.4.1 — 2026-12-11
- Outlets no longer need their own domain: when "Public site address" is empty, links, QR codes and the Dashboard card use the address Mediary is served from (for example your-project.vercel.app), so every outlet is at <that address>/<outlet>. Entering an own domain still overrides it. (Not used on localhost or when opened from a file.)

## 1.4.2 — 2026-12-11
- New outlets start with the Mediary logo as their logo (Brand Settings preview and every graphic) instead of a plain text wordmark, until they upload their own. Nothing is uploaded or stored for it, so existing logos and sync are unchanged.
- Public site address default (from 1.4.1) confirmed: no custom domain means the address Mediary is deployed on.

## 1.4.3 — 2026-12-12
- Default brand colours are now Mediary's (violet #7a2cf5, navy #0a1330, white, deep navy background #060b1f) for new outlets, for "Reset to Default", and for the public site of an outlet that has not set a brand yet. Outlets that already saved their colours keep them.

## 1.4.4 — 2026-12-12
- Reverses the logo part of 1.4.2: an outlet without a logo uses its own outlet-name wordmark again (in Brand Settings, graphics and the public site), never another brand's logo. The Mediary default colours from 1.4.3 stay.

## 1.4.5 — 2026-12-12
- News graphics now have 10 styles instead of 6. New: 6 Spotlight (big photo + bold colour headline card), 7 Newsflash (full-bleed photo, headline on the image, ticker strip), 8 Statement (slim diagonal photo banner, huge text-first headline, good when the photo is weak), 9 Polaroid (tilted photo print with tape, centred headline). All use the outlet's own logo or wordmark, colours, fonts, QR, footer and contacts, and adapt text to long or short headlines.
- Frontpage keeps its 6 styles (The Frontpage in 1.6.0 will bring its own set). Saved graphics are untouched.
- Test: tests/templates_render.py renders all 10 styles with short, long and no-photo content on two brands.

## 1.4.6 — 2026-12-12
- Frontpage bulletin now has 10 styles instead of 6. New: 6 Spotlight (wide lead photo, colour headline card, supporting stories as photo rows), 7 Newsflash (full-bleed lead, ticker strip, numbered updates), 8 Statement (huge text-first headline beside a slanted photo), 9 Polaroid (tilted photo prints with tape). They adapt to the lead plus 1, 2 or 3 supporting stories, and to missing photos or a missing lead.
- Saved bulletins are untouched. The Frontpage in 1.6.0 will be a separate feature.
- Test: tests/templates_render.py renders all 10 Pulse styles for full, long, partial, lead-only, no-photo and no-lead cases on two brands.
