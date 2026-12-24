# Setting up 1.23.0

1. If you have not yet run it: in the Supabase SQL Editor run `supabase/migrate-1.22-to-1.22.1.sql`, then `supabase/verify-database.sql`. Every check should pass. (Run any earlier pending migrations first, in version order.)
2. Deploy the code as usual. 1.23.0 itself needs no database change and no new environment variables.
3. Check in Brand Settings: upload a brand icon, switch on the watermark, download one graphic and scan its QR code with a phone.

Not tested against a live service: copying a look from another outlet (the server read was simulated in tests).
