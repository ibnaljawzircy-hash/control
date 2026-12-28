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
