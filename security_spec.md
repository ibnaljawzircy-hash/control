# Security Specification — Exam Control Room Firestore Rules

## 1. Data Invariants
1. **Workspace Ownership (Master Gate):** Every subcollection (`committees`, `requests`, `teachers`, `paperTracking`) under `/workspaces/{workspaceId}` strictly requires the parent workspace document to exist and its `ownerId` to match `request.auth.uid` (or the caller to be a verified admin).
2. **Verified Identity Only:** All reads and writes require `request.auth != null && request.auth.token.email_verified == true`. Unverified emails cannot spoof the bootstrapped admin email (`ibnaljawzircy@gmail.com`).
3. **PII Isolation:** Committees (student names, IDs, guardian phones), requests (student names, guardian phones), and teachers (phone numbers) are NEVER readable by non-owners; blanket `isSignedIn()` reads and unscoped `allow list` queries are forbidden.
4. **Relational Integrity:** A `CommitteeRequest` cannot be created unless its referenced `committeeId` exists in `/workspaces/{workspaceId}/committees/{committeeId}`.
5. **Immutability & Temporal Integrity:** `ownerId`, `workspaceId`, `id`, and `createdAt` are immutable after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
6. **Terminal State Locking:** Once a `CommitteeRequest` reaches `status == 'resolved'`, non-admin updates are strictly rejected.
7. **Strict Keys & Size Bounds:** Every create enforces `hasAll` + `hasOnly`; every update enforces `affectedKeys().hasOnly(...)` per action; every string and array has explicit `.size()` upper bounds; every single-document path ID passes `isValidId()`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read:** `GET /workspaces/ws-owner/committees/com-1` with `auth == null` → `PERMISSION_DENIED`.
2. **Email Spoofing (Unverified Admin):** `GET /workspaces/ws-other` with `email: "ibnaljawzircy@gmail.com"`, `email_verified: false` → `PERMISSION_DENIED`.
3. **Cross-Tenant PII Read:** User B reads `/workspaces/ws-userA/teachers/tch-1` → `PERMISSION_DENIED`.
4. **Unscoped List Scraping:** User B runs `list` on `/workspaces/ws-userA/committees` without owning `resource.data.ownerId` → `PERMISSION_DENIED`.
5. **Identity Spoofing on Create:** User B creates `/workspaces/ws-userB` with `ownerId: "userA"` → `PERMISSION_DENIED`.
6. **Shadow Field Injection:** Owner creates a committee with extra ghost field `isAdmin: true` → `PERMISSION_DENIED`.
7. **ID Poisoning:** Owner writes `/workspaces/ws-owner/committees/../../bad$id` or 200-char ID → `PERMISSION_DENIED`.
8. **Orphaned Request Create:** Owner creates a request referencing nonexistent `committeeId: "com-9999"` → `PERMISSION_DENIED`.
9. **Client Timestamp Forgery:** Owner creates a teacher with client-supplied `createdAt` != `request.time` → `PERMISSION_DENIED`.
10. **Immutable Field Mutation:** Owner updates a committee attempting to change `ownerId` or `createdAt` → `PERMISSION_DENIED`.
11. **Terminal State Bypass:** Non-admin owner attempts to reopen a `CommitteeRequest` already in `status: "resolved"` → `PERMISSION_DENIED`.
12. **Value Poisoning / Oversized Array:** Owner updates committee `name` with a 500-char string or `students` with >200 items → `PERMISSION_DENIED`.
