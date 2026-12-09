/**
 * Security Rule Verification Suite — The "Dirty Dozen" Payloads
 * Verifies every adversarial payload listed in security_spec.md is rejected (PERMISSION_DENIED).
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Read of Committee Roster',
    operation: 'get',
    path: '/workspaces/ws-userA/committees/com-1',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Email Spoofing with Unverified Admin Token',
    operation: 'get',
    path: '/workspaces/ws-userA',
    auth: { uid: 'attacker', email: 'ibnaljawzircy@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-Tenant PII Read (Teacher Phone)',
    operation: 'get',
    path: '/workspaces/ws-userA/teachers/tch-1',
    auth: { uid: 'userB', email: 'b@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Unscoped List Scraping of Committees',
    operation: 'list',
    path: '/workspaces/ws-userA/committees',
    auth: { uid: 'userB', email: 'b@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity Spoofing on Workspace Create',
    operation: 'create',
    path: '/workspaces/ws-userB',
    auth: { uid: 'userB', email: 'b@example.com', email_verified: true },
    payload: { ownerId: 'userA', session: {} },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow Field Injection on Committee Create',
    operation: 'create',
    path: '/workspaces/ws-userA/committees/com-1',
    auth: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: {
      id: 'com-1',
      ownerId: 'userA',
      workspaceId: 'ws-userA',
      number: 1,
      name: 'لجنة 1',
      isVerifiedAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'ID Poisoning with Invalid Characters',
    operation: 'create',
    path: '/workspaces/ws-userA/committees/bad$id!@#',
    auth: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { id: 'bad$id!@#', ownerId: 'userA' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Orphaned Request Referencing Missing Committee',
    operation: 'create',
    path: '/workspaces/ws-userA/requests/req-1',
    auth: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: {
      id: 'req-1',
      ownerId: 'userA',
      workspaceId: 'ws-userA',
      committeeId: 'com-missing-999',
      type: 'absence',
      status: 'pending',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client Timestamp Forgery on Teacher Create',
    operation: 'create',
    path: '/workspaces/ws-userA/teachers/tch-1',
    auth: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: {
      id: 'tch-1',
      ownerId: 'userA',
      workspaceId: 'ws-userA',
      name: 'أ. خالد',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable ownerId Mutation on Committee Update',
    operation: 'update',
    path: '/workspaces/ws-userA/committees/com-1',
    auth: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { ownerId: 'userB' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Terminal State Bypass on Resolved Request',
    operation: 'update',
    path: '/workspaces/ws-userA/requests/req-resolved',
    auth: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { status: 'pending' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Value Poisoning with Oversized Name String (>100 chars)',
    operation: 'update',
    path: '/workspaces/ws-userA/committees/com-1',
    auth: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { name: 'x'.repeat(250) },
    expected: 'PERMISSION_DENIED',
  },
];
