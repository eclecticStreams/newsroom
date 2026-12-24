# Setting up 1.25.0

1. In the Supabase SQL Editor run `supabase/migrate-1.24-to-1.25.sql`, then `supabase/verify-database.sql` (every row should be true). Run the 1.22.1 migration first if you have not.
2. Optional: run `supabase/creative-selftest.sql`. Every notice should start with PASS; it rolls everything back.
3. Deploy the code.

If the code is deployed before the migration, drafts and templates stay on each device and sync after the migration runs.

Check on the live site: save a template as one editor, and confirm a second editor sees it.

Tested with a local PostgreSQL 16 and a stand-in for Supabase. Not tested on your live project.
