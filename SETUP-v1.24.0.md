# Setting up 1.24.0

No database change and no new environment variables. Deploy as usual (run the 1.22.1 migration first if you have not).

After deploying, on a real phone:
1. Open /app in Chrome (Android) or Safari (iPhone) and install it (More → Install app).
2. Open it from the Home Screen, turn on aeroplane mode, close and reopen: it should still open.
3. Sign in works and stays signed in.

Tested with a local stand-in for Vercel and Supabase only, in desktop Chrome with a phone-sized window. Not tested on a real phone, on Safari, or on your live site.
