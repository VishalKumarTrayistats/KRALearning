# Firestore Security Specification

## 1. Data Invariants
1. **Default Deny**: All unmatched paths deny read and write access.
2. **Verified Identity**: All writes require `request.auth != null` and `request.auth.token.email_verified == true`.
3. **PII Isolation**: `/users/{userId}` contains user email and is strictly restricted to `isOwner(userId)` or `isAdmin()`. Shared org collections (`/orgs/{orgId}/members`) never store raw email addresses.
4. **Master Gate Relational Sync**: Access to all subcollections under `/orgs/{orgId}` requires verified admin privilege or active membership document existence in `/orgs/{orgId}/members/{uid}`.
5. **Anti-Update-Gap**: Every `update` block invokes its entity `isValid[Entity](incoming())` helper first and restricts changed keys via `incoming().diff(existing()).affectedKeys().hasOnly(...)`.
6. **Immutability & Temporal Integrity**: `createdAt`, `ownerId`, and `authorId` are immutable after create. `createdAt == request.time` on create; `updatedAt == request.time` on update.
7. **Terminal State Locking**: Closed pull requests (`existing().outcome == 'closed'`) cannot be modified by non-admins; `auditLogs` and `reviewHistory` are strictly append-only (no client update/delete).

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `GET /orgs/techplatform/pullRequests/pr-142` with `auth == null`.
2. **Unverified Admin Email Spoof**: Write to `/orgs/techplatform` with `email: "iamvishalumar30@gmail.com"` and `email_verified: false`.
3. **Self-Assigned Admin Escalation**: `CREATE /users/uid_attacker` with `role: "Admin"` by non-admin user.
4. **PII Blanket Read**: `GET /users/uid_victim` by authenticated non-owner, non-admin user.
5. **Shadow Ghost Field Injection**: `CREATE /orgs/techplatform/repositories/repo1` containing extra key `isVerified: true`.
6. **Path ID Poisoning**: `CREATE /orgs/techplatform/findings/../../evil` or 200-char invalid document ID.
7. **Owner Identity Spoofing**: `CREATE /orgs/techplatform/pullRequests/pr-999` with `ownerId: "victim_uid"` != `request.auth.uid`.
8. **Immutable Field Tampering**: `UPDATE /orgs/techplatform/pullRequests/pr-142` modifying `createdAt` or `ownerId`.
9. **Client Timestamp Forgery**: `CREATE /orgs/techplatform/findingNotes/note1` with backdated `createdAt != request.time`.
10. **Terminal State Bypass**: Non-admin `UPDATE /orgs/techplatform/pullRequests/pr-closed` when `existing().outcome == 'closed'`.
11. **Value Poisoning on Allowed Key**: `UPDATE /orgs/techplatform/findings/f1` changing `status` to a 5KB string or invalid enum `"hacked"`.
12. **Audit Log Tampering**: `UPDATE` or `DELETE /orgs/techplatform/auditLogs/log1` even by authenticated member.
