# Mediary handoff — v1.22.0 (paste into a new chat)

## What it is
Mediary (MANAGE. CREATE. PUBLISH.): multi-tenant newsroom + graphics app. Single-file vanilla HTML/CSS/JS. `node build.js` concatenates `src/*.js` (order set in build.js) into `dist/Mediary.html` (also `public/app.html`). Deployed on Vercel + Supabase. PulsePoint Media is one outlet; the user is also platform owner. Timezone Africa/Lagos.

## Standing rules
- Give a commit message with EVERY piece of work and bump the semantic version per feature. Commit messages end with:
  `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: <session url>`
- Use ONLY the Supabase publishable key (project cxiwdmafwlojlebagsbx). NEVER ask for the service_role key or DB password.
- Preserve the design. No destructive migrations. Schema change = migration file + schema.sql + verify-database.sql + explicit GRANTs.
- Do not claim untested features. Deliver zips/files with SendUserFile; update project memory after each release.
- Deferred (do NOT build): WordPress, Blogger, YouTube thumbnails, AdMarket, live broadcasting, advanced audio/video, advanced audience analytics, custom domains, AI editorial tools, advanced billing.
- Sandbox has no network for installs; free plan (no scheduling/browser/computer control).
- Format rule from user: each template offers only the formats that suit it (e.g. documents are A4 only); do not force all image sizes on everything.

## Release state
1.22.0 launch hardening: lib/alerts.js (owner email alerts, daily check in api/cron-reminders), rate_limit_me on api/billing.js (429), outlet_export + 'Download everything (owner)' on Storage & backup, ops_digest, migrate-1.21-to-1.22.sql, ALERT_EMAIL env. Earlier: 1.21.0 support + visit counts; 1.20.0 landing/SEO/help; 1.19.0 server paging; 1.18.0 scheduled publishing.
1.5.x Graphic Studio; 1.6.0 The Frontpage; 1.7.0 Owner Console; 1.8.0 Frontpage 20 styles + number switch + Mediary default icon; 1.8.1 news graphics 20 styles; 1.8.2 Occasions family (72 templates); 1.8.3 Statements & memos (36); 1.8.4 per-template sizes + A4 + PDF export; 1.8.5 Frontpage PDF + "1 lead + 3" shortcut; 1.9.0 Assignments + pitch board, publication schedule (planned dates), contributor home, My Profile. Studio = 336 templates.

## Architecture notes
- Studio engine `src/studio.js`: template = layout x tone (dark/light/brand/ink). `defineLayout(family,key,name,blurb,{photo,uses,defaults,sample,tones,labels,sizes},draw)`; draw(d,g,P). Helpers sBg, sPhoto, sLogo, sLabel, sStack, sText, sLine, sRule, sPerson, sFooter. `g=studioGeo(d)` (u scale, land, tall, m, top/bottom/left/right). Sizes in `STUDIO_SIZES` (portrait 1080x1350, story 1080x1920, square, landscape 1920x1080, a4 1080x1527 `doc:true`). `studioSizesOf(t)`, `studioSizeFor(t,id)`; `sizeOf('studio',cfg)` coerces to the template's allowed size.
- `exportPdf(kind,cfg,brand)` in render.js writes a one-page A4 PDF (JPEG embedded). Editor shows "Download PDF (A4)" for doc sizes.
- Families: news, people, sbp, promo, occasion (`tpl-studio-occasions.js`), statement (`tpl-studio-statements.js`: pr-*, rj-*, mm-*). News "individual" graphics: `tpl-individual.js` + `tpl-individual2.js` (20 styles). Frontpage: `frontpage.js`, `app-frontpage.js` (20 styles).
- Owner Console (`app-console.js`) controls tones/templates/families per outlet (Ent.templateOk etc.).
- Tests (python + Playwright, headless Chrome, `--no-proxy-server`, block Google Fonts): tests/studio_app.py, console_e2e.py, templates_render.py, frontpage_app.py, graphics_qr.py, sync_e2e.py, public_site.js, db_test.sh; tests/mock-supabase.js. Expected counts: gallery 336; outlet B sees 84 of 336. studio_render.py is slow (>2 min).

## 1.9.0 notes
- `src/app-desk.js` (built before app-auth.js): `Work` store (assignments, online via Rest, copy cached in localStorage), views `viewAssignments`, `viewSchedule`, `viewProfile`, `viewContributorHome`, `deskCard`. Story form takes `#news/edit/new/<assignmentId>`; `Work.followStory` keeps an assignment in step with its story (pending->submitted, draft->accepted, published->done).
- DB: table `assignments` (RLS: editors manage; writers read own + unassigned), RPC `respond_assignment` (writers: accept/decline/submit/claim only), `stories.planned_date` (sent to the cloud only when set, so un-migrated outlets keep syncing), `profiles.bio/beat/default_byline` (column-level update grant).
- Tests added: tests/desk_e2e.py; db_test.sh has a 1.9.0 section (real PostgreSQL, both `locked` and `auto` modes). Mock server supports assignments, PATCH, respond_assignment.
- `route()` increments `App.tok`; async views that append after an await must check it.

## Known limits
- Assignments need a connection to change; offline they open read-only from a saved copy. A story submitted offline updates its assignment the next time the writer opens My Assignments.
- Schedule is a plan only: no automatic publishing at the planned time (would need a server job).
- No email or push notifications for assignments; no profile photo.
- A4 statement layouts leave empty space at the bottom with short sample text (fine for real, longer releases, but could be tuned).
- Very long headlines/points trigger the engine "too long… cut off" warning.
- Nothing has been run against live Vercel/Supabase from the sandbox.

## USER ACTION still pending
Run migrate-1.4-to-1.5.sql, migrate-1.5-to-1.6.sql, migrate-1.6-to-1.7.sql, then verify-database.sql in Supabase; redeploy on Vercel. 1.8.x needs no DB change. NEW for 1.9.0: also run migrate-1.8-to-1.9.sql, then verify-database.sql.

## Roadmap (next)
1. (1.9.0 done) Next: 1.10.0 Plans & entitlements (Free/Starter/Pro), audit logs
2. 1.11.0 Hardening: pagination, image optimisation, full QA, live Supabase/Vercel verification
Optional: tune A4 statement layouts to fill the page.

## 1.10.0 notes (plans, entitlements, limits)
- DB (`supabase/migrate-1.9-to-1.10.sql`, also appended to schema.sql/grants.sql/verify-database.sql): `plans`, `subscriptions`, `account_overrides`, `export_log`, `platform_config`; `organizations.owner_id`; `stories.created_at`/`graphics.created_at` (server time, set by trigger). Effective limits = plan < account override < outlet override (`organizations.limits`; -1 = unlimited). Functions: `account_plan_id`, `account_effective`, `org_effective`, `org_usage`, `template_allowed`, `plan_raise` (error hint `upgrade:<plan>` or `contact`), `record_export`, `my_entitlements`, `org_entitlements`, `platform_plans/save_plan/accounts/set_account/usage/storage/set_config`; `platform_outlets` now also returns plan, eff_limits, usage.
- Enforced in the database: owned outlets (create_organization), contributors + invitations, Editor role (collaboration), stories/month, Frontpage editions/month, template access on save and export, Studio/Frontpage/Assignments feature flags, Brand Kit basic vs full (logoAlt, fonts, weights, corners, tagline, whatsapp, email), storage (photo upload policy via `storage_ok`), exports/month (via `record_export`).
- First-time seed (run once, keyed on the `founding` plan existing): Free/Starter/Pro/Founding; every existing outlet owner and platform owner is granted the complimentary Founding plan (no limits). New accounts are Free.
- Template rate rule chosen by the owner: News styles 3/12/20, Frontpage 2/12/20 (of 20), other Studio families get the same SHARE of layouts per plan (15% / 60% / all, rounded up per family: 15 and 52 of 84 layouts).
- Client: `src/plans.js` (Ent extensions: `Ent.refresh`, `e()`, `lim`, `use`, `planLayoutOk`, `planStyleOk`, `upsell`, `exportGate`, `storyBlocked`), `src/app-plans.js` (Plan & usage page), `src/app-console-plans.js` (Plans, Templates, Accounts, Usage, Storage tabs). Locked templates are dimmed with a lock chip; every export goes through `exportBlob/exportPdf` -> `Ent.exportGate`. Without plan data (offline, not migrated) the app behaves as before.
- Tests: `tests/plans_e2e.py` (mock started with MOCK_PLANS=1; the mock re-implements the plan rules, it does not test the SQL).
- **NOT VERIFIED**: the sandbox had no PostgreSQL, so the 1.10.0 SQL has never been executed. First job next session / for the owner: run `migrate-1.9-to-1.10.sql`, `verify-database.sql`, `plans-selftest.sql` and `tests/db_test.sh` (which still needs a 1.10.0 section) on real PostgreSQL / a Supabase branch and fix anything they report.
- Known limits: exports are counted when the app asks the database (offline exports are allowed and not counted); deleting a story frees a monthly slot; storage is checked per new upload (one file may overshoot); analytics tiers are not implemented so they are not listed as plan features; no payments yet (1.12.0).

## 1.11.0 notes (storage service, R2)
- DB (`supabase/migrate-1.10-to-1.11.sql`, also in schema/grants/verify): `media_files` (one row per file: provider supabase|r2, path, legacy_path, sha256, size, status pending|ready|deleted), `media_errors`; `request_upload` (type/size/folder checks, plan storage allowance, de-duplication by fingerprint), `confirm_upload`, `media_for_signing`, `log_media_error`; storage upload policy now requires a registered file (`media_registered`); `org_storage_bytes` now sums `media_files`. Owner tools: `platform_media_to_move/mark_moved/rewrite_urls/legacy/legacy_done/orphans/delete`, `platform_storage` (extended), `platform_set_config` (adds media_provider, media_public_base). Existing Supabase photos are back-filled as records by the migration.
- R2 paths: `mediary/outlets/<outlet-id>/<folder>/<sha256>.<ext>`; moved legacy files keep their old folder under that prefix. Supabase paths: `<outlet-id>/<folder>/<sha256>.<ext>`. Folders: logos, news-images, graphics, frontpages.
- `lib/r2.js` (SigV4 presigner, verified against the AWS reference signature) and `api/media.js` (status, sign, confirm, migrate, delete; every call uses the caller's own token and asks the database). Env: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET.
- Client: `src/storage.js` (`Media`, `uploadDataUrl`: optimise >2000 px, fingerprint, request, put to provider, confirm; falls back to the old direct upload if the database lacks `request_upload`). `Media.isOurs` recognises Supabase and R2 addresses so saved images still load for editing (requires R2 CORS for GET). Console Storage tab: provider, move steps, unused files, by plan, errors.
- Tests: `node tests/media_api.js`, `python3 tests/storage_e2e.py` (the mock re-implements the SQL rules and fakes R2; neither proves the real SQL or a real R2 bucket).
- **NOT VERIFIED**: the 1.10.0 and 1.11.0 SQL on real PostgreSQL; real R2 (CORS, signing with region auto, public domain). Run `storage-selftest.sql` and try one real upload before moving photos.
- Gotcha for next session: never write `open(f,'w').write(open(f).read()...)` (it truncates the file first; this once emptied build.js).

## 1.12.0 notes (billing, Paystack)
- DB (`supabase/migrate-1.11-to-1.12.sql`, also schema/grants/verify): `payments` (kobo, status pending|success|failed|abandoned|review, unique reference, receipt_no), `billing_events`, `billing_secrets` (the shared secret, set once by the owner in the SQL Editor; never readable by anyone through the API). Functions: `my_billing`, `billing_start_checkout` (price from plan row; downgrade = scheduled, no charge), `billing_cancel`, `billing_resume`, `billing_confirm_payment(secret, ref, paid_kobo, cur, prov_status, chan, paid_when)` (secret-guarded, idempotent, amount-checked, granted to anon+authenticated because the server calls it as a visitor), `platform_payments`. `account_plan_id` replaced: cancelled = no grace; pending downgrade starts at period end.
- Server: `lib/paystack.js` (signature check: new `Paystack-Signature` t=…,v1=… over `t.body` with `PAYSTACK_WEBHOOK_SECRET`, or older `X-Paystack-Signature` HMAC-SHA512 of the raw body with the secret key; Initialize/Verify client), `lib/billing-core.js` (`settle(reference)`: ask Paystack, then the database), `api/billing.js`, `api/paystack-webhook.js` (bodyParser off for the raw body). Env vars: `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET` (optional), `BILLING_DB_SECRET`, optional `PUBLIC_APP_URL`.
- Client: `src/app-billing.js` (`Bill`: card, review modal, return-from-Paystack handler `handleReturn()` called at the end of `openOutlet`, receipts); Plan page and Console Payments tab (`conPayments` in app-console-plans.js).
- Renewal is MANUAL by design (no card tokens stored). Next possible: 1.13.0 hardening (pagination, QA with two real accounts, live Paystack/R2/Supabase), reminders, auto-renew via Paystack charge-authorization.
- Tests: billing_api.js, billing_e2e.py, billing-selftest.sql. The mock server's billing functions copy the SQL rules (MOCK_BILLING=1); the SQL itself is proven only by billing-selftest.sql.
- **NOT VERIFIED**: a real Paystack account; raw-body behaviour of Vercel for the webhook (if signatures are rejected there, the customer's return page still activates via verify, and the Console shows setup status).
- Open questions left for the owner: Google Pay (not built), trial period, promo codes, whether to add card auto-renew.

## 1.13.0 notes (launch readiness)
- New: `lib/mailer.js` (Resend), `api/cron-reminders.js` (daily, CRON_SECRET), `api/config.js` (public support/captcha settings), `lib/site-pages.js` (pricing/terms/privacy/refunds/help; explicit vercel.json rewrites BEFORE the `/:outlet` rewrite), `src/app-notify.js` (`Notif`, `Site`, `Captcha`, `viewNotifications`, `yourDataCard`).
- DB: notifications table has RLS with no policies; everything goes through SECURITY DEFINER functions. Email queue functions and the sweep are guarded by the shared billing secret (`billing_secret_ok`). `delete_my_account` refuses outlet owners and platform admins.
- Env added: RESEND_API_KEY, EMAIL_FROM, EMAIL_REPLY_TO, CRON_SECRET, SUPPORT_EMAIL, SUPPORT_WHATSAPP, COMPANY_LEGAL_NAME, COMPANY_ADDRESS, LEGAL_REVIEWED, CAPTCHA_SITE_KEY, EMAIL_DAILY_CAP (optional).
- Defaults agreed: staging 1.13 launch readiness → 1.14 money rules (opt-in auto-renew via charge_authorization, remove card, proration) → 1.15 growth (14-day no-card Starter trial once per account; promo codes: % / fixed / free months, first payment only, expiry + max uses). Refund: 7 days from first payment, via Paystack dashboard. Google Pay = Paystack dashboard toggle.
- Open: legal review of drafts; Paystack live approval; Supabase backups on free plan; pagination (1.13.1); tests flake: sync_e2e can fail if a previous run left ports busy — rerun alone.

## 1.14.0 notes (proration, automatic renewal)
- DB: `billing_credit(acct)` = sum over successful payments since the last new/upgrade purchase of value x (unused part of period); value = amount_kobo + credit_kobo. `billing_quote_calc` is shared by `billing_quote` (review screen) and `billing_start_checkout` (3rd arg auto_renew default false). Min charge 10000 kobo.
- Saved card: `payment_methods` (auth_code never selectable by people; RLS, no policies, no grants). `billing_save_method` (secret-guarded) keeps it only if the payment had save_card and Paystack says reusable. A delete trigger queues the key in `payment_methods_retired` for deactivation at Paystack.
- Server: `lib/billing-core.js` `runAutoRenewals()` (settle old pending autos -> `billing_due_charges` -> `charge_authorization` -> settle or `billing_charge_failed` -> retire cards), called from `api/cron-reminders.js` before the reminder sweep. `api/billing.js` op `cards_sync` after Remove card. Checkout with auto_renew restricts Paystack channels to card.
- Failure policy: next try +1 day, 3 failures -> auto_renew off. Network errors stay pending (not failures). One open auto payment per account per 24h.
- Tests: autorenew-selftest.sql, tests/autorenew_api.js, tests/autorenew_e2e.py; mock-supabase now models quote/credit/methods.
- Next: 1.16.0 trials (14 days, no card, Starter, once per account) and promo codes (% / fixed / free months, first payment only, expiry + max uses); 1.13.1 pagination.

## 1.15.0 notes (Founding Media Partners, footer)
- "Founding" in the old `founding` PLAN means the grandfathered complimentary plan. The programme is separate: tables `founding_programme` (single row of settings), `partner_applications`, `partner_enrolments` (unique per account), `partner_discounts` (ledger, unique per payment+kind), `partner_referrals` (unique per referred account), `partner_rewards` (unique per referral), `partner_feedback`, `partner_feedback_replies`, `partner_notes`. RLS on, no policies; everything through SECURITY DEFINER functions.
- Pricing: `founding_price_calc(acct, plan, cycle, price, period_start)` is the single place that computes founding discount (window overlap fraction) and reward use; called by `billing_quote_calc`, `billing_due_charges`, `my_billing`. Payments store `list_kobo`, `founding_kobo`, `reward_kobo`, `reward_use`. Trigger `payments_founding` (after status becomes success) writes the ledger, starts a "next payment" window, consumes rewards, qualifies referrals and issues one reward; failures there are logged as billing_events `founding_error` and never block a payment.
- Capacity: `pg_advisory_xact_lock(15001)` in enrol/apply. Slots used = enrolments not revoked. Auto-close when full (setting).
- Footer: owner settings stored in `platform_config` key `attribution` (`app_attribution()` anon read, `attribution_save` owner only). No Eclectic URL existed in the project, so the URL defaults to empty (text only).
- Referral capture: `Founding.captureRef()` stores `?ref=` in localStorage (14 days); `/register` rewrites to the app; `referral_attach` after sign-in.
- Server: `/partners` page (`lib/site-pages.js partners`), cron calls `founding_sweep`.
- Tests: founding-selftest.sql, tests/founding_e2e.py, tests/mock-founding.js.
- Defaults chosen (change in Settings): discount 20% / 6 months from approval; reward 10% off next payment, valid 180 days, combines with the founding discount but not with plan promos; lapse rule keep; attach window 72 h.


## 1.15.1 — Pagination
Client-side `Pager` (src/pager.js) wired into 10 lists; no DB change. Roadmap: 1.16.0 trials + promo codes (pagination is no longer 1.13.1). Server-side paging for very large lists not built.

## 1.16.0 — Trials + promo codes
Trial = subscription with source 'trial' (grace 0) + row in account_trials (PK = once per account). Promo codes in promo_codes/promo_redemptions; rules in `promo_check`, used by `billing_quote_calc` (and so by checkout). Redemption and trial conversion are recorded by trigger `payments_offers` on payment success (never blocks a payment). Daily job: `trial_sweep`. Console: `src/app-offers.js` (#console/offers/codes|trials). Next candidates: "mark bank transfer received" button, scheduled publishing, server-side paging, legal review.

## 1.17.0 — Manual bank transfers
`payment_manual_record` inserts a payments row (provider/channel bank_transfer, unique manual_ref) and calls `billing_confirm_payment` (using the real billing secret, or a throw-away one inside the transaction if none is set) so all rules stay in one place. `payment_review_resolve` accepts/rejects status 'review' payments. UI: conPayments in app-console-plans.js (transferDialog, reviewDialog).


## 1.18.0 notes (scheduled publishing)
- `stories.publish_at` (timestamptz) set only on approved stories by editors; trigger `trg_story_schedule` guards it (bypassed by GUC `mediary.flip`); `publish_due_stories()` SECURITY DEFINER, callable by anon/authenticated, no input.
- Triggers: `Sync.publishDue()` in `src/cloud.js` (each 60 s sync), `D.publishDue()` in `api/site.js` before outlet pages, `api/publish-due.js` (CRON_SECRET guarded), the daily `api/cron-reminders.js`.
- UI: `scheduleBox()` and `fmtLagos/lagosInput` in `src/app-news.js`; `statusChip(status, story)` shows "Scheduled · …". Times are entered as Lagos (+01:00).
- Next: 1.19.0 server-side paging.


## 1.19.0 notes (server-side paging)
- `Pager.remote(key, size, fetcher, onRows)` in `src/pager.js`; `pg.load(sig)` reloads (sig change = back to page 1), `pg.all(fetch)` collects pages for CSV.
- RPCs return `{total, rows}`: `platform_outlets_page(q,st,sort,lim,off)`, `platform_users_page(q,flt,lim,off)`, `platform_accounts_page(q,lim,off)`, `platform_payments_page(flt,q,lim,off)`, `platform_audit_page(q,lim,off)`; plus `platform_outlet_one(org)` and `platform_overview_lists()`. Page size is clamped 1–200.
- Search boxes are debounced 300 ms; tests wait ~1 s after typing.
- Stories/Graphics/Assignments stay client-side (local-first app).
- Next: launch checklist (see claude/launch-checklist.md).


## 1.20.0 notes (polish)
- `lib/site-pages.js`: `landing()`, `sitemap()`, `robots()`, `seo()` (canonical/OG from PUBLIC_APP_URL; TITLEPATH maps page titles to paths). Routes `sitemap`, `robots`, `outletsitemap` in `api/site.js` + rewrites in `vercel.json`. `D.sitemapStories`, `R.sitemapXml`.
- `src/app-guide.js`: `Guide` (checklist, per-outlet localStorage key `mediary.guide.<orgId>`), `viewHelp`, `HELP_TOPICS`. `help` added to both nav lists and the contributor whitelist.
- Next: 1.21.0 support contact + analytics, 1.22.0 hardening.


## 1.21.0 notes (support + analytics)
- Tables `support_tickets`, `site_stats` (RLS on, no policies). Functions listed in CHANGELOG. `track(k)` accepts only landing / pricing / partners / signup_start. `platform_funnel(days)` derives most numbers from real tables.
- App: `src/app-console-support.js` (`conSupport`, `conGrowthCard`, `SUP_TOPICS`); `supportForm()` and `Track` in `src/app-guide.js`; Console tab `support`.
- Server: `api/t.js` (pixel, DNT-aware), `api/config.js` merges DB contact, `D.withSupport(env)` merges contact into public pages, 5-minute cache.
- GOTCHA found: DOM `replaceChildren(array)` stringifies the array. Always spread (`...list.map(...)`).
- Next: 1.22.0 hardening.
