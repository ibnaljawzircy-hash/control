import { ControlBasicProfile, ControlMemberEntry, ExamSession } from '../types/control';
import { toLatinDigits } from './digits';
import { computeDateFromSunday } from './schedule';

export const DEFAULT_SCHOOL_PRINCIPAL = 'عبدالعزيز بن محمد الشهري';
export const DEFAULT_CONTROL_HEAD = 'حسن محمد الزهراني';
export const DEFAULT_SEMESTER = 'الأول';

export const CONTROL_SEMESTER_PRESETS = ['الأول', 'الثاني', 'الثالث'] as const;

export const CONTROL_MEMBER_ROLE_PRESETS = [
  'عضو كنترول',
  'رصد وتدقيق',
  'استلام وتسليم الأوراق',
  'متابعة الغياب والاتصال',
  'التصوير والتغليف',
  'مشرف دور',
] as const;

/**
 * Automatically determines the Hijri academic year (e.g. "1448هـ")
 * from the active exam week start date or current system date.
 */
export function getAutoAcademicYear(session?: ExamSession | null): string {
  if (session?.weekStartDate) {
    const computed = computeDateFromSunday(session.weekStartDate, 0);
    const hijri = toLatinDigits(computed?.hijri || '');
    const match = hijri.match(/(14\d{2})/);
    if (match) {
      return `${match[1]}هـ`;
    }
  }

  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
      year: 'numeric',
    }).formatToParts(new Date());
    const hYear = toLatinDigits(parts.find((p) => p.type === 'year')?.value);
    if (hYear && /^14\d{2}$/.test(hYear)) {
      return `${hYear}هـ`;
    }
  } catch {
    // ignore Intl fallback errors
  }

  return '1448هـ';
}

export function mapSemesterToChoice(semester?: string | null): 'first' | 'second' | 'third' | 'none' {
  const s = (semester || '').trim();
  if (!s) return 'none';
  if (s.includes('الأول') || s.includes('الاول') || s === '1' || s === '١') return 'first';
  if (s.includes('الثاني') || s.includes('الثانى') || s === '2' || s === '٢') return 'second';
  if (s.includes('الثالث') || s === '3' || s === '٣') return 'third';
  return 'none';
}

export function createDefaultControlProfile(session?: ExamSession | null): ControlBasicProfile {
  return {
    academicYear: getAutoAcademicYear(session),
    semester: DEFAULT_SEMESTER,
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
 * Sanitizes and bounds the control room basic profile before saving.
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
    academicYear: cleanField(raw?.academicYear, 40),
    semester: cleanField(raw?.semester, 40),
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
  const autoYear = getAutoAcademicYear(session);
  if (!saved) {
    return createDefaultControlProfile(session);
  }

  return {
    academicYear:
      typeof saved.academicYear === 'string' && saved.academicYear.trim().length > 0
        ? saved.academicYear.trim()
        : autoYear,
    semester:
      typeof saved.semester === 'string' && saved.semester.trim().length > 0
        ? saved.semester.trim()
        : DEFAULT_SEMESTER,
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
