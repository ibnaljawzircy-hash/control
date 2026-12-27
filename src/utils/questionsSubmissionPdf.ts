import { jsPDF } from 'jspdf';
import { Committee, ExamSession, TeacherRecord } from '../types/control';
import { getActiveArabicFontFamily } from './brandFont';
import { toLatinDigits } from './digits';
import { ENVELOPE_STICKER_ORIG_URL } from './envelopeStickerPdf';
import { buildQuestionEnvelopeItems } from './questionEnvelopePdf';

export const SUBMISSION_A4_WIDTH_MM = 297;
export const SUBMISSION_A4_HEIGHT_MM = 210;
export const SUBMISSION_ROWS_PER_PAGE = 14;

export interface QuestionsSubmissionRow {
  id: string;
  subject: string;
  gradeLabel: string;
  teacherName: string;
  assignedDate: string;
  deliveryDate: string;
  examQuestions: boolean;
  answerKey: boolean;
  bubbleSheet: boolean;
  altQuestions: boolean;
  altAnswerKey: boolean;
  stageId?: string;
  stageName?: string;
  dayName?: string;
  isCustom?: boolean;
}

export interface QuestionsSubmissionPdfOptions {
  title: string;
  termSubtitle: string;
  stageLabel?: string;
}

const NAVY_DARK = '#17365D';
const NAVY_HEADER_BG = '#1B3A63';
const ROW_ALT_BG = '#F8FAFC';
const BORDER_COLOR = '#CBD5E1';
const TEXT_MAIN = '#0F172A';
const TEXT_MUTED = '#475569';
const GREEN_DONE_BG = '#ECFDF5';
const GREEN_DONE_INK = '#047857';
const GREEN_DONE_BORDER = '#A7F3D0';
const PENDING_BOX_BORDER = '#94A3B8';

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

function getGradeTokenMatchers(gradeLabel: string, stageId?: string): string[] {
  const g = normalizeArabicText(gradeLabel);
  if (g.includes('رابع')) return ['رابع', '4'];
  if (g.includes('خامس')) return ['خامس', '5'];
  if (g.includes('سادس')) return ['سادس', '6'];
  if (g.includes('اول') && (g.includes('متوسط') || stageId === 'stage-middle')) {
    return ['اول متوسط', '1م', 'م1', 'اول', '1'];
  }
  if (g.includes('ثاني') && (g.includes('متوسط') || stageId === 'stage-middle')) {
    return ['ثاني متوسط', '2م', 'م2', 'ثاني', '2'];
  }
  if (g.includes('ثالث') && (g.includes('متوسط') || stageId === 'stage-middle')) {
    return ['ثالث متوسط', '3م', 'م3', 'ثالث', '3'];
  }
  if (g.includes('اول')) return ['اول', '1'];
  if (g.includes('ثاني')) return ['ثاني', '2'];
  if (g.includes('ثالث')) return ['ثالث', '3'];
  return [g];
}

function formatReadableGradeLabel(rawGrade: string, stageId?: string): string {
  const cleaned = rawGrade.replace(/^الصف\s+/, '').trim();
  if (stageId === 'stage-elementary' && !cleaned.includes('الابتدائي')) {
    return `${cleaned} الابتدائي`;
  }
  return cleaned || rawGrade;
}

function matchTeacherForSubjectGrade(
  teachers: TeacherRecord[],
  subject: string,
  gradeLabel: string,
  stageId?: string
): string {
  if (!subject.trim() || teachers.length === 0) return '';

  const subjectMatches = teachers.filter(
    (t) => t.specialty && specialtiesMatchSubject(t.specialty, subject)
  );
  if (subjectMatches.length === 0) return '';

  const gradeTokens = getGradeTokenMatchers(gradeLabel, stageId);
  const gradeMatched = subjectMatches.filter((t) => {
    if (!t.teachingClasses) return false;
    const classesNorm = normalizeArabicText(t.teachingClasses);
    const segments = classesNorm
      .split(/[،,/\n-]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return gradeTokens.some((tok) => {
      if (tok.length === 1 && /^\d$/.test(tok)) {
        return segments.some((seg) => new RegExp(`(^|\\D)${tok}(\\D|$)`).test(seg));
      }
      return classesNorm.includes(tok);
    });
  });

  const pool = gradeMatched.length > 0 ? gradeMatched : subjectMatches;
  return pool[0]?.name || '';
}

export function getRowCompletedChecks(row: QuestionsSubmissionRow): number {
  return (
    (row.examQuestions ? 1 : 0) +
    (row.answerKey ? 1 : 0) +
    (row.bubbleSheet ? 1 : 0) +
    (row.altQuestions ? 1 : 0) +
    (row.altAnswerKey ? 1 : 0)
  );
}

export function isRowFullyDelivered(row: QuestionsSubmissionRow): boolean {
  return getRowCompletedChecks(row) === 5;
}

export function getTodayHijriShort(): string {
  try {
    const formatter = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    const parts = formatter.formatToParts(new Date());
    const d = toLatinDigits(parts.find((p) => p.type === 'day')?.value || '');
    const m = toLatinDigits(parts.find((p) => p.type === 'month')?.value || '');
    const y = toLatinDigits(parts.find((p) => p.type === 'year')?.value || '');
    if (d && m && y) {
      return `${d}-${m}-${y}هـ`;
    }
  } catch {
    // fallback below
  }
  return '';
}

/**
 * Auto-builds the question-submission tracking table from the active exam schedule
 * and matched subject teachers.
 */
export function buildDefaultSubmissionRows(
  session: ExamSession,
  committees: Committee[],
  teachers: TeacherRecord[],
  defaultAssignedDate: string
): QuestionsSubmissionRow[] {
  const envelopes = buildQuestionEnvelopeItems(session, committees);
  const seen = new Set<string>();
  const rows: QuestionsSubmissionRow[] = [];

  for (const env of envelopes) {
    const dedupeKey = `${env.stageId}::${normalizeArabicText(env.gradeLabel)}::${normalizeArabicText(env.subject)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const matchedTeacher = matchTeacherForSubjectGrade(
      teachers,
      env.subject,
      env.gradeLabel,
      env.stageId
    );

    rows.push({
      id: `sub::${env.stageId}::${env.gradeRank}::${env.subject}`,
      subject: env.subject,
      gradeLabel: formatReadableGradeLabel(env.gradeLabel, env.stageId),
      teacherName: matchedTeacher,
      assignedDate: defaultAssignedDate,
      deliveryDate: '',
      examQuestions: false,
      answerKey: false,
      bubbleSheet: false,
      altQuestions: false,
      altAnswerKey: false,
      stageId: env.stageId,
      stageName: env.stageName,
      dayName: env.dayName,
      isCustom: false,
    });
  }

  return rows;
}

let cachedBrandSheetPromise: Promise<HTMLImageElement | null> | null = null;

export function loadRcjyLogoSourceImage(): Promise<HTMLImageElement | null> {
  if (!cachedBrandSheetPromise) {
    cachedBrandSheetPromise = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = ENVELOPE_STICKER_ORIG_URL;
    });
  }
  return cachedBrandSheetPromise;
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

interface TableColumnSpec {
  key: string;
  label: string;
  labelLine2?: string;
  widthRatio: number;
  align: 'center' | 'right';
}

// Ordered RTL from Rightmost column -> Leftmost column (sum = 1.00)
const TABLE_COLUMNS: TableColumnSpec[] = [
  { key: 'index', label: 'م', widthRatio: 0.036, align: 'center' },
  { key: 'subject', label: 'المادة', widthRatio: 0.125, align: 'right' },
  { key: 'grade', label: 'الصف', widthRatio: 0.118, align: 'right' },
  { key: 'teacher', label: 'اسم المعلم المكلف', widthRatio: 0.175, align: 'right' },
  { key: 'assignedDate', label: 'تاريخ التكليف', widthRatio: 0.098, align: 'center' },
  { key: 'deliveryDate', label: 'تاريخ التسليم', widthRatio: 0.098, align: 'center' },
  { key: 'examQuestions', label: 'أسئلة', labelLine2: 'الاختبار', widthRatio: 0.070, align: 'center' },
  { key: 'answerKey', label: 'نموذج', labelLine2: 'الإجابة', widthRatio: 0.070, align: 'center' },
  { key: 'bubbleSheet', label: 'كرت', labelLine2: 'الإجابة', widthRatio: 0.070, align: 'center' },
  { key: 'altQuestions', label: 'الأسئلة', labelLine2: 'البديلة', widthRatio: 0.070, align: 'center' },
  { key: 'altAnswerKey', label: 'نموذج إجابة', labelLine2: 'البديل', widthRatio: 0.070, align: 'center' },
];

function drawCheckCell(
  ctx: CanvasRenderingContext2D,
  checked: boolean,
  cx: number,
  cy: number,
  boxSize: number
) {
  ctx.save();
  const half = boxSize / 2;
  const r = boxSize * 0.22;

  ctx.beginPath();
  ctx.roundRect(cx - half, cy - half, boxSize, boxSize, r);

  if (checked) {
    ctx.fillStyle = GREEN_DONE_BG;
    ctx.fill();
    ctx.strokeStyle = GREEN_DONE_BORDER;
    ctx.lineWidth = Math.max(1.5, boxSize * 0.07);
    ctx.stroke();

    // Crisp vector checkmark
    ctx.beginPath();
    ctx.strokeStyle = GREEN_DONE_INK;
    ctx.lineWidth = Math.max(2.2, boxSize * 0.13);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.moveTo(cx - boxSize * 0.24, cy + boxSize * 0.02);
    ctx.lineTo(cx - boxSize * 0.05, cy + boxSize * 0.22);
    ctx.lineTo(cx + boxSize * 0.27, cy - boxSize * 0.2);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = PENDING_BOX_BORDER;
    ctx.lineWidth = Math.max(1.2, boxSize * 0.06);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Renders one A4 Landscape page of the Exam Questions Submission Tracking Form.
 */
export async function renderSubmissionPageCanvas(
  canvas: HTMLCanvasElement,
  pageRows: QuestionsSubmissionRow[],
  allRows: QuestionsSubmissionRow[],
  pageIndex: number,
  totalPages: number,
  options: QuestionsSubmissionPdfOptions,
  targetWidthPx = 2300,
  preloadedLogoSource?: HTMLImageElement | null
): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font loading errors
    }
  }

  const logoSource =
    preloadedLogoSource !== undefined ? preloadedLogoSource : await loadRcjyLogoSourceImage();

  const aspect = SUBMISSION_A4_HEIGHT_MM / SUBMISSION_A4_WIDTH_MM;
  const width = Math.round(targetWidthPx);
  const height = Math.round(width * aspect);

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const fontFamily = getActiveArabicFontFamily();

  // Pure white A4 page background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const marginX = width * 0.032;
  const marginTop = height * 0.038;
  const contentW = width - marginX * 2;

  // === TOP OFFICIAL HEADER ===
  const headerH = height * 0.115;

  // Top-right RCJY logo cropped cleanly from /assets/envelope-sticker-orig.png
  if (logoSource && logoSource.naturalWidth >= 1500) {
    const sx = 795;
    const sy = 42;
    const sw = 795;
    const sh = 236;
    const drawH = headerH * 0.86;
    const drawW = (sw / sh) * drawH;
    ctx.drawImage(
      logoSource,
      sx,
      sy,
      sw,
      sh,
      width - marginX - drawW,
      marginTop + (headerH - drawH) * 0.35,
      drawW,
      drawH
    );
  }

  // Center Title & Term Subtitle
  const titleText = toLatinDigits(options.title.trim() || 'نموذج متابعة تسليم أسئلة الاختبارات');
  const subtitleParts = [
    toLatinDigits(options.termSubtitle.trim()),
    options.stageLabel && options.stageLabel !== 'جميع المراحل' ? options.stageLabel : '',
  ].filter(Boolean);
  const subtitleText = subtitleParts.join('  —  ');

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const titleSize = fitFontSize(
    ctx,
    titleText,
    contentW * 0.5,
    height * 0.032,
    height * 0.02,
    '700',
    fontFamily
  );
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${titleSize}px ${fontFamily}`;
  ctx.fillText(titleText, width * 0.5, marginTop + headerH * 0.34);

  if (subtitleText) {
    const subSize = fitFontSize(
      ctx,
      subtitleText,
      contentW * 0.5,
      height * 0.022,
      height * 0.015,
      '600',
      fontFamily
    );
    ctx.fillStyle = '#7030A0';
    ctx.font = `600 ${subSize}px ${fontFamily}`;
    ctx.fillText(subtitleText, width * 0.5, marginTop + headerH * 0.72);
  }
  ctx.restore();

  // Top-left Compact Summary Box
  const totalCount = allRows.length;
  const completedCount = allRows.filter(isRowFullyDelivered).length;
  const totalChecks = allRows.length * 5;
  const doneChecks = allRows.reduce((acc, r) => acc + getRowCompletedChecks(r), 0);
  const completionPct = totalChecks > 0 ? Math.round((doneChecks / totalChecks) * 100) : 0;

  const statBoxW = contentW * 0.21;
  const statBoxH = headerH * 0.78;
  const statBoxX = marginX;
  const statBoxY = marginTop + headerH * 0.11;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(statBoxX, statBoxY, statBoxW, statBoxH, 10);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.0155)}px ${fontFamily}`;
  ctx.fillText(
    `المكتمل: ${completedCount} / ${totalCount}  (${completionPct}%)`,
    statBoxX + statBoxW - 14,
    statBoxY + statBoxH * 0.35
  );
  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `600 ${Math.round(height * 0.014)}px ${fontFamily}`;
  ctx.fillText(
    `صفحة ${pageIndex + 1} من ${totalPages}`,
    statBoxX + statBoxW - 14,
    statBoxY + statBoxH * 0.72
  );
  ctx.restore();

  // Thin accent divider below header
  const dividerY = marginTop + headerH + height * 0.01;
  ctx.save();
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = Math.max(2, height * 0.0018);
  ctx.beginPath();
  ctx.moveTo(marginX, dividerY);
  ctx.lineTo(width - marginX, dividerY);
  ctx.stroke();
  ctx.restore();

  // === TABLE GEOMETRY ===
  const tableTopY = dividerY + height * 0.018;
  const isLastPage = pageIndex === totalPages - 1;
  const footerReserveH = isLastPage ? height * 0.115 : height * 0.045;
  const availableTableH = height - tableTopY - footerReserveH - height * 0.025;

  const headerRowH = height * 0.056;
  const maxBodyH = availableTableH - headerRowH;
  const rowCountToRender = Math.max(pageRows.length, 1);
  const rowH = Math.min(height * 0.047, maxBodyH / Math.max(SUBMISSION_ROWS_PER_PAGE, rowCountToRender));

  // Precompute RTL column edges (right edge -> left edge)
  const colEdges: Array<{ col: TableColumnSpec; x: number; w: number }> = [];
  let cursorRight = width - marginX;
  for (const col of TABLE_COLUMNS) {
    const colW = contentW * col.widthRatio;
    const colX = cursorRight - colW;
    colEdges.push({ col, x: colX, w: colW });
    cursorRight = colX;
  }

  // Table Header Bar
  ctx.save();
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(marginX, tableTopY, contentW, headerRowH);

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';

  for (const cell of colEdges) {
    const cx = cell.x + cell.w / 2;
    if (cell.col.labelLine2) {
      const fSize = Math.round(height * 0.0145);
      ctx.font = `700 ${fSize}px ${fontFamily}`;
      ctx.fillText(cell.col.label, cx, tableTopY + headerRowH * 0.34);
      ctx.fillText(cell.col.labelLine2, cx, tableTopY + headerRowH * 0.70);
    } else {
      const fSize = fitFontSize(
        ctx,
        cell.col.label,
        cell.w - 10,
        height * 0.0155,
        height * 0.0115,
        '700',
        fontFamily
      );
      ctx.font = `700 ${fSize}px ${fontFamily}`;
      ctx.fillText(cell.col.label, cx, tableTopY + headerRowH * 0.52);
    }

    // Vertical separator inside header
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cell.x, tableTopY);
    ctx.lineTo(cell.x, tableTopY + headerRowH);
    ctx.stroke();
  }
  ctx.restore();

  // Table Body Rows
  const startGlobalIdx = pageIndex * SUBMISSION_ROWS_PER_PAGE;
  const checkBoxSize = Math.min(rowH * 0.56, height * 0.025);

  for (let i = 0; i < pageRows.length; i++) {
    const row = pageRows[i];
    const rowY = tableTopY + headerRowH + i * rowH;
    const isAlt = i % 2 === 1;

    ctx.fillStyle = isAlt ? ROW_ALT_BG : '#FFFFFF';
    ctx.fillRect(marginX, rowY, contentW, rowH);

    // Bottom horizontal line
    ctx.strokeStyle = BORDER_COLOR;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(marginX, rowY + rowH);
    ctx.lineTo(width - marginX, rowY + rowH);
    ctx.stroke();

    const midY = rowY + rowH * 0.52;

    for (const cell of colEdges) {
      // Vertical border
      ctx.strokeStyle = BORDER_COLOR;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cell.x, rowY);
      ctx.lineTo(cell.x, rowY + rowH);
      ctx.stroke();

      const cx = cell.x + cell.w / 2;
      const key = cell.col.key;

      if (key === 'examQuestions') {
        drawCheckCell(ctx, row.examQuestions, cx, midY, checkBoxSize);
      } else if (key === 'answerKey') {
        drawCheckCell(ctx, row.answerKey, cx, midY, checkBoxSize);
      } else if (key === 'bubbleSheet') {
        drawCheckCell(ctx, row.bubbleSheet, cx, midY, checkBoxSize);
      } else if (key === 'altQuestions') {
        drawCheckCell(ctx, row.altQuestions, cx, midY, checkBoxSize);
      } else if (key === 'altAnswerKey') {
        drawCheckCell(ctx, row.altAnswerKey, cx, midY, checkBoxSize);
      } else {
        let text = '';
        let weight = '600';
        let color = TEXT_MAIN;

        if (key === 'index') {
          text = String(startGlobalIdx + i + 1);
          weight = '700';
          color = TEXT_MUTED;
        } else if (key === 'subject') {
          text = toLatinDigits(row.subject || '—');
          weight = '700';
          color = NAVY_DARK;
        } else if (key === 'grade') {
          text = toLatinDigits(row.gradeLabel || '—');
        } else if (key === 'teacher') {
          text = toLatinDigits(row.teacherName || '');
        } else if (key === 'assignedDate') {
          text = toLatinDigits(row.assignedDate || '');
          color = TEXT_MUTED;
        } else if (key === 'deliveryDate') {
          text = toLatinDigits(row.deliveryDate || '');
          color = row.deliveryDate ? GREEN_DONE_INK : TEXT_MUTED;
          weight = row.deliveryDate ? '700' : '500';
        }

        if (text) {
          ctx.save();
          ctx.direction = 'rtl';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = color;
          const padX = 12;
          const fitted = fitFontSize(
            ctx,
            text,
            Math.max(20, cell.w - padX * 2),
            height * 0.0155,
            height * 0.011,
            weight,
            fontFamily
          );
          ctx.font = `${weight} ${fitted}px ${fontFamily}`;
          if (cell.col.align === 'right') {
            ctx.textAlign = 'right';
            ctx.fillText(text, cell.x + cell.w - padX, midY);
          } else {
            ctx.textAlign = 'center';
            ctx.fillText(text, cx, midY);
          }
          ctx.restore();
        }
      }
    }
  }

  // Outer table frame border
  const totalTableH = headerRowH + pageRows.length * rowH;
  ctx.save();
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(marginX, tableTopY, contentW, totalTableH);
  ctx.restore();

  // === OFFICIAL SIGNATURES FOOTER ON LAST PAGE ===
  if (isLastPage) {
    const sigTopY = height - height * 0.105;
    const sigTitles = ['رئيس لجنة الكنترول', 'وكيل الشؤون التعليمية', 'مدير المدرسة'];
    const slotW = contentW / 3;

    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    sigTitles.forEach((label, idx) => {
      // RTL order: idx 0 rightmost, idx 2 leftmost
      const slotCenterX = width - marginX - slotW * (idx + 0.5);
      ctx.fillStyle = NAVY_DARK;
      ctx.font = `700 ${Math.round(height * 0.0165)}px ${fontFamily}`;
      ctx.fillText(label, slotCenterX, sigTopY);

      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(slotCenterX - slotW * 0.28, sigTopY + height * 0.052);
      ctx.lineTo(slotCenterX + slotW * 0.28, sigTopY + height * 0.052);
      ctx.stroke();

      ctx.fillStyle = TEXT_MUTED;
      ctx.font = `500 ${Math.round(height * 0.0125)}px ${fontFamily}`;
      ctx.fillText('الاسم والتوقيع', slotCenterX, sigTopY + height * 0.072);
    });
    ctx.restore();
  }
}

/**
 * Exports the entire Questions Submission Tracking table as a crisp multi-page A4 Landscape PDF.
 */
export async function exportQuestionsSubmissionPdf(
  rows: QuestionsSubmissionRow[],
  options: QuestionsSubmissionPdfOptions,
  onProgress?: (current: number, total: number) => void,
  fileName = 'نموذج_متابعة_تسليم_أسئلة_الاختبارات.pdf'
): Promise<number> {
  if (rows.length === 0) return 0;

  const logoSource = await loadRcjyLogoSourceImage();
  const totalPages = Math.max(1, Math.ceil(rows.length / SUBMISSION_ROWS_PER_PAGE));

  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const offscreen = document.createElement('canvas');

  for (let p = 0; p < totalPages; p++) {
    const slice = rows.slice(
      p * SUBMISSION_ROWS_PER_PAGE,
      p * SUBMISSION_ROWS_PER_PAGE + SUBMISSION_ROWS_PER_PAGE
    );

    await renderSubmissionPageCanvas(
      offscreen,
      slice,
      rows,
      p,
      totalPages,
      options,
      2400,
      logoSource
    );
    const imgData = offscreen.toDataURL('image/jpeg', 0.94);

    if (p > 0) {
      pdf.addPage('a4', 'landscape');
    }

    pdf.addImage(
      imgData,
      'JPEG',
      0,
      0,
      SUBMISSION_A4_WIDTH_MM,
      SUBMISSION_A4_HEIGHT_MM,
      undefined,
      'FAST'
    );

    onProgress?.(p + 1, totalPages);
    if ((p + 1) % 2 === 0) {
      await new Promise((r) => window.setTimeout(r, 0));
    }
  }

  pdf.save(fileName);
  return totalPages;
}
