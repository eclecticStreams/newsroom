# Updating to 1.26.0

1. **Database:** in the Supabase SQL Editor, run `supabase/migrate-1.25-to-1.26.sql` (after any earlier migrations still waiting).
   Then run `supabase/verify-database.sql` (every 1.26.0 line should pass) and, if you like, `supabase/meme-selftest.sql` (rolls itself back).
2. **App:** deploy the new files as usual.

No new services, keys or costs.

Before the migration the built-in layouts, editor and downloads work; the Mediary library does not.

## Adding library templates
Owner Console → Meme library → New template. Save it, then press **Publish**.
Use only artwork you own or are licensed to share. Popular internet meme images are usually somebody else's copyright.
