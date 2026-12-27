import { jsPDF } from 'jspdf';
import { Committee, ExamSession } from '../types/control';
import { getActiveArabicFontFamily } from './brandFont';
import { toLatinDigits } from './digits';
import { resolveUnifiedGradeForStage } from './questionEnvelopePdf';
import { loadRcjyLogoSourceImage } from './questionsSubmissionPdf';
import { getSessionStages } from './schedule';

export const HANDOVER_A4_WIDTH_MM = 210;
export const HANDOVER_A4_HEIGHT_MM = 297;
export const DEFAULT_HANDOVER_ROW_COUNT = 26;

export interface AnswerSheetHandoverRow {
  id: string;
  grade: string;
  studentName: string;
}

export interface AnswerSheetHandoverData {
  committeeLabel: string;
  subject: string;
  period: string;
  dateText: string;
  proctorName: string;
  rows: AnswerSheetHandoverRow[];
}

export function createEmptyHandoverRows(count = DEFAULT_HANDOVER_ROW_COUNT): AnswerSheetHandoverRow[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `ho-row-${idx + 1}`,
    grade: '',
    studentName: '',
  }));
}

export function createBlankHandoverData(): AnswerSheetHandoverData {
  return {
    committeeLabel: '',
    subject: '',
    period: '',
    dateText: '',
    proctorName: '',
    rows: createEmptyHandoverRows(DEFAULT_HANDOVER_ROW_COUNT),
  };
}

export function buildCommitteeHandoverData(
  committee: Committee,
  session: ExamSession,
  options?: {
    dayId?: string;
    periodNumber?: 1 | 2;
    subject?: string;
    periodLabel?: string;
    dateText?: string;
  }
): AnswerSheetHandoverData {
  const stages = getSessionStages(session);
  const defaultStageId = session.activeStageId || stages[0]?.id || 'stage-elementary';
  const stageId = committee.stageId || defaultStageId;
  const periodKey = options?.periodNumber === 2 ? 'period2' : 'period1';

  const scheduledProctor =
    options?.dayId &&
    session.proctorSchedule?.[options.dayId]?.[stageId]?.[periodKey]?.[committee.id]?.proctor;
  const proctorName = (scheduledProctor || committee.proctorName || '').trim();

  // Resolve subject from committee's own stage schedule for the chosen day if not explicitly provided
  let resolvedSubject = options?.subject?.trim() || '';
  if (!resolvedSubject && options?.dayId) {
    const st = stages.find((s) => s.id === stageId);
    const day = st?.scheduleDays.find((d) => d.id === options.dayId);
    const slot = options.periodNumber === 2 ? day?.period2 : day?.period1;
    if (slot?.enabled && slot.subject?.trim()) {
      resolvedSubject = slot.subject.trim();
    }
  }
  if (!resolvedSubject) {
    resolvedSubject = committee.subject?.trim() || '';
  }

  const students = committee.students ?? [];
  const totalRows = Math.max(DEFAULT_HANDOVER_ROW_COUNT, students.length);
  const rows: AnswerSheetHandoverRow[] = Array.from({ length: totalRows }, (_, idx) => {
    const s = students[idx];
    if (!s) {
      return { id: `ho-c${committee.number}-pad-${idx + 1}`, grade: '', studentName: '' };
    }
    const unified = resolveUnifiedGradeForStage(s.grade, stageId);
    const shortGrade = unified ? unified.label.replace(/^الصف\s+/u, '') : s.grade?.trim() || '';
    return {
      id: `ho-c${committee.number}-s-${s.id || idx}`,
      grade: shortGrade,
      studentName: s.name?.trim() || '',
    };
  });

  return {
    committeeLabel: `لجنة رقم ${committee.number}`,
    subject: resolvedSubject,
    period: options?.periodLabel ?? (options?.periodNumber === 2 ? 'الثانية' : options?.periodNumber === 1 ? 'الأولى' : ''),
    dateText: options?.dateText || '',
    proctorName,
    rows,
  };
}

const NAVY_DARK = '#17365D';
const NAVY_HEADER_BG = '#1B3A63';
const SOFT_BG = '#F8FAFC';
const SUB_BG = '#F1F5F9';
const BORDER_COLOR = '#94A3B8';
const TEXT_MAIN = '#0F172A';
const TEXT_MUTED = '#475569';
const CYAN_ACCENT = '#0E7490';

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
    size -= 0.4;
  }
  return minSizePx;
}

/**
 * Renders one A4 Portrait page of "كشف تسليم أوراق الإجابة".
 */
export async function renderAnswerSheetHandoverCanvas(
  canvas: HTMLCanvasElement,
  data: AnswerSheetHandoverData,
  targetWidthPx = 1750,
  preloadedLogoSource?: HTMLImageElement | null
): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font errors
    }
  }

  const logoSource =
    preloadedLogoSource !== undefined ? preloadedLogoSource : await loadRcjyLogoSourceImage();

  const aspect = HANDOVER_A4_HEIGHT_MM / HANDOVER_A4_WIDTH_MM;
  const width = Math.round(targetWidthPx);
  const height = Math.round(width * aspect);

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const fontFamily = getActiveArabicFontFamily();

  // White A4 background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const marginX = width * 0.045;
  const marginTop = height * 0.024;
  const contentW = width - marginX * 2;

  // === TOP OFFICIAL HEADER ===
  const headerH = height * 0.070;

  if (logoSource && logoSource.naturalWidth >= 1500) {
    const sx = 795;
    const sy = 42;
    const sw = 795;
    const sh = 236;
    const drawH = headerH * 0.84;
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

  // Title Badge on Left
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const titleBoxW = contentW * 0.50;
  const titleBoxH = headerH * 0.68;
  const titleBoxX = marginX;
  const titleBoxY = marginTop + (headerH - titleBoxH) * 0.45;

  ctx.beginPath();
  ctx.roundRect(titleBoxX, titleBoxY, titleBoxW, titleBoxH, 10);
  ctx.fillStyle = '#ECFEFF';
  ctx.fill();
  ctx.strokeStyle = CYAN_ACCENT;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  const titleLabel = data.committeeLabel.trim()
    ? `كشف تسليم أوراق الإجابة — ${toLatinDigits(data.committeeLabel.trim())}`
    : 'كشف تسليم أوراق الإجابة';
  ctx.fillStyle = CYAN_ACCENT;
  const tSize = fitFontSize(
    ctx,
    titleLabel,
    titleBoxW - 20,
    height * 0.0175,
    height * 0.0115,
    '700',
    fontFamily
  );
  ctx.font = `700 ${tSize}px ${fontFamily}`;
  ctx.fillText(titleLabel, titleBoxX + titleBoxW / 2, titleBoxY + titleBoxH * 0.52);
  ctx.restore();

  // === MAIN TABLE ===
  // 4 Columns RTL: م (6.5%) | الصف (17.5%) | الاسم (44%) | المادة/الفترة/التاريخ + التوقيع (32%)
  const tblTopY = marginTop + headerH + height * 0.012;
  const hdrSubRowH = height * 0.0235;
  const tblHdrH = hdrSubRowH * 3;

  const rows =
    data.rows.length > 0 ? data.rows : createEmptyHandoverRows(DEFAULT_HANDOVER_ROW_COUNT);
  const footerRowH = height * 0.032;
  const footerTotalH = footerRowH * 2;
  const maxBodyH = height - tblTopY - tblHdrH - footerTotalH - height * 0.024;
  const rowH = Math.min(height * 0.0285, maxBodyH / Math.max(DEFAULT_HANDOVER_ROW_COUNT, rows.length));

  const colRatios = [0.065, 0.175, 0.440, 0.320];
  const colRects: Array<{ x: number; w: number }> = [];
  let cursorR = width - marginX;
  for (const r of colRatios) {
    const w = contentW * r;
    const x = cursorR - w;
    colRects.push({ x, w });
    cursorR = x;
  }

  ctx.save();
  // Header cells 0..2 (navy)
  ctx.fillStyle = NAVY_HEADER_BG;
  const rightThreeW = colRects[0].w + colRects[1].w + colRects[2].w;
  ctx.fillRect(colRects[2].x, tblTopY, rightThreeW, tblHdrH);

  // Header cell 3 (leftmost 3 stacked info rows: المادة / الفترة / التاريخ)
  ctx.fillStyle = SUB_BG;
  ctx.fillRect(colRects[3].x, tblTopY, colRects[3].w, tblHdrH);

  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';

  // Labels for cols 0..2
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.font = `700 ${Math.round(height * 0.0145)}px ${fontFamily}`;
  ctx.fillText('م', colRects[0].x + colRects[0].w / 2, tblTopY + tblHdrH * 0.52);
  ctx.fillText('الصف', colRects[1].x + colRects[1].w / 2, tblTopY + tblHdrH * 0.52);
  ctx.fillText('الاسم', colRects[2].x + colRects[2].w / 2, tblTopY + tblHdrH * 0.52);

  // Vertical dividers inside navy header
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.1;
  [colRects[1], colRects[2]].forEach((c) => {
    ctx.beginPath();
    ctx.moveTo(c.x + c.w, tblTopY);
    ctx.lineTo(c.x + c.w, tblTopY + tblHdrH);
    ctx.stroke();
  });

  // 3 stacked rows inside Col 3 header: المادة : | الفترة : | التاريخ :
  const metaRows = [
    { label: 'المادة :', value: toLatinDigits(data.subject.trim()) },
    { label: 'الفترة :', value: toLatinDigits(data.period.trim()) },
    { label: 'التاريخ :', value: toLatinDigits(data.dateText.trim()) },
  ];

  metaRows.forEach((mr, mIdx) => {
    const my = tblTopY + mIdx * hdrSubRowH;
    const midY = my + hdrSubRowH * 0.52;

    if (mIdx > 0) {
      ctx.strokeStyle = BORDER_COLOR;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(colRects[3].x, my);
      ctx.lineTo(colRects[3].x + colRects[3].w, my);
      ctx.stroke();
    }

    const textRight = colRects[3].x + colRects[3].w - 12;
    ctx.textAlign = 'right';
    ctx.fillStyle = NAVY_DARK;
    ctx.font = `700 ${Math.round(height * 0.0122)}px ${fontFamily}`;
    ctx.fillText(mr.label, textRight, midY);

    if (mr.value) {
      const labelW = ctx.measureText(mr.label).width + 8;
      ctx.fillStyle = TEXT_MAIN;
      const vSize = fitFontSize(
        ctx,
        mr.value,
        colRects[3].w - 24 - labelW,
        height * 0.0124,
        height * 0.009,
        '700',
        fontFamily
      );
      ctx.font = `700 ${vSize}px ${fontFamily}`;
      ctx.fillText(mr.value, textRight - labelW, midY);
    }
  });

  // Divider between Col 2 and Col 3 in header
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(colRects[3].x + colRects[3].w, tblTopY);
  ctx.lineTo(colRects[3].x + colRects[3].w, tblTopY + tblHdrH);
  ctx.stroke();

  // Horizontal divider under header
  ctx.beginPath();
  ctx.moveTo(marginX, tblTopY + tblHdrH);
  ctx.lineTo(width - marginX, tblTopY + tblHdrH);
  ctx.stroke();

  // === STUDENT ROWS (1..26+) ===
  rows.forEach((row, rIdx) => {
    const ry = tblTopY + tblHdrH + rIdx * rowH;
    const midY = ry + rowH * 0.53;

    ctx.fillStyle = rIdx % 2 === 1 ? SOFT_BG : '#FFFFFF';
    ctx.fillRect(marginX, ry, contentW, rowH);

    ctx.strokeStyle = BORDER_COLOR;
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(marginX, ry + rowH);
    ctx.lineTo(width - marginX, ry + rowH);
    ctx.stroke();

    // Vertical dividers
    for (let c = 1; c < colRects.length; c++) {
      ctx.beginPath();
      ctx.moveTo(colRects[c].x + colRects[c].w, ry);
      ctx.lineTo(colRects[c].x + colRects[c].w, ry + rowH);
      ctx.stroke();
    }

    // Col 0: Number (1., 2., ...)
    ctx.textAlign = 'center';
    ctx.fillStyle = TEXT_MUTED;
    ctx.font = `700 ${Math.round(height * 0.0118)}px ${fontFamily}`;
    ctx.fillText(`${rIdx + 1}.`, colRects[0].x + colRects[0].w / 2, midY);

    // Col 1: الصف
    const gradeVal = toLatinDigits(row.grade.trim());
    if (gradeVal) {
      ctx.fillStyle = TEXT_MAIN;
      const gSize = fitFontSize(
        ctx,
        gradeVal,
        colRects[1].w - 12,
        height * 0.0118,
        height * 0.0085,
        '600',
        fontFamily
      );
      ctx.font = `600 ${gSize}px ${fontFamily}`;
      ctx.fillText(gradeVal, colRects[1].x + colRects[1].w / 2, midY);
    }

    // Col 2: الاسم
    const nameVal = toLatinDigits(row.studentName.trim());
    if (nameVal) {
      ctx.textAlign = 'right';
      ctx.fillStyle = NAVY_DARK;
      const nSize = fitFontSize(
        ctx,
        nameVal,
        colRects[2].w - 22,
        height * 0.0124,
        height * 0.0088,
        '700',
        fontFamily
      );
      ctx.font = `700 ${nSize}px ${fontFamily}`;
      ctx.fillText(nameVal, colRects[2].x + colRects[2].w - 12, midY);
    }
    // Col 3: Blank handover signature space for the student
  });

  // === INTEGRATED PROCTOR FOOTER (اسم الملاحظ | التوقيع) ===
  const ftrTopY = tblTopY + tblHdrH + rows.length * rowH;
  const ftrLabelW = colRects[0].w + colRects[1].w;
  const ftrLabelX = width - marginX - ftrLabelW;
  const ftrValW = contentW - ftrLabelW;
  const ftrValX = marginX;

  // Row 1: اسم الملاحظ
  ctx.fillStyle = SUB_BG;
  ctx.fillRect(ftrLabelX, ftrTopY, ftrLabelW, footerTotalH);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(ftrValX, ftrTopY, ftrValW, footerTotalH);

  // Top & mid dividers
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(marginX, ftrTopY);
  ctx.lineTo(width - marginX, ftrTopY);
  ctx.stroke();

  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(marginX, ftrTopY + footerRowH);
  ctx.lineTo(width - marginX, ftrTopY + footerRowH);
  ctx.moveTo(ftrLabelX, ftrTopY);
  ctx.lineTo(ftrLabelX, ftrTopY + footerTotalH);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.013)}px ${fontFamily}`;
  ctx.fillText('اسم الملاحظ', ftrLabelX + ftrLabelW / 2, ftrTopY + footerRowH * 0.52);
  ctx.fillText('التوقيع', ftrLabelX + ftrLabelW / 2, ftrTopY + footerRowH * 1.52);

  const proctorVal = toLatinDigits(data.proctorName.trim());
  if (proctorVal) {
    ctx.textAlign = 'right';
    ctx.fillStyle = TEXT_MAIN;
    const pSize = fitFontSize(
      ctx,
      proctorVal,
      ftrValW - 28,
      height * 0.0138,
      height * 0.010,
      '700',
      fontFamily
    );
    ctx.font = `700 ${pSize}px ${fontFamily}`;
    ctx.fillText(proctorVal, ftrLabelX - 16, ftrTopY + footerRowH * 0.52);
  }

  // Outer table border
  const tblBottomY = ftrTopY + footerTotalH;
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, tblTopY, contentW, tblBottomY - tblTopY);
  ctx.restore();
}

/**
 * Exports one or multiple committee Answer Sheet Handover sheets into a single multi-page A4 Portrait PDF.
 */
export async function exportAnswerSheetHandoverPdf(
  sheets: AnswerSheetHandoverData[],
  fileName = 'كشف_تسليم_أوراق_الإجابة.pdf'
): Promise<void> {
  if (sheets.length === 0) return;
  const logoSource = await loadRcjyLogoSourceImage();
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const offscreen = document.createElement('canvas');

  for (let i = 0; i < sheets.length; i++) {
    if (i > 0) {
      pdf.addPage('a4', 'portrait');
    }
    await renderAnswerSheetHandoverCanvas(offscreen, sheets[i], 1900, logoSource);
    const imgData = offscreen.toDataURL('image/jpeg', 0.94);
    pdf.addImage(
      imgData,
      'JPEG',
      0,
      0,
      HANDOVER_A4_WIDTH_MM,
      HANDOVER_A4_HEIGHT_MM,
      undefined,
      'FAST'
    );
  }

  pdf.save(fileName);
}
