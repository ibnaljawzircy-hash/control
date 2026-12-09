/**
 * Security Rule Verification Suite — The "Dirty Dozen" Payloads
 * Verifies every adversarial payload listed in security_spec.md is rejected (PERMISSION_DENIED).
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email?: string; email_verified?: boolean; isAnonymous?: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Read of Committee Roster',
    operation: 'get',
    path: '/workspaces/school-main/committees/com-1',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Email Spoofing with Unverified Admin Token',
    operation: 'get',
    path: '/admins/other-admin',
    auth: { uid: 'attacker', email: 'ibnaljawzircy@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unenrolled Session Read (Master Gate Check)',
    operation: 'get',
    path: '/workspaces/school-main/teachers/tch-1',
    auth: { uid: 'unenrolled-user', isAnonymous: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Privilege Escalation via Self-Assigned Admin Role in Member Doc',
    operation: 'create',
    path: '/workspaces/school-main/members/anon-1',
    auth: { uid: 'anon-1', isAnonymous: true },
    payload: { uid: 'anon-1', workspaceId: 'school-main', role: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Member Impersonation Creating Another UID Membership',
    operation: 'create',
    path: '/workspaces/school-main/members/victim-uid',
    auth: { uid: 'attacker-uid', isAnonymous: true },
    payload: { uid: 'victim-uid', workspaceId: 'school-main', role: 'operator' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow Field Injection on Committee Create',
    operation: 'create',
    path: '/workspaces/school-main/committees/com-1',
    auth: { uid: 'anon-member', isAnonymous: true },
    payload: {
      id: 'com-1',
      ownerId: 'anon-member',
      workspaceId: 'school-main',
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
    path: '/workspaces/school-main/committees/bad$id!@#',
    auth: { uid: 'anon-member', isAnonymous: true },
    payload: { id: 'bad$id!@#', ownerId: 'anon-member' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Orphaned Request Referencing Missing Committee',
    operation: 'create',
    path: '/workspaces/school-main/requests/req-1',
    auth: { uid: 'anon-member', isAnonymous: true },
    payload: {
      id: 'req-1',
      ownerId: 'anon-member',
      workspaceId: 'school-main',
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
    path: '/workspaces/school-main/teachers/tch-1',
    auth: { uid: 'anon-member', isAnonymous: true },
    payload: {
      id: 'tch-1',
      ownerId: 'anon-member',
      workspaceId: 'school-main',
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
    path: '/workspaces/school-main/committees/com-1',
    auth: { uid: 'anon-member', isAnonymous: true },
    payload: { ownerId: 'other-uid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Terminal State Bypass on Resolved Request',
    operation: 'update',
    path: '/workspaces/school-main/requests/req-resolved',
    auth: { uid: 'anon-member', isAnonymous: true },
    payload: { status: 'pending' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Value Poisoning with Oversized Name String (>100 chars)',
    operation: 'update',
    path: '/workspaces/school-main/committees/com-1',
    auth: { uid: 'anon-member', isAnonymous: true },
    payload: { name: 'x'.repeat(250) },
    expected: 'PERMISSION_DENIED',
  },
];
