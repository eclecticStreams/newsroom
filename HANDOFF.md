# Mediary handoff — v1.9.0 (paste into a new chat)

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
