# Updating to 1.27.0

Deploy the new files as usual. **No database migration**, keys or paid services.

- Make sure the whole `public/ocr` folder is deployed (about 15 MB). It reads words from screenshots on the user's device.
  A phone downloads about 7 MB the first time someone presses "Read words from the screenshot".
- Earlier migrations still pending (1.22.1, 1.25.0, 1.26.0) must be run as before.

## Worth knowing
- Post drafts are kept on the device where they were made. They do not sync and are not part of backups.
- Recreating other people's posts can breach a platform's rules (X asks for unmodified posts). Get legal advice before relying on it,
  and prefer Faithful slides.
