# Setup 1.33.0 — Android app and Play materials

No database change. Nothing is submitted to Google by this release.

## Before you start
- mediary.com.ng is live with 1.33.0 (see the domain guide).
- A Google Play developer account (one-time US$25). A new **personal** account must run a closed test with 12 testers for 14 days in a row before it can publish.

## 1. Make the package (free, works from a browser)
1. Open pwabuilder.com, enter `https://mediary.com.ng/app`, then choose Package for stores > Android.
2. Settings:
   - Package ID: `ng.com.mediary.app` (cannot be changed after publishing)
   - App name: `Mediary`
   - **Start URL: `/app?source=android`** (required: it hides prices and buying)
   - Display: standalone. Signing key: new.
   - Turn Google Play billing **off**. Check the target API level is 36 or higher.
3. Download the zip. **Back up `signing.keystore` and `signing-key-info.txt`** somewhere private. Do not put them in the project or a chat.

## 2. Link the app to the website
1. In Vercel add `ANDROID_PACKAGE_NAME` = `ng.com.mediary.app` and `ANDROID_CERT_SHA256` = the fingerprint in the zip's `assetlinks.json`. Redeploy.
2. After the first upload, Play Console > App integrity > App signing shows Google's own SHA-256. Add it to `ANDROID_CERT_SHA256`, separated by a comma, and redeploy.
3. Check `https://mediary.com.ng/.well-known/assetlinks.json` shows both. If the app shows an address bar, this step is wrong.

## 3. Play Console
Use `play/listing.md`, `play/data-safety.md` and the images in `play/`. Upload the `.aab` to **internal testing** first, then closed testing.

## 4. Check on a real phone
No prices or buy buttons anywhere (Plan & usage, a limit message, Help). Sign in, upload a photo, download a graphic, share it, make a video, reopen offline.
