# EDU Mate portals (Firebase)

Project: `assignmentsupport-20dcd`

Config is in `js/firebase-config.js`. Use `login.html` and `register.html`.

Admin access is **only** in Firestore:

- `admins/{userId}` — who can open the admin portal
- `settings/adminSetup` — set once when the first verified user signs in (that user becomes the first admin)

Assignment files are uploaded to **Firebase Storage** (`submissions/{userId}/…`) and listed in Firestore (`submissions`). Turnitin check requests use Firestore `turnitinChecks` and Storage `turnitin/{userId}/files` (student upload) plus `turnitin/{userId}/reports` (original PDF attached by an admin). Chat is **Realtime Database only** (`chatThreads/{uid}`, `chatMessages/{uid}/{messageId}`). Firestore `chats` is leftover data only: opening the admin portal deletes it, and rules block new Firestore chat writes. Attachments stay in Storage under `chats/{uid}/…`. Automatic alerts use `adminAlerts` and `userAlerts/{uid}/items`. New uploads and feedback also email **platformedumate@gmail.com** via FormSubmit (confirm the first message in that inbox). Student referral codes use `referralCodes/{CODE}` and `referralUsages/{referredUid}`. Student Corner ratings use `ratings/{uid}`; written feedback uses `feedback/{id}`. Publish `firestore.rules`, `database.rules.json`, and `storage.rules` after any rule changes.

If you need to reset the first admin, delete `settings/adminSetup` and the `admins` documents in the Firebase console, then sign in again with the account that should own the site.

## Finish in Firebase Console

1. Create **Firestore**, **Realtime Database**, and **Storage** if they do not exist.
   - Realtime Database → Create database (start in **locked mode**).
   - If the console shows a regional URL (for example `https://assignmentsupport-20dcd-default-rtdb.europe-west1.firebasedatabase.app`), paste that into `databaseURL` in `js/firebase-config.js`.
   - Sign in once as an **existing Firestore admin** after RTDB exists so `/admins/{uid}` is created. Chat will not appear for admins until that flag is there.

## Publish production rules

Rules files are production-ready:

- `firestore.rules` — public read only for stats/experts/visible ratings; students own their data; admins write charges, payments, and public content; unmatched documents are denied.
- `database.rules.json` — students read/write only their own chat thread; admins listed under `/admins/{uid}` can read all chats.
- `storage.rules` — files only under `submissions/{uid}`, `turnitin/{uid}/files`, `turnitin/{uid}/reports`, `chats/{uid}`, `payments`, `experts`; 25 MB max; students cannot read other students’ files; only admins write payment images, expert images, and Turnitin report PDFs.

From this folder, signed in as the **project owner** of `assignmentsupport-20dcd`:

```
firebase login
firebase deploy --only firestore:rules,database,storage --project assignmentsupport-20dcd
```

Or paste the same files in Firebase Console → Firestore → Rules, Realtime Database → Rules, and Storage → Rules, then Publish.

2. **Authentication → Settings → Authorized domains** must include every host you open the site on:
   - `localhost` (usually already there)
   - `127.0.0.1` if you open `http://127.0.0.1:...` (this is **not** the same as localhost for Google)
   - `assignmentsupport-20dcd.firebaseapp.com`
   - your live domain (GitHub Pages, Netlify, custom domain, etc.)

   Google sign-in fails with `auth/unauthorized-domain` until that exact hostname is listed. Do **not** open the site as `file:///...`.

Email/password users must verify before they can enter the portal.

## Local test

Serve the folder over HTTP (not `file://`), then open `login.html`.
