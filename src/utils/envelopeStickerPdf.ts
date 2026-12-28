import { jsPDF } from 'jspdf';
import { Committee, ExamSession, TeacherRecord } from '../types/control';
import { getActiveArabicFontFamily } from './brandFont';
import { toLatinDigits } from './digits';
import { buildQuestionEnvelopeItems, resolveUnifiedGradeForStage } from './questionEnvelopePdf';
import { computeDateFromSunday } from './schedule';

// Standard A4 Landscape dimensions in millimeters (matching the 2x2 official template)
export const STICKER_SHEET_WIDTH_MM = 297;
export const STICKER_SHEET_HEIGHT_MM = 210;
export const SUBJECTS_PER_A4_PAGE = 2;

export const ENVELOPE_STICKER_ORIG_URL = '/assets/envelope-sticker-orig.png';
export const ENVELOPE_STICKER_ALT_URL = '/assets/envelope-sticker-alt.png';

const NAVY_INK = '#17365D';
const PURPLE_INK = '#7030A0';
const CUT_LINE_COLOR = '#5B9BD5';

export interface EnvelopeStickerItem {
  id: string;
  subject: string;
  gradeLabel: string;
  teacherName: string;
  stageId?: string;
  stageName?: string;
  dayName?: string;
  included: boolean;
  isCustom?: boolean;
}

export interface EnvelopeStickerRenderOptions {
  semester: string;
  academicYear: string;
  subtitleText: string;
  showCutGuides: boolean;
}

export const DEFAULT_STICKER_SUBTITLE = 'الأسئلة ، نموذج الإجابة ، كرت الإجابة';

function normalizeArabicText(value: string): string {
  return value
    .replace(/[\u0640\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function specialtiesMatchSubject(specialty: string, subject: string): boolean {
  const sp = normalizeArabicText(specialty);
  const sb = normalizeArabicText(subject);
  if (!sp || !sb) return false;
  if (sp === sb || sb.includes(sp) || sp.includes(sb)) return true;
  if (sp.includes('رياضيات') && sb.includes('رياضيات')) return true;
  if (sp.includes('علوم') && sb.includes('علوم')) return true;
  if (sp.includes('انجليز') && sb.includes('انجليز')) return true;
  if ((sp.includes('عربي') || sp.includes('لغتي')) && (sb.includes('عربي') || sb.includes('لغتي'))) {
    return true;
  }
  if (sp.includes('اسلام') && sb.includes('اسلام')) return true;
  if (sp.includes('اجتماع') && sb.includes('اجتماع')) return true;
  if (sp.includes('رقمي') && sb.includes('رقمي')) return true;
  if (sp.includes('فني') && sb.includes('فني')) return true;
  if (sp.includes('ناقد') && sb.includes('ناقد')) return true;
  return false;
}

/** Grade number (1-9) taught in a class segment such as "رابع1", "4/2", "ثاني متوسط1" or "2م". */
function classSegmentGrade(segment: string): number {
  if (segment.includes('رابع')) return 4;
  if (segment.includes('خامس')) return 5;
  if (segment.includes('سادس')) return 6;
  if (segment.includes('اول')) return 1;
  if (segment.includes('ثاني')) return 2;
  if (segment.includes('ثالث')) return 3;
  const digit = Number(segment.match(/\d/)?.[0] ?? 0);
  return digit >= 7 ? digit - 6 : digit;
}

/**
 * All teachers of a subject in a grade. Shared subjects return every teacher, so each one gets
 * his own envelope and sticker. With no match, a teacher without listed classes is used only when
 * he is the single candidate; otherwise the name stays blank rather than guessed.
 */
export function matchTeachersForSubjectGrade(
  teachers: TeacherRecord[],
  subject: string,
  gradeLabel: string,
  stageId?: string
): string[] {
  if (!subject.trim()) return [];
  const pool = teachers.filter(
    (t) => t.name?.trim() && t.specialty && specialtiesMatchSubject(t.specialty, subject)
  );
  const rank = resolveUnifiedGradeForStage(gradeLabel, stageId || '')?.rank ?? 0;
  const grade = rank % 10;
  const matched = pool.filter((t) =>
    normalizeArabicText(t.teachingClasses || '')
      .split(/[،,\n]+/)
      .some((seg) => seg.trim() && classSegmentGrade(seg) === grade)
  );
  const unassigned = pool.filter((t) => !t.teachingClasses?.trim());
  const result = matched.length > 0 ? matched : unassigned.length === 1 ? unassigned : [];
  return Array.from(new Set(result.map((t) => t.name.trim())));
}

/** Short middle-school names used on the stickers: أول متوسط / ثاني متوسط / ثالث متوسط. */
export function getStickerGradeLabel(gradeLabel: string): string {
  const names: Record<string, string> = {
    'الصف الأول المتوسط': 'أول متوسط',
    'الصف الثاني المتوسط': 'ثاني متوسط',
    'الصف الثالث المتوسط': 'ثالث متوسط',
  };
  return names[gradeLabel.trim()] ?? gradeLabel;
}

/** The alternative envelope never contains the answer card (كرت الإجابة). */
export function getAlternativeSubtitle(subtitle: string): string {
  return subtitle
    .split('،')
    .map((part) => part.trim())
    .filter((part) => part && !part.includes('كرت'))
    .join(' ، ');
}

export function inferDefaultAcademicYear(session: ExamSession): string {
  const computed = computeDateFromSunday(session.weekStartDate, 0);
  const hijri = toLatinDigits(computed?.hijri || '');
  const match = hijri.match(/(14\d{2})/);
  if (match) {
    return `${match[1]} هـ`;
  }
  return '1448 هـ';
}

/**
 * Generates default envelope sticker pairs (1 entry = 1 Original + 1 Alternative)
 * from the active exam schedule, grades, and matched subject teachers.
 */
export function buildDefaultEnvelopeStickerItems(
  session: ExamSession,
  committees: Committee[],
  teachers: TeacherRecord[]
): EnvelopeStickerItem[] {
  const envelopes = buildQuestionEnvelopeItems(session, committees);
  const seen = new Set<string>();
  const items: EnvelopeStickerItem[] = [];

  for (const env of envelopes) {
    const dedupeKey = `${env.stageId}::${normalizeArabicText(env.gradeLabel)}::${normalizeArabicText(env.subject)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const names = matchTeachersForSubjectGrade(
      teachers,
      env.subject,
      env.gradeLabel,
      env.stageId
    );

    for (const teacherName of names.length > 0 ? names : ['']) {
      items.push({
        id: `auto::${env.stageId}::${env.gradeRank}::${env.subject}::${teacherName}`,
        subject: env.subject,
        gradeLabel: getStickerGradeLabel(env.gradeLabel),
        teacherName,
        stageId: env.stageId,
        stageName: env.stageName,
        dayName: env.dayName,
        included: true,
        isCustom: false,
      });
    }
  }

  return items;
}

let cachedTemplatesPromise: Promise<{
  orig: HTMLImageElement | null;
  alt: HTMLImageElement | null;
}> | null = null;

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function loadEnvelopeStickerTemplates(): Promise<{
  orig: HTMLImageElement | null;
  alt: HTMLImageElement | null;
}> {
  if (!cachedTemplatesPromise) {
    cachedTemplatesPromise = Promise.all([
      loadImage(ENVELOPE_STICKER_ORIG_URL),
      loadImage(ENVELOPE_STICKER_ALT_URL),
    ]).then(([orig, alt]) => ({ orig, alt }));
  }
  return cachedTemplatesPromise;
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

function drawSingleEnvelopeStickerCell(
  ctx: CanvasRenderingContext2D,
  item: EnvelopeStickerItem,
  isAlternative: boolean,
  options: EnvelopeStickerRenderOptions,
  cellX: number,
  cellY: number,
  cellW: number,
  cellH: number,
  bgImage: HTMLImageElement | null
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(cellX, cellY, cellW, cellH);
  ctx.clip();

  // White background + official RCJY brand template
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(cellX, cellY, cellW, cellH);

  if (bgImage && bgImage.naturalWidth > 0) {
    ctx.drawImage(bgImage, cellX, cellY, cellW, cellH);
  } else if (isAlternative) {
    // Fallback badge if image failed to load
    ctx.fillStyle = '#E8772E';
    ctx.fillRect(cellX + cellW * 0.065, cellY + cellH * 0.22, cellW * 0.25, cellH * 0.04);
  }

  const fontFamily = getActiveArabicFontFamily();
  const rightAnchorX = cellX + cellW * 0.875;
  const maxRightLineW = cellW * 0.78;

  const subjectVal = toLatinDigits(item.subject.trim());
  const gradeVal = toLatinDigits(item.gradeLabel.trim());
  const semesterVal = toLatinDigits(options.semester.trim());
  const yearVal = toLatinDigits(options.academicYear.trim());
  const teacherVal = toLatinDigits(item.teacherName.trim());
  const fullSubtitle = toLatinDigits(options.subtitleText.trim() || DEFAULT_STICKER_SUBTITLE);
  const subtitleVal = isAlternative ? getAlternativeSubtitle(fullSubtitle) : fullSubtitle;

  // Line 1: المادة / ....
  const line1Text = subjectVal ? `المادة / ${subjectVal}` : 'المادة / ....................................';
  const line1Size = fitFontSize(
    ctx,
    line1Text,
    maxRightLineW,
    cellH * 0.052,
    cellH * 0.032,
    '600',
    fontFamily
  );
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = NAVY_INK;
  ctx.font = `600 ${line1Size}px ${fontFamily}`;
  ctx.fillText(line1Text, rightAnchorX, cellY + cellH * 0.362);

  // Line 2: الصف : ....
  const line2Text = gradeVal ? `الصف : ${gradeVal}` : 'الصف : ....................................';
  const line2Size = fitFontSize(
    ctx,
    line2Text,
    maxRightLineW,
    cellH * 0.052,
    cellH * 0.032,
    '600',
    fontFamily
  );
  ctx.font = `600 ${line2Size}px ${fontFamily}`;
  ctx.fillText(line2Text, rightAnchorX, cellY + cellH * 0.468);

  // Line 3: الفصل الدراسي ... العام الدراسي ...
  const semPart = semesterVal ? `الفصل الدراسي ${semesterVal}` : 'الفصل الدراسي .............';
  const yearPart = yearVal ? `العام الدراسي ${yearVal}` : 'العام الدراسي .............';
  const line3Text = `${semPart}      ${yearPart}`;
  const line3Size = fitFontSize(
    ctx,
    line3Text,
    cellW * 0.84,
    cellH * 0.049,
    cellH * 0.029,
    '600',
    fontFamily
  );
  ctx.textAlign = 'center';
  ctx.font = `600 ${line3Size}px ${fontFamily}`;
  ctx.fillText(line3Text, cellX + cellW * 0.52, cellY + cellH * 0.582);

  // Line 4: الأسئلة ، نموذج الإجابة ، كرت الإجابة (RCJY Purple)
  const line4Size = fitFontSize(
    ctx,
    subtitleVal,
    cellW * 0.78,
    cellH * 0.041,
    cellH * 0.025,
    '500',
    fontFamily
  );
  ctx.fillStyle = PURPLE_INK;
  ctx.font = `500 ${line4Size}px ${fontFamily}`;
  ctx.fillText(subtitleVal, cellX + cellW * 0.52, cellY + cellH * 0.684);

  // Line 5: اسم المعلم: ....        التوقيع
  const line5Y = cellY + cellH * 0.794;
  ctx.fillStyle = NAVY_INK;
  ctx.textAlign = 'right';

  const teacherLabelText = teacherVal
    ? `اسم المعلم: ${teacherVal}`
    : 'اسم المعلم: ..............................';
  const teacherMaxW = cellW * 0.44;
  const teacherSize = fitFontSize(
    ctx,
    teacherLabelText,
    teacherMaxW,
    cellH * 0.048,
    cellH * 0.027,
    '600',
    fontFamily
  );
  ctx.font = `600 ${teacherSize}px ${fontFamily}`;
  ctx.fillText(teacherLabelText, cellX + cellW * 0.84, line5Y);

  // Signature label positioned clearly to the left of teacher name and clear of bottom-left diagonal lines
  const sigText = 'التوقيع:';
  const sigSize = Math.min(cellH * 0.048, teacherSize * 1.05);
  ctx.font = `600 ${sigSize}px ${fontFamily}`;
  ctx.fillText(sigText, cellX + cellW * 0.365, line5Y);

  ctx.restore();
}

/**
 * Renders a single A4 Landscape sheet containing up to 2 subjects:
 * - Row 1 (Top):    Subject 1 -> Right = الأصل, Left = البديل
 * - Row 2 (Bottom): Subject 2 -> Right = الأصل, Left = البديل
 */
export async function renderEnvelopeStickerA4PageCanvas(
  canvas: HTMLCanvasElement,
  pageSubjects: EnvelopeStickerItem[],
  options: EnvelopeStickerRenderOptions,
  targetWidthPx = 2400,
  preloadedTemplates?: { orig: HTMLImageElement | null; alt: HTMLImageElement | null }
): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font loading timeout
    }
  }

  const templates = preloadedTemplates ?? (await loadEnvelopeStickerTemplates());
  const aspect = STICKER_SHEET_HEIGHT_MM / STICKER_SHEET_WIDTH_MM;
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

  const cellW = width / 2;
  const cellH = height / 2;

  for (let rowIdx = 0; rowIdx < SUBJECTS_PER_A4_PAGE; rowIdx++) {
    const item = pageSubjects[rowIdx];
    if (!item) continue;
    const cellY = rowIdx * cellH;

    // Right column: الأصل (Original)
    drawSingleEnvelopeStickerCell(
      ctx,
      item,
      false,
      options,
      cellW,
      cellY,
      cellW,
      cellH,
      templates.orig
    );

    // Left column: بديل (Alternative)
    drawSingleEnvelopeStickerCell(
      ctx,
      item,
      true,
      options,
      0,
      cellY,
      cellW,
      cellH,
      templates.alt
    );
  }

  // Cut guide divider lines (center vertical + center horizontal), matching the attached official PDF
  if (options.showCutGuides) {
    ctx.save();
    ctx.strokeStyle = CUT_LINE_COLOR;
    ctx.lineWidth = Math.max(1, width * 0.00075);

    // Vertical center divider between Original (right) and Alternative (left)
    ctx.beginPath();
    ctx.moveTo(cellW, 0);
    ctx.lineTo(cellW, height);
    ctx.stroke();

    // Horizontal center divider between Subject 1 (top) and Subject 2 (bottom)
    ctx.beginPath();
    ctx.moveTo(0, cellH);
    ctx.lineTo(width, cellH);
    ctx.stroke();

    ctx.restore();
  }
}

/**
 * Exports all included subject sticker pairs into a multi-page A4 Landscape PDF
 * (2 subjects = 4 stickers per page: Right = الأصل, Left = البديل).
 */
export async function exportEnvelopeStickersPdf(
  items: EnvelopeStickerItem[],
  options: EnvelopeStickerRenderOptions,
  onProgress?: (currentPage: number, totalPages: number) => void,
  fileName = 'ملصقات_مظاريف_الأسئلة_أصل_وبديل_A4.pdf'
): Promise<{ subjectsCount: number; pagesCount: number }> {
  const activeItems = items.filter((it) => it.included);
  if (activeItems.length === 0) {
    return { subjectsCount: 0, pagesCount: 0 };
  }

  const templates = await loadEnvelopeStickerTemplates();
  const totalPages = Math.ceil(activeItems.length / SUBJECTS_PER_A4_PAGE);

  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const offscreen = document.createElement('canvas');

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    const slice = activeItems.slice(
      pageIdx * SUBJECTS_PER_A4_PAGE,
      pageIdx * SUBJECTS_PER_A4_PAGE + SUBJECTS_PER_A4_PAGE
    );

    await renderEnvelopeStickerA4PageCanvas(offscreen, slice, options, 2480, templates);
    const imgData = offscreen.toDataURL('image/jpeg', 0.94);

    if (pageIdx > 0) {
      pdf.addPage('a4', 'landscape');
    }

    pdf.addImage(
      imgData,
      'JPEG',
      0,
      0,
      STICKER_SHEET_WIDTH_MM,
      STICKER_SHEET_HEIGHT_MM,
      undefined,
      'FAST'
    );

    onProgress?.(pageIdx + 1, totalPages);
    if ((pageIdx + 1) % 2 === 0) {
      await new Promise((r) => window.setTimeout(r, 0));
    }
  }

  pdf.save(fileName);
  return { subjectsCount: activeItems.length, pagesCount: totalPages };
}
