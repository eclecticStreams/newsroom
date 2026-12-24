# Updating to 1.28.0

1. Run `supabase/migrate-1.27-to-1.28.sql` in the Supabase SQL Editor (after any earlier migrations still waiting:
   1.22.1, 1.25.0, 1.26.0). Then run `supabase/verify-database.sql`.
2. Deploy the new files as usual. No new services, keys or costs.

## Using it
Owner Console → **Features**.
- A switched-off feature disappears for every outlet, including yours. Nothing is deleted.
- Video length starts at Free 0, Starter 60, Pro 180 seconds. Change as you like. Nothing uses it until the Video Studio ships.
- To give a feature to some plans only, use Owner Console → Plans.

## Limits
- Downloads and new library use are refused by the database. Hiding the publication schedule is in the app only.
- An outlet that is offline keeps the last switches it received until it reconnects.
