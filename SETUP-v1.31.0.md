# Setup 1.31.0 — Video Studio

1. Run `supabase/migrate-1.30-to-1.31.sql` (after `migrate-1.29-to-1.30.sql`), then upload the files.
2. Videos can only be made once the steps in `SETUP-v1.30.0.md` are done (private bucket, render secret, worker).
   Until then outlets can prepare drafts, and the page says video making is not switched on.
3. Not ready to release it? Owner Console → Features → switch **Video Studio** off.
4. Video length per plan is under Owner Console → Features (Free is 0 = no video unless you change it).

## Try it on your site
Upload a short phone video → add a title and a caption → Make the video → wait → Download.
Check: the upload finishes (if not, check the bucket's CORS rule), the result matches the preview, and the download saves a file.
