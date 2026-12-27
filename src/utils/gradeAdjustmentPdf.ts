import { jsPDF } from 'jspdf';
import { getActiveArabicFontFamily } from './brandFont';
import { toLatinDigits } from './digits';
import { loadRcjyLogoSourceImage } from './questionsSubmissionPdf';

export const GRADE_FORM_A4_WIDTH_MM = 210;
export const GRADE_FORM_A4_HEIGHT_MM = 297;
export const DEFAULT_GRADE_FORM_ROWS = 11;

export type PrincipalDecision = 'none' | 'approved' | 'rejected';

export interface GradeAdjustmentRow {
  id: string;
  subject: string;
  studentName: string;
  gradeLabel: string;
  scoreBefore: string;
  scoreAfter: string;
  reason: string;
  editDate: string;
}

export interface GradeAdjustmentFormData {
  applicantName: string;
  requestDate: string;
  rows: GradeAdjustmentRow[];
  decision: PrincipalDecision;
  decisionNotes: string;
  principalName: string;
}

const NAVY_DARK = '#17365D';
const NAVY_HEADER_BG = '#1B3A63';
const SUBHEADER_BG = '#E2E8F0';
const ROW_ALT_BG = '#F8FAFC';
const BORDER_COLOR = '#94A3B8';
const TEXT_MAIN = '#0F172A';
const TEXT_MUTED = '#475569';
const PURPLE_ACCENT = '#7030A0';

export function createEmptyGradeRow(index: number): GradeAdjustmentRow {
  return {
    id: `gr-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    subject: '',
    studentName: '',
    gradeLabel: '',
    scoreBefore: '',
    scoreAfter: '',
    reason: '',
    editDate: '',
  };
}

export function createDefaultGradeRows(count = DEFAULT_GRADE_FORM_ROWS): GradeAdjustmentRow[] {
  return Array.from({ length: count }, (_, idx) => createEmptyGradeRow(idx));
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

function drawCheckbox(
  ctx: CanvasRenderingContext2D,
  checked: boolean,
  x: number,
  y: number,
  size: number
) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, size * 0.18);
  ctx.fillStyle = checked ? '#ECFDF5' : '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = checked ? '#047857' : NAVY_DARK;
  ctx.lineWidth = Math.max(1.5, size * 0.08);
  ctx.stroke();

  if (checked) {
    ctx.beginPath();
    ctx.strokeStyle = '#047857';
    ctx.lineWidth = Math.max(2.2, size * 0.14);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.moveTo(x + size * 0.22, y + size * 0.52);
    ctx.lineTo(x + size * 0.44, y + size * 0.74);
    ctx.lineTo(x + size * 0.78, y + size * 0.28);
    ctx.stroke();
  }
  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
        if (lines.length >= maxLines) return lines.slice(0, maxLines);
      }
    }
    lines.push(current);
    if (lines.length >= maxLines) return lines.slice(0, maxLines);
  }
  return lines.slice(0, maxLines);
}

/**
 * Renders one A4 Portrait page of the Grade Adjustment Form ("نموذج تعديل درجة").
 */
export async function renderGradeAdjustmentPageCanvas(
  canvas: HTMLCanvasElement,
  data: GradeAdjustmentFormData,
  pageRows: GradeAdjustmentRow[],
  startRowNumber: number,
  pageIndex: number,
  totalPages: number,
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

  const aspect = GRADE_FORM_A4_HEIGHT_MM / GRADE_FORM_A4_WIDTH_MM;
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

  const marginX = width * 0.052;
  const marginTop = height * 0.032;
  const contentW = width - marginX * 2;

  // === TOP OFFICIAL HEADER ===
  const headerH = height * 0.088;

  // Top-right RCJY logo cropped cleanly from /assets/envelope-sticker-orig.png
  if (logoSource && logoSource.naturalWidth >= 1500) {
    const sx = 795;
    const sy = 42;
    const sw = 795;
    const sh = 236;
    const drawH = headerH * 0.82;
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

  // Title Banner on Left / Center-Left
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';

  const titleBoxW = contentW * 0.44;
  const titleBoxH = headerH * 0.62;
  const titleBoxX = marginX;
  const titleBoxY = marginTop + (headerH - titleBoxH) * 0.45;

  ctx.beginPath();
  ctx.roundRect(titleBoxX, titleBoxY, titleBoxW, titleBoxH, 12);
  ctx.fillStyle = '#F1F5F9';
  ctx.fill();
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.021)}px ${fontFamily}`;
  ctx.fillText('نموذج تعديل درجة', titleBoxX + titleBoxW / 2, titleBoxY + titleBoxH * 0.52);

  if (totalPages > 1) {
    ctx.fillStyle = TEXT_MUTED;
    ctx.font = `600 ${Math.round(height * 0.011)}px ${fontFamily}`;
    ctx.fillText(
      `صفحة ${pageIndex + 1} من ${totalPages}`,
      titleBoxX + titleBoxW / 2,
      titleBoxY + titleBoxH + height * 0.014
    );
  }
  ctx.restore();

  // Horizontal accent rule
  const ruleY = marginTop + headerH + height * 0.012;
  ctx.save();
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = Math.max(2, height * 0.0014);
  ctx.beginPath();
  ctx.moveTo(marginX, ruleY);
  ctx.lineTo(width - marginX, ruleY);
  ctx.stroke();
  ctx.restore();

  // === OFFICIAL LETTER OPENING ===
  let cursorY = ruleY + height * 0.028;

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = NAVY_DARK;

  // Line 1: المكرم / مدير المدرسة
  ctx.textAlign = 'right';
  ctx.font = `700 ${Math.round(height * 0.0165)}px ${fontFamily}`;
  ctx.fillText('المكرم / مدير المدرسة', width - marginX, cursorY);

  // Line 2: السلام عليكم ورحمة الله وبركاته
  cursorY += height * 0.028;
  ctx.fillStyle = PURPLE_ACCENT;
  ctx.font = `600 ${Math.round(height * 0.015)}px ${fontFamily}`;
  ctx.fillText('السلام عليكم ورحمة الله وبركاته', width - marginX, cursorY);

  // Line 3: آمل التكرم بالموافقة على تعديل الدرجة / الدرجات للطلاب التالية أسمائهم ،، مع جزيل الشكر .
  cursorY += height * 0.032;
  ctx.fillStyle = TEXT_MAIN;
  const introLine =
    'آمل التكرم بالموافقة على تعديل الدرجة / الدرجات للطلاب التالية أسمائهم ،، مع جزيل الشكر .';
  const introSize = fitFontSize(
    ctx,
    introLine,
    contentW,
    height * 0.015,
    height * 0.0115,
    '600',
    fontFamily
  );
  ctx.font = `600 ${introSize}px ${fontFamily}`;
  ctx.fillText(introLine, width - marginX, cursorY);

  // Line 4: Applicant Box -> الاسم : ...   التاريخ : ...   التوقيع : ...
  cursorY += height * 0.032;
  const infoBoxH = height * 0.044;
  ctx.beginPath();
  ctx.roundRect(marginX, cursorY, contentW, infoBoxH, 10);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  const infoMidY = cursorY + infoBoxH * 0.52;
  const applicantText = data.applicantName.trim()
    ? `الاسم : ${toLatinDigits(data.applicantName.trim())}`
    : 'الاسم : ..........................................';
  const dateText = data.requestDate.trim()
    ? `التاريخ : ${toLatinDigits(data.requestDate.trim())}`
    : 'التاريخ : .............................';
  const sigText = 'التوقيع : .............................';

  ctx.fillStyle = NAVY_DARK;
  const applicantFont = fitFontSize(
    ctx,
    applicantText,
    contentW * 0.42,
    height * 0.0145,
    height * 0.011,
    '700',
    fontFamily
  );
  ctx.font = `700 ${applicantFont}px ${fontFamily}`;
  ctx.fillText(applicantText, width - marginX - 18, infoMidY);

  const dateFont = fitFontSize(
    ctx,
    dateText,
    contentW * 0.27,
    height * 0.0145,
    height * 0.011,
    '700',
    fontFamily
  );
  ctx.font = `700 ${dateFont}px ${fontFamily}`;
  ctx.fillText(dateText, width - marginX - contentW * 0.44, infoMidY);

  ctx.font = `700 ${Math.round(height * 0.0145)}px ${fontFamily}`;
  ctx.fillText(sigText, width - marginX - contentW * 0.72, infoMidY);
  ctx.restore();

  // === MAIN TABLE WITH 2-LEVEL MERGED HEADERS ===
  const tableTopY = cursorY + infoBoxH + height * 0.022;
  const headerTopH = height * 0.031;
  const headerSubH = height * 0.031;
  const totalHeaderH = headerTopH + headerSubH;

  // 9 leaf columns (RTL: rightmost -> leftmost), sum = 1.00
  const colSpecs = [
    { key: 'index', ratio: 0.045, align: 'center' as const },
    { key: 'subject', ratio: 0.115, align: 'right' as const },
    { key: 'studentName', ratio: 0.215, align: 'right' as const },
    { key: 'gradeLabel', ratio: 0.11, align: 'center' as const },
    { key: 'scoreBefore', ratio: 0.08, align: 'center' as const },
    { key: 'scoreAfter', ratio: 0.08, align: 'center' as const },
    { key: 'reason', ratio: 0.16, align: 'right' as const },
    { key: 'editDate', ratio: 0.10, align: 'center' as const },
    { key: 'signature', ratio: 0.095, align: 'center' as const },
  ];

  const cols: Array<{ key: string; x: number; w: number; align: 'center' | 'right' }> = [];
  let rightCursor = width - marginX;
  for (const spec of colSpecs) {
    const w = contentW * spec.ratio;
    const x = rightCursor - w;
    cols.push({ key: spec.key, x, w, align: spec.align });
    rightCursor = x;
  }

  const colByKey = new Map(cols.map((c) => [c.key, c]));

  // Draw header background
  ctx.save();
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(marginX, tableTopY, contentW, totalHeaderH);

  // Sub-header tint for the 4 grouped sub-columns
  const beforeCol = colByKey.get('scoreBefore')!;
  const afterCol = colByKey.get('scoreAfter')!;
  const editDateCol = colByKey.get('editDate')!;
  const sigCol = colByKey.get('signature')!;

  ctx.fillStyle = SUBHEADER_BG;
  ctx.fillRect(afterCol.x, tableTopY + headerTopH, beforeCol.w + afterCol.w, headerSubH);
  ctx.fillRect(sigCol.x, tableTopY + headerTopH, editDateCol.w + sigCol.w, headerSubH);

  // Header grid lines
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.2;

  // Vertical boundaries for top-level spanned columns
  const topSpannedKeys = ['index', 'subject', 'studentName', 'gradeLabel', 'reason'];
  for (const k of topSpannedKeys) {
    const c = colByKey.get(k)!;
    ctx.beginPath();
    ctx.moveTo(c.x, tableTopY);
    ctx.lineTo(c.x, tableTopY + totalHeaderH);
    ctx.stroke();
  }
  // Boundary on left of "الدرجة" group (afterCol.x)
  ctx.beginPath();
  ctx.moveTo(afterCol.x, tableTopY);
  ctx.lineTo(afterCol.x, tableTopY + totalHeaderH);
  ctx.stroke();

  // Horizontal divider between top group header & sub-headers
  ctx.strokeStyle = BORDER_COLOR;
  ctx.beginPath();
  ctx.moveTo(afterCol.x, tableTopY + headerTopH);
  ctx.lineTo(beforeCol.x + beforeCol.w, tableTopY + headerTopH);
  ctx.moveTo(sigCol.x, tableTopY + headerTopH);
  ctx.lineTo(editDateCol.x + editDateCol.w, tableTopY + headerTopH);
  ctx.stroke();

  // Inner vertical dividers between sub-headers
  ctx.beginPath();
  ctx.moveTo(beforeCol.x, tableTopY + headerTopH);
  ctx.lineTo(beforeCol.x, tableTopY + totalHeaderH);
  ctx.moveTo(editDateCol.x, tableTopY + headerTopH);
  ctx.lineTo(editDateCol.x, tableTopY + totalHeaderH);
  ctx.stroke();

  // Draw Header Labels
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  const hdrFont = Math.round(height * 0.0135);
  ctx.font = `700 ${hdrFont}px ${fontFamily}`;

  const drawTopHeader = (key: string, label: string) => {
    const c = colByKey.get(key)!;
    const fitted = fitFontSize(ctx, label, c.w - 8, hdrFont, height * 0.01, '700', fontFamily);
    ctx.font = `700 ${fitted}px ${fontFamily}`;
    ctx.fillText(label, c.x + c.w / 2, tableTopY + totalHeaderH / 2);
  };

  drawTopHeader('index', 'م');
  drawTopHeader('subject', 'المادة');
  drawTopHeader('studentName', 'اسم الطالب');
  drawTopHeader('gradeLabel', 'الصف');
  drawTopHeader('reason', 'سبب التعديل');

  // Group headers: الدرجة & مدخل البيانات
  ctx.font = `700 ${hdrFont}px ${fontFamily}`;
  ctx.fillText('الدرجة', afterCol.x + (beforeCol.w + afterCol.w) / 2, tableTopY + headerTopH * 0.52);
  ctx.fillText(
    'مدخل البيانات',
    sigCol.x + (editDateCol.w + sigCol.w) / 2,
    tableTopY + headerTopH * 0.52
  );

  // Sub-header labels (dark navy on light gray)
  ctx.fillStyle = NAVY_DARK;
  const subHdrFont = Math.round(height * 0.0115);
  const drawSubHeader = (col: { x: number; w: number }, label: string) => {
    const fitted = fitFontSize(ctx, label, col.w - 6, subHdrFont, height * 0.009, '700', fontFamily);
    ctx.font = `700 ${fitted}px ${fontFamily}`;
    ctx.fillText(label, col.x + col.w / 2, tableTopY + headerTopH + headerSubH * 0.52);
  };

  drawSubHeader(beforeCol, 'قبل التعديل');
  drawSubHeader(afterCol, 'بعد التعديل');
  drawSubHeader(editDateCol, 'تاريخ التعديل');
  drawSubHeader(sigCol, 'التوقيع');
  ctx.restore();

  // === BODY ROWS (Always display at least 11 rows on page 1, matching official sheet) ===
  const rowsToDrawCount = Math.max(pageRows.length, pageIndex === 0 ? DEFAULT_GRADE_FORM_ROWS : 1);
  const footerBlockH = height * 0.165;
  const bottomMargin = height * 0.032;
  const availableBodyH = height - (tableTopY + totalHeaderH) - footerBlockH - bottomMargin - height * 0.026;
  const rowH = Math.min(height * 0.044, availableBodyH / rowsToDrawCount);

  for (let i = 0; i < rowsToDrawCount; i++) {
    const row = pageRows[i];
    const rowY = tableTopY + totalHeaderH + i * rowH;

    ctx.fillStyle = i % 2 === 1 ? ROW_ALT_BG : '#FFFFFF';
    ctx.fillRect(marginX, rowY, contentW, rowH);

    // Bottom horizontal border
    ctx.strokeStyle = BORDER_COLOR;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(marginX, rowY + rowH);
    ctx.lineTo(width - marginX, rowY + rowH);
    ctx.stroke();

    const midY = rowY + rowH * 0.53;

    for (const col of cols) {
      ctx.strokeStyle = BORDER_COLOR;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(col.x, rowY);
      ctx.lineTo(col.x, rowY + rowH);
      ctx.stroke();

      let val = '';
      let weight = '600';
      let color = TEXT_MAIN;

      if (col.key === 'index') {
        val = String(startRowNumber + i);
        weight = '700';
        color = TEXT_MUTED;
      } else if (row) {
        if (col.key === 'subject') {
          val = toLatinDigits(row.subject.trim());
          weight = '700';
          color = NAVY_DARK;
        } else if (col.key === 'studentName') {
          val = toLatinDigits(row.studentName.trim());
          weight = '600';
        } else if (col.key === 'gradeLabel') {
          val = toLatinDigits(row.gradeLabel.trim());
        } else if (col.key === 'scoreBefore') {
          val = toLatinDigits(row.scoreBefore.trim());
          weight = '700';
          color = '#B91C1C';
        } else if (col.key === 'scoreAfter') {
          val = toLatinDigits(row.scoreAfter.trim());
          weight = '700';
          color = '#047857';
        } else if (col.key === 'reason') {
          val = toLatinDigits(row.reason.trim());
        } else if (col.key === 'editDate') {
          val = toLatinDigits(row.editDate.trim());
          color = TEXT_MUTED;
        }
      }

      if (val) {
        ctx.save();
        ctx.direction = 'rtl';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = color;
        const padX = 8;
        const fitted = fitFontSize(
          ctx,
          val,
          Math.max(16, col.w - padX * 2),
          height * 0.0128,
          height * 0.009,
          weight,
          fontFamily
        );
        ctx.font = `${weight} ${fitted}px ${fontFamily}`;
        if (col.align === 'right') {
          ctx.textAlign = 'right';
          ctx.fillText(val, col.x + col.w - padX, midY);
        } else {
          ctx.textAlign = 'center';
          ctx.fillText(val, col.x + col.w / 2, midY);
        }
        ctx.restore();
      }
    }
  }

  // Outer Frame of Main Table
  const totalTableH = totalHeaderH + rowsToDrawCount * rowH;
  ctx.save();
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, tableTopY, contentW, totalTableH);
  ctx.restore();

  // === BOTTOM DECISION & PRINCIPAL APPROVAL TABLE (On Last Page) ===
  if (pageIndex === totalPages - 1) {
    const decisionTopY = height - bottomMargin - footerBlockH;
    const decHeaderH = height * 0.036;
    const decBodyH = footerBlockH - decHeaderH;

    // 3 RTL Sections (Right -> Left): القرار (26%) | الملاحظات (38%) | مدير المدرسة (36%)
    const decisionW = contentW * 0.26;
    const notesW = contentW * 0.38;
    const principalW = contentW - decisionW - notesW;

    const decisionX = width - marginX - decisionW;
    const notesX = decisionX - notesW;
    const principalX = marginX;

    ctx.save();
    // Header Row
    ctx.fillStyle = NAVY_HEADER_BG;
    ctx.fillRect(marginX, decisionTopY, contentW, decHeaderH);

    // Body background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(marginX, decisionTopY + decHeaderH, contentW, decBodyH);

    // Vertical separators
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(decisionX, decisionTopY);
    ctx.lineTo(decisionX, decisionTopY + decHeaderH);
    ctx.moveTo(notesX, decisionTopY);
    ctx.lineTo(notesX, decisionTopY + decHeaderH);
    ctx.stroke();

    ctx.strokeStyle = BORDER_COLOR;
    ctx.beginPath();
    ctx.moveTo(decisionX, decisionTopY + decHeaderH);
    ctx.lineTo(decisionX, decisionTopY + footerBlockH);
    ctx.moveTo(notesX, decisionTopY + decHeaderH);
    ctx.lineTo(notesX, decisionTopY + footerBlockH);
    ctx.stroke();

    // Header Titles
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(height * 0.014)}px ${fontFamily}`;
    ctx.fillText('القرار', decisionX + decisionW / 2, decisionTopY + decHeaderH * 0.52);
    ctx.fillText('الملاحظات', notesX + notesW / 2, decisionTopY + decHeaderH * 0.52);
    ctx.fillText('مدير المدرسة', principalX + principalW / 2, decisionTopY + decHeaderH * 0.52);

    // 1) القرار body: ☐ الموافقة / ☐ عدم الموافقة
    const cbSize = height * 0.019;
    const row1Y = decisionTopY + decHeaderH + decBodyH * 0.32;
    const row2Y = decisionTopY + decHeaderH + decBodyH * 0.70;
    const cbX = decisionX + decisionW - 22 - cbSize;

    drawCheckbox(ctx, data.decision === 'approved', cbX, row1Y - cbSize / 2, cbSize);
    drawCheckbox(ctx, data.decision === 'rejected', cbX, row2Y - cbSize / 2, cbSize);

    ctx.textAlign = 'right';
    ctx.fillStyle = TEXT_MAIN;
    ctx.font = `700 ${Math.round(height * 0.014)}px ${fontFamily}`;
    ctx.fillText('الموافقة', cbX - 12, row1Y + 1);
    ctx.fillText('عدم الموافقة', cbX - 12, row2Y + 1);

    // 2) الملاحظات body
    const notesPad = 16;
    const trimmedNotes = toLatinDigits(data.decisionNotes.trim());
    if (trimmedNotes) {
      ctx.fillStyle = TEXT_MAIN;
      ctx.font = `500 ${Math.round(height * 0.0125)}px ${fontFamily}`;
      const wrapped = wrapTextLines(ctx, trimmedNotes, notesW - notesPad * 2, 4);
      const lineStep = height * 0.024;
      wrapped.forEach((line, idx) => {
        ctx.fillText(line, notesX + notesW - notesPad, decisionTopY + decHeaderH + height * 0.025 + idx * lineStep);
      });
    } else {
      // Subtle dotted writing lines for manual notes when printed blank
      ctx.strokeStyle = '#CBD5E1';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      for (let l = 1; l <= 3; l++) {
        const ly = decisionTopY + decHeaderH + (decBodyH / 4) * l;
        ctx.beginPath();
        ctx.moveTo(notesX + notesPad, ly);
        ctx.lineTo(notesX + notesW - notesPad, ly);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // 3) مدير المدرسة body: الاسم / التوقيع (2 clean rows)
    const splitY = decisionTopY + decHeaderH + decBodyH * 0.5;
    ctx.strokeStyle = BORDER_COLOR;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(principalX, splitY);
    ctx.lineTo(principalX + principalW, splitY);
    ctx.stroke();

    const pPad = 16;
    const pNameText = data.principalName.trim()
      ? `الاسم : ${toLatinDigits(data.principalName.trim())}`
      : 'الاسم : ....................................';

    ctx.fillStyle = NAVY_DARK;
    const pFont = fitFontSize(
      ctx,
      pNameText,
      principalW - pPad * 2,
      height * 0.0135,
      height * 0.01,
      '700',
      fontFamily
    );
    ctx.font = `700 ${pFont}px ${fontFamily}`;
    ctx.fillText(pNameText, principalX + principalW - pPad, decisionTopY + decHeaderH + decBodyH * 0.26);

    ctx.font = `700 ${Math.round(height * 0.0135)}px ${fontFamily}`;
    ctx.fillText(
      'التوقيع : ....................................',
      principalX + principalW - pPad,
      splitY + decBodyH * 0.26
    );

    // Outer frame of Decision Box
    ctx.strokeStyle = NAVY_DARK;
    ctx.lineWidth = 1.8;
    ctx.strokeRect(marginX, decisionTopY, contentW, footerBlockH);
    ctx.restore();
  }
}

/**
 * Exports the Grade Adjustment Form as a crisp A4 Portrait PDF.
 */
export async function exportGradeAdjustmentPdf(
  data: GradeAdjustmentFormData,
  fileName = 'نموذج_تعديل_درجة.pdf'
): Promise<number> {
  const logoSource = await loadRcjyLogoSourceImage();
  const effectiveRows =
    data.rows.length > 0 ? data.rows : createDefaultGradeRows(DEFAULT_GRADE_FORM_ROWS);
  const totalPages = Math.max(1, Math.ceil(effectiveRows.length / DEFAULT_GRADE_FORM_ROWS));

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const offscreen = document.createElement('canvas');

  for (let p = 0; p < totalPages; p++) {
    const startIdx = p * DEFAULT_GRADE_FORM_ROWS;
    const slice = effectiveRows.slice(startIdx, startIdx + DEFAULT_GRADE_FORM_ROWS);

    await renderGradeAdjustmentPageCanvas(
      offscreen,
      data,
      slice,
      startIdx + 1,
      p,
      totalPages,
      1950,
      logoSource
    );
    const imgData = offscreen.toDataURL('image/jpeg', 0.95);

    if (p > 0) {
      pdf.addPage('a4', 'portrait');
    }

    pdf.addImage(
      imgData,
      'JPEG',
      0,
      0,
      GRADE_FORM_A4_WIDTH_MM,
      GRADE_FORM_A4_HEIGHT_MM,
      undefined,
      'FAST'
    );
  }

  pdf.save(fileName);
  return totalPages;
}
