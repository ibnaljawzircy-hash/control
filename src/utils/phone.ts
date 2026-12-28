import { Committee, CommitteeRequest } from '../types/control';

export function normalizeDigits(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[^\d+]/g, '');
}

export function formatPhoneDisplay(raw?: string): string {
  const cleaned = normalizeDigits(raw).replace(/^\+/, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('966') && cleaned.length === 12) {
    return `0${cleaned.slice(3)}`;
  }
  return cleaned;
}

/** Saudi mobile as 05XXXXXXXX. Excel may give 9665XXXXXXXX or drop the leading zero. */
export function toLocalMobile(raw?: string): string {
  const digits = normalizeDigits(raw).replace(/\D/g, '').replace(/^00/, '');
  const local = digits.replace(/^966/, '').replace(/^0/, '');
  return /^5\d{8}$/.test(local) ? `0${local}` : '';
}

const plainName = (name?: string) =>
  (name ?? '')
    .replace(/[\u0640\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();

export interface StudentPhoneMatch {
  /** 'committeeId::studentId' -> 05XXXXXXXX */
  phones: Map<string, string>;
  unmatched: string[];
  invalid: string[];
}

/** Finds each file row among the current students by national id, or by a name that is not repeated. */
export function matchStudentPhones(
  committees: Committee[],
  rows: Array<{ name: string; nationalId?: string; guardianPhone?: string }>
): StudentPhoneMatch {
  const byId = new Map<string, string>();
  const byName = new Map<string, string | null>();
  for (const c of committees) {
    for (const s of c.students ?? []) {
      const key = `${c.id}::${s.id}`;
      if (s.nationalId?.trim()) byId.set(s.nationalId.trim(), key);
      const name = plainName(s.name);
      byName.set(name, byName.has(name) ? null : key);
    }
  }
  const result: StudentPhoneMatch = { phones: new Map(), unmatched: [], invalid: [] };
  for (const r of rows) {
    if (!r.guardianPhone?.trim()) continue;
    const key = byId.get(r.nationalId?.trim() || '-') ?? byName.get(plainName(r.name));
    const phone = toLocalMobile(r.guardianPhone);
    if (!key) result.unmatched.push(r.name);
    else if (!phone) result.invalid.push(r.name);
    else result.phones.set(key, phone);
  }
  return result;
}

export function getTelHref(raw?: string): string | null {
  const digits = normalizeDigits(raw).replace(/[^\d]/g, '');
  if (!digits || digits.length < 7) return null;
  if (digits.startsWith('05') && digits.length === 10) {
    return `tel:+966${digits.slice(1)}`;
  }
  if (digits.startsWith('5') && digits.length === 9) {
    return `tel:+966${digits}`;
  }
  if (digits.startsWith('00')) {
    return `tel:+${digits.slice(2)}`;
  }
  if (digits.startsWith('966')) {
    return `tel:+${digits}`;
  }
  return `tel:${digits}`;
}

export function getWhatsAppHref(
  raw: string | undefined,
  opts?: { studentName?: string; committeeName?: string; room?: string; absent?: boolean }
): string | null {
  const digits = normalizeDigits(raw).replace(/[^\d]/g, '');
  if (!digits || digits.length < 7) return null;

  let waDigits = digits;
  if (digits.startsWith('00')) {
    waDigits = digits.slice(2);
  } else if (digits.startsWith('05') && digits.length === 10) {
    waDigits = `966${digits.slice(1)}`;
  } else if (digits.startsWith('5') && digits.length === 9) {
    waDigits = `966${digits}`;
  }

  const studentPart = opts?.studentName ? `الطالب (${opts.studentName})` : 'ابنكم';
  const committeePart = opts?.committeeName
    ? ` في ${opts.committeeName}${opts.room ? ` (${opts.room})` : ''}`
    : '';
  const message =
    opts?.absent === false
      ? `السلام عليكم ورحمة الله وبركاته، معكم كنترول الاختبارات بخصوص ${studentPart}${committeePart}. نرجو التواصل معنا بشكل عاجل.`
      : `السلام عليكم ورحمة الله وبركاته، نفيدكم من كنترول الاختبارات بأن ${studentPart} لم يحضر إلى لجنة الاختبار${committeePart}. نرجو التواصل معنا بشكل عاجل للاطمئنان واتخاذ اللازم.`;

  return `https://wa.me/${waDigits}?text=${encodeURIComponent(message)}`;
}

export function resolveRequestPhone(
  req: CommitteeRequest,
  committee?: Committee
): string | undefined {
  if (req.guardianPhone) return req.guardianPhone;
  if (!committee?.students?.length) return undefined;
  const matched = committee.students.find(
    (s) =>
      (req.seatNumber && s.seatNumber === req.seatNumber) ||
      (req.studentName && s.name === req.studentName)
  );
  return matched?.guardianPhone;
}
