import { AttendanceStatus } from '../types/control.ts';
import type { StudentRecord } from '../types/control.ts';

export interface DistributableStudentInput {
  id?: string;
  name: string;
  seatNumber?: string;
  nationalId?: string;
  grade?: string;
  section?: string;
  guardianPhone?: string;
  sourceStageId?: string;
}

export interface GradeCountItem {
  grade: string;
  count: number;
}

export interface DistributedCommitteeBucket {
  number: number;
  name: string;
  stageId: string;
  stageName: string;
  students: StudentRecord[];
  gradeBreakdown: GradeCountItem[];
}

export interface StageDistributionSummary {
  stageId: string;
  stageName: string;
  committeeCount: number;
  studentCount: number;
  gradeTotals: GradeCountItem[];
}

export interface AutoDistributionResult {
  buckets: DistributedCommitteeBucket[];
  stages: StageDistributionSummary[];
  totalStudents: number;
  totalCommittees: number;
}

function normalizeArabicText(value: string): string {
  return value
    .replace(/[\u0640\u064B-\u065F]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .trim()
    .toLowerCase();
}

/**
 * Explicitly classifies a grade label or code into its school stage:
 * - Grades 4th, 5th, 6th (الرابع، الخامس، السادس / 4, 5, 6 / 0430..0630) -> 'stage-elementary'
 * - Grades 1st, 2nd, 3rd (الأول، الثاني، الثالث / 1, 2, 3, 7, 8, 9 / 0730..0930) -> 'stage-middle'
 * Returns `null` only when the grade string is empty or unrecognized.
 *
 * Order matters: Elementary grade names (رابع/خامس/سادس) are checked BEFORE
 * middle grade names (أول/ثاني/ثالث) so labels like «رابع أول» or «سادس ثاني»
 * (grade + section) always classify as Elementary, while «الأول» / «الثاني» / «الثالث»
 * always classify as Middle.
 */
export function inferExplicitStageFromGrade(
  grade?: string
): 'stage-elementary' | 'stage-middle' | null {
  const g = normalizeArabicText(grade || '');
  if (!g) return null;

  const stripped = g.replace(/^(?:الصف\s+|صف\s+)/, '').trim();

  // 1. Exact Noor grade codes
  if (/^0?[456]30$/.test(stripped)) return 'stage-elementary';
  if (/^0?[789]30$/.test(stripped)) return 'stage-middle';

  // 2. Explicit stage words
  if (g.includes('متوسط')) return 'stage-middle';
  if (g.includes('ابتدا')) return 'stage-elementary';

  // 3. Elementary grades: 4th, 5th, 6th (checked before 1st/2nd/3rd to guard against «رابع أول» / «خامس ثاني»)
  if (
    g.includes('رابع') ||
    g.includes('خامس') ||
    g.includes('سادس') ||
    g.includes('4ب') ||
    g.includes('5ب') ||
    g.includes('6ب') ||
    g.includes('ب4') ||
    g.includes('ب5') ||
    g.includes('ب6')
  ) {
    return 'stage-elementary';
  }

  // 4. Middle grades: 1st, 2nd, 3rd (الأول، الثاني، الثالث)
  if (
    g.includes('اول') ||
    (g.includes('ثان') && !g.includes('ثانوي')) ||
    g.includes('ثالث') ||
    g.includes('1م') ||
    g.includes('2م') ||
    g.includes('3م') ||
    g.includes('م1') ||
    g.includes('م2') ||
    g.includes('م3')
  ) {
    return 'stage-middle';
  }

  // 5. Numeric grade prefix (e.g. 4, 5, 6, 4/1 -> Elementary; 1, 2, 3, 7, 8, 9, 1/2 -> Middle)
  if (/^0?[456](?:$|[\s/\\-])/.test(stripped)) return 'stage-elementary';
  if (/^0?[123789](?:$|[\s/\\-])/.test(stripped)) return 'stage-middle';

  return null;
}

export function inferStageBucketFromStudent(
  grade?: string,
  sourceStageId?: string
): 'stage-elementary' | 'stage-middle' {
  const explicit = inferExplicitStageFromGrade(grade);
  if (explicit) return explicit;
  if (sourceStageId === 'stage-middle') return 'stage-middle';
  return 'stage-elementary';
}

/**
 * Explicitly classifies a value from the «المرحلة» column (Column F) into its stage bucket.
 */
export function inferExplicitStageFromStageLabel(
  stageLabel?: string
): 'stage-elementary' | 'stage-middle' | null {
  const s = normalizeArabicText(stageLabel || '');
  if (!s) return null;
  if (s.includes('متوسط') || s === 'م') return 'stage-middle';
  if (s.includes('ابتدا') || s === 'ب') return 'stage-elementary';
  return null;
}

/**
 * Infers a committee's stage from its students' grades:
 * - Committees containing 1st/2nd/3rd grades belong to Middle ('stage-middle').
 * - Committees containing 4th/5th/6th grades (and remaining committees) belong to Elementary ('stage-elementary').
 */
export function inferCommitteeStageFromGrades(
  grades: Array<string | undefined>,
  fallbackStageId: 'stage-elementary' | 'stage-middle' = 'stage-elementary'
): 'stage-elementary' | 'stage-middle' {
  let elemVotes = 0;
  let midVotes = 0;

  for (const grade of grades) {
    const inferred = inferExplicitStageFromGrade(grade);
    if (inferred === 'stage-middle') midVotes += 1;
    else if (inferred === 'stage-elementary') elemVotes += 1;
  }

  if (midVotes === 0 && elemVotes === 0) return fallbackStageId;
  if (midVotes > 0 && elemVotes === 0) return 'stage-middle';
  if (elemVotes > 0 && midVotes === 0) return 'stage-elementary';
  return midVotes >= elemVotes ? 'stage-middle' : 'stage-elementary';
}

/**
 * Infers a committee's stage from imported rows, prioritizing explicit Column F («المرحلة»)
 * values first and falling back to grade-based classification (1st–3rd Middle, 4th–6th Elementary).
 */
export function inferCommitteeStageFromRows(
  rows: Array<{ stage?: string; grade?: string }>,
  fallbackStageId: 'stage-elementary' | 'stage-middle' = 'stage-elementary'
): 'stage-elementary' | 'stage-middle' {
  let stageElemVotes = 0;
  let stageMidVotes = 0;

  for (const row of rows) {
    const explicit = inferExplicitStageFromStageLabel(row.stage);
    if (explicit === 'stage-middle') stageMidVotes += 1;
    else if (explicit === 'stage-elementary') stageElemVotes += 1;
  }

  if (stageMidVotes > 0 || stageElemVotes > 0) {
    return stageMidVotes >= stageElemVotes ? 'stage-middle' : 'stage-elementary';
  }

  return inferCommitteeStageFromGrades(
    rows.map((r) => r.grade),
    fallbackStageId
  );
}

export function canonicalGradeLabel(
  rawGrade: string | undefined,
  stageId: 'stage-elementary' | 'stage-middle'
): { label: string; rank: number } {
  const trimmed = rawGrade?.trim() || '';
  const g = normalizeArabicText(trimmed);
  const stripped = g.replace(/^(?:الصف\s+|صف\s+)/, '').trim();
  const isPureNumeric = /^\d+$/.test(stripped);

  if (stageId === 'stage-elementary') {
    if (
      /^0?430$/.test(stripped) ||
      g.includes('رابع') ||
      /^0?4(?:$|[\s/\\-])/.test(stripped) ||
      g.includes('4ب') ||
      g.includes('ب4')
    ) {
      return { label: !trimmed || isPureNumeric ? 'الصف الرابع' : trimmed, rank: 1 };
    }
    if (
      /^0?530$/.test(stripped) ||
      g.includes('خامس') ||
      /^0?5(?:$|[\s/\\-])/.test(stripped) ||
      g.includes('5ب') ||
      g.includes('ب5')
    ) {
      return { label: !trimmed || isPureNumeric ? 'الصف الخامس' : trimmed, rank: 2 };
    }
    if (
      /^0?630$/.test(stripped) ||
      g.includes('سادس') ||
      /^0?6(?:$|[\s/\\-])/.test(stripped) ||
      g.includes('6ب') ||
      g.includes('ب6')
    ) {
      return { label: !trimmed || isPureNumeric ? 'الصف السادس' : trimmed, rank: 3 };
    }
    return { label: trimmed || 'المرحلة الابتدائية', rank: 9 };
  }

  // Middle school (1st / 2nd / 3rd)
  if (
    /^0?730$/.test(stripped) ||
    g.includes('اول') ||
    /^0?[17](?:$|[\s/\\-])/.test(stripped) ||
    g.includes('1م') ||
    g.includes('م1')
  ) {
    return { label: !trimmed || isPureNumeric ? 'الأول المتوسط' : trimmed, rank: 1 };
  }
  if (
    /^0?830$/.test(stripped) ||
    (g.includes('ثان') && !g.includes('ثانوي')) ||
    /^0?[28](?:$|[\s/\\-])/.test(stripped) ||
    g.includes('2م') ||
    g.includes('م2')
  ) {
    return { label: !trimmed || isPureNumeric ? 'الثاني المتوسط' : trimmed, rank: 2 };
  }
  if (
    /^0?930$/.test(stripped) ||
    g.includes('ثالث') ||
    /^0?[39](?:$|[\s/\\-])/.test(stripped) ||
    g.includes('3م') ||
    g.includes('م3')
  ) {
    return { label: !trimmed || isPureNumeric ? 'الثالث المتوسط' : trimmed, rank: 3 };
  }
  return { label: trimmed || 'المرحلة المتوسطة', rank: 9 };
}

/**
 * Maps grade code/label to its hundreds-place seat prefix:
 *   0430 (رابع ابتدائي)  -> '4' (401, 402, ...)
 *   0530 (خامس ابتدائي)  -> '5' (501, 502, ...)
 *   0630 (سادس ابتدائي)  -> '6' (601, 602, ...)
 *   0730 (أول متوسط)     -> '1' (101, 102, ...)
 *   0830 (ثاني متوسط)    -> '2' (201, 202, ...)
 *   0930 (ثالث متوسط)    -> '3' (301, 302, ...)
 */
export function getSeatPrefixForGrade(
  rawGrade: string | undefined,
  stageId: 'stage-elementary' | 'stage-middle'
): string {
  const g = normalizeArabicText(rawGrade || '');
  const stripped = g.replace(/^(?:الصف\s+|صف\s+)/, '').trim();
  if (/^0?430$/.test(stripped)) return '4';
  if (/^0?530$/.test(stripped)) return '5';
  if (/^0?630$/.test(stripped)) return '6';
  if (/^0?730$/.test(stripped)) return '1';
  if (/^0?830$/.test(stripped)) return '2';
  if (/^0?930$/.test(stripped)) return '3';

  if (stageId === 'stage-elementary') {
    if (g.includes('رابع') || /^0?4(?:$|[\s/\\-])/.test(stripped) || g.includes('4ب') || g.includes('ب4')) return '4';
    if (g.includes('خامس') || /^0?5(?:$|[\s/\\-])/.test(stripped) || g.includes('5ب') || g.includes('ب5')) return '5';
    if (g.includes('سادس') || /^0?6(?:$|[\s/\\-])/.test(stripped) || g.includes('6ب') || g.includes('ب6')) return '6';
    return '4';
  }

  if (g.includes('اول') || /^0?[17](?:$|[\s/\\-])/.test(stripped) || g.includes('1م') || g.includes('م1')) return '1';
  if ((g.includes('ثان') && !g.includes('ثانوي')) || /^0?[28](?:$|[\s/\\-])/.test(stripped) || g.includes('2م') || g.includes('م2')) return '2';
  if (g.includes('ثالث') || /^0?[39](?:$|[\s/\\-])/.test(stripped) || g.includes('3م') || g.includes('م3')) return '3';
  return '1';
}

/**
 * Converts a grade label or code to its canonical Noor code (0430..0930) for Excel export.
 */
export function getNoorGradeCode(
  rawGrade: string | undefined,
  stageId?: 'stage-elementary' | 'stage-middle'
): string {
  const trimmed = rawGrade?.trim() || '';
  const g = normalizeArabicText(trimmed);
  if (/^0?430$/.test(g)) return '0430';
  if (/^0?530$/.test(g)) return '0530';
  if (/^0?630$/.test(g)) return '0630';
  if (/^0?730$/.test(g)) return '0730';
  if (/^0?830$/.test(g)) return '0830';
  if (/^0?930$/.test(g)) return '0930';

  const resolvedStage = stageId ?? inferStageBucketFromStudent(rawGrade);
  if (resolvedStage === 'stage-elementary') {
    if (g.includes('رابع') || /^0?4$/.test(g) || g.includes('4ب')) return '0430';
    if (g.includes('خامس') || /^0?5$/.test(g) || g.includes('5ب')) return '0530';
    if (g.includes('سادس') || /^0?6$/.test(g) || g.includes('6ب')) return '0630';
  } else {
    if (g.includes('اول') || /^0?[17]$/.test(g) || g.includes('1م') || g.includes('م1')) return '0730';
    if (g.includes('ثان') || /^0?[28]$/.test(g) || g.includes('2م') || g.includes('م2')) return '0830';
    if (g.includes('ثالث') || /^0?[39]$/.test(g) || g.includes('3م') || g.includes('م3')) return '0930';
  }
  return trimmed;
}

const arabicCollator = new Intl.Collator('ar', {
  sensitivity: 'base',
  numeric: true,
});

function compareSectionLabels(a: string, b: string): number {
  const numA = Number(normalizeArabicText(a));
  const numB = Number(normalizeArabicText(b));
  if (Number.isFinite(numA) && Number.isFinite(numB) && a !== '' && b !== '') {
    return numA - numB;
  }
  return arabicCollator.compare(a, b);
}

/**
 * Splits students of a single stage across `committeeCount` committees:
 * 1. Groups students independently by (Grade + Section), preserving each student's
 *    original sequential order inside their section (e.g. رابع 1, رابع 2, خامس 1, ...).
 * 2. Issues 3-digit seat numbers independently per grade starting at 01:
 *      [Grade Prefix (4/5/6 or 1/2/3)] + [01, 02, ...] -> 401, 402... / 101, 102...
 * 3. For each (Grade + Section) independently:
 *      base = Math.floor(total / K), rem = total % K
 *      First `rem` committees take `base + 1` consecutive students;
 *      Remaining committees take `base` consecutive students.
 */
function distributeStageStudents(
  students: DistributableStudentInput[],
  stageId: 'stage-elementary' | 'stage-middle',
  stageName: string,
  committeeCount: number,
  startingCommitteeNumber: number
): {
  buckets: DistributedCommitteeBucket[];
  summary: StageDistributionSummary;
} {
  const safeCount = Math.max(0, Math.min(60, Math.floor(committeeCount)));
  if (safeCount === 0) {
    return {
      buckets: [],
      summary: {
        stageId,
        stageName,
        committeeCount: 0,
        studentCount: students.length,
        gradeTotals: [],
      },
    };
  }

  interface AssignedStudent extends DistributableStudentInput {
    gradeLabel: string;
    gradeRank: number;
    assignedSeatNumber: string;
  }

  interface ClassGroup {
    gradeKey: string;
    gradeLabel: string;
    gradeRank: number;
    seatPrefix: string;
    sectionLabel: string;
    students: DistributableStudentInput[];
  }

  const classMap = new Map<string, ClassGroup>();
  const gradeTotalsMap = new Map<string, { rank: number; count: number }>();

  for (const stu of students) {
    const { label: gradeLabel, rank: gradeRank } = canonicalGradeLabel(stu.grade, stageId);
    const seatPrefix = getSeatPrefixForGrade(stu.grade, stageId);
    const sectionLabel = (stu.section || '').trim();
    const gradeKey = `${gradeRank}::${normalizeArabicText(gradeLabel)}`;
    const classKey = `${gradeKey}::${normalizeArabicText(sectionLabel)}`;

    const grp = classMap.get(classKey) ?? {
      gradeKey,
      gradeLabel,
      gradeRank,
      seatPrefix,
      sectionLabel,
      students: [],
    };
    grp.students.push({
      ...stu,
      grade: gradeLabel,
      section: sectionLabel || undefined,
    });
    classMap.set(classKey, grp);

    const gEntry = gradeTotalsMap.get(gradeLabel) ?? { rank: gradeRank, count: 0 };
    gEntry.count += 1;
    gradeTotalsMap.set(gradeLabel, gEntry);
  }

  // Sort groups by Grade (4th -> 5th -> 6th or 1st -> 2nd -> 3rd middle) then Section (1 -> 2 -> 3...)
  // Student order INSIDE each (Grade + Section) group is preserved untouched.
  const sortedClassGroups = Array.from(classMap.values()).sort((a, b) => {
    if (a.gradeRank !== b.gradeRank) return a.gradeRank - b.gradeRank;
    const gradeCmp = arabicCollator.compare(a.gradeLabel, b.gradeLabel);
    if (gradeCmp !== 0) return gradeCmp;
    return compareSectionLabels(a.sectionLabel, b.sectionLabel);
  });

  // Rule 1: Issue seat numbers independently per grade starting from 01
  const gradeSeqCounter = new Map<string, number>();
  const sequencedClassGroups: Array<{
    students: AssignedStudent[];
  }> = sortedClassGroups.map((grp) => {
    const assigned: AssignedStudent[] = grp.students.map((stu) => {
      const nextSeq = (gradeSeqCounter.get(grp.gradeKey) ?? 0) + 1;
      gradeSeqCounter.set(grp.gradeKey, nextSeq);
      const seatNumber = `${grp.seatPrefix}${String(nextSeq).padStart(2, '0')}`;
      return {
        ...stu,
        gradeLabel: grp.gradeLabel,
        gradeRank: grp.gradeRank,
        assignedSeatNumber: seatNumber,
      };
    });
    return { students: assigned };
  });

  // Prepare K empty committee containers
  const committeeSlots: Array<AssignedStudent[]> = Array.from(
    { length: safeCount },
    () => []
  );

  // Rule 2: Fair sequential chunking per (Grade + Section)
  // First `rem` committees receive `base + 1` students; remaining committees receive `base` students.
  for (const grp of sequencedClassGroups) {
    const list = grp.students;
    const total = list.length;
    const base = Math.floor(total / safeCount);
    const rem = total % safeCount;

    let cursor = 0;
    for (let k = 0; k < safeCount; k++) {
      const chunkSize = base + (k < rem ? 1 : 0);
      if (chunkSize > 0) {
        committeeSlots[k].push(...list.slice(cursor, cursor + chunkSize));
        cursor += chunkSize;
      }
    }
  }

  const buckets: DistributedCommitteeBucket[] = committeeSlots.map((slotStudents, idx) => {
    const num = startingCommitteeNumber + idx;
    const breakdownMap = new Map<string, { rank: number; count: number }>();

    const formattedStudents: StudentRecord[] = slotStudents.map((stu, stuIdx) => {
      const bEntry = breakdownMap.get(stu.gradeLabel) ?? { rank: stu.gradeRank, count: 0 };
      bEntry.count += 1;
      breakdownMap.set(stu.gradeLabel, bEntry);

      return {
        id: stu.id || `com-${num}-stu-${stuIdx + 1}`,
        seatNumber: stu.assignedSeatNumber,
        name: stu.name.trim(),
        nationalId: stu.nationalId?.trim() || undefined,
        grade: stu.gradeLabel,
        section: stu.section?.trim() || undefined,
        guardianPhone: stu.guardianPhone?.trim() || undefined,
        status: AttendanceStatus.UNMARKED,
      };
    });

    const gradeBreakdown: GradeCountItem[] = Array.from(breakdownMap.entries())
      .sort((a, b) => a[1].rank - b[1].rank)
      .map(([grade, info]) => ({ grade, count: info.count }));

    return {
      number: num,
      name: `لجنة ${num}`,
      stageId,
      stageName,
      students: formattedStudents,
      gradeBreakdown,
    };
  });

  const gradeTotals: GradeCountItem[] = Array.from(gradeTotalsMap.entries())
    .sort((a, b) => a[1].rank - b[1].rank)
    .map(([grade, info]) => ({ grade, count: info.count }));

  return {
    buckets,
    summary: {
      stageId,
      stageName,
      committeeCount: safeCount,
      studentCount: students.length,
      gradeTotals,
    },
  };
}

export function distributeStudentsAcrossStages(
  allStudents: DistributableStudentInput[],
  elementaryCount: number,
  middleCount: number,
  stageNames?: { elementary?: string; middle?: string }
): AutoDistributionResult {
  const elemStudents: DistributableStudentInput[] = [];
  const midStudents: DistributableStudentInput[] = [];

  for (const stu of allStudents) {
    if (!stu.name || !stu.name.trim()) continue;
    const target = inferStageBucketFromStudent(stu.grade, stu.sourceStageId);
    if (target === 'stage-middle') {
      midStudents.push(stu);
    } else {
      elemStudents.push(stu);
    }
  }

  const elemName = stageNames?.elementary || 'المرحلة الابتدائية';
  const midName = stageNames?.middle || 'المرحلة المتوسطة';

  const safeElemCount = Math.max(0, Math.min(60, Math.floor(elementaryCount || 0)));
  const safeMidCount = Math.max(0, Math.min(60, Math.floor(middleCount || 0)));

  const elemResult = distributeStageStudents(
    elemStudents,
    'stage-elementary',
    elemName,
    safeElemCount,
    1
  );

  const midResult = distributeStageStudents(
    midStudents,
    'stage-middle',
    midName,
    safeMidCount,
    safeElemCount + 1
  );

  const buckets = [...elemResult.buckets, ...midResult.buckets];
  const stages = [elemResult.summary, midResult.summary];

  return {
    buckets,
    stages,
    totalStudents: elemStudents.length + midStudents.length,
    totalCommittees: buckets.length,
  };
}
