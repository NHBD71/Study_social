# StudyLoop — Free-Tier Firebase & Cloudinary Setup Guide

## 1. Firebase Console (Auth + Cloud Firestore Only — No Billing Required)
1. **Authentication:** Go to Firebase Console → **Authentication** → **Sign-in method** → enable **Email/Password**.
2. **Email Templates:** Under **Templates**, customize the **Email address verification** and **Password reset** sender name to `StudyLoop`.
3. **Cloud Firestore:** Firestore is already provisioned and configured in `firebase-applet-config.json`. **Do not** enable Firebase Storage—all media uses Cloudinary.
4. **Bootstrapped Admin:** The account `nxvsms@gmail.com` (once email-verified) is granted Admin access in `firestore.rules`. Additional admins can be promoted from the Admin Panel or by updating `users/{uid}.role` to `"admin"` in the Firebase Console.

## 2. Cloudinary Unsigned Upload Preset (All Images)
1. Create a free account at https://cloudinary.com and copy your **Cloud Name** from the dashboard.
2. Open **Settings → Upload → Upload presets → Add upload preset**.
3. Set **Signing Mode** to **Unsigned**.
4. Recommended preset rules:
   - Allowed formats: `jpg, png, webp`
   - Max file size: `5000000` (5 MB)
   - Use asset folder: enabled (the app automatically sends `student_profiles`, `student_covers`, `student_posts`, and `student_chat`).
5. Configure your keys via **either**:
   - Environment variables: `VITE_CLOUDINARY_CLOUD_NAME` and `VITE_CLOUDINARY_UPLOAD_PRESET`
   - Placeholders in `src/config.ts`
   - Or directly inside the app under **Setup & Media**.

## 3. Firestore Collections Schema
All collection shapes and constraints are mirrored in `firebase-blueprint.json` and enforced by `firestore.rules`:
- `users/{uid}` — Public student profile (no email/PII).
- `users/{uid}/private/info` — Owner/Admin-only PII (`email`).
- `users/{uid}/bookmarks/{postId}` — Saved problem bookmarks.
- `usernames/{username}` — Transaction-safe unique username lock (`uid`, `createdAt`).
- `posts/{postId}` + `posts/{postId}/reactions/{uid}` — Study problems and per-user reactions.
- `comments/{commentId}` — Threaded solutions with `parentId` and `isAccepted`.
- `connections/{uidA_uidB}` — Pending/accepted/declined peer connections unlocking DMs.
- `blocks/{blockerId_blockedId}` — Bidirectional block guard.
- `reports/{reportId}` — Safety reports queue (admin-only resolution).
- `verificationRequests/{requestId}` — Blue Badge applications (admin-only approval).
- `conversations/{convId}` + `conversations/{convId}/messages/{msgId}` — Direct messages and bounded group chats (up to 25 members, Master Gate enforced).

## 4. Security Rules Verification & Deployment
- Rules file: `firestore.rules` (validated with `@firebase/eslint-plugin-security-rules`, 0 errors).
- Deploy anytime after edits via Firebase CLI:
  ```bash
  firebase deploy --only firestore:rules
  ```
- Remember to review and harden `firestore.rules` further whenever adding new fields or features.

## 5. Build & Deploy
```bash
npm run build
```
Serve the built `dist/` bundle on any static host or deploy directly through AI Studio.
