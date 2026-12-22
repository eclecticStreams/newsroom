# Setup: Mediary 1.20.0 (landing page, SEO, Help)

No database change. Deploy the app.

1. In Vercel, make sure `PUBLIC_APP_URL` is your live address (for example https://yourdomain.com, no trailing slash). Canonical links, the share image and the sitemap use it.
2. Set `SUPPORT_EMAIL` and `SUPPORT_WHATSAPP` (digits with country code, e.g. 2348012345678) so the Help page shows how to reach you. Redeploy after changing settings.
3. After deploying, open `/`, `/sitemap.xml`, `/robots.txt` and `/<your-outlet>/sitemap.xml`. Paste your address into a share-preview checker (or WhatsApp) to see the preview card.
4. In Google Search Console add your domain and submit `/sitemap.xml`. Each outlet can submit its own `/<outlet>/sitemap.xml`.
5. `public/robots.txt` no longer exists: robots.txt is now generated.
