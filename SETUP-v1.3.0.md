# Mediary v1.3.0 — upgrade steps

In Supabase > **SQL Editor** > New query, run these in order, each pasted in full:
1. If you are still on the v1.1 database: `migrate-1.1-to-1.2.sql`. (If you already ran the v1.2 schema, skip this.)
2. `migrate-1.2-to-1.3.sql` (admins become owners).
3. `schema.sql` (adds story fields, private notes table and the new permission rules).
Fresh project instead? Run only `schema.sql`.

Then rename `Mediary.html` to `index.html` and redeploy on Vercel.

What changed for people: contributors now see only My Overview, My Stories and Graphics Library. Invite them from Team (owners and editors can invite contributors; only owners can invite editors/owners or change roles). Invites still aren't emailed: the person creates an account with that exact email and presses Join.
