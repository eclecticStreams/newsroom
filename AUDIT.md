# Mediary — audit of v1.3.0 against the release spec (2026-12-10)

Stack (kept as is): single-file vanilla HTML/CSS/JS app built with `node build.js`; browser storage (IndexedDB) per outlet; Supabase (Auth, Postgres with row-level security, Storage) over plain `fetch`; Vercel for hosting. Canvas 2D for graphics.

Status key: COMPLETE (built and tested) · PARTIAL · MISSING · DEFERRED (spec section 15).

| Spec area | Status | Notes / files |
|---|---|---|
| 5 Auth: register, login, logout, password reset | COMPLETE | `cloud.js` Auth, `app-auth.js`. Tested on a mock; **not yet against live Supabase email flow** |
| 5 Email verification | PARTIAL | Works when Supabase "Confirm email" is on; untested live |
| 5 Register org, become Owner, multi-org membership | COMPLETE | `create_organization` RPC, outlet switcher |
| 5 Default Free subscription on signup | MISSING | Plans arrive in v1.8 |
| 6 Multi-tenant security (org scoping, RLS, roles) | COMPLETE for stories, graphics, settings, storage, invites | Tested in Postgres (30+ cases) and in the browser with two outlets. Designs/exports/editions/assignments don't exist yet |
| 12 Roles Owner/Editor/Contributor | COMPLETE | Enforced in the database; menus adapt in the app |
| 12 Invitations | PARTIAL | By email address, matched at sign-in. **No email is sent yet** |
| 7 Story fields | PARTIAL | Done: headline, slug, summary, body, category, tags, author, featured image, dates, source, private notes, SEO, Frontpage eligibility. Missing: additional images |
| 7 Workflow Draft→Pending→Approved→Published→Archived, request changes, history | COMPLETE | Contributors cannot approve/publish (tested at database level) |
| 7 Story list: search, status/category/author filters | COMPLETE | No pagination yet (fine for hundreds of stories) |
| 8 Public newsroom (org page, story page, category page) | COMPLETE in code (v1.4.0) | `api/site.js`, `lib/`, `vercel.json`. Tested against a mock; **not yet on live Vercel/Supabase**. No sitemap/RSS yet |
| 9 Brand Kit | PARTIAL | Existing brand settings (logos, colours, fonts, tagline, contacts) work per outlet. Missing: light/dark/secondary logos, accent/background/text colours, design preferences |
| 10 Graphic Studio | PARTIAL | Existing generator: 6 styles × 2 formats, versions, library, PNG export. Missing: the template library (about 230 templates), 4 export sizes, categories, saved-design editing |
| 11 The Frontpage | MISSING | The earlier bulletin is the nearest existing feature and is preserved |
| 12 Assignments, contributor dashboard pages | MISSING | v1.7 (contributor menu today: Overview, My Stories, Graphics Library) |
| 13 Analytics (operational) | PARTIAL | Dashboard counts: total, published, drafts, pending, Pulse picks |
| 14 Plans & entitlements | MISSING | v1.8 |
| 4.1 Platform admin dashboard | MISSING | First account is flagged `is_platform_admin`; no UI yet |
| Audit logs | MISSING | Story status history exists per story |
| 15 WordPress, Blogger, YouTube thumbnails, AdMarket etc. | DEFERRED | Not started, as specified |

## Design
Layout, components and navigation of the existing dashboard are kept. The accent colour changed from red to Mediary violet and the logo, tagline and favicon come from the brand guide. Outlets keep their own branding inside their graphics.

## Known issues
- Invites are not emailed.
- Last-write-wins sync (no merge of simultaneous edits to one story).
- Live Supabase and the Vercel deployment have not been exercised from here (no network access in my workspace).
- Fonts load from Google Fonts; offline, system fonts are used.
