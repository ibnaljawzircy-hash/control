import { ControlBasicProfile, ControlMemberEntry, ExamSession } from '../types/control';

export const DEFAULT_SCHOOL_PRINCIPAL = 'عبدالعزيز بن محمد الشهري';
export const DEFAULT_CONTROL_HEAD = 'حسن محمد الزهراني';

export const CONTROL_MEMBER_ROLE_PRESETS = [
  'عضو كنترول',
  'رصد وتدقيق',
  'استلام وتسليم الأوراق',
  'متابعة الغياب والاتصال',
  'التصوير والتغليف',
  'مشرف دور',
] as const;

export function createDefaultControlProfile(): ControlBasicProfile {
  return {
    schoolPrincipal: DEFAULT_SCHOOL_PRINCIPAL,
    examCommitteeChair: '',
    controlHead: DEFAULT_CONTROL_HEAD,
    controlMembers: [],
  };
}

function cleanField(value: unknown, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen);
}

/**
 * Sanitizes and bounds the control room basic profile before saving to Firestore.
 */
export function sanitizeControlProfile(
  raw?: Partial<ControlBasicProfile> | null
): ControlBasicProfile {
  const members: ControlMemberEntry[] = Array.isArray(raw?.controlMembers)
    ? raw.controlMembers
        .slice(0, 40)
        .map((m, idx) => {
          const name = cleanField(m?.name, 120);
          if (!name) return null;
          const id =
            cleanField(m?.id, 64).replace(/[^a-zA-Z0-9_-]/g, '') || `cm-${idx + 1}`;
          const role = cleanField(m?.role, 80);
          const phone = cleanField(m?.phone, 32);
          return {
            id,
            name,
            ...(role ? { role } : {}),
            ...(phone ? { phone } : {}),
          } as ControlMemberEntry;
        })
        .filter((x): x is ControlMemberEntry => x !== null)
    : [];

  return {
    schoolPrincipal: cleanField(raw?.schoolPrincipal, 120),
    examCommitteeChair: cleanField(raw?.examCommitteeChair, 120),
    controlHead: cleanField(raw?.controlHead, 120),
    controlMembers: members,
  };
}

/**
 * Resolves the effective control profile from ExamSession with graceful defaults
 * when the workspace hasn't saved custom values yet.
 */
export function resolveControlProfile(session?: ExamSession | null): ControlBasicProfile {
  const saved = session?.controlProfile;
  if (!saved) {
    return createDefaultControlProfile();
  }

  return {
    schoolPrincipal:
      typeof saved.schoolPrincipal === 'string'
        ? saved.schoolPrincipal
        : DEFAULT_SCHOOL_PRINCIPAL,
    examCommitteeChair:
      typeof saved.examCommitteeChair === 'string' ? saved.examCommitteeChair : '',
    controlHead:
      typeof saved.controlHead === 'string' ? saved.controlHead : DEFAULT_CONTROL_HEAD,
    controlMembers: Array.isArray(saved.controlMembers)
      ? saved.controlMembers.map((m, idx) => ({
          id: m.id || `cm-${idx + 1}`,
          name: m.name || '',
          role: m.role || '',
          phone: m.phone || '',
        }))
      : [],
  };
}
