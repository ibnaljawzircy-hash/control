import * as XLSX from 'xlsx';
import { Committee } from '../types/control';
import { getNoorGradeCode, inferCommitteeStageFromRows } from './distribution';
import { toLocalMobile } from './phone';
import { resolveUnifiedGradeForStage } from './questionEnvelopePdf';

export interface ImportedStudentRow {
  guardianPhone?: string; // الجوال
  section: string; // الفصل
  grade: string; // رقم الصف
  name: string; // اسم الطالب
  nationalId: string; // رقم الطالب
  committeeLabel: string; // رقم اللجنة (فارغ عند الاستيراد ويُصدر عند التوليد)
  committeeNumber: number; // 0 إذا كان فارغاً عند الاستيراد
  seatNumber: string; // رقم الجلوس (فارغ عند الاستيراد ويُصدر عند التوليد)
  stage?: string; // المرحلة (العمود F في قالب اللجان)
}

export interface ImportedTeacherRow {
  name: string;
  phone: string;
  specialty: string;
  teachingClasses: string; // الفصول التي يدرسها
  committeeLabel?: string;
}

function normalizeArabicDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

function normalizeHeader(raw: unknown): string {
  const s = String(raw ?? '')
    .replace(/\uFEFF/g, '')
    .replace(/[\u0640\u064B-\u065F\u0670]/g, '') // tatweel + Arabic diacritics (tashkeel)
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim()
    .toLowerCase();
  return s.replace(/\s+/g, ' ');
}

function cleanCell(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).replace(/\uFEFF/g, '').trim();
}

/** Excel shows long numbers (966… mobiles, ids) as 9.66E+11; read their real digits instead. */
function showLongNumbers(sheet: XLSX.WorkSheet): void {
  for (const [address, cell] of Object.entries(sheet)) {
    if (address[0] === '!') continue;
    if (cell?.t === 'n' && Number.isInteger(cell.v) && Math.abs(cell.v) >= 1e8) {
      cell.w = String(cell.v);
    }
  }
}

export function extractCommitteeNumber(label: string, fallbackIndex: number): number {
  const normalized = normalizeArabicDigits(label);
  const match = normalized.match(/\d+/);
  if (match) {
    const n = Number(match[0]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return fallbackIndex;
}

export async function parseCommitteesExcelFile(file: File): Promise<{
  rows: ImportedStudentRow[];
  committeeSummary: Array<{
    number: number;
    label: string;
    count: number;
    stageId: 'stage-elementary' | 'stage-middle';
  }>;
  hasUnassignedCommittees: boolean;
  unassignedCount: number;
}> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('ملف الإكسل فارغ ولا يحتوي على أوراق عمل.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  showLongNumbers(sheet);
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  });

  if (matrix.length === 0) {
    throw new Error('لم يتم العثور على بيانات داخل الملف.');
  }

  // Locate header row within the first 6 rows
  let headerRowIdx = 0;
  let colMap = {
    phone: -1,
    section: -1,
    grade: -1,
    name: -1,
    nationalId: -1,
    committee: -1,
    seatNumber: -1,
    stage: -1,
  };

  for (let r = 0; r < Math.min(6, matrix.length); r++) {
    const row = matrix[r] ?? [];
    const candidate = {
      phone: -1,
      section: -1,
      grade: -1,
      name: -1,
      nationalId: -1,
      committee: -1,
      seatNumber: -1,
      stage: -1,
    };

    row.forEach((cell, idx) => {
      const h = normalizeHeader(cell);
      if (!h) return;
      if (
        candidate.phone === -1 &&
        (h.includes('جوال') || h.includes('هاتف') || h.includes('تواصل') || h.includes('phone') || h.includes('mobile'))
      ) {
        candidate.phone = idx;
      } else if (
        candidate.section === -1 &&
        (h.includes('فصل') || h.includes('شعبه') || h === 'section' || h === 'class')
      ) {
        candidate.section = idx;
      } else if (
        candidate.stage === -1 &&
        (h.includes('مرحل') || h === 'stage')
      ) {
        candidate.stage = idx;
      } else if (
        candidate.grade === -1 &&
        (h.includes('رقم الصف') || h.includes('صف') || h === 'grade')
      ) {
        candidate.grade = idx;
      } else if (
        candidate.name === -1 &&
        (h === 'الاسم' || h.includes('اسم الطالب') || h.includes('اسم') || h === 'name')
      ) {
        candidate.name = idx;
      } else if (
        candidate.committee === -1 &&
        (h.includes('رقم اللجنه') || h.includes('لجنه') || h === 'committee')
      ) {
        candidate.committee = idx;
      } else if (
        candidate.seatNumber === -1 &&
        (h.includes('رقم الجلوس') || h.includes('جلوس') || h.includes('مقعد') || h === 'seat')
      ) {
        candidate.seatNumber = idx;
      } else if (
        candidate.nationalId === -1 &&
        (h.includes('رقم الطالب') ||
          h.includes('هويه') ||
          h.includes('سجل') ||
          h.includes('اقامه') ||
          h.includes('student id') ||
          h === 'id')
      ) {
        candidate.nationalId = idx;
      }
    });

    const matches = Object.values(candidate).filter((v) => v !== -1).length;
    if (matches >= 2 && candidate.name !== -1) {
      headerRowIdx = r;
      colMap = candidate;
      break;
    }
  }

  // Fallback to exact 7-column order:
  // الجوال | الفصل | رقم الصف | اسم الطالب | رقم الطالب | رقم اللجنة | رقم الجلوس
  if (colMap.name === -1) {
    colMap = {
      phone: 0,
      section: 1,
      grade: 2,
      name: 3,
      nationalId: 4,
      committee: 5,
      seatNumber: 6,
      stage: -1,
    };
    headerRowIdx = 0;
  }

  const rows: ImportedStudentRow[] = [];
  const committeeCounts = new Map<
    number,
    { label: string; count: number; stageRows: Array<{ stage?: string; grade?: string }> }
  >();
  let unassignedCount = 0;

  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;

    const name = colMap.name >= 0 ? cleanCell(row[colMap.name]) : '';
    if (!name) continue;

    const phoneRaw = colMap.phone >= 0 ? normalizeArabicDigits(cleanCell(row[colMap.phone])) : '';
    const section = colMap.section >= 0 ? normalizeArabicDigits(cleanCell(row[colMap.section])) : '';
    const grade = colMap.grade >= 0 ? normalizeArabicDigits(cleanCell(row[colMap.grade])) : '';
    const nationalId = colMap.nationalId >= 0 ? normalizeArabicDigits(cleanCell(row[colMap.nationalId])) : '';
    const committeeRaw = colMap.committee >= 0 ? cleanCell(row[colMap.committee]) : '';
    const seatRaw = colMap.seatNumber >= 0 ? normalizeArabicDigits(cleanCell(row[colMap.seatNumber])) : '';
    const stageRaw = colMap.stage >= 0 ? cleanCell(row[colMap.stage]) : '';

    const hasCommittee = Boolean(committeeRaw);
    const committeeNumber = hasCommittee ? extractCommitteeNumber(committeeRaw, 0) : 0;
    let committeeLabel = '';

    if (committeeNumber > 0) {
      const normalizedLabel = committeeRaw.includes('لجنة')
        ? committeeRaw
        : `لجنة ${committeeNumber}`;
      const entry = committeeCounts.get(committeeNumber) ?? {
        label: normalizedLabel,
        count: 0,
        stageRows: [],
      };
      entry.count += 1;
      entry.stageRows.push({ stage: stageRaw || undefined, grade: grade || undefined });
      committeeCounts.set(committeeNumber, entry);
      committeeLabel = entry.label;
    } else {
      unassignedCount += 1;
    }

    rows.push({
      guardianPhone: toLocalMobile(phoneRaw) || phoneRaw || undefined,
      section,
      grade,
      name,
      nationalId,
      committeeLabel,
      committeeNumber,
      seatNumber: seatRaw,
      stage: stageRaw || undefined,
    });
  }

  if (rows.length === 0) {
    throw new Error(
      'لم يتم العثور على صفوف طلاب صالحة. تأكد من وجود الأعمدة: الجوال، الفصل، رقم الصف، اسم الطالب، رقم الطالب، رقم اللجنة، رقم الجلوس.'
    );
  }

  const committeeSummary = Array.from(committeeCounts.entries())
    .map(([number, info]) => ({
      number,
      label: info.label,
      count: info.count,
      stageId: inferCommitteeStageFromRows(info.stageRows, 'stage-elementary'),
    }))
    .sort((a, b) => a.number - b.number);

  const hasUnassignedCommittees =
    unassignedCount > 0 || rows.some((r) => !r.seatNumber);

  return { rows, committeeSummary, hasUnassignedCommittees, unassignedCount };
}

const ARABIC_ORDINAL_COMMITTEE_MAP: Record<string, number> = {
  الاولي: 1,
  الاول: 1,
  الثانيه: 2,
  الثاني: 2,
  الثالثه: 3,
  الثالث: 3,
  الرابعه: 4,
  الرابع: 4,
  الخامسه: 5,
  الخامس: 5,
  السادسه: 6,
  السادس: 6,
  السابعه: 7,
  السابع: 7,
  الثامنه: 8,
  الثامن: 8,
  التاسعه: 9,
  التاسع: 9,
  العاشره: 10,
  العاشر: 10,
};

function parseCommitteeCellNumber(raw: string): number {
  const digitsNum = extractCommitteeNumber(raw, 0);
  if (digitsNum > 0) return digitsNum;
  const norm = normalizeHeader(raw);
  for (const [word, num] of Object.entries(ARABIC_ORDINAL_COMMITTEE_MAP)) {
    if (norm.includes(word)) return num;
  }
  return 0;
}

/**
 * Dedicated parser for pre-distributed committees Excel files matching:
 * الصف | الاسم | الهوية | رقم الجلوس | اللجنة
 * (plus optional الفصل / الجوال columns if present, and supports single or multi-sheet workbooks).
 * Completely isolated from parseCommitteesExcelFile so existing import flows remain untouched.
 */
export async function parsePreDistributedCommitteesExcelFile(file: File): Promise<{
  rows: ImportedStudentRow[];
  committeeSummary: Array<{
    number: number;
    label: string;
    count: number;
    firstSeat: string;
    lastSeat: string;
    grades: string[];
    stageId: 'stage-elementary' | 'stage-middle';
  }>;
}> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('ملف الإكسل فارغ ولا يحتوي على أوراق عمل.');
  }

  const rows: ImportedStudentRow[] = [];
  const committeeStats = new Map<
    number,
    {
      label: string;
      count: number;
      firstSeat: string;
      lastSeat: string;
      grades: Set<string>;
      stageRows: Array<{ stage?: string; grade?: string }>;
    }
  >();

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    showLongNumbers(sheet);
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      raw: false,
    });
    if (matrix.length === 0) continue;

    let headerRowIdx = -1;
    let colMap = {
      grade: -1,
      name: -1,
      nationalId: -1,
      seatNumber: -1,
      committee: -1,
      stage: -1,
      section: -1,
      phone: -1,
    };

    for (let r = 0; r < Math.min(10, matrix.length); r++) {
      const row = matrix[r] ?? [];
      const candidate = {
        grade: -1,
        name: -1,
        nationalId: -1,
        seatNumber: -1,
        committee: -1,
        stage: -1,
        section: -1,
        phone: -1,
      };

      row.forEach((cell, idx) => {
        const h = normalizeHeader(cell);
        if (!h) return;
        if (
          candidate.committee === -1 &&
          (h === 'اللجنه' || h === 'لجنه' || h.includes('رقم اللجنه') || h.includes('لجنه') || h === 'committee')
        ) {
          candidate.committee = idx;
        } else if (
          candidate.stage === -1 &&
          (h === 'المرحله' || h === 'مرحله' || h.includes('مرحل') || h === 'stage')
        ) {
          candidate.stage = idx;
        } else if (
          candidate.seatNumber === -1 &&
          (h.includes('رقم الجلوس') || h.includes('جلوس') || h.includes('مقعد') || h === 'seat')
        ) {
          candidate.seatNumber = idx;
        } else if (
          candidate.nationalId === -1 &&
          (h === 'الهويه' ||
            h.includes('هويه') ||
            h.includes('سجل') ||
            h.includes('اقامه') ||
            h.includes('رقم الطالب') ||
            h.includes('student id') ||
            h === 'id')
        ) {
          candidate.nationalId = idx;
        } else if (
          candidate.name === -1 &&
          (h === 'الاسم' || h.includes('اسم الطالب') || h.includes('اسم') || h === 'name')
        ) {
          candidate.name = idx;
        } else if (
          candidate.grade === -1 &&
          (h === 'الصف' || h.includes('رقم الصف') || h.includes('صف') || h === 'grade')
        ) {
          candidate.grade = idx;
        } else if (
          candidate.section === -1 &&
          (h.includes('فصل') || h.includes('شعبه') || h === 'section' || h === 'class')
        ) {
          candidate.section = idx;
        } else if (
          candidate.phone === -1 &&
          (h.includes('جوال') || h.includes('هاتف') || h.includes('تواصل') || h.includes('phone') || h.includes('mobile'))
        ) {
          candidate.phone = idx;
        }
      });

      const matches = Object.values(candidate).filter((v) => v !== -1).length;
      if (matches >= 2 && candidate.name !== -1) {
        headerRowIdx = r;
        colMap = candidate;
        break;
      }
    }

    // Fallback to exact 6-column layout: A=الصف | B=الاسم | C=الهوية | D=رقم الجلوس | E=اللجنة | F=المرحلة
    if (headerRowIdx === -1) {
      if (workbook.SheetNames.length > 1 && rows.length > 0) {
        // Skip auxiliary non-student sheets in multi-sheet workbooks
        continue;
      }
      colMap = {
        grade: 0,
        name: 1,
        nationalId: 2,
        seatNumber: 3,
        committee: 4,
        stage: 5,
        section: -1,
        phone: -1,
      };
      headerRowIdx = 0;
    }

    const sheetFallbackCommitteeNum = parseCommitteeCellNumber(sheetName);
    let lastSeenCommitteeNum = 0;
    let lastSeenCommitteeLabel = '';

    for (let r = headerRowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r];
      if (!Array.isArray(row)) continue;

      const name = colMap.name >= 0 ? cleanCell(row[colMap.name]) : '';
      if (!name) continue;
      // Guard against repeated header rows mid-sheet
      const normalizedName = normalizeHeader(name);
      if (normalizedName === 'الاسم' || normalizedName === 'اسم الطالب') continue;

      const grade = colMap.grade >= 0 ? normalizeArabicDigits(cleanCell(row[colMap.grade])) : '';
      const nationalId =
        colMap.nationalId >= 0 ? normalizeArabicDigits(cleanCell(row[colMap.nationalId])) : '';
      const seatNumber =
        colMap.seatNumber >= 0 ? normalizeArabicDigits(cleanCell(row[colMap.seatNumber])) : '';
      const section =
        colMap.section >= 0 ? normalizeArabicDigits(cleanCell(row[colMap.section])) : '';
      const phoneRaw =
        colMap.phone >= 0 ? normalizeArabicDigits(cleanCell(row[colMap.phone])) : '';
      const committeeRaw = colMap.committee >= 0 ? cleanCell(row[colMap.committee]) : '';
      const stageRaw = colMap.stage >= 0 ? cleanCell(row[colMap.stage]) : '';

      let committeeNumber = committeeRaw ? parseCommitteeCellNumber(committeeRaw) : 0;
      let committeeLabel = '';

      if (committeeNumber > 0) {
        committeeLabel = committeeRaw.includes('لجنة')
          ? committeeRaw
          : `لجنة ${committeeNumber}`;
        lastSeenCommitteeNum = committeeNumber;
        lastSeenCommitteeLabel = committeeLabel;
      } else if (lastSeenCommitteeNum > 0) {
        committeeNumber = lastSeenCommitteeNum;
        committeeLabel = lastSeenCommitteeLabel;
      } else if (sheetFallbackCommitteeNum > 0) {
        committeeNumber = sheetFallbackCommitteeNum;
        committeeLabel = `لجنة ${sheetFallbackCommitteeNum}`;
      }

      if (committeeNumber <= 0) continue;

      const stat = committeeStats.get(committeeNumber) ?? {
        label: committeeLabel,
        count: 0,
        firstSeat: seatNumber,
        lastSeat: seatNumber,
        grades: new Set<string>(),
        stageRows: [],
      };
      stat.count += 1;
      if (!stat.firstSeat && seatNumber) stat.firstSeat = seatNumber;
      if (seatNumber) stat.lastSeat = seatNumber;
      if (grade) stat.grades.add(grade);
      stat.stageRows.push({ stage: stageRaw || undefined, grade: grade || undefined });
      committeeStats.set(committeeNumber, stat);

      rows.push({
        guardianPhone: toLocalMobile(phoneRaw) || phoneRaw || undefined,
        section,
        grade,
        name,
        nationalId,
        committeeLabel: stat.label,
        committeeNumber,
        seatNumber,
        stage: stageRaw || undefined,
      });
    }
  }

  if (rows.length === 0) {
    throw new Error(
      'لم يتم العثور على بيانات لجان صالحة داخل الملف. تأكد من وجود الأعمدة: الصف، الاسم، الهوية، رقم الجلوس، اللجنة، المرحلة.'
    );
  }

  const committeeSummary = Array.from(committeeStats.entries())
    .map(([number, info]) => ({
      number,
      label: info.label,
      count: info.count,
      firstSeat: info.firstSeat,
      lastSeat: info.lastSeat,
      grades: Array.from(info.grades),
      stageId: inferCommitteeStageFromRows(info.stageRows, 'stage-elementary'),
    }))
    .sort((a, b) => a.number - b.number);

  return { rows, committeeSummary };
}

export async function parseTeachersExcelFile(file: File): Promise<ImportedTeacherRow[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('ملف الإكسل فارغ.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  if (matrix.length === 0) {
    throw new Error('لم يتم العثور على بيانات داخل الملف.');
  }

  // Default column order matches the requested template:
  // اسم المعلم | الجوال | التخصص | الفصول التي يدرسها
  let headerRowIdx = -1;
  let colMap = { name: 0, phone: 1, specialty: 2, teachingClasses: 3, committee: -1 };

  for (let r = 0; r < Math.min(5, matrix.length); r++) {
    const row = matrix[r] ?? [];
    const candidate = { name: -1, phone: -1, specialty: -1, teachingClasses: -1, committee: -1 };

    row.forEach((cell, idx) => {
      const h = normalizeHeader(cell);
      if (!h) return;
      if (candidate.name === -1 && (h.includes('اسم') || h.includes('معلم') || h.includes('ملاحظ') || h === 'name')) {
        candidate.name = idx;
      } else if (candidate.phone === -1 && (h.includes('جوال') || h.includes('هاتف') || h.includes('رقم') || h.includes('phone'))) {
        candidate.phone = idx;
      } else if (candidate.specialty === -1 && (h.includes('تخصص') || h.includes('ماده') || h.includes('subject'))) {
        candidate.specialty = idx;
      } else if (
        candidate.teachingClasses === -1 &&
        (h.includes('فصول') || h.includes('يدرس') || h.includes('صفوف') || h.includes('فصل') || h.includes('class'))
      ) {
        candidate.teachingClasses = idx;
      } else if (candidate.committee === -1 && h.includes('لجنه')) {
        candidate.committee = idx;
      }
    });

    if (candidate.name !== -1) {
      headerRowIdx = r;
      colMap = candidate;
      break;
    }
  }

  const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
  const rows: ImportedTeacherRow[] = [];

  for (let r = startRow; r < matrix.length; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;
    const name = colMap.name >= 0 ? cleanCell(row[colMap.name]) : '';
    if (!name) continue;
    rows.push({
      name,
      phone: colMap.phone >= 0 ? normalizeArabicDigits(cleanCell(row[colMap.phone])) : '',
      specialty: colMap.specialty >= 0 ? cleanCell(row[colMap.specialty]) : '',
      teachingClasses:
        colMap.teachingClasses >= 0
          ? normalizeArabicDigits(cleanCell(row[colMap.teachingClasses]))
          : '',
      committeeLabel: colMap.committee >= 0 ? cleanCell(row[colMap.committee]) : '',
    });
  }

  if (rows.length === 0) {
    throw new Error('لم يتم العثور على أسماء معلمين داخل الملف.');
  }

  return rows;
}

export function downloadCommitteesExcelTemplate(): void {
  const data = [
    ['الصف', 'الفصل', 'اسم الطالب', 'الهوية', 'الجوال', 'رقم اللجنة', 'رقم الجلوس'],
    ['الرابع', '1', 'أحمد سعد العتيبي', '1123456789', '0501234567', '', ''],
    ['الخامس', '1', 'محمد فهد القحطاني', '1123456790', '0552345678', '', ''],
    ['السادس', '2', 'عبدالله خالد الشمري', '1123456791', '0543456789', '', ''],
    ['الأول', '1', 'سلمان ناصر الحربي', '1123456792', '0564567890', '', ''],
    ['الثاني', '1', 'خالد فيصل الدوسري', '1123456793', '0535678901', '', ''],
    ['الثالث', '2', 'فهد عبدالعزيز الزهراني', '1123456794', '0596789012', '', ''],
  ];
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [
    { wch: 14 },
    { wch: 10 },
    { wch: 28 },
    { wch: 16 },
    { wch: 16 },
    { wch: 13 },
    { wch: 13 },
  ];
  const wb = XLSX.utils.book_new();
  if (!wb.Workbook) wb.Workbook = {};
  wb.Workbook.Views = [{ RTL: true }];
  XLSX.utils.book_append_sheet(wb, ws, 'أسماء الطلاب');
  XLSX.writeFile(wb, 'قالب-أسماء-الطلاب.xlsx');
}

/**
 * The school's committees template: الصف | الاسم | الهوية | رقم الجلوس | اللجنة | المرحلة | رقم الجوال.
 * Filled with the current students when they exist, so only the mobile column is left to complete.
 */
export function downloadPreDistributedCommitteesTemplate(committees: Committee[] = []): void {
  const header = ['الصف', 'الاسم', 'الهوية', 'رقم الجلوس', 'اللجنة', 'المرحلة', 'رقم الجوال'];
  const current = [...committees]
    .sort((a, b) => a.number - b.number)
    .flatMap((c) =>
      (c.students ?? []).map((s) => {
        const rank = resolveUnifiedGradeForStage(s.grade, c.stageId || '')?.rank;
        const isMiddle = rank && rank !== 9 ? rank > 10 : c.stageId === 'stage-middle';
        return [
          s.grade || '',
          s.name,
          s.nationalId || '',
          s.seatNumber,
          c.number,
          isMiddle ? 'متوسط' : 'ابتدائي',
          toLocalMobile(s.guardianPhone) || s.guardianPhone || '',
        ];
      })
    );
  const sample = [
    ['الرابع', 'أحمد سعد العتيبي', '1123456789', '401', 1, 'ابتدائي', '0501234567'],
    ['الأول', 'سلمان ناصر الحربي', '1123456792', '101', 2, 'متوسط', '0564567890'],
  ];
  const ws = XLSX.utils.aoa_to_sheet([header, ...(current.length > 0 ? current : sample)]);
  ws['!cols'] = [10, 34, 14, 12, 8, 10, 16].map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  if (!wb.Workbook) wb.Workbook = {};
  wb.Workbook.Views = [{ RTL: true }];
  XLSX.utils.book_append_sheet(wb, ws, 'توزيع الطلاب على اللجان');
  XLSX.writeFile(wb, 'قالب اللجان.xlsx');
}

export function downloadTeachersExcelTemplate(): void {
  const data = [
    ['اسم المعلم', 'الجوال', 'التخصص', 'الفصول التي يدرسها'],
    ['نايف عبدالمحسن اللهيبي', '0555354233', 'الرياضيات', 'رابع1، رابع2'],
    ['بندر عبدالهادي الغامدي', '0598768787', 'الرياضيات', 'خامس1، خامس2'],
    ['صالح عبدالرحمن العصماني', '0504392115', 'العلوم', 'سادس1، سادس2'],
    ['عبدالله مطر الزهراني', '0556197874', 'الرياضيات', 'ثاني متوسط1، ثاني متوسط2'],
  ];
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [{ wch: 24 }, { wch: 16 }, { wch: 18 }, { wch: 30 }];
  const wb = XLSX.utils.book_new();
  if (!wb.Workbook) wb.Workbook = {};
  wb.Workbook.Views = [{ RTL: true }];
  XLSX.utils.book_append_sheet(wb, ws, 'المعلمون');
  XLSX.writeFile(wb, 'قالب-المعلمين.xlsx');
}

export function exportDistributedCommitteesExcel(
  buckets: Array<{
    number?: number;
    name: string;
    stageId?: string;
    stageName: string;
    students: Array<{
      section?: string;
      grade?: string;
      name: string;
      nationalId?: string;
      seatNumber: string;
      guardianPhone?: string;
    }>;
  }>
): void {
  const rows: Record<string, string>[] = [];
  for (let i = 0; i < buckets.length; i++) {
    const b = buckets[i];
    const committeeNum =
      typeof b.number === 'number' && b.number > 0
        ? b.number
        : extractCommitteeNumber(b.name, i + 1);
    const stageHint =
      b.stageId === 'stage-middle' || b.stageName.includes('متوسط')
        ? 'stage-middle'
        : 'stage-elementary';
    for (const s of b.students) {
      rows.push({
        الجوال: s.guardianPhone || '',
        الفصل: s.section || '',
        'رقم الصف': getNoorGradeCode(s.grade, stageHint),
        'اسم الطالب': s.name,
        'رقم الطالب': s.nationalId || '',
        'رقم اللجنة': String(committeeNum),
        'رقم الجلوس': s.seatNumber || '',
      });
    }
  }
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 16 },
    { wch: 10 },
    { wch: 16 },
    { wch: 28 },
    { wch: 16 },
    { wch: 13 },
    { wch: 13 },
  ];
  const wb = XLSX.utils.book_new();
  if (!wb.Workbook) wb.Workbook = {};
  wb.Workbook.Views = [{ RTL: true }];
  XLSX.utils.book_append_sheet(wb, ws, 'توزيع اللجان');
  XLSX.writeFile(wb, `توزيع-اللجان-التلقائي-${new Date().toISOString().slice(0, 10)}.xlsx`);
}
