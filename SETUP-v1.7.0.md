# Setup for Mediary 1.7.0 (Owner Console)
1. Supabase → SQL Editor → run `supabase/migrate-1.6-to-1.7.sql` (run earlier migrations first if you skipped any: 1.4→1.5 and 1.5→1.6).
2. Run `supabase/verify-database.sql`; every row should say true.
3. Make your account the platform owner. The very first account created on a project is already one. To add or change it, run (with your own email):
   `update public.profiles set is_platform_admin = true where email = 'you@example.com';`
4. Redeploy on Vercel with the new source, sign in, and open **Owner Console** in the menu (or on the outlet chooser).
Only the publishable key is used; no service_role key or database password is needed.
