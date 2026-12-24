# Mediary video worker

Makes the videos. It needs only two settings: `APP_URL` (your Mediary address) and `RENDER_SECRET`.

Any computer with Node 18+ and FFmpeg:

    APP_URL=https://your-site RENDER_SECRET=your-secret node render.js

See `../SETUP-v1.30.0.md` for Google Cloud Run.
