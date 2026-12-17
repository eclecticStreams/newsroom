# Setting up Mediary 1.10.0 (plans and limits)

**Read this first:** the app code was tested in a browser against a simulated server, but the new SQL could not be run where it was written (no PostgreSQL was available). So do steps 1 to 3 in order and stop if any check fails. Nothing in the migration deletes data, and it runs as one transaction: if any statement fails, nothing is changed.

1. **Back up first.** In Supabase: Database, Backups (or create a branch if you have one) so you can return to the previous state.
2. **Run the migration.** Supabase, SQL Editor, new query: paste all of `supabase/migrate-1.9-to-1.10.sql` and press Run. It adds the plan tables, limits and checks, creates the Free, Starter, Pro and Founding plans, and puts every existing outlet owner and platform owner on the complimentary Founding plan. If you see an error, copy it exactly and send it to me; do not edit the file.
3. **Check it.** Run `supabase/verify-database.sql`: every row must say PASS (or true). Then run `supabase/plans-selftest.sql`: every NOTICE line should start with PASS; it rolls itself back and keeps nothing. (Read the output in the "Messages"/"Notices" tab of the editor.)
4. **Deploy the new `dist/Mediary.html`** as usual. Until step 2 is done the app keeps working exactly as before.
5. **Look around as owner:** Owner Console, then Plans (prices and limits), Templates (what each plan includes), Accounts (change someone's plan; a reason is required).

## Things to know
- Existing owners keep everything (Founding plan). To put someone on a real plan: Console, Accounts, Manage, choose the plan and give a reason.
- Free = 1 owned outlet, 1 contributor, 10 stories a month, 5 exports a month, 100 MB, 1 Frontpage edition a month, Basic Brand Kit, no Assignments or Editor role. Starter and Pro are in the Plans tab; the prices I used (₦2,500 / ₦5,000 a month, annual = 10 months) are placeholders for you to change.
- The storage capacity in Console, Storage defaults to 1024 MB; set it to what your Supabase plan really includes.
- Limits that are only as strong as the app: an export made while the person is offline is allowed and not counted; deleting a story frees a monthly story slot; a storage upload that starts just under the limit may exceed it by one file.
- No payments yet. Plans change only when you change them.
