# PulsePoint Newsroom MVP

Open `Mediary.html` in Chrome, Edge, Firefox or Safari. No server, no install, no paid services.
Source is in `src/` (`node build.js` rebuilds the single file).

## Architecture
- `core.js` storage (IndexedDB: stories / graphics / kv), brand model, helpers. News records, graphic records and brand settings are separate stores.
- `render.js` template engine: every template is `TEMPLATES[kind][styleId](d)`; add a style by adding one function per format.
- `tpl-individual.js` / `tpl-pulse.js` six styles x two formats (1024x1536 and 1149x1369).
- v1.4: `api/site.js` + `lib/` render the public newsroom on Vercel; `vercel.json` routes it; the app is served at `/app`.
- `app-news.js` Dashboard, News Manager, graphic editor. `app-pulse.js` Morning Pulse, Graphics Library, Brand Settings.
- `qr.js` offline QR encoder (verified to decode). v1.1: `cloud.js` (Supabase auth + sync), `app-auth.js` (sign-in, sync badge, Team), `supabase/schema.sql`, `tests/` (mock Supabase + two-device test).

## MVP decisions
- Storage is browser-local IndexedDB. Survives refresh/restart; NOT shared across browsers/devices and not cloud storage. Use Brand Settings > Export backup regularly.
- Each saved graphic stores its own content, photo copy and brand snapshot, so old graphics re-download identically. Every save is a new version; nothing is overwritten.
- Export default is Ultra (2x): 2048x3072 and 2298x2738 PNG. Change width/quality/format in Brand Settings.
- Fonts load from Google Fonts; offline, system fallbacks are used.
- DataPoint never invents data: key points are the story's own sentences; figures shown are only numbers found in the text.
- Stories without a photo are allowed (placeholder + warning). Draft stories can be used in Morning Pulse (status is shown).
- Partial bulletins need a lead story and an explicit tick-box.
