import { jsPDF } from 'jspdf';
import { Committee, ExamSession, StageSchedule } from '../types/control';
import { getActiveArabicFontFamily } from './brandFont';
import { toLatinDigits } from './digits';
import { computeDateFromSunday, getSchoolDayOffset, getSessionStages } from './schedule';

// Exact official template dimensions from MediaBox [0 0 780 540] pt -> mm
export const ENVELOPE_WIDTH_MM = (780 / 72) * 25.4; // 275.1667 mm
export const ENVELOPE_HEIGHT_MM = (540 / 72) * 25.4; // 190.5000 mm
export const ENVELOPE_TEMPLATE_URL = '/assets/question-envelope-template.png';

const VALUE_COLOR = '#16385B';
const SUBTITLE_COLOR = '#1E4A73';

export interface QuestionEnvelopeItem {
  id: string;
  dayId: string;
  dayOrder: number;
  dayName: string;
  dateText: string; // Hijri date e.g. 27/7/1448 هـ
  periodNumber: 1 | 2;
  periodLabel: string; // الأولى / الثانية
  stageId: string;
  stageName: string;
  gradeLabel: string; // Unified grade: الصف الرابع / الصف الخامس / ...
  gradeRank: number;
  subject: string;
  teacherName?: string;
}

export interface QuestionEnvelopeRenderOptions {
  /** Leave empty to preserve the exact original template subtitle intact */
  customSubtitle?: string;
}

function normalizeArabic(value: string): string {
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

interface UnifiedGradeInfo {
  label: string;
  rank: number;
}

/**
 * Normalizes any student grade/section string (e.g. "رابع أ", "4/1", "0430", "أول متوسط 2")
 * into a single unified official grade name (e.g. "الصف الرابع", "الصف الأول المتوسط")
 * because exam questions are unified per grade rather than per class section.
 */
export function resolveUnifiedGradeForStage(
  rawGrade: string | undefined,
  stageId: string
): UnifiedGradeInfo | null {
  const trimmed = rawGrade?.trim() || '';
  if (!trimmed) return null;
  const g = normalizeArabic(trimmed);

  // Committees mix both stages, so the grade itself decides the stage (school grades: 4-6 and 7-9)
  if (stageId === 'stage-elementary' || stageId === 'stage-middle') {
    if (/رابع|خامس|سادس|ابتدا/.test(g) || /^0?[456](30)?(\D|$)/.test(g)) {
      stageId = 'stage-elementary';
    } else if (/متوسط|اول|ثاني|ثالث|[123]م|م[123]/.test(g) || /^0?([123]|[789](30)?)(\D|$)/.test(g)) {
      stageId = 'stage-middle';
    }
  }

  if (stageId === 'stage-elementary') {
    if (/^0?1$/.test(g) || g.includes('اول')) return { label: 'الصف الأول الابتدائي', rank: 1 };
    if (/^0?2$/.test(g) || g.includes('ثاني')) return { label: 'الصف الثاني الابتدائي', rank: 2 };
    if (/^0?3$/.test(g) || g.includes('ثالث')) return { label: 'الصف الثالث الابتدائي', rank: 3 };
    if (/^0?430$/.test(g) || g.includes('رابع') || /^0?4(\D|$)/.test(g) || g.includes('4ب')) {
      return { label: 'الصف الرابع', rank: 4 };
    }
    if (/^0?530$/.test(g) || g.includes('خامس') || /^0?5(\D|$)/.test(g) || g.includes('5ب')) {
      return { label: 'الصف الخامس', rank: 5 };
    }
    if (/^0?630$/.test(g) || g.includes('سادس') || /^0?6(\D|$)/.test(g) || g.includes('6ب')) {
      return { label: 'الصف السادس', rank: 6 };
    }
    return { label: trimmed, rank: 9 };
  }

  if (stageId === 'stage-middle') {
    if (
      /^0?730$/.test(g) ||
      g.includes('اول') ||
      g.includes('1م') ||
      g.includes('م1') ||
      /^0?[17](\D|$)/.test(g)
    ) {
      return { label: 'الصف الأول المتوسط', rank: 11 };
    }
    if (
      /^0?830$/.test(g) ||
      g.includes('ثاني') ||
      g.includes('2م') ||
      g.includes('م2') ||
      /^0?[28](\D|$)/.test(g)
    ) {
      return { label: 'الصف الثاني المتوسط', rank: 12 };
    }
    if (
      /^0?930$/.test(g) ||
      g.includes('ثالث') ||
      g.includes('3م') ||
      g.includes('م3') ||
      /^0?[39](\D|$)/.test(g)
    ) {
      return { label: 'الصف الثالث المتوسط', rank: 13 };
    }
    return { label: trimmed, rank: 19 };
  }

  // Custom stage (e.g. High school)
  if (g.includes('اول')) return { label: 'الصف الأول الثانوي', rank: 21 };
  if (g.includes('ثاني')) return { label: 'الصف الثاني الثانوي', rank: 22 };
  if (g.includes('ثالث')) return { label: 'الصف الثالث الثانوي', rank: 23 };
  return { label: trimmed, rank: 29 };
}

export interface GradeCountOption {
  label: string;
  rank: number;
  count: number;
  stageId: string;
}

/**
 * Computes exact student counts per unified grade across all committees,
 * including default stage grades even if committees have 0 students so dropdowns are always complete.
 */
export function computeStudentCountsByUnifiedGrade(
  session: ExamSession,
  committees: Committee[]
): GradeCountOption[] {
  const stages = getSessionStages(session);
  const defaultStageId = session.activeStageId || stages[0]?.id || 'stage-elementary';
  const map = new Map<string, GradeCountOption>();

  for (const st of stages) {
    for (const def of getDefaultGradesForStage(st)) {
      if (!map.has(def.label)) {
        map.set(def.label, {
          label: def.label,
          rank: def.rank,
          count: 0,
          stageId: st.id,
        });
      }
    }
  }

  for (const c of committees) {
    const stId = c.stageId || defaultStageId;
    for (const s of c.students ?? []) {
      const info = resolveUnifiedGradeForStage(s.grade, stId);
      if (!info) continue;
      const existing = map.get(info.label);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(info.label, {
          label: info.label,
          rank: info.rank,
          count: 1,
          stageId: stId,
        });
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label, 'ar'));
}

function getDefaultGradesForStage(stage: StageSchedule): UnifiedGradeInfo[] {
  if (stage.id === 'stage-elementary') {
    return [
      { label: 'الصف الرابع', rank: 4 },
      { label: 'الصف الخامس', rank: 5 },
      { label: 'الصف السادس', rank: 6 },
    ];
  }
  if (stage.id === 'stage-middle') {
    return [
      { label: 'الصف الأول المتوسط', rank: 11 },
      { label: 'الصف الثاني المتوسط', rank: 12 },
      { label: 'الصف الثالث المتوسط', rank: 13 },
    ];
  }
  return [{ label: stage.name, rank: 20 }];
}

/**
 * Extracts ordered unique unified grades for each educational stage from current committees,
 * falling back to standard grades (رابع/خامس/سادس، أول/ثاني/ثالث متوسط) if no students are loaded yet.
 */
export function getUnifiedGradesByStage(
  stages: StageSchedule[],
  committees: Committee[],
  defaultStageId: string
): Map<string, UnifiedGradeInfo[]> {
  const map = new Map<string, UnifiedGradeInfo[]>();

  for (const stage of stages) {
    const seen = new Map<string, UnifiedGradeInfo>();

    for (const c of committees) {
      const committeeStage = c.stageId || defaultStageId;
      for (const student of c.students ?? []) {
        const resolved = resolveUnifiedGradeForStage(student.grade, committeeStage);
        const gradeStage = !resolved
          ? ''
          : resolved.rank < 9
            ? 'stage-elementary'
            : resolved.rank > 10 && resolved.rank < 19
              ? 'stage-middle'
              : committeeStage;
        if (resolved && gradeStage === stage.id && !seen.has(resolved.label)) {
          seen.set(resolved.label, resolved);
        }
      }
    }

    if (seen.size > 0) {
      const sorted = Array.from(seen.values()).sort((a, b) => a.rank - b.rank);
      map.set(stage.id, sorted);
    } else {
      map.set(stage.id, getDefaultGradesForStage(stage));
    }
  }

  return map;
}

/**
 * Builds the complete ordered list of unified exam-question opening envelopes:
 * One envelope per (Exam Day × Enabled Period × Unified Grade).
 * Automatically skips closed days and disabled/empty periods.
 */
export function buildQuestionEnvelopeItems(
  session: ExamSession,
  committees: Committee[]
): QuestionEnvelopeItem[] {
  const stages = getSessionStages(session);
  if (stages.length === 0) return [];

  const defaultStageId = session.activeStageId || stages[0].id;
  const gradesByStage = getUnifiedGradesByStage(stages, committees, defaultStageId);

  // Build canonical ordered day index across all stages
  const dayOrderMap = new Map<string, number>();
  const baseDays = stages[0]?.scheduleDays ?? [];
  baseDays.forEach((d, idx) => dayOrderMap.set(d.id, idx));
  for (const st of stages) {
    st.scheduleDays.forEach((d, idx) => {
      if (!dayOrderMap.has(d.id)) {
        dayOrderMap.set(d.id, idx);
      }
    });
  }

  const items: QuestionEnvelopeItem[] = [];

  stages.forEach((stage, stageIdx) => {
    const grades = gradesByStage.get(stage.id) ?? getDefaultGradesForStage(stage);

    stage.scheduleDays.forEach((day, dayIdx) => {
      if (day.closed) return;

      const offset = Number.isFinite(day.weekdayIndex)
        ? day.weekdayIndex
        : getSchoolDayOffset(dayIdx);
      const computedDate = computeDateFromSunday(session.weekStartDate, offset);
      const hijriText = toLatinDigits(
        (computedDate?.hijri || day.dateLabel || '').replace(/هـ/g, ' هـ').replace(/\s+/g, ' ').trim()
      );
      const dayOrder = dayOrderMap.get(day.id) ?? dayIdx;

      const periods: Array<{ num: 1 | 2; label: string; enabled: boolean; subject: string }> = [
        {
          num: 1,
          label: 'الأولى',
          enabled: Boolean(day.period1?.enabled),
          subject: day.period1?.subject?.trim() || '',
        },
        {
          num: 2,
          label: 'الثانية',
          enabled: Boolean(day.period2?.enabled),
          subject: day.period2?.subject?.trim() || '',
        },
      ];

      for (const period of periods) {
        if (!period.enabled || !period.subject) continue;

        for (const grade of grades) {
          items.push({
            id: `${day.id}::p${period.num}::${stage.id}::${grade.rank}::${grade.label}`,
            dayId: day.id,
            dayOrder,
            dayName: day.dayName,
            dateText: hijriText,
            periodNumber: period.num,
            periodLabel: period.label,
            stageId: stage.id,
            stageName: stage.name,
            gradeLabel: grade.label,
            gradeRank: stageIdx * 100 + grade.rank,
            subject: toLatinDigits(period.subject),
          });
        }
      }
    });
  });

  // Sort: Day -> Period -> Stage/Grade order (4th, 5th, 6th, 1st Middle, 2nd Middle, 3rd Middle)
  items.sort((a, b) => {
    if (a.dayOrder !== b.dayOrder) return a.dayOrder - b.dayOrder;
    if (a.periodNumber !== b.periodNumber) return a.periodNumber - b.periodNumber;
    return a.gradeRank - b.gradeRank;
  });

  return items;
}

let cachedTemplatePromise: Promise<HTMLImageElement | null> | null = null;

export function loadEnvelopeTemplateImage(): Promise<HTMLImageElement | null> {
  if (!cachedTemplatePromise) {
    cachedTemplatePromise = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = ENVELOPE_TEMPLATE_URL;
    });
  }
  return cachedTemplatePromise;
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidthPx: number,
  startSizePx: number,
  minSizePx: number,
  weight: string,
  fontFamily: string
): number {
  let size = startSizePx;
  while (size > minSizePx) {
    ctx.font = `${weight} ${size}px ${fontFamily}`;
    if (ctx.measureText(text).width <= maxWidthPx) {
      return size;
    }
    size -= 0.5;
  }
  return minSizePx;
}

function drawRightAlignedInBox(
  ctx: CanvasRenderingContext2D,
  text: string,
  rightXPx: number,
  leftLimitPx: number,
  centerYPx: number,
  baseFontPx: number,
  minFontPx: number,
  weight = '700',
  color = VALUE_COLOR
) {
  const clean = text.trim();
  if (!clean) return;
  const fontFamily = getActiveArabicFontFamily();
  const maxWidth = Math.max(20, rightXPx - leftLimitPx);
  const fitted = fitFontSize(ctx, clean, maxWidth, baseFontPx, minFontPx, weight, fontFamily);
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.font = `${weight} ${fitted}px ${fontFamily}`;
  ctx.fillText(clean, rightXPx, centerYPx);
  ctx.restore();
}

/**
 * Renders a single official RCJY Question Opening Envelope onto a 2D canvas.
 * Preserves all template branding, headers, and blank signature/teacher/time fields exactly.
 *
 * Measured normalized coordinates on the 2708×1875 reference raster:
 * - Top Row 1 (المادة):     y=0.3536, value x=[0.112 .. 0.788]
 * - Top Row 2 (الصف):       y=0.4027, value x=[0.436 .. 0.793]
 * - Top Row 2 (اليوم):      y=0.4027, value x=[0.110 .. 0.360]
 * - Top Row 3 (التاريخ):    y=0.4517, value x=[0.436 .. 0.793]
 * - Top Row 3 (الفترة):     y=0.4517, value x=[0.110 .. 0.350]
 * - Top Row 4/5 (معلم/توقيع): INTENTIONALLY BLANK
 * - Bot Row 1 (المادة):     y=0.6667, value x=[0.110 .. 0.523]
 * - Bot Row 2 (اليوم):      y=0.7165, value x=[0.481 .. 0.541]
 * - Bot Row 2 (التاريخ):    y=0.7165, value x=[0.319 .. 0.406]
 * - Bot Row 2 (الساعة) & Row 3 (معلم المادة/التوقيع): INTENTIONALLY BLANK
 */
export async function renderQuestionEnvelopeCanvas(
  canvas: HTMLCanvasElement,
  item: QuestionEnvelopeItem,
  options: QuestionEnvelopeRenderOptions = {},
  targetWidthPx = 1800,
  preloadedTemplate?: HTMLImageElement | null
): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font loading timeout
    }
  }

  const templateImg =
    preloadedTemplate !== undefined ? preloadedTemplate : await loadEnvelopeTemplateImage();

  const aspect = ENVELOPE_HEIGHT_MM / ENVELOPE_WIDTH_MM;
  const width = Math.round(targetWidthPx);
  const height = Math.round(width * aspect);

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  if (templateImg) {
    ctx.drawImage(templateImg, 0, 0, width, height);
  }

  // Optional custom subtitle override (e.g. changing semester or Hijri year)
  const customSub = options.customSubtitle?.trim();
  if (customSub) {
    const maskX = width * 0.272;
    const maskY = height * 0.2575;
    const maskW = width * 0.502;
    const maskH = height * 0.0515;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(maskX, maskY, maskW, maskH);

    const fontFamily = getActiveArabicFontFamily();
    const subText = toLatinDigits(customSub);
    const subSize = fitFontSize(
      ctx,
      subText,
      maskW * 0.96,
      height * 0.031,
      height * 0.018,
      '500',
      fontFamily
    );
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = SUBTITLE_COLOR;
    ctx.font = `500 ${subSize}px ${fontFamily}`;
    ctx.fillText(subText, maskX + maskW / 2, maskY + maskH * 0.52);
    ctx.restore();
  }

  const topFont = height * 0.0255;
  const topMinFont = height * 0.0155;
  const botFont = height * 0.0235;
  const botMinFont = height * 0.0135;

  // === TOP TABLE ===
  // Row 1: المادة
  drawRightAlignedInBox(
    ctx,
    item.subject,
    width * 0.788,
    width * 0.115,
    height * 0.3545,
    topFont * 1.05,
    topMinFont,
    '700'
  );

  // Row 2 Right: الصف
  drawRightAlignedInBox(
    ctx,
    item.gradeLabel,
    width * 0.793,
    width * 0.436,
    height * 0.4035,
    topFont,
    topMinFont,
    '700'
  );

  // Row 2 Left: اليوم
  drawRightAlignedInBox(
    ctx,
    item.dayName,
    width * 0.360,
    width * 0.112,
    height * 0.4035,
    topFont,
    topMinFont,
    '700'
  );

  // Row 3 Right: التاريخ
  drawRightAlignedInBox(
    ctx,
    item.dateText,
    width * 0.793,
    width * 0.436,
    height * 0.4525,
    topFont,
    topMinFont,
    '700'
  );

  // Row 3 Left: الفترة
  drawRightAlignedInBox(
    ctx,
    item.periodLabel,
    width * 0.350,
    width * 0.112,
    height * 0.4525,
    topFont,
    topMinFont,
    '700'
  );

  // Row 4: معلم المادة (1); signatures and teacher (2) stay blank
  const teacherName = item.teacherName || '';
  drawRightAlignedInBox(
    ctx,
    teacherName,
    width * 0.726,
    width * 0.436,
    height * 0.5015,
    topFont,
    topMinFont,
    '700'
  );

  // === BOTTOM TABLE (فتح المظروف) ===
  // Row 1: المادة
  drawRightAlignedInBox(
    ctx,
    item.subject,
    width * 0.524,
    width * 0.112,
    height * 0.6675,
    botFont * 1.04,
    botMinFont,
    '700'
  );

  // Row 2 Right: اليوم (compact cell between vdiv 0.4756 and label start 0.5484)
  drawRightAlignedInBox(
    ctx,
    item.dayName,
    width * 0.542,
    width * 0.481,
    height * 0.7175,
    botFont * 0.88,
    height * 0.0115,
    '700'
  );

  // Row 2 Middle: التاريخ (compact cell between vdiv 0.3131 and label start 0.4140)
  drawRightAlignedInBox(
    ctx,
    item.dateText,
    width * 0.407,
    width * 0.319,
    height * 0.7175,
    botFont * 0.86,
    height * 0.0115,
    '700'
  );

  // Row 3: معلم المادة; الساعة and التوقيع stay blank
  drawRightAlignedInBox(
    ctx,
    teacherName,
    width * 0.483,
    width * 0.346,
    height * 0.7665,
    botFont * 0.9,
    height * 0.0115,
    '700'
  );
}

/**
 * Exports all selected question opening envelopes into a single high-resolution multi-page PDF.
 * Each page matches the exact official PDF dimensions (275.17mm × 190.5mm landscape).
 */
export async function exportQuestionEnvelopesPdf(
  items: QuestionEnvelopeItem[],
  options: QuestionEnvelopeRenderOptions = {},
  onProgress?: (current: number, total: number) => void,
  fileName = 'مظاريف_فتح_أسئلة_الاختبار.pdf'
): Promise<number> {
  if (items.length === 0) return 0;

  const templateImg = await loadEnvelopeTemplateImage();
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [ENVELOPE_WIDTH_MM, ENVELOPE_HEIGHT_MM],
    compress: true,
  });

  const offscreen = document.createElement('canvas');

  for (let i = 0; i < items.length; i++) {
    await renderQuestionEnvelopeCanvas(offscreen, items[i], options, 2200, templateImg);
    const imgData = offscreen.toDataURL('image/jpeg', 0.94);

    if (i > 0) {
      pdf.addPage([ENVELOPE_WIDTH_MM, ENVELOPE_HEIGHT_MM], 'landscape');
    }
    pdf.addImage(imgData, 'JPEG', 0, 0, ENVELOPE_WIDTH_MM, ENVELOPE_HEIGHT_MM, undefined, 'FAST');

    onProgress?.(i + 1, items.length);
    if ((i + 1) % 3 === 0) {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }
  }

  pdf.save(fileName);
  return items.length;
}
