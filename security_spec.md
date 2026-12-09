# Security Specification — Exam Control Room Firestore Rules (Shared School Workspace + Silent Anonymous Auth)

## 1. Data Invariants
1. **Master Gate via Revocable Workspace Membership:** Every subcollection (`committees`, `requests`, `teachers`, `paperTracking`) under `/workspaces/{workspaceId}` strictly requires an authenticated Firebase session (`request.auth != null`, supporting silent Anonymous Auth for QR-code proctor phones and Vercel control room screens) AND an active membership document at `/workspaces/{workspaceId}/members/{request.auth.uid}` (or verified admin). Deleting a member document immediately revokes all subcollection access.
2. **Self-Enrollment Boundary & Anti-Escalation:** Anonymous/authenticated operators may only self-enroll into the designated shared workspace (`school-main`) under their own UID (`memberId == request.auth.uid`) with fixed non-privileged role `role == 'operator'`. Updating a member document is strictly forbidden (`allow update: if false`), and only verified admins (`request.auth.token.email_verified == true`) can manage `/admins/{adminId}` or revoke members.
3. **Verified Admin Boundary:** Admin privilege checks (`isBootstrappedAdmin()` / `isAdmin()`) strictly require `request.auth.token.email_verified == true`. Unverified emails and anonymous tokens can never elevate to admin.
4. **Scoped List Enforcement:** Every `allow list` rule explicitly evaluates `resource.data.workspaceId == workspaceId` together with `isWorkspaceMember(workspaceId)` (never blanket `isSignedIn()`).
5. **Relational Integrity:** A `CommitteeRequest` cannot be created unless its referenced `committeeId` exists in `/workspaces/{workspaceId}/committees/{committeeId}`.
6. **Immutability & Temporal Integrity:** `ownerId`, `workspaceId`, `id`, and `createdAt` are immutable after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
7. **Terminal State Locking:** Once a `CommitteeRequest` reaches `status == 'resolved'`, non-admin updates are strictly rejected.
8. **Strict Keys & Size Bounds:** Every create enforces `hasAll` + `hasOnly`; every update enforces `affectedKeys().hasOnly(...)` per action; every string and array has explicit `.size()` upper bounds; every single-document path ID passes `isValidId()`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read:** `GET /workspaces/school-main/committees/com-1` with `auth == null` → `PERMISSION_DENIED`.
2. **Email Spoofing (Unverified Admin):** `GET /admins/admin-1` with `email: "ibnaljawzircy@gmail.com"`, `email_verified: false` → `PERMISSION_DENIED`.
3. **Unenrolled Session Read (Master Gate):** Authenticated user without `/workspaces/school-main/members/{uid}` reads `/workspaces/school-main/teachers/tch-1` → `PERMISSION_DENIED`.
4. **Self-Assigned Admin Role:** Anonymous user attempts to create `/workspaces/school-main/members/{uid}` with `role: "admin"` → `PERMISSION_DENIED`.
5. **Member Impersonation:** User B attempts to create `/workspaces/school-main/members/userA` → `PERMISSION_DENIED`.
6. **Shadow Field Injection:** Member creates a committee with extra ghost field `isAdmin: true` → `PERMISSION_DENIED`.
7. **ID Poisoning:** Member writes `/workspaces/school-main/committees/bad$id!@#` or 200-char ID → `PERMISSION_DENIED`.
8. **Orphaned Request Create:** Member creates a request referencing nonexistent `committeeId: "com-9999"` → `PERMISSION_DENIED`.
9. **Client Timestamp Forgery:** Member creates a teacher with client-supplied `createdAt` != `request.time` → `PERMISSION_DENIED`.
10. **Immutable Field Mutation:** Member updates a committee attempting to change `ownerId` or `createdAt` → `PERMISSION_DENIED`.
11. **Terminal State Bypass:** Non-admin member attempts to reopen a `CommitteeRequest` already in `status: "resolved"` → `PERMISSION_DENIED`.
12. **Value Poisoning / Oversized Array:** Member updates committee `name` with a 500-char string or `students` with >200 items → `PERMISSION_DENIED`.
