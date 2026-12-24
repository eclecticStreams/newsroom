# Setup 1.29.0 — social posts from a link

1. Upload the files and let Vercel deploy. There is no database migration and no new key.
2. If 1.28.0 is not yet installed, install it first (`supabase/migrate-1.27-to-1.28.sql`).
3. Test on your live site: Social Posts → paste an X post link → Use link. Then try a TikTok video link.
   These two services could not be reached while building, so this is their first real test.

Good to know
- Only full post links work. For TikTok short links (vm.tiktok.com), open them first and copy the full address.
- X asks that posts shown through its embed service are not altered. A recreated slide is a redesign, so check that
  your use fits X's rules; "Faithful" screenshot slides are the alternative.
- TikTok has announced that it will retire its embed-video service. If it stops answering, use screenshots.
- There is no per-person limit on link reads. If it is abused, add one in Vercel's firewall.
