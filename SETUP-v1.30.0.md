# Setup 1.30.0 — private video storage and the render service

Nothing changes for outlets yet. You can install the database and files now and choose where the worker runs later.

## 1. Database and files
1. Run `supabase/migrate-1.29-to-1.30.sql` in the Supabase SQL editor (install any earlier pending migrations first, in order).
2. Upload the files and let Vercel deploy.

## 2. Private bucket (Cloudflare R2)
1. Create a second bucket, for example `mediary-private`. Leave public access OFF and give it no custom domain.
2. Make sure your R2 API token may read and write it.
3. Add a CORS rule: allowed origin = your site, methods = GET, PUT, HEAD, allowed header = content-type.
4. In Vercel add `R2_PRIVATE_BUCKET` = the bucket name, then redeploy. The other R2 settings are reused.

## 3. Render secret
Make a long random text (32 characters or more). In the Supabase SQL editor run:

    select public.set_render_secret('paste-it-here');

Do not send this secret in a chat or put it in the code.

## 4. Worker — choose one
**Google Cloud Run** (needs a Google billing account with a card)
1. Create a Cloud Run service from this repository, Dockerfile folder `worker/`.
2. Settings: 2 vCPU, 2 GiB, request-based billing, minimum instances 0, maximum 1, request timeout 3600 s, concurrency 2, allow public requests.
3. Environment variables: `APP_URL`, `RENDER_SECRET`.
4. Cloud Scheduler: every 5 minutes (each check uses a little of the free allowance, so more often costs more), POST `https://<service-address>/run`, header `Authorization: Bearer <RENDER_SECRET>`, attempt deadline 30 minutes.
5. Set a budget alert in Google Cloud, so you hear about any charge.

**A computer or small server you run**: see `worker/README.md`. Videos wait while it is off.

## 5. Check
Owner Console → Features → Video render service should show "Set up", "Set" and a recent "Worker last seen".
