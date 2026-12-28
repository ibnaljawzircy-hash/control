import { jsPDF } from 'jspdf';
import { getActiveArabicFontFamily } from './brandFont';
import { toLatinDigits } from './digits';
import { loadRcjyLogoSourceImage } from './questionsSubmissionPdf';
import { drawRcjyFormBranding, drawRcjyLogoInBox } from './rcjyBrand';

// A4 Landscape (297 x 210 mm) so all 14 columns have ample room for names and handwritten signatures
export const DAILY_FLOW_A4_WIDTH_MM = 297;
export const DAILY_FLOW_A4_HEIGHT_MM = 210;

export interface DailyPapersFlowRow {
  id: string;
  subject: string;
  grade: string;
  papersCount: string;
  afterCommitteeName: string;
  gradingName: string;
  auditingName: string;
  recordingName: string;
  archivingName: string;
  notes: string;
}

export interface DailyPapersFlowData {
  examType: string;
  dayName: string;
  dateText: string;
  formCode: string;
  departmentName: string;
  headerGrade: string;
  rows: DailyPapersFlowRow[];
  controlHeadName: string;
  principalName: string;
}

export const DEFAULT_FLOW_FORM_CODE = 'RC.S.0.P00.F00';
export const DEFAULT_FLOW_DEPARTMENT = 'ابن الجوزي للموهوبين';
export const DEFAULT_FLOW_CONTROL_HEAD = '';
export const DEFAULT_FLOW_PRINCIPAL = 'عبدالعزيز بن محمد الشهري';

export function createEmptyFlowRows(count = 6): DailyPapersFlowRow[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `flow-row-${idx + 1}`,
    subject: '',
    grade: '',
    papersCount: '',
    afterCommitteeName: '',
    gradingName: '',
    auditingName: '',
    recordingName: '',
    archivingName: '',
    notes: '',
  }));
}

export function createDefaultDailyPapersFlowData(
  overrides?: Partial<DailyPapersFlowData>
): DailyPapersFlowData {
  return {
    examType: 'نهاية الفصل الثاني 1447هـ',
    dayName: '',
    dateText: '',
    formCode: DEFAULT_FLOW_FORM_CODE,
    departmentName: DEFAULT_FLOW_DEPARTMENT,
    headerGrade: '',
    rows: createEmptyFlowRows(6),
    controlHeadName: DEFAULT_FLOW_CONTROL_HEAD,
    principalName: DEFAULT_FLOW_PRINCIPAL,
    ...overrides,
  };
}

export function createBlankDailyPapersFlowData(
  formCode = DEFAULT_FLOW_FORM_CODE,
  departmentName = DEFAULT_FLOW_DEPARTMENT,
  controlHeadName = DEFAULT_FLOW_CONTROL_HEAD,
  principalName = DEFAULT_FLOW_PRINCIPAL
): DailyPapersFlowData {
  return {
    examType: '',
    dayName: '',
    dateText: '',
    formCode,
    departmentName,
    headerGrade: '',
    rows: createEmptyFlowRows(6),
    controlHeadName,
    principalName,
  };
}

const NAVY_DARK = '#17365D';
const NAVY_HEADER_BG = '#1B3A63';
const SOFT_BG = '#F8FAFC';
const BORDER_COLOR = '#94A3B8';
const TEXT_MAIN = '#0F172A';
const TEXT_MUTED = '#475569';
const PURPLE_ACCENT = '#7030A0';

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

/**
 * Renders one A4 Landscape page of "حركة سير أوراق إجابات الطلاب اليومية أثناء الاختبارات".
 */
export async function renderDailyPapersFlowCanvas(
  canvas: HTMLCanvasElement,
  data: DailyPapersFlowData,
  targetWidthPx = 2200,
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

  const aspect = DAILY_FLOW_A4_HEIGHT_MM / DAILY_FLOW_A4_WIDTH_MM;
  const width = Math.round(targetWidthPx);
  const height = Math.round(width * aspect);

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const fontFamily = getActiveArabicFontFamily();

  // White A4 Landscape background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const marginX = width * 0.032;
  const marginTop = height * 0.034;
  const contentW = width - marginX * 2;

  // === OFFICIAL RCJY STRUCTURED HEADER BOX ===
  // Layout RTL (Right -> Left):
  // [Logo (16%)] | [الهيئة الملكية بينبع / إدارة التعليم العام (17%)] | [نوع الاختبار | اليوم | التاريخ (42%)] | [رمز النموذج / القسم + values (25%)]
  const hdrTopY = marginTop;
  const hdrH = height * 0.115;
  const hdrRow1H = hdrH * 0.5;
  const hdrRow2H = hdrH - hdrRow1H;

  const secLogoW = contentW * 0.16;
  const secOrgW = contentW * 0.17;
  const secMidW = contentW * 0.41;
  const secMetaW = contentW - secLogoW - secOrgW - secMidW;

  const secLogoX = width - marginX - secLogoW;
  const secOrgX = secLogoX - secOrgW;
  const secMidX = secOrgX - secMidW;
  const secMetaX = marginX;

  ctx.save();
  // Backgrounds
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(marginX, hdrTopY, contentW, hdrH);

  // Shaded headers in middle section top row & meta label column
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(secMidX, hdrTopY, secMidW, hdrRow1H);
  ctx.fillRect(secOrgX, hdrTopY, secOrgW, hdrH);

  const metaLabelW = secMetaW * 0.36;
  const metaValW = secMetaW - metaLabelW;
  ctx.fillRect(secMetaX + metaValW, hdrTopY, metaLabelW, hdrH);

  // Draw official RCJY horizontal lockup logo inside rightmost cell
  drawRcjyLogoInBox(
    ctx,
    logoSource,
    secLogoX + secLogoW * 0.06,
    hdrTopY + hdrH * 0.09,
    secLogoW * 0.88,
    hdrH * 0.82,
    'center'
  );

  // Internal borders of header box
  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = 1.2;

  // Vertical section separators
  [secLogoX, secOrgX, secMidX].forEach((vx) => {
    ctx.beginPath();
    ctx.moveTo(vx, hdrTopY);
    ctx.lineTo(vx, hdrTopY + hdrH);
    ctx.stroke();
  });

  // Horizontal mid-line across org, mid, and meta sections
  ctx.beginPath();
  ctx.moveTo(secMetaX, hdrTopY + hdrRow1H);
  ctx.lineTo(secLogoX, hdrTopY + hdrRow1H);
  ctx.stroke();

  // Middle section 3 sub-columns: نوع الاختبار (44%), اليوم (26%), التاريخ (30%)
  const midCols = [
    { label: 'نوع الاختبار', value: toLatinDigits(data.examType.trim()), ratio: 0.44 },
    { label: 'اليوم', value: toLatinDigits(data.dayName.trim()), ratio: 0.26 },
    { label: 'التاريخ', value: toLatinDigits(data.dateText.trim()), ratio: 0.30 },
  ];
  let midRight = secMidX + secMidW;
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  midCols.forEach((mc, idx) => {
    const w = secMidW * mc.ratio;
    const x = midRight - w;
    if (idx > 0) {
      ctx.strokeStyle = BORDER_COLOR;
      ctx.beginPath();
      ctx.moveTo(midRight, hdrTopY);
      ctx.lineTo(midRight, hdrTopY + hdrH);
      ctx.stroke();
    }
    ctx.fillStyle = NAVY_DARK;
    ctx.font = `700 ${Math.round(height * 0.0175)}px ${fontFamily}`;
    ctx.fillText(mc.label, x + w / 2, hdrTopY + hdrRow1H * 0.52);

    if (mc.value) {
      ctx.fillStyle = TEXT_MAIN;
      const vSize = fitFontSize(ctx, mc.value, w - 14, height * 0.0175, height * 0.011, '700', fontFamily);
      ctx.font = `700 ${vSize}px ${fontFamily}`;
      ctx.fillText(mc.value, x + w / 2, hdrTopY + hdrRow1H + hdrRow2H * 0.52);
    }
    midRight = x;
  });

  // Org section text (الهيئة الملكية بينبع / إدارة التعليم العام)
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.0175)}px ${fontFamily}`;
  ctx.fillText('الهيئة الملكية بينبع', secOrgX + secOrgW / 2, hdrTopY + hdrRow1H * 0.52);
  ctx.fillStyle = TEXT_MAIN;
  ctx.font = `700 ${Math.round(height * 0.0165)}px ${fontFamily}`;
  ctx.fillText('إدارة التعليم العام', secOrgX + secOrgW / 2, hdrTopY + hdrRow1H + hdrRow2H * 0.52);

  // Meta section vertical divider (Label | Value)
  ctx.strokeStyle = BORDER_COLOR;
  ctx.beginPath();
  ctx.moveTo(secMetaX + metaValW, hdrTopY);
  ctx.lineTo(secMetaX + metaValW, hdrTopY + hdrH);
  ctx.stroke();

  // Meta labels
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.016)}px ${fontFamily}`;
  ctx.fillText('رمز النموذج', secMetaX + metaValW + metaLabelW / 2, hdrTopY + hdrRow1H * 0.52);
  ctx.fillText('القسم', secMetaX + metaValW + metaLabelW / 2, hdrTopY + hdrRow1H + hdrRow2H * 0.52);

  // Meta values
  const codeStr = toLatinDigits(data.formCode.trim() || DEFAULT_FLOW_FORM_CODE);
  ctx.fillStyle = TEXT_MAIN;
  ctx.direction = 'ltr';
  const codeSize = fitFontSize(ctx, codeStr, metaValW - 14, height * 0.0165, height * 0.011, '700', fontFamily);
  ctx.font = `700 ${codeSize}px ${fontFamily}`;
  ctx.fillText(codeStr, secMetaX + metaValW / 2, hdrTopY + hdrRow1H * 0.52);

  ctx.direction = 'rtl';
  const deptStr = toLatinDigits(data.departmentName.trim() || DEFAULT_FLOW_DEPARTMENT);
  const deptSize = fitFontSize(ctx, deptStr, metaValW - 14, height * 0.0165, height * 0.011, '700', fontFamily);
  ctx.font = `700 ${deptSize}px ${fontFamily}`;
  ctx.fillText(deptStr, secMetaX + metaValW / 2, hdrTopY + hdrRow1H + hdrRow2H * 0.52);

  // Outer header border
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, hdrTopY, contentW, hdrH);
  ctx.restore();

  // === TITLE BAR + الصف LINE ===
  const titleBarY = hdrTopY + hdrH + height * 0.028;
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';

  // Center main title
  ctx.textAlign = 'center';
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.026)}px ${fontFamily}`;
  ctx.fillText('حركة سير أوراق إجابات الطلاب اليومية أثناء الاختبارات', width / 2, titleBarY);

  // Right-aligned grade label: الصف ....................
  const gradeLineY = titleBarY + height * 0.036;
  ctx.textAlign = 'right';
  const gVal = toLatinDigits(data.headerGrade.trim());
  const gradeDisplay = gVal ? `الصف : ${gVal}` : 'الصف : ....................................';
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.019)}px ${fontFamily}`;
  ctx.fillText(gradeDisplay, width - marginX, gradeLineY);
  ctx.restore();

  // === MAIN 8-COLUMN TABLE (المادة | الصف | عدد أوراق الإجابة | 5 receiver cols with الاسم above التوقيع) ===
  const tblTopY = gradeLineY + height * 0.022;
  const tblHdrTotalH = height * 0.064;

  const rows = data.rows.length > 0 ? data.rows : createEmptyFlowRows(6);
  const maxBodyH = height * 0.525;
  const rowH = Math.min(height * 0.088, maxBodyH / Math.max(5, rows.length));

  // 8 spacious columns (RTL right to left), sum of ratios = 1.00 (no الملاحظات column)
  const cols = [
    { key: 'subject', label: 'المادة', ratio: 0.085, isStacked: false },
    { key: 'grade', label: 'الصف', ratio: 0.110, isStacked: false },
    { key: 'count', label: 'عدد أوراق\nالإجابة', ratio: 0.055, isStacked: false },
    { key: 'afterCommittee', label: 'المستلم بعد اللجنة', ratio: 0.150, isStacked: true },
    { key: 'grading', label: 'المستلم للتصحيح', ratio: 0.150, isStacked: true },
    { key: 'auditing', label: 'المستلم للتدقيق', ratio: 0.150, isStacked: true },
    { key: 'recording', label: 'المستلم للرصد', ratio: 0.150, isStacked: true },
    { key: 'archiving', label: 'المستلم للحفظ', ratio: 0.150, isStacked: true },
  ];

  interface ColRect {
    key: string;
    label: string;
    x: number;
    w: number;
    isStacked: boolean;
  }

  const colRects: ColRect[] = [];
  let cursorR = width - marginX;
  for (const c of cols) {
    const cw = contentW * c.ratio;
    const cx = cursorR - cw;
    colRects.push({ key: c.key, label: c.label, x: cx, w: cw, isStacked: c.isStacked });
    cursorR = cx;
  }

  ctx.save();
  // Header background
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(marginX, tblTopY, contentW, tblHdrTotalH);

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Draw header cells
  colRects.forEach((col, cIdx) => {
    if (cIdx > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(col.x + col.w, tblTopY);
      ctx.lineTo(col.x + col.w, tblTopY + tblHdrTotalH);
      ctx.stroke();
    }

    ctx.fillStyle = '#FFFFFF';
    if (col.isStacked) {
      const hdrFontSize = fitFontSize(
        ctx,
        col.label,
        col.w - 14,
        height * 0.0185,
        height * 0.0125,
        '700',
        fontFamily
      );
      ctx.font = `700 ${hdrFontSize}px ${fontFamily}`;
      ctx.fillText(col.label, col.x + col.w / 2, tblTopY + tblHdrTotalH * 0.36);

      // Subtle sub-caption inside header showing stacked structure
      ctx.fillStyle = '#CBD5E1';
      ctx.font = `600 ${Math.round(height * 0.0135)}px ${fontFamily}`;
      ctx.fillText('الاسم / التوقيع', col.x + col.w / 2, tblTopY + tblHdrTotalH * 0.74);
    } else {
      const lines = col.label.split('\n');
      const hdrFontSize = fitFontSize(
        ctx,
        lines[0],
        col.w - 12,
        height * 0.019,
        height * 0.0125,
        '700',
        fontFamily
      );
      ctx.font = `700 ${hdrFontSize}px ${fontFamily}`;
      if (lines.length === 1) {
        ctx.fillText(lines[0], col.x + col.w / 2, tblTopY + tblHdrTotalH * 0.52);
      } else {
        ctx.fillText(lines[0], col.x + col.w / 2, tblTopY + tblHdrTotalH * 0.35);
        ctx.fillText(lines[1], col.x + col.w / 2, tblTopY + tblHdrTotalH * 0.69);
      }
    }
  });

  // Draw data rows
  rows.forEach((row, rIdx) => {
    const ry = tblTopY + tblHdrTotalH + rIdx * rowH;
    const midY = ry + rowH * 0.50;
    const topHalfMidY = ry + rowH * 0.26;
    const botHalfMidY = ry + rowH * 0.75;

    ctx.fillStyle = rIdx % 2 === 1 ? SOFT_BG : '#FFFFFF';
    ctx.fillRect(marginX, ry, contentW, rowH);

    // Row bottom divider (strong solid border between rows)
    ctx.strokeStyle = NAVY_DARK;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(marginX, ry + rowH);
    ctx.lineTo(width - marginX, ry + rowH);
    ctx.stroke();

    colRects.forEach((col, cIdx) => {
      if (cIdx > 0) {
        ctx.strokeStyle = BORDER_COLOR;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(col.x + col.w, ry);
        ctx.lineTo(col.x + col.w, ry + rowH);
        ctx.stroke();
      }

      if (!col.isStacked) {
        let val = '';
        let color = TEXT_MAIN;
        if (col.key === 'subject') {
          val = toLatinDigits(row.subject.trim());
          color = NAVY_DARK;
        } else if (col.key === 'grade') {
          val = toLatinDigits(row.grade.trim());
        } else if (col.key === 'count') {
          val = toLatinDigits(row.papersCount.trim());
          color = NAVY_DARK;
        }

        if (val) {
          ctx.fillStyle = color;
          ctx.textAlign = 'center';
          const fSize = fitFontSize(
            ctx,
            val,
            col.w - 16,
            height * 0.0185,
            height * 0.0115,
            '700',
            fontFamily
          );
          ctx.font = `700 ${fSize}px ${fontFamily}`;
          ctx.fillText(val, col.x + col.w / 2, midY);
        }
        return;
      }

      // Stacked Receiver Cell: Top half = الاسم, Bottom half = التوقيع
      // Subtle dashed separator line between الاسم and التوقيع
      ctx.save();
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1.0;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(col.x + 6, midY);
      ctx.lineTo(col.x + col.w - 6, midY);
      ctx.stroke();
      ctx.restore();

      const padR = 10;
      const rightX = col.x + col.w - padR;

      // Subtle micro-labels on the right edge of each sub-half
      const microLabelSize = Math.min(Math.round(height * 0.0125), Math.max(9, Math.round(rowH * 0.22)));
      ctx.textAlign = 'right';
      ctx.fillStyle = TEXT_MUTED;
      ctx.font = `600 ${microLabelSize}px ${fontFamily}`;
      const namePrefix = 'الاسم:';
      const sigPrefix = 'التوقيع:';
      ctx.fillText(namePrefix, rightX, topHalfMidY);
      ctx.fillText(sigPrefix, rightX, botHalfMidY);

      // Measure label width so typed name sits right beside "الاسم:" cleanly
      const prefixW = ctx.measureText(namePrefix).width + 8;

      let personName = '';
      if (col.key === 'afterCommittee') personName = toLatinDigits(row.afterCommitteeName.trim());
      else if (col.key === 'grading') personName = toLatinDigits(row.gradingName.trim());
      else if (col.key === 'auditing') personName = toLatinDigits(row.auditingName.trim());
      else if (col.key === 'recording') personName = toLatinDigits(row.recordingName.trim());
      else if (col.key === 'archiving') personName = toLatinDigits(row.archivingName.trim());

      if (personName) {
        // Teachers sharing the subject are stacked, each with his full name
        const names = personName.split(' / ').filter(Boolean);
        const lineH = Math.min(height * 0.018, (rowH * 0.46) / names.length);
        ctx.fillStyle = TEXT_MAIN;
        names.forEach((name, i) => {
          const nameFont = fitFontSize(
            ctx,
            name,
            Math.max(40, col.w - padR * 2 - prefixW),
            Math.min(height * 0.0165, lineH * 1.05),
            height * 0.008,
            '700',
            fontFamily
          );
          ctx.font = `700 ${nameFont}px ${fontFamily}`;
          const y = topHalfMidY + (i - (names.length - 1) / 2) * lineH;
          ctx.fillText(name, rightX - prefixW, y);
        });
      }
    });
  });

  // Outer table border
  const tblBottomY = tblTopY + tblHdrTotalH + rows.length * rowH;
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, tblTopY, contentW, tblBottomY - tblTopY);
  ctx.restore();

  // === COMPACT OFFICIAL APPROVAL FOOTER ===
  const footerTopY = Math.max(tblBottomY + height * 0.026, height - height * 0.168);
  const halfW = contentW / 2;
  const rightCenterX = width - marginX - halfW / 2;
  const leftCenterX = marginX + halfW / 2;

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Right: رئيس لجنة الاختبارات
  ctx.fillStyle = PURPLE_ACCENT;
  ctx.font = `700 ${Math.round(height * 0.0185)}px ${fontFamily}`;
  ctx.fillText('رئيس لجنة الاختبارات', rightCenterX, footerTopY);

  const chName = toLatinDigits(data.controlHeadName.trim() || DEFAULT_FLOW_CONTROL_HEAD);
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.0195)}px ${fontFamily}`;
  ctx.fillText(chName, rightCenterX, footerTopY + height * 0.034);

  const sigLineY = footerTopY + height * 0.072;
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(rightCenterX - halfW * 0.24, sigLineY);
  ctx.lineTo(rightCenterX + halfW * 0.24, sigLineY);
  ctx.stroke();
  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `500 ${Math.round(height * 0.014)}px ${fontFamily}`;
  ctx.fillText('التوقيع', rightCenterX, sigLineY + height * 0.020);

  // Left: يعتمد مدير المدرسة
  ctx.fillStyle = PURPLE_ACCENT;
  ctx.font = `700 ${Math.round(height * 0.0185)}px ${fontFamily}`;
  ctx.fillText('يعتمد   مدير المدرسة', leftCenterX, footerTopY);

  const pName = toLatinDigits(data.principalName.trim() || DEFAULT_FLOW_PRINCIPAL);
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.0195)}px ${fontFamily}`;
  ctx.fillText(pName, leftCenterX, footerTopY + height * 0.034);

  ctx.strokeStyle = '#94A3B8';
  ctx.beginPath();
  ctx.moveTo(leftCenterX - halfW * 0.24, sigLineY);
  ctx.lineTo(leftCenterX + halfW * 0.24, sigLineY);
  ctx.stroke();
  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `500 ${Math.round(height * 0.014)}px ${fontFamily}`;
  ctx.fillText('التوقيع والختم', leftCenterX, sigLineY + height * 0.020);

  ctx.restore();

  // === OFFICIAL RCJY CROSSING LINES & FOOTER ===
  drawRcjyFormBranding(ctx, width, height, { marginX, fontFamily });
}

/**
 * Exports the Daily Papers Flow Log as a crisp A4 Landscape PDF.
 */
export async function exportDailyPapersFlowPdf(
  data: DailyPapersFlowData,
  fileName = 'حركة_سير_أوراق_إجابات_الطلاب_اليومية.pdf'
): Promise<void> {
  const logoSource = await loadRcjyLogoSourceImage();
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const offscreen = document.createElement('canvas');
  await renderDailyPapersFlowCanvas(offscreen, data, 2300, logoSource);
  const imgData = offscreen.toDataURL('image/jpeg', 0.95);

  pdf.addImage(
    imgData,
    'JPEG',
    0,
    0,
    DAILY_FLOW_A4_WIDTH_MM,
    DAILY_FLOW_A4_HEIGHT_MM,
    undefined,
    'FAST'
  );

  pdf.save(fileName);
}
