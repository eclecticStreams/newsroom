# Mediary v1.2.0 — setup

Supabase project (`cxiwdmafwlojlebagsbx`) and publishable key are already in `src/config.js`. Never paste the secret/service_role key anywhere.

## A. Already ran the v1.1 schema? (you did) — migrate first
Supabase > **SQL Editor** > New query:
1. Paste all of `migrate-1.1-to-1.2.sql` > **Run**. Your existing stories, graphics, brand settings and team become an outlet called **PulsePoint Media** (old admins stay admins, old staff become editors).
2. New query: paste all of `schema.sql` > **Run**.
Starting from an empty project instead? Skip step 1, run only `schema.sql`.

## B. Deploy
Rename `Mediary.html` to `index.html` and deploy the folder on Vercel as before (same project, same domain).

## C. Using it
- Everyone signs in at the same address. A new outlet owner: **Create account** > name the outlet (the address must be unique) > they are its admin.
- Your own accounts keep working: sign in, and PulsePoint Media opens automatically.
- Team page: invite by email as Editor or Admin. No email is sent yet; tell them to create a Mediary account with that exact email and press **Join** on the outlet screen.
- The ⇄ button in the sidebar switches or creates outlets.
- Logo: send me the file (or put it at `src/assets/mediary-logo.png` and run `node build.js`).

## Known limits
- Invites are not emailed yet. Last-write-wins sync. Mediary has no public reader site yet. Platform-admin tools (viewing all outlets) are not built.
