# Setting up Mediary 1.11.0 (storage service and Cloudflare R2)

**Read this first.** The app code was tested in a browser against a simulated server and simulated R2, and the request-signing code was checked against AWS's published reference value. But the new SQL has not been run on a real PostgreSQL, and nothing has been tried against a real R2 bucket (CORS and signing details can differ). So go in order and stop if a check fails. The migration runs as one transaction and deletes nothing.

Do this only after 1.10.0's migration is in place (`migrate-1.9-to-1.10.sql`, `verify-database.sql`, `plans-selftest.sql`).

## A. Database
1. Back up (Supabase, Database, Backups).
2. SQL Editor: run `supabase/migrate-1.10-to-1.11.sql`. It records every photo already in Supabase Storage as a file record. Send me any error exactly as shown.
3. Run `verify-database.sql` (all rows pass), then `storage-selftest.sql` (every NOTICE starts with PASS; it rolls back).
4. Deploy the new app. Photos keep going to Supabase exactly as before until you switch (step C).

## B. Cloudflare R2 (only when you want it)
1. Cloudflare, R2: create a bucket (for example `mediary-media`).
2. Make photos readable by the public: attach a custom domain (recommended, e.g. `media.yourdomain.com`) or enable the `r2.dev` address in the bucket's Settings.
3. R2, Manage API tokens: create a token with **Object Read & Write** limited to that bucket. Note the Account ID, Access Key ID and Secret Access Key.
4. Bucket Settings, CORS policy (needed so the browser can upload and so photos can be exported):
```json
[{ "AllowedOrigins": ["https://YOUR-APP-ADDRESS"], "AllowedMethods": ["GET", "HEAD", "PUT"], "AllowedHeaders": ["*"], "ExposeHeaders": ["ETag"], "MaxAgeSeconds": 3600 }]
```
5. Vercel, Project, Settings, Environment Variables (never in the app code): `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`. Redeploy.

## C. Switch on and move (Owner Console, Storage tab)
1. "Where new photos go": enter the bucket's public address, choose **Cloudflare R2**, give a reason, Save. The tab shows "R2 on this server: keys found" when step B is right.
2. Upload one photo in the app and open it: its address should start with your R2 address.
3. "Move existing photos to R2", in order: **1. Copy** (safe, repeatable), **2. Point saved references at R2** (needs a reason; rewrites every story photo, graphic and brand logo), check a few stories, then **3. Delete the old Supabase copies**.
4. "Unused files" finds photos nothing refers to; deleting them is permanent.

## What changed for people
Photos wider than 2000 px are shrunk before upload; the same picture is stored once per outlet; only JPEG, PNG, WebP, GIF and SVG up to 10 MB are accepted; each outlet's plan allowance is checked before the upload starts.

## Known limits
- For R2, the file size is checked by the server after upload (a file larger than declared is deleted), but quota is counted from the declared size.
- Deleting an outlet removes its file records but not the files themselves; use "Unused files" or delete them in Cloudflare.
- Photo addresses saved on a device before the move keep working only until the old Supabase copies are deleted (step 3), so do step 3 later, after people have synced.
- Private files are not used yet (the field exists for later).
