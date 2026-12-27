import { jsPDF } from 'jspdf';
import { getActiveArabicFontFamily } from './brandFont';
import { toLatinDigits } from './digits';
import { loadRcjyLogoSourceImage } from './questionsSubmissionPdf';

export const RECEIPT_A4_WIDTH_MM = 210;
export const RECEIPT_A4_HEIGHT_MM = 297;

export type ReceiptExamType = 'none' | 'final' | 'second_round';

export interface AnswerSheetReceiptRow {
  id: string;
  committeeNumber: string;
  proctorName: string;
  presentCount: string;
  absentCount: string;
  totalCount: string;
  cheatingReportsCount: string;
  notes: string;
  receiver: string;
}

export interface AnswerSheetsReceiptData {
  semester: string;
  examType: ReceiptExamType;
  academicYear: string;
  gradeLabel: string;
  subject: string;
  dayName: string;
  dateText: string;
  rows: AnswerSheetReceiptRow[];
  controlHeadName: string;
  principalName: string;
}

export const DEFAULT_RECEIPT_CONTROL_HEAD = 'حسن محمد الزهراني';
export const DEFAULT_RECEIPT_PRINCIPAL = 'عبدالعزيز بن محمد الشهري';

export function createDefaultReceiptRows(count = 11): AnswerSheetReceiptRow[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `rec-row-${idx + 1}`,
    committeeNumber: String(idx + 1),
    proctorName: '',
    presentCount: '',
    absentCount: '',
    totalCount: '',
    cheatingReportsCount: '',
    notes: '',
    receiver: '',
  }));
}

export function createDefaultAnswerSheetsReceiptData(
  overrides?: Partial<AnswerSheetsReceiptData>
): AnswerSheetsReceiptData {
  return {
    semester: 'الثاني',
    examType: 'final',
    academicYear: '1447',
    gradeLabel: '',
    subject: '',
    dayName: '',
    dateText: '',
    rows: createDefaultReceiptRows(11),
    controlHeadName: DEFAULT_RECEIPT_CONTROL_HEAD,
    principalName: DEFAULT_RECEIPT_PRINCIPAL,
    ...overrides,
  };
}

export function createBlankAnswerSheetsReceiptData(
  controlHeadName = DEFAULT_RECEIPT_CONTROL_HEAD,
  principalName = DEFAULT_RECEIPT_PRINCIPAL
): AnswerSheetsReceiptData {
  return {
    semester: 'الثاني',
    examType: 'none',
    academicYear: '1447',
    gradeLabel: '',
    subject: '',
    dayName: '',
    dateText: '',
    rows: createDefaultReceiptRows(11),
    controlHeadName,
    principalName,
  };
}

function parseOptionalInt(val: string): number | null {
  const clean = toLatinDigits(val).trim();
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

export function computeReceiptTotals(rows: AnswerSheetReceiptRow[]): {
  present: string;
  absent: string;
  total: string;
  cheating: string;
} {
  let presentSum = 0;
  let hasPresent = false;
  let absentSum = 0;
  let hasAbsent = false;
  let totalSum = 0;
  let hasTotal = false;
  let cheatingSum = 0;
  let hasCheating = false;

  for (const r of rows) {
    const p = parseOptionalInt(r.presentCount);
    const a = parseOptionalInt(r.absentCount);
    const t = parseOptionalInt(r.totalCount);
    const c = parseOptionalInt(r.cheatingReportsCount);

    if (p !== null) {
      presentSum += p;
      hasPresent = true;
    }
    if (a !== null) {
      absentSum += a;
      hasAbsent = true;
    }
    if (t !== null) {
      totalSum += t;
      hasTotal = true;
    } else if (p !== null || a !== null) {
      totalSum += (p ?? 0) + (a ?? 0);
      hasTotal = true;
    }
    if (c !== null) {
      cheatingSum += c;
      hasCheating = true;
    }
  }

  return {
    present: hasPresent ? String(presentSum) : '',
    absent: hasAbsent ? String(absentSum) : '',
    total: hasTotal ? String(totalSum) : '',
    cheating: hasCheating ? String(cheatingSum) : '',
  };
}

const NAVY_DARK = '#17365D';
const NAVY_HEADER_BG = '#1B3A63';
const ROW_ALT_BG = '#F8FAFC';
const TOTAL_ROW_BG = '#EFF6FF';
const BORDER_COLOR = '#94A3B8';
const TEXT_MAIN = '#0F172A';
const TEXT_MUTED = '#475569';
const PURPLE_ACCENT = '#7030A0';
const EMERALD_ACCENT = '#047857';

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
  size: number,
  accentColor = NAVY_DARK
) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, size * 0.18);
  ctx.fillStyle = checked ? '#ECFDF5' : '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = checked ? accentColor : NAVY_DARK;
  ctx.lineWidth = Math.max(1.4, size * 0.08);
  ctx.stroke();

  if (checked) {
    ctx.beginPath();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = Math.max(2.1, size * 0.14);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.moveTo(x + size * 0.22, y + size * 0.52);
    ctx.lineTo(x + size * 0.44, y + size * 0.74);
    ctx.lineTo(x + size * 0.78, y + size * 0.28);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Renders one A4 Portrait page of "سجل استلام أوراق الإجابة من الملاحظين".
 */
export async function renderAnswerSheetsReceiptCanvas(
  canvas: HTMLCanvasElement,
  data: AnswerSheetsReceiptData,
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

  const aspect = RECEIPT_A4_HEIGHT_MM / RECEIPT_A4_WIDTH_MM;
  const width = Math.round(targetWidthPx);
  const height = Math.round(width * aspect);

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const fontFamily = getActiveArabicFontFamily();

  // Pure white A4 sheet
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const marginX = width * 0.045;
  const marginTop = height * 0.028;
  const contentW = width - marginX * 2;

  // === TOP OFFICIAL HEADER ===
  const headerH = height * 0.082;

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

  // Title Badge on Left
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const titleBoxW = contentW * 0.54;
  const titleBoxH = headerH * 0.64;
  const titleBoxX = marginX;
  const titleBoxY = marginTop + (headerH - titleBoxH) * 0.45;

  ctx.beginPath();
  ctx.roundRect(titleBoxX, titleBoxY, titleBoxW, titleBoxH, 12);
  ctx.fillStyle = '#ECFDF5';
  ctx.fill();
  ctx.strokeStyle = EMERALD_ACCENT;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = EMERALD_ACCENT;
  const titleText = 'سجل استلام أوراق الإجابة من الملاحظين';
  const titleFont = fitFontSize(
    ctx,
    titleText,
    titleBoxW - 24,
    height * 0.0188,
    height * 0.0125,
    '700',
    fontFamily
  );
  ctx.font = `700 ${titleFont}px ${fontFamily}`;
  ctx.fillText(titleText, titleBoxX + titleBoxW / 2, titleBoxY + titleBoxH * 0.52);
  ctx.restore();

  // Divider line
  const ruleY = marginTop + headerH + height * 0.010;
  ctx.save();
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = Math.max(2, height * 0.0014);
  ctx.beginPath();
  ctx.moveTo(marginX, ruleY);
  ctx.lineTo(width - marginX, ruleY);
  ctx.stroke();
  ctx.restore();

  // === METADATA TABLE (2 ROWS) ===
  const metaTopY = ruleY + height * 0.014;
  const metaRowH = height * 0.041;

  // Row 1 (RTL): الفصل الدراسي (14%) | val (13%) | نوع الاختبار (13%) | checkboxes (35%) | العام الدراسي (13%) | val (12%)
  const r1Cells = [
    { type: 'label' as const, text: 'الفصل الدراسي', ratio: 0.14 },
    { type: 'value' as const, text: toLatinDigits(data.semester.trim()), ratio: 0.13 },
    { type: 'label' as const, text: 'نوع الاختبار', ratio: 0.13 },
    { type: 'examType' as const, text: '', ratio: 0.35 },
    { type: 'label' as const, text: 'العام الدراسي', ratio: 0.13 },
    { type: 'value' as const, text: toLatinDigits(data.academicYear.trim()), ratio: 0.12 },
  ];

  // Row 2 (RTL): الصف (9%) | val (18%) | المادة (9%) | val (18%) | اليوم (9%) | val (13%) | التاريخ (9%) | val (15%)
  const r2Cells = [
    { type: 'label' as const, text: 'الصف', ratio: 0.09 },
    { type: 'value' as const, text: toLatinDigits(data.gradeLabel.trim()), ratio: 0.18 },
    { type: 'label' as const, text: 'المادة', ratio: 0.09 },
    { type: 'value' as const, text: toLatinDigits(data.subject.trim()), ratio: 0.18 },
    { type: 'label' as const, text: 'اليوم', ratio: 0.09 },
    { type: 'value' as const, text: toLatinDigits(data.dayName.trim()), ratio: 0.13 },
    { type: 'label' as const, text: 'التاريخ', ratio: 0.09 },
    { type: 'value' as const, text: toLatinDigits(data.dateText.trim()), ratio: 0.15 },
  ];

  const drawMetaRow = (
    y: number,
    cells: Array<{ type: 'label' | 'value' | 'examType'; text: string; ratio: number }>
  ) => {
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textBaseline = 'middle';
    let rightEdge = width - marginX;

    cells.forEach((cell, idx) => {
      const w = contentW * cell.ratio;
      const x = rightEdge - w;
      const cx = x + w / 2;
      const cy = y + metaRowH * 0.52;

      ctx.fillStyle = cell.type === 'label' ? '#F1F5F9' : '#FFFFFF';
      ctx.fillRect(x, y, w, metaRowH);

      if (idx > 0) {
        ctx.strokeStyle = BORDER_COLOR;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(rightEdge, y);
        ctx.lineTo(rightEdge, y + metaRowH);
        ctx.stroke();
      }

      if (cell.type === 'label') {
        ctx.textAlign = 'center';
        ctx.fillStyle = NAVY_DARK;
        const fSize = fitFontSize(ctx, cell.text, w - 10, height * 0.0135, height * 0.0095, '700', fontFamily);
        ctx.font = `700 ${fSize}px ${fontFamily}`;
        ctx.fillText(cell.text, cx, cy);
      } else if (cell.type === 'value') {
        if (cell.text) {
          ctx.textAlign = 'center';
          ctx.fillStyle = TEXT_MAIN;
          const fSize = fitFontSize(ctx, cell.text, w - 12, height * 0.0138, height * 0.0095, '700', fontFamily);
          ctx.font = `700 ${fSize}px ${fontFamily}`;
          ctx.fillText(cell.text, cx, cy);
        }
      } else if (cell.type === 'examType') {
        const cbSize = height * 0.016;
        ctx.textAlign = 'right';
        ctx.font = `700 ${Math.round(height * 0.0128)}px ${fontFamily}`;

        // Option 1: نهاية الفصل
        const cb1X = rightEdge - 14 - cbSize;
        drawCheckbox(ctx, data.examType === 'final', cb1X, cy - cbSize / 2, cbSize, EMERALD_ACCENT);
        ctx.fillStyle = data.examType === 'final' ? EMERALD_ACCENT : TEXT_MAIN;
        ctx.fillText('نهاية الفصل', cb1X - 8, cy);

        // Option 2: دور ثاني
        const cb2X = x + w * 0.43 - cbSize;
        drawCheckbox(ctx, data.examType === 'second_round', cb2X, cy - cbSize / 2, cbSize, EMERALD_ACCENT);
        ctx.fillStyle = data.examType === 'second_round' ? EMERALD_ACCENT : TEXT_MAIN;
        ctx.fillText('دور ثاني', cb2X - 8, cy);
      }

      rightEdge = x;
    });

    ctx.strokeStyle = NAVY_DARK;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(marginX, y, contentW, metaRowH);
    ctx.restore();
  };

  drawMetaRow(metaTopY, r1Cells);
  drawMetaRow(metaTopY + metaRowH + height * 0.007, r2Cells);

  // === MAIN RECEIPT TABLE ===
  const tblTopY = metaTopY + metaRowH * 2 + height * 0.022;
  const tblHdrH = height * 0.048;
  const rows = data.rows.length > 0 ? data.rows : createDefaultReceiptRows(11);
  const totalRowH = height * 0.042;
  const availableBodyH = height * 0.56;
  const rowH = Math.min(height * 0.046, availableBodyH / Math.max(11, rows.length));

  const cols = [
    { key: 'committee', label: 'اللجنة', ratio: 0.075, align: 'center' as const },
    { key: 'proctor', label: 'اسم الملاحظ', ratio: 0.225, align: 'right' as const },
    { key: 'present', label: 'الحاضرون', ratio: 0.09, align: 'center' as const },
    { key: 'absent', label: 'الغائبون', ratio: 0.09, align: 'center' as const },
    { key: 'total', label: 'المجموع', ratio: 0.09, align: 'center' as const },
    { key: 'cheating', label: 'عدد محاضر\nالغش', ratio: 0.105, align: 'center' as const },
    { key: 'notes', label: 'ملاحظات عامة', ratio: 0.175, align: 'right' as const },
    { key: 'receiver', label: 'المستلم', ratio: 0.15, align: 'center' as const },
  ];

  const colEdges: Array<{
    key: string;
    label: string;
    x: number;
    w: number;
    align: 'center' | 'right';
  }> = [];
  let cursorRight = width - marginX;
  for (const c of cols) {
    const w = contentW * c.ratio;
    const x = cursorRight - w;
    colEdges.push({ ...c, x, w });
    cursorRight = x;
  }

  ctx.save();
  // Header background
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(marginX, tblTopY, contentW, tblHdrH);

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';

  colEdges.forEach((col, idx) => {
    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(col.x + col.w, tblTopY);
      ctx.lineTo(col.x + col.w, tblTopY + tblHdrH);
      ctx.stroke();
    }

    const lines = col.label.split('\n');
    const hdrFont = Math.round(height * 0.0132);
    ctx.font = `700 ${hdrFont}px ${fontFamily}`;
    if (lines.length === 1) {
      ctx.fillText(lines[0], col.x + col.w / 2, tblTopY + tblHdrH * 0.52);
    } else {
      ctx.fillText(lines[0], col.x + col.w / 2, tblTopY + tblHdrH * 0.34);
      ctx.fillText(lines[1], col.x + col.w / 2, tblTopY + tblHdrH * 0.70);
    }
  });

  // Data rows
  rows.forEach((row, rIdx) => {
    const ry = tblTopY + tblHdrH + rIdx * rowH;
    const midY = ry + rowH * 0.52;

    ctx.fillStyle = rIdx % 2 === 1 ? ROW_ALT_BG : '#FFFFFF';
    ctx.fillRect(marginX, ry, contentW, rowH);

    ctx.strokeStyle = BORDER_COLOR;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(marginX, ry + rowH);
    ctx.lineTo(width - marginX, ry + rowH);
    ctx.stroke();

    colEdges.forEach((col, cIdx) => {
      if (cIdx > 0) {
        ctx.strokeStyle = BORDER_COLOR;
        ctx.beginPath();
        ctx.moveTo(col.x + col.w, ry);
        ctx.lineTo(col.x + col.w, ry + rowH);
        ctx.stroke();
      }

      let val = '';
      let weight = '600';
      let color = TEXT_MAIN;

      if (col.key === 'committee') {
        val = toLatinDigits(row.committeeNumber.trim() || String(rIdx + 1));
        weight = '700';
        color = NAVY_DARK;
      } else if (col.key === 'proctor') {
        val = toLatinDigits(row.proctorName.trim());
        weight = '700';
      } else if (col.key === 'present') {
        val = toLatinDigits(row.presentCount.trim());
        weight = '700';
        color = '#047857';
      } else if (col.key === 'absent') {
        val = toLatinDigits(row.absentCount.trim());
        weight = '700';
        color = '#B91C1C';
      } else if (col.key === 'total') {
        const manualTotal = toLatinDigits(row.totalCount.trim());
        if (manualTotal) {
          val = manualTotal;
        } else {
          const p = parseOptionalInt(row.presentCount);
          const a = parseOptionalInt(row.absentCount);
          if (p !== null || a !== null) {
            val = String((p ?? 0) + (a ?? 0));
          }
        }
        weight = '700';
        color = NAVY_DARK;
      } else if (col.key === 'cheating') {
        val = toLatinDigits(row.cheatingReportsCount.trim());
        weight = '700';
      } else if (col.key === 'notes') {
        val = toLatinDigits(row.notes.trim());
        weight = '500';
      } else if (col.key === 'receiver') {
        val = toLatinDigits(row.receiver.trim());
        weight = '600';
      }

      if (val) {
        ctx.fillStyle = color;
        const padX = 10;
        const fSize = fitFontSize(
          ctx,
          val,
          col.w - padX * 2,
          height * 0.0135,
          height * 0.0092,
          weight,
          fontFamily
        );
        ctx.font = `${weight} ${fSize}px ${fontFamily}`;
        if (col.align === 'right') {
          ctx.textAlign = 'right';
          ctx.fillText(val, col.x + col.w - padX, midY);
        } else {
          ctx.textAlign = 'center';
          ctx.fillText(val, col.x + col.w / 2, midY);
        }
      }
    });
  });

  // === SUMMARY FOOTER ROW: المجموع الكلي ===
  const totals = computeReceiptTotals(rows);
  const sumY = tblTopY + tblHdrH + rows.length * rowH;
  const sumMidY = sumY + totalRowH * 0.52;

  ctx.fillStyle = TOTAL_ROW_BG;
  ctx.fillRect(marginX, sumY, contentW, totalRowH);

  // Merge columns 0 (اللجنة) + 1 (اسم الملاحظ) for "المجموع الكلي"
  const mergedLabelX = colEdges[1].x;
  const mergedLabelW = colEdges[0].w + colEdges[1].w;

  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(marginX, sumY);
  ctx.lineTo(width - marginX, sumY);
  ctx.stroke();

  // Vertical dividers from column 2 onward
  for (let c = 2; c < colEdges.length; c++) {
    ctx.strokeStyle = BORDER_COLOR;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(colEdges[c].x + colEdges[c].w, sumY);
    ctx.lineTo(colEdges[c].x + colEdges[c].w, sumY + totalRowH);
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.0145)}px ${fontFamily}`;
  ctx.fillText('المجموع الكلي', mergedLabelX + mergedLabelW / 2, sumMidY);

  const summaryValues: Array<{ colIdx: number; val: string; color: string }> = [
    { colIdx: 2, val: totals.present, color: '#047857' },
    { colIdx: 3, val: totals.absent, color: '#B91C1C' },
    { colIdx: 4, val: totals.total, color: NAVY_DARK },
    { colIdx: 5, val: totals.cheating, color: TEXT_MAIN },
  ];

  summaryValues.forEach(({ colIdx, val, color }) => {
    if (!val) return;
    const col = colEdges[colIdx];
    ctx.fillStyle = color;
    ctx.font = `700 ${Math.round(height * 0.0145)}px ${fontFamily}`;
    ctx.fillText(val, col.x + col.w / 2, sumMidY);
  });

  const tblBottomY = sumY + totalRowH;
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, tblTopY, contentW, tblBottomY - tblTopY);
  ctx.restore();

  // === OFFICIAL APPROVAL FOOTER (2 Columns) ===
  const footerTopY = Math.max(tblBottomY + height * 0.025, height - height * 0.112);
  const halfW = contentW / 2;
  const rightCenterX = width - marginX - halfW / 2;
  const leftCenterX = marginX + halfW / 2;

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Right: رئيس لجنة النظام والمراقبة
  ctx.fillStyle = PURPLE_ACCENT;
  ctx.font = `700 ${Math.round(height * 0.0145)}px ${fontFamily}`;
  ctx.fillText('رئيس لجنة النظام والمراقبة', rightCenterX, footerTopY);

  const chName = toLatinDigits(data.controlHeadName.trim() || DEFAULT_RECEIPT_CONTROL_HEAD);
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.0155)}px ${fontFamily}`;
  ctx.fillText(chName, rightCenterX, footerTopY + height * 0.028);

  const sigLineY = footerTopY + height * 0.058;
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(rightCenterX - halfW * 0.30, sigLineY);
  ctx.lineTo(rightCenterX + halfW * 0.30, sigLineY);
  ctx.stroke();

  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `500 ${Math.round(height * 0.011)}px ${fontFamily}`;
  ctx.fillText('التوقيع', rightCenterX, sigLineY + height * 0.015);

  // Left: يعتمد مدير المدرسة
  ctx.fillStyle = PURPLE_ACCENT;
  ctx.font = `700 ${Math.round(height * 0.0145)}px ${fontFamily}`;
  ctx.fillText('يعتمد   مدير المدرسة', leftCenterX, footerTopY);

  const pName = toLatinDigits(data.principalName.trim() || DEFAULT_RECEIPT_PRINCIPAL);
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.0155)}px ${fontFamily}`;
  ctx.fillText(pName, leftCenterX, footerTopY + height * 0.028);

  ctx.strokeStyle = '#94A3B8';
  ctx.beginPath();
  ctx.moveTo(leftCenterX - halfW * 0.30, sigLineY);
  ctx.lineTo(leftCenterX + halfW * 0.30, sigLineY);
  ctx.stroke();

  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `500 ${Math.round(height * 0.011)}px ${fontFamily}`;
  ctx.fillText('التوقيع والختم', leftCenterX, sigLineY + height * 0.015);

  ctx.restore();
}

/**
 * Exports the Answer Sheets Receipt Log as a crisp A4 Portrait PDF.
 */
export async function exportAnswerSheetsReceiptPdf(
  data: AnswerSheetsReceiptData,
  fileName = 'سجل_استلام_أوراق_الإجابة_من_الملاحظين.pdf'
): Promise<void> {
  const logoSource = await loadRcjyLogoSourceImage();
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const offscreen = document.createElement('canvas');
  await renderAnswerSheetsReceiptCanvas(offscreen, data, 1950, logoSource);
  const imgData = offscreen.toDataURL('image/jpeg', 0.95);

  pdf.addImage(
    imgData,
    'JPEG',
    0,
    0,
    RECEIPT_A4_WIDTH_MM,
    RECEIPT_A4_HEIGHT_MM,
    undefined,
    'FAST'
  );

  pdf.save(fileName);
}
