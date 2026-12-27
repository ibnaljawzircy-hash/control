import { jsPDF } from 'jspdf';
import { getActiveArabicFontFamily } from './brandFont';
import { toLatinDigits } from './digits';
import { loadRcjyLogoSourceImage } from './questionsSubmissionPdf';

export const LATE_REPORT_A4_WIDTH_MM = 210;
export const LATE_REPORT_A4_HEIGHT_MM = 297;

export interface LateStudentReportData {
  studentName: string;
  gradeLabel: string;
  subject: string;
  examStartTime: string;
  arrivalTime: string;
  proctorName: string;
  committeeHeadName: string;
  reasons: string;
  decisionAccepted: boolean;
  decisionRejected: boolean;
  decisionDeductBehavior: boolean;
  decisionOther: boolean;
  decisionOtherText: string;
  principalName: string;
  decisionDate: string;
  guardianAckDate: string;
}

export function createEmptyLateReportData(principalName = ''): LateStudentReportData {
  return {
    studentName: '',
    gradeLabel: '',
    subject: '',
    examStartTime: '',
    arrivalTime: '',
    proctorName: '',
    committeeHeadName: '',
    reasons: '',
    decisionAccepted: false,
    decisionRejected: false,
    decisionDeductBehavior: false,
    decisionOther: false,
    decisionOtherText: '',
    principalName,
    decisionDate: '',
    guardianAckDate: '',
  };
}

const NAVY_DARK = '#17365D';
const NAVY_HEADER_BG = '#1B3A63';
const LABEL_BG = '#F1F5F9';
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
  ctx.lineWidth = Math.max(1.6, size * 0.08);
  ctx.stroke();

  if (checked) {
    ctx.beginPath();
    ctx.strokeStyle = '#047857';
    ctx.lineWidth = Math.max(2.4, size * 0.14);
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
 * Renders the official A4 Portrait "نموذج محضر تأخر طالب أكثر من (15) دقيقة / تكرار تأخر".
 */
export async function renderLateStudentReportCanvas(
  canvas: HTMLCanvasElement,
  data: LateStudentReportData,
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

  const aspect = LATE_REPORT_A4_HEIGHT_MM / LATE_REPORT_A4_WIDTH_MM;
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

  const marginX = width * 0.055;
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

  // Title Box on Left
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const titleBoxW = contentW * 0.56;
  const titleBoxH = headerH * 0.72;
  const titleBoxX = marginX;
  const titleBoxY = marginTop + (headerH - titleBoxH) * 0.42;

  ctx.beginPath();
  ctx.roundRect(titleBoxX, titleBoxY, titleBoxW, titleBoxH, 12);
  ctx.fillStyle = '#F1F5F9';
  ctx.fill();
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 2;
  ctx.stroke();

  const titleLine1 = 'نموذج محضر تأخر طالب أكثر من (15) دقيقة';
  const titleLine2 = 'أو تكرار التأخر عن الاختبار';
  const t1Size = fitFontSize(
    ctx,
    titleLine1,
    titleBoxW - 24,
    height * 0.0175,
    height * 0.012,
    '700',
    fontFamily
  );
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${t1Size}px ${fontFamily}`;
  ctx.fillText(titleLine1, titleBoxX + titleBoxW / 2, titleBoxY + titleBoxH * 0.36);

  ctx.fillStyle = PURPLE_ACCENT;
  ctx.font = `600 ${Math.round(height * 0.0135)}px ${fontFamily}`;
  ctx.fillText(titleLine2, titleBoxX + titleBoxW / 2, titleBoxY + titleBoxH * 0.72);
  ctx.restore();

  // Divider rule below header
  const ruleY = marginTop + headerH + height * 0.014;
  ctx.save();
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = Math.max(2, height * 0.0014);
  ctx.beginPath();
  ctx.moveTo(marginX, ruleY);
  ctx.lineTo(width - marginX, ruleY);
  ctx.stroke();
  ctx.restore();

  // === SECTION 1: STUDENT & EXAM INFO TABLE (4 rows × 2 pairs) ===
  const table1TopY = ruleY + height * 0.022;
  const infoRowH = height * 0.047;
  const labelW = contentW * 0.185;
  const valW = contentW * 0.315;

  // RTL X coordinates (Right Pair: Label1 -> Value1, Left Pair: Label2 -> Value2)
  const rLabelX = width - marginX - labelW;
  const rValX = rLabelX - valW;
  const lLabelX = rValX - labelW;
  const lValX = marginX;

  const infoRows: Array<{
    rLabel: string;
    rVal: string;
    lLabel: string;
    lVal: string;
  }> = [
    {
      rLabel: 'اسم الطالب',
      rVal: toLatinDigits(data.studentName.trim()),
      lLabel: 'الصف الدراسي',
      lVal: toLatinDigits(data.gradeLabel.trim()),
    },
    {
      rLabel: 'المادة',
      rVal: toLatinDigits(data.subject.trim()),
      lLabel: 'وقت بدء الاختبار',
      lVal: toLatinDigits(data.examStartTime.trim()),
    },
    {
      rLabel: 'وقت حضور الطالب',
      rVal: toLatinDigits(data.arrivalTime.trim()),
      lLabel: 'توقيع الطالب',
      lVal: '',
    },
    {
      rLabel: 'توقيع الملاحظ',
      rVal: toLatinDigits(data.proctorName.trim()),
      lLabel: 'توقيع رئيس اللجنة',
      lVal: toLatinDigits(data.committeeHeadName.trim()),
    },
  ];

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';

  infoRows.forEach((row, idx) => {
    const ry = table1TopY + idx * infoRowH;
    const midY = ry + infoRowH * 0.52;

    // Label cells background
    ctx.fillStyle = LABEL_BG;
    ctx.fillRect(rLabelX, ry, labelW, infoRowH);
    ctx.fillRect(lLabelX, ry, labelW, infoRowH);

    // Value cells background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(rValX, ry, valW, infoRowH);
    ctx.fillRect(lValX, ry, valW, infoRowH);

    // Borders
    ctx.strokeStyle = BORDER_COLOR;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(marginX, ry + infoRowH);
    ctx.lineTo(width - marginX, ry + infoRowH);
    ctx.moveTo(rLabelX, ry);
    ctx.lineTo(rLabelX, ry + infoRowH);
    ctx.moveTo(rValX, ry);
    ctx.lineTo(rValX, ry + infoRowH);
    ctx.moveTo(lLabelX, ry);
    ctx.lineTo(lLabelX, ry + infoRowH);
    ctx.stroke();

    // Label text
    ctx.textAlign = 'center';
    ctx.fillStyle = NAVY_DARK;
    const rLblSize = fitFontSize(
      ctx,
      row.rLabel,
      labelW - 14,
      height * 0.014,
      height * 0.0105,
      '700',
      fontFamily
    );
    ctx.font = `700 ${rLblSize}px ${fontFamily}`;
    ctx.fillText(row.rLabel, rLabelX + labelW / 2, midY);

    const lLblSize = fitFontSize(
      ctx,
      row.lLabel,
      labelW - 14,
      height * 0.014,
      height * 0.0105,
      '700',
      fontFamily
    );
    ctx.font = `700 ${lLblSize}px ${fontFamily}`;
    ctx.fillText(row.lLabel, lLabelX + labelW / 2, midY);

    // Value text
    ctx.textAlign = 'right';
    ctx.fillStyle = TEXT_MAIN;
    const padX = 14;
    if (row.rVal) {
      const rvSize = fitFontSize(
        ctx,
        row.rVal,
        valW - padX * 2,
        height * 0.0145,
        height * 0.0105,
        '600',
        fontFamily
      );
      ctx.font = `600 ${rvSize}px ${fontFamily}`;
      ctx.fillText(row.rVal, rValX + valW - padX, midY);
    }
    if (row.lVal) {
      const lvSize = fitFontSize(
        ctx,
        row.lVal,
        valW - padX * 2,
        height * 0.0145,
        height * 0.0105,
        '600',
        fontFamily
      );
      ctx.font = `600 ${lvSize}px ${fontFamily}`;
      ctx.fillText(row.lVal, lValX + valW - padX, midY);
    }
  });

  // Outer table 1 frame
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, table1TopY, contentW, infoRows.length * infoRowH);
  ctx.restore();

  // === SECTION 2: REASONS FOR DELAY (RULED WRITING BOX) ===
  const reasonsTopY = table1TopY + infoRows.length * infoRowH + height * 0.026;
  const reasonsHdrH = height * 0.048;
  const ruledLinesCount = 6;
  const ruledLineStep = height * 0.036;
  const reasonsBodyH = ruledLinesCount * ruledLineStep + height * 0.016;
  const reasonsTotalH = reasonsHdrH + reasonsBodyH;

  ctx.save();
  // Header strip
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(marginX, reasonsTopY, contentW, reasonsHdrH);

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(height * 0.0155)}px ${fontFamily}`;
  ctx.fillText('أسباب التأخر / تكرار التأخر', width * 0.5, reasonsTopY + reasonsHdrH * 0.36);

  ctx.fillStyle = '#E2E8F0';
  ctx.font = `500 ${Math.round(height * 0.012)}px ${fontFamily}`;
  ctx.fillText(
    'حسب إفادة الطالب / ولي أمره / أوراق رسمية',
    width * 0.5,
    reasonsTopY + reasonsHdrH * 0.74
  );

  // Ruled lines inside writing box
  const bodyTop = reasonsTopY + reasonsHdrH;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(marginX, bodyTop, contentW, reasonsBodyH);

  const linePadX = 22;
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.1;
  ctx.setLineDash([5, 4]);
  for (let i = 1; i <= ruledLinesCount; i++) {
    const ly = bodyTop + i * ruledLineStep;
    ctx.beginPath();
    ctx.moveTo(marginX + linePadX, ly);
    ctx.lineTo(width - marginX - linePadX, ly);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Render typed reasons cleanly along the ruled lines (if provided)
  const cleanReasons = toLatinDigits(data.reasons.trim());
  if (cleanReasons) {
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = TEXT_MAIN;
    ctx.font = `600 ${Math.round(height * 0.0145)}px ${fontFamily}`;
    const wrapped = wrapTextLines(ctx, cleanReasons, contentW - linePadX * 2, ruledLinesCount);
    wrapped.forEach((line, idx) => {
      const ly = bodyTop + (idx + 1) * ruledLineStep - 6;
      ctx.fillText(line, width - marginX - linePadX, ly);
    });
  }

  // Outer border for reasons box
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, reasonsTopY, contentW, reasonsTotalH);
  ctx.restore();

  // === ADVISORY NOTE ===
  const noteTopY = reasonsTopY + reasonsTotalH + height * 0.018;
  const noteBoxH = height * 0.036;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(marginX, noteTopY, contentW, noteBoxH, 8);
  ctx.fillStyle = '#FFFBEB';
  ctx.fill();
  ctx.strokeStyle = '#FCD34D';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#92400E';
  const noteText =
    '* من المستحسن دراسة عذر الطالب ومنحه الموافقة من عدمها بشكل عاجل قبل السماح له بدخول الاختبار إذا سمح الوقت .';
  const noteSize = fitFontSize(
    ctx,
    noteText,
    contentW - 24,
    height * 0.0128,
    height * 0.0095,
    '600',
    fontFamily
  );
  ctx.font = `600 ${noteSize}px ${fontFamily}`;
  ctx.fillText(noteText, width - marginX - 14, noteTopY + noteBoxH * 0.52);
  ctx.restore();

  // === SECTION 3: COMMITTEE DECISION ===
  const decHeadingY = noteTopY + noteBoxH + height * 0.024;
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = NAVY_DARK;
  const decHeading =
    'بعد دراسة أسباب التأخر المقدمة من الطالب المذكور أعلاه وبناءً على ما توصلت له لجنة التحكم والضبط فقد تقرر ما يلي:';
  const decHdrSize = fitFontSize(
    ctx,
    decHeading,
    contentW,
    height * 0.0145,
    height * 0.0105,
    '700',
    fontFamily
  );
  ctx.font = `700 ${decHdrSize}px ${fontFamily}`;
  ctx.fillText(decHeading, width - marginX, decHeadingY);
  ctx.restore();

  // 2×2 Decision Table
  const decTableTopY = decHeadingY + height * 0.022;
  const decRowH = height * 0.056;
  const halfW = contentW / 2;
  const cbColW = contentW * 0.075;
  const textColW = halfW - cbColW;

  // RTL columns inside 2×2 table:
  // Right Half: [Right Text (textColW)] [Right Checkbox (cbColW)]
  // Left Half:  [Left Text (textColW)]  [Left Checkbox (cbColW)]
  const rTextX = width - marginX - textColW;
  const rCbX = rTextX - cbColW;
  const lTextX = rCbX - textColW;
  const lCbX = marginX;

  const decRows = [
    {
      rText: 'قبول عذر الطالب وتصحح أوراق إجابته',
      rChecked: data.decisionAccepted,
      lText: 'عدم قبول عذر الطالب ولا تعتمد إجابته',
      lChecked: data.decisionRejected,
    },
    {
      rText: 'يحسم على الطالب درجة من درجات السلوك',
      rChecked: data.decisionDeductBehavior,
      lText: data.decisionOtherText.trim()
        ? `إجراء آخر: ${toLatinDigits(data.decisionOtherText.trim())}`
        : 'إجراء آخر: ....................................',
      lChecked: data.decisionOther,
    },
  ];

  ctx.save();
  const cbSize = height * 0.022;
  decRows.forEach((row, idx) => {
    const ry = decTableTopY + idx * decRowH;
    const midY = ry + decRowH * 0.52;

    ctx.fillStyle = idx === 0 ? '#FFFFFF' : '#F8FAFC';
    ctx.fillRect(marginX, ry, contentW, decRowH);

    // Borders
    ctx.strokeStyle = BORDER_COLOR;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(marginX, ry + decRowH);
    ctx.lineTo(width - marginX, ry + decRowH);
    ctx.moveTo(rTextX, ry);
    ctx.lineTo(rTextX, ry + decRowH);
    ctx.moveTo(rCbX, ry);
    ctx.lineTo(rCbX, ry + decRowH);
    ctx.moveTo(lTextX, ry);
    ctx.lineTo(lTextX, ry + decRowH);
    ctx.stroke();

    // Right text & checkbox
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = TEXT_MAIN;
    const rSize = fitFontSize(
      ctx,
      row.rText,
      textColW - 20,
      height * 0.014,
      height * 0.01,
      '600',
      fontFamily
    );
    ctx.font = `600 ${rSize}px ${fontFamily}`;
    ctx.fillText(row.rText, rTextX + textColW - 12, midY);
    drawCheckbox(ctx, row.rChecked, rCbX + (cbColW - cbSize) / 2, midY - cbSize / 2, cbSize);

    // Left text & checkbox
    const lSize = fitFontSize(
      ctx,
      row.lText,
      textColW - 20,
      height * 0.014,
      height * 0.01,
      '600',
      fontFamily
    );
    ctx.font = `600 ${lSize}px ${fontFamily}`;
    ctx.fillText(row.lText, lTextX + textColW - 12, midY);
    drawCheckbox(ctx, row.lChecked, lCbX + (cbColW - cbSize) / 2, midY - cbSize / 2, cbSize);
  });

  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, decTableTopY, contentW, decRows.length * decRowH);
  ctx.restore();

  // === SECTION 4: PRINCIPAL SIGNATURE & STAMP + GUARDIAN ACKNOWLEDGMENT ===
  const footerTopY = decTableTopY + decRows.length * decRowH + height * 0.026;
  const principalBoxH = height * 0.125;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(marginX, footerTopY, contentW, principalBoxH, 10);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  // Heading: توقيع وختم مدير المدرسة
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.0155)}px ${fontFamily}`;
  ctx.fillText('توقيع وختم مدير المدرسة:', width - marginX - 18, footerTopY + principalBoxH * 0.24);

  // Line 2: الاسم + التوقيع
  const pNameLine = data.principalName.trim()
    ? `الاسم : ${toLatinDigits(data.principalName.trim())}`
    : 'الاسم : ................................................';
  ctx.fillStyle = TEXT_MAIN;
  const pNameSize = fitFontSize(
    ctx,
    pNameLine,
    contentW * 0.45,
    height * 0.0145,
    height * 0.011,
    '600',
    fontFamily
  );
  ctx.font = `600 ${pNameSize}px ${fontFamily}`;
  ctx.fillText(pNameLine, width - marginX - 18, footerTopY + principalBoxH * 0.56);

  ctx.font = `600 ${Math.round(height * 0.0145)}px ${fontFamily}`;
  ctx.fillText(
    'التوقيع : ................................................',
    width - marginX - contentW * 0.5,
    footerTopY + principalBoxH * 0.56
  );

  // Line 3: التاريخ
  const dateDisplay = data.decisionDate.trim()
    ? `التاريخ : ${toLatinDigits(data.decisionDate.trim())}`
    : 'التاريخ :       /       /   14 هـ';
  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `600 ${Math.round(height * 0.014)}px ${fontFamily}`;
  ctx.fillText(dateDisplay, width - marginX - 18, footerTopY + principalBoxH * 0.84);

  // Subtle stamp circle guide on far left of principal box
  const stampR = principalBoxH * 0.34;
  const stampCX = marginX + stampR + 26;
  const stampCY = footerTopY + principalBoxH * 0.54;
  ctx.beginPath();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.4;
  ctx.arc(stampCX, stampCY, stampR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94A3B8';
  ctx.font = `600 ${Math.round(height * 0.011)}px ${fontFamily}`;
  ctx.fillText('ختم المدرسة', stampCX, stampCY);
  ctx.restore();

  // Bottom Guardian / Student Acknowledgment Bar
  const ackTopY = footerTopY + principalBoxH + height * 0.022;
  const ackBoxH = height * 0.052;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(marginX, ackTopY, contentW, ackBoxH, 8);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.0142)}px ${fontFamily}`;
  ctx.fillText(
    'توقيع الطالب / ولي الأمر بالعلم : ....................................................',
    width - marginX - 18,
    ackTopY + ackBoxH * 0.52
  );

  const ackDateText = data.guardianAckDate.trim()
    ? `التاريخ : ${toLatinDigits(data.guardianAckDate.trim())}`
    : 'التاريخ : ................................';
  ctx.fillText(ackDateText, width - marginX - contentW * 0.66, ackTopY + ackBoxH * 0.52);
  ctx.restore();
}

/**
 * Exports the Late Student Report Form as a crisp A4 Portrait PDF.
 */
export async function exportLateStudentReportPdf(
  data: LateStudentReportData,
  fileName = 'محضر_تأخر_طالب_عن_الاختبار.pdf'
): Promise<void> {
  const logoSource = await loadRcjyLogoSourceImage();
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const offscreen = document.createElement('canvas');
  await renderLateStudentReportCanvas(offscreen, data, 1950, logoSource);
  const imgData = offscreen.toDataURL('image/jpeg', 0.95);

  pdf.addImage(
    imgData,
    'JPEG',
    0,
    0,
    LATE_REPORT_A4_WIDTH_MM,
    LATE_REPORT_A4_HEIGHT_MM,
    undefined,
    'FAST'
  );

  pdf.save(fileName);
}
