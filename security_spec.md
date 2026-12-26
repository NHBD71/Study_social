# StudyLoop Firestore Security Specification

## Data Invariants
1. **PII Isolation**: User email addresses are stored exclusively in `/users/{userId}/private/info` and readable only by `owner` or verified `admin`. Public profiles in `/users/{userId}` never store email or phone numbers.
2. **No Self-Privilege Escalation**: Creating a user profile enforces `role == 'student'`, `isVerified == false`, `status == 'active'`, `warningCount == 0`. Only a verified admin (`nxvsms@gmail.com` with `email_verified == true` or `users/{uid}.role == 'admin'`) can modify `role`, `isVerified`, `status`, or `warningCount`.
3. **Unique Usernames**: `/usernames/{username}` locks each lowercase username to a single `uid` and cannot be overwritten or reassigned.
4. **Email Verification Gate**: Full write actions (posts, comments, connection requests, verification requests, conversations, messages) require `request.auth.token.email_verified == true` AND user status not equal to `'banned'` or `'suspended'`.
5. **Master Gate Messaging**: Messages live at `/conversations/{conversationId}/messages/{messageId}`. Every read/list/create enforces membership on the parent conversation document via `get()`.
6. **Block Enforcement**: Creating a connection request or direct conversation between blocked users is rejected server-side via `exists()` checks on `/blocks/{a}_{b}` and `/blocks/{b}_{a}`.
7. **Admin Protection**: Reports and Verification Requests can only be updated/resolved/deleted by verified admins. Regular users may only read their own submitted reports/requests.

## Dirty Dozen Adversarial Payloads
1. Self-assign `role: "admin"` on `/users/{uid}` create -> DENIED
2. Self-assign `isVerified: true` on `/users/{uid}` create or update -> DENIED
3. Inject ghost field `superUser: true` on `/posts/{postId}` create -> DENIED
4. Read another user's `/users/{otherUid}/private/info` -> DENIED
5. Claim an already-registered username in `/usernames/{taken}` -> DENIED
6. Create a post with `email_verified: false` -> DENIED
7. Create a post spoofing `authorId` as another student -> DENIED
8. Update a post's `status` to `Solved` as a non-author -> DENIED
9. Approve own `/verificationRequests/{id}` (`status: "approved"`) -> DENIED
10. Read another user's `/reports/{id}` -> DENIED
11. Send a message in a conversation without being in `memberIds` -> DENIED
12. Create a message with a client-forged `createdAt` timestamp != `request.time` -> DENIED
