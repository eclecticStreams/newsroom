# PulsePoint Newsroom v1.1.0 — cloud setup (about 10 minutes)

Your Supabase project reference (`cxiwdmafwlojlebagsbx`) and publishable key are already in `src/config.js`.

## 1. Create the database (once)
1. Supabase dashboard > **SQL Editor** > **New query**.
2. Paste the whole of `supabase/schema.sql` and press **Run**. It is safe to run again.
3. Check **Storage**: a public bucket called `photos` should exist.

## 2. Sign-in settings
Supabase dashboard > **Authentication**:
- **URL Configuration > Site URL**: your newsroom address, e.g. `https://newsroom.yourdomain.com`
  (also add it under *Redirect URLs*). Email confirmation and password-reset links return here.
- **Sign In / Providers > Email**: leave enabled. Keep "Confirm email" ON for real use.
  (Turn it off only while testing so sign-up logs in straight away.)
- Supabase's built-in email sender is rate-limited. Before launch, add your own SMTP under **Authentication > Emails > SMTP Settings**.

## 3. Become the administrator
Open the app and choose **Create account** with *your* email first. The first account ever created is the admin.
Everyone else starts as a **reader** and sees "Staff access only". Go to **Team**, and set staff to **Staff**.
If someone else signed up first, fix it in the SQL Editor:
`update public.profiles set role = 'admin' where email = 'you@example.com';`

## 4. Deploy on Vercel
1. Put `dist/PulsePoint-Newsroom.html` in a folder as `index.html` (rename it) and deploy that folder (Vercel dashboard > Add New > Project, or `vercel` CLI).
2. Add your domain under Project > Settings > Domains (use a subdomain such as `newsroom.`).
3. In the app: **Brand Settings > Public site address** = your public site's address (used for "our site" Read More links; the public site arrives in v1.2.0).

## 5. First sign-in on each computer
The app offers to upload that browser's existing local stories and graphics. After that, edits sync automatically
(a few seconds after each save, every minute, and when the connection returns). Use **Sync now** in the sidebar any time.

## How sync behaves
- Last write wins per story. If two people edit the same story, the later save is kept.
- Deleting a story or graphic on one computer deletes it everywhere.
- Offline edits wait and upload when the connection returns.
- Photos and logos are stored in the `photos` bucket; graphics keep their own copies, so old graphics never change.
- Only **Published** stories are visible to the public; drafts are staff-only (enforced in the database).

## Known limits (v1.1.0)
- No public website yet (v1.2.0). Reader accounts can be created but only get the "Staff access only" screen.
- Last-write-wins, not field-by-field merging.
- Free Supabase projects pause after a week of inactivity and include 1 GB of file storage.
