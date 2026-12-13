# Mediary 1.5.0 setup (Graphic Studio)

1. Supabase SQL Editor: run `supabase/migrate-1.4-to-1.5.sql` (one statement; safe to re-run). Without it, saving a Studio graphic fails to sync because the database only accepts the old graphic kinds.
2. Run `supabase/verify-database.sql`. Every row must be `true`, including the new row "graphics accept Graphic Studio designs".
3. Redeploy on Vercel (`node build.js` output is `public/app.html`). Nothing else changes.
4. In Mediary: Brand Settings -> Brand Kit v2 (set handle, check the readability panel), then open Graphic Studio.
