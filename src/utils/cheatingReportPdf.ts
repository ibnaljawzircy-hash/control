import { jsPDF } from 'jspdf';
import { getActiveArabicFontFamily } from './brandFont';
import { toLatinDigits } from './digits';
import { loadRcjyLogoSourceImage } from './questionsSubmissionPdf';
import { drawRcjyFormBranding, drawRcjyLogoInBox } from './rcjyBrand';

export const CHEATING_REPORT_A4_WIDTH_MM = 210;
export const CHEATING_REPORT_A4_HEIGHT_MM = 297;

export type CheatingSemesterChoice = 'none' | 'first' | 'second' | 'third';
export type CheatingExamTypeChoice = 'none' | 'final' | 'second_round';

export interface CheatingReportData {
  academicYear: string;
  semester: CheatingSemesterChoice;
  examType: CheatingExamTypeChoice;
  dayName: string;
  dateText: string;
  studentName: string;
  seatNumber: string;
  gradeAndClass: string;
  subject: string;
  periodLabel: string;
  violationHelpedOthers: boolean;
  violationAttemptedCheating: boolean;
  violationDetails: string;
  violationInsultOrDefamation: boolean;
  proctorName: string;
  controlHeadName: string;
  principalName: string;
}

export const DEFAULT_CHEATING_CONTROL_HEAD = 'حسن محمد الزهراني';
export const DEFAULT_CHEATING_PRINCIPAL = 'عبدالعزيز الشهري';

export function createDefaultCheatingReportData(
  overrides?: Partial<CheatingReportData>
): CheatingReportData {
  return {
    academicYear: '1447هـ',
    semester: 'second',
    examType: 'final',
    dayName: '',
    dateText: '',
    studentName: '',
    seatNumber: '',
    gradeAndClass: '',
    subject: '',
    periodLabel: '',
    violationHelpedOthers: false,
    violationAttemptedCheating: false,
    violationDetails: '',
    violationInsultOrDefamation: false,
    proctorName: '',
    controlHeadName: DEFAULT_CHEATING_CONTROL_HEAD,
    principalName: DEFAULT_CHEATING_PRINCIPAL,
    ...overrides,
  };
}

export function createBlankCheatingReportData(
  controlHeadName = DEFAULT_CHEATING_CONTROL_HEAD,
  principalName = DEFAULT_CHEATING_PRINCIPAL
): CheatingReportData {
  return {
    academicYear: '',
    semester: 'none',
    examType: 'none',
    dayName: '',
    dateText: '',
    studentName: '',
    seatNumber: '',
    gradeAndClass: '',
    subject: '',
    periodLabel: '',
    violationHelpedOthers: false,
    violationAttemptedCheating: false,
    violationDetails: '',
    violationInsultOrDefamation: false,
    proctorName: '',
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
const RED_ACCENT = '#B91C1C';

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

function wrapTextToLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const cleaned = text.replace(/\r/g, '').trim();
  if (!cleaned) return [];
  const paragraphs = cleaned.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      if (lines.length < maxLines) lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          if (lines.length >= maxLines) return lines;
        }
        current = word;
      }
    }
    if (current && lines.length < maxLines) {
      lines.push(current);
      if (lines.length >= maxLines) return lines;
    }
  }
  return lines.slice(0, maxLines);
}

function drawCheckbox(
  ctx: CanvasRenderingContext2D,
  checked: boolean,
  x: number,
  y: number,
  size: number,
  accentColor = RED_ACCENT
) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, size * 0.18);
  ctx.fillStyle = checked ? (accentColor === RED_ACCENT ? '#FEF2F2' : '#EEF2FF') : '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = checked ? accentColor : NAVY_DARK;
  ctx.lineWidth = Math.max(1.5, size * 0.08);
  ctx.stroke();

  if (checked) {
    ctx.beginPath();
    ctx.strokeStyle = accentColor;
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

function drawLabeledSignatureCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  personName: string,
  height: number,
  fontFamily: string
) {
  const hdrH = h * 0.30;
  const row1H = h * 0.35;
  const row2H = h - hdrH - row1H;
  const labelColW = w * 0.28;
  const valueColW = w - labelColW;

  ctx.save();
  // Header bar
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(x, y, w, hdrH);

  // Label column background
  ctx.fillStyle = SOFT_BG;
  ctx.fillRect(x + valueColW, y + hdrH, labelColW, row1H + row2H);

  // Value column background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y + hdrH, valueColW, row1H + row2H);

  // Internal dividers
  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(x, y + hdrH + row1H);
  ctx.lineTo(x + w, y + hdrH + row1H);
  ctx.moveTo(x + valueColW, y + hdrH);
  ctx.lineTo(x + valueColW, y + h);
  ctx.stroke();

  // Outer border
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(x, y, w, h);

  // Header text
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  const hdrSize = fitFontSize(ctx, title, w - 16, height * 0.0148, height * 0.0105, '700', fontFamily);
  ctx.font = `700 ${hdrSize}px ${fontFamily}`;
  ctx.fillText(title, x + w / 2, y + hdrH * 0.52);

  // Row labels
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.0138)}px ${fontFamily}`;
  ctx.fillText('الاسم', x + valueColW + labelColW / 2, y + hdrH + row1H * 0.52);
  ctx.fillText('التوقيع', x + valueColW + labelColW / 2, y + hdrH + row1H + row2H * 0.52);

  // Name value
  const cleanName = toLatinDigits(personName.trim());
  if (cleanName) {
    ctx.fillStyle = TEXT_MAIN;
    const nameSize = fitFontSize(
      ctx,
      cleanName,
      valueColW - 20,
      height * 0.0145,
      height * 0.0105,
      '700',
      fontFamily
    );
    ctx.font = `700 ${nameSize}px ${fontFamily}`;
    ctx.textAlign = 'right';
    ctx.fillText(cleanName, x + valueColW - 14, y + hdrH + row1H * 0.53);
  }
  ctx.restore();
}

/**
 * Renders one A4 Portrait page of "نموذج محضر غش طالب".
 */
export async function renderCheatingReportCanvas(
  canvas: HTMLCanvasElement,
  data: CheatingReportData,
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

  const aspect = CHEATING_REPORT_A4_HEIGHT_MM / CHEATING_REPORT_A4_WIDTH_MM;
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
  const headerH = height * 0.086;

  drawRcjyLogoInBox(
    ctx,
    logoSource,
    width - marginX - contentW * 0.48,
    marginTop + headerH * 0.08,
    contentW * 0.48,
    headerH * 0.84,
    'right'
  );

  // Title Badge on Left
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const titleBoxW = contentW * 0.46;
  const titleBoxH = headerH * 0.64;
  const titleBoxX = marginX;
  const titleBoxY = marginTop + (headerH - titleBoxH) * 0.45;

  ctx.beginPath();
  ctx.roundRect(titleBoxX, titleBoxY, titleBoxW, titleBoxH, 12);
  ctx.fillStyle = '#FEF2F2';
  ctx.fill();
  ctx.strokeStyle = RED_ACCENT;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = RED_ACCENT;
  ctx.font = `700 ${Math.round(height * 0.021)}px ${fontFamily}`;
  ctx.fillText('نموذج محضر غش طالب', titleBoxX + titleBoxW / 2, titleBoxY + titleBoxH * 0.52);
  ctx.restore();

  // Divider line
  const ruleY = marginTop + headerH + height * 0.012;
  ctx.save();
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = Math.max(2, height * 0.0014);
  ctx.beginPath();
  ctx.moveTo(marginX, ruleY);
  ctx.lineTo(width - marginX, ruleY);
  ctx.stroke();
  ctx.restore();

  // === TABLE 1: العام الدراسي | الفصل الدراسي | نوع الاختبار | اليوم | التاريخ ===
  const t1TopY = ruleY + height * 0.018;
  const t1HdrH = height * 0.038;
  const t1ValH = height * 0.088;
  const t1Specs = [
    { key: 'year', label: 'العام الدراسي', ratio: 0.17 },
    { key: 'semester', label: 'الفصل الدراسي', ratio: 0.21 },
    { key: 'examType', label: 'نوع الاختبار', ratio: 0.25 },
    { key: 'day', label: 'اليوم', ratio: 0.16 },
    { key: 'date', label: 'التاريخ', ratio: 0.21 },
  ];

  ctx.save();
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(marginX, t1TopY, contentW, t1HdrH);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(marginX, t1TopY + t1HdrH, contentW, t1ValH);

  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';

  let t1Right = width - marginX;
  t1Specs.forEach((col, idx) => {
    const colW = contentW * col.ratio;
    const colX = t1Right - colW;
    const centerX = colX + colW / 2;

    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(t1Right, t1TopY);
      ctx.lineTo(t1Right, t1TopY + t1HdrH);
      ctx.stroke();

      ctx.strokeStyle = BORDER_COLOR;
      ctx.beginPath();
      ctx.moveTo(t1Right, t1TopY + t1HdrH);
      ctx.lineTo(t1Right, t1TopY + t1HdrH + t1ValH);
      ctx.stroke();
    }

    // Header text
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(height * 0.014)}px ${fontFamily}`;
    ctx.fillText(col.label, centerX, t1TopY + t1HdrH * 0.52);

    const cellTop = t1TopY + t1HdrH;
    const smallCb = height * 0.0155;

    if (col.key === 'year') {
      const val = toLatinDigits(data.academicYear.trim());
      if (val) {
        ctx.fillStyle = TEXT_MAIN;
        const fSize = fitFontSize(ctx, val, colW - 14, height * 0.015, height * 0.0105, '700', fontFamily);
        ctx.font = `700 ${fSize}px ${fontFamily}`;
        ctx.fillText(val, centerX, cellTop + t1ValH * 0.52);
      }
    } else if (col.key === 'semester') {
      const opts: Array<{ id: CheatingSemesterChoice; label: string }> = [
        { id: 'first', label: 'الأول .' },
        { id: 'second', label: 'الثاني .' },
        { id: 'third', label: 'الثالث .' },
      ];
      const stepY = t1ValH / 3;
      ctx.textAlign = 'right';
      ctx.font = `600 ${Math.round(height * 0.013)}px ${fontFamily}`;
      opts.forEach((opt, oIdx) => {
        const oy = cellTop + stepY * (oIdx + 0.52);
        const cbX = colX + colW - 18 - smallCb;
        const checked = data.semester === opt.id;
        drawCheckbox(ctx, checked, cbX, oy - smallCb / 2, smallCb, NAVY_DARK);
        ctx.fillStyle = checked ? NAVY_DARK : TEXT_MAIN;
        ctx.fillText(opt.label, cbX - 9, oy);
      });
    } else if (col.key === 'examType') {
      const opts: Array<{ id: CheatingExamTypeChoice; label: string }> = [
        { id: 'final', label: 'نهاية الفصل' },
        { id: 'second_round', label: 'دور ثاني .' },
      ];
      const stepY = t1ValH / 2;
      ctx.textAlign = 'right';
      ctx.font = `600 ${Math.round(height * 0.0132)}px ${fontFamily}`;
      opts.forEach((opt, oIdx) => {
        const oy = cellTop + stepY * (oIdx + 0.52);
        const cbX = colX + colW - 18 - smallCb;
        const checked = data.examType === opt.id;
        drawCheckbox(ctx, checked, cbX, oy - smallCb / 2, smallCb, NAVY_DARK);
        ctx.fillStyle = checked ? NAVY_DARK : TEXT_MAIN;
        ctx.fillText(opt.label, cbX - 9, oy);
      });
    } else if (col.key === 'day') {
      const val = toLatinDigits(data.dayName.trim());
      if (val) {
        ctx.fillStyle = TEXT_MAIN;
        const fSize = fitFontSize(ctx, val, colW - 14, height * 0.015, height * 0.0105, '700', fontFamily);
        ctx.font = `700 ${fSize}px ${fontFamily}`;
        ctx.fillText(val, centerX, cellTop + t1ValH * 0.52);
      }
    } else if (col.key === 'date') {
      const rawDate = toLatinDigits(data.dateText.trim());
      const displayDate = rawDate || '/    /   14هـ';
      ctx.fillStyle = rawDate ? TEXT_MAIN : TEXT_MUTED;
      const fSize = fitFontSize(ctx, displayDate, colW - 14, height * 0.0145, height * 0.0105, '700', fontFamily);
      ctx.font = `700 ${fSize}px ${fontFamily}`;
      ctx.fillText(displayDate, centerX, cellTop + t1ValH * 0.52);
    }

    t1Right = colX;
  });

  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, t1TopY, contentW, t1HdrH + t1ValH);
  ctx.restore();

  // === TABLE 2: اسم الطالب | رقم الجلوس | الصف/الفصل | المادة | الفترة ===
  const t2TopY = t1TopY + t1HdrH + t1ValH + height * 0.018;
  const t2HdrH = height * 0.038;
  const t2ValH = height * 0.052;
  const t2Specs = [
    { label: 'اسم الطالب', value: toLatinDigits(data.studentName.trim()), ratio: 0.31 },
    { label: 'رقم الجلوس', value: toLatinDigits(data.seatNumber.trim()), ratio: 0.14 },
    { label: 'الصف/الفصل', value: toLatinDigits(data.gradeAndClass.trim()), ratio: 0.21 },
    { label: 'المادة', value: toLatinDigits(data.subject.trim()), ratio: 0.20 },
    { label: 'الفترة', value: toLatinDigits(data.periodLabel.trim()), ratio: 0.14 },
  ];

  ctx.save();
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(marginX, t2TopY, contentW, t2HdrH);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(marginX, t2TopY + t2HdrH, contentW, t2ValH);

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let t2Right = width - marginX;
  t2Specs.forEach((col, idx) => {
    const colW = contentW * col.ratio;
    const colX = t2Right - colW;
    const centerX = colX + colW / 2;

    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(t2Right, t2TopY);
      ctx.lineTo(t2Right, t2TopY + t2HdrH);
      ctx.stroke();

      ctx.strokeStyle = BORDER_COLOR;
      ctx.beginPath();
      ctx.moveTo(t2Right, t2TopY + t2HdrH);
      ctx.lineTo(t2Right, t2TopY + t2HdrH + t2ValH);
      ctx.stroke();
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(height * 0.014)}px ${fontFamily}`;
    ctx.fillText(col.label, centerX, t2TopY + t2HdrH * 0.52);

    if (col.value) {
      ctx.fillStyle = idx === 0 ? NAVY_DARK : TEXT_MAIN;
      const vSize = fitFontSize(
        ctx,
        col.value,
        colW - 14,
        height * 0.0148,
        height * 0.0102,
        '700',
        fontFamily
      );
      ctx.font = `700 ${vSize}px ${fontFamily}`;
      ctx.fillText(col.value, centerX, t2TopY + t2HdrH + t2ValH * 0.53);
    }

    t2Right = colX;
  });

  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, t2TopY, contentW, t2HdrH + t2ValH);
  ctx.restore();

  // === STATEMENT + VIOLATIONS BOX ===
  const bodyTopY = t2TopY + t2HdrH + t2ValH + height * 0.022;
  const bodyBoxH = height * 0.305;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(marginX, bodyTopY, contentW, bodyBoxH, 10);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const innerPadX = width * 0.024;
  const rightEdge = width - marginX - innerPadX;
  const innerW = contentW - innerPadX * 2;

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  // Incident opening statement (wrapped cleanly across 2 lines)
  const stmtFontPx = Math.round(height * 0.0148);
  ctx.font = `700 ${stmtFontPx}px ${fontFamily}`;
  ctx.fillStyle = NAVY_DARK;
  const stmtText =
    'إنه في اليوم والتاريخ المذكور أعلاه تم ضبط الطالب أعلاه في المادة المذكورة أعلاه وبعد إنذاره من الملاحظ في المرة الأولى وتكرار ذلك صدر منه الآتي :';
  const stmtLines = wrapTextToLines(ctx, stmtText, innerW, 2);
  let curY = bodyTopY + height * 0.028;
  const stmtStepY = height * 0.025;
  stmtLines.forEach((line) => {
    ctx.fillText(line, rightEdge, curY);
    curY += stmtStepY;
  });

  // Checkbox 1 & Checkbox 2
  const cbSize = height * 0.0205;
  const opt1Y = curY + height * 0.010;
  drawCheckbox(ctx, data.violationHelpedOthers, rightEdge - cbSize, opt1Y - cbSize / 2, cbSize, RED_ACCENT);
  ctx.fillStyle = data.violationHelpedOthers ? RED_ACCENT : TEXT_MAIN;
  ctx.font = `700 ${Math.round(height * 0.0148)}px ${fontFamily}`;
  ctx.fillText('يساعد غيره على الغش .', rightEdge - cbSize - 14, opt1Y);

  const opt2Y = opt1Y + height * 0.036;
  drawCheckbox(
    ctx,
    data.violationAttemptedCheating,
    rightEdge - cbSize,
    opt2Y - cbSize / 2,
    cbSize,
    RED_ACCENT
  );
  ctx.fillStyle = data.violationAttemptedCheating ? RED_ACCENT : TEXT_MAIN;
  ctx.fillText('محاولة الغش .', rightEdge - cbSize - 14, opt2Y);

  // 3 Dotted / Ruled Lines for additional description
  const linesStartY = opt2Y + height * 0.038;
  const lineGap = height * 0.034;
  ctx.font = `600 ${Math.round(height * 0.0138)}px ${fontFamily}`;
  const detailLines = wrapTextToLines(ctx, toLatinDigits(data.violationDetails), innerW - 10, 3);

  for (let i = 0; i < 3; i++) {
    const ly = linesStartY + i * lineGap;
    ctx.save();
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(marginX + innerPadX, ly);
    ctx.lineTo(rightEdge, ly);
    ctx.stroke();
    ctx.restore();

    if (detailLines[i]) {
      ctx.fillStyle = TEXT_MAIN;
      ctx.fillText(detailLines[i], rightEdge - 4, ly - height * 0.012);
    }
  }

  // Checkbox 3: Insult / Defamation clause
  const opt3Y = linesStartY + 2 * lineGap + height * 0.034;
  drawCheckbox(
    ctx,
    data.violationInsultOrDefamation,
    rightEdge - cbSize,
    opt3Y - cbSize / 2,
    cbSize,
    RED_ACCENT
  );
  const clauseText =
    'ضمّن ورقته تعريضاً أو إهانة أو شتماً أو قذفاً للأشخاص الرسميين أو المعلمين أو النظام أو الشريعة الإسلامية .';
  const clauseFont = fitFontSize(
    ctx,
    clauseText,
    innerW - cbSize - 18,
    height * 0.0142,
    height * 0.0112,
    '700',
    fontFamily
  );
  ctx.font = `700 ${clauseFont}px ${fontFamily}`;
  ctx.fillStyle = data.violationInsultOrDefamation ? RED_ACCENT : TEXT_MAIN;
  const clauseLines = wrapTextToLines(ctx, clauseText, innerW - cbSize - 18, 2);
  clauseLines.forEach((line, lIdx) => {
    ctx.fillText(line, rightEdge - cbSize - 14, opt3Y + lIdx * height * 0.022);
  });
  ctx.restore();

  // === SIGNATURE SECTION 1: الطالب (Right-aligned half-width card) ===
  const sigTopY = bodyTopY + bodyBoxH + height * 0.024;
  const colGap = width * 0.04;
  const cardW = (contentW - colGap) / 2;
  const cardH = height * 0.112;
  const rightCardX = width - marginX - cardW;
  const leftCardX = marginX;

  drawLabeledSignatureCard(
    ctx,
    rightCardX,
    sigTopY,
    cardW,
    cardH,
    'الطالب',
    data.studentName,
    height,
    fontFamily
  );

  // === SIGNATURE SECTION 2: اسم الملاحظ (Right) & رئيس لجنة النظام والمراقبة (Left) ===
  const sigRow2Y = sigTopY + cardH + height * 0.022;

  drawLabeledSignatureCard(
    ctx,
    rightCardX,
    sigRow2Y,
    cardW,
    cardH,
    'اسم الملاحظ',
    data.proctorName,
    height,
    fontFamily
  );

  drawLabeledSignatureCard(
    ctx,
    leftCardX,
    sigRow2Y,
    cardW,
    cardH,
    'رئيس لجنة النظام والمراقبة',
    data.controlHeadName,
    height,
    fontFamily
  );

  // === BOTTOM LEFT: مدير المدرسة ===
  const principalTopY = Math.min(sigRow2Y + cardH + height * 0.018, height - height * 0.135);
  const principalCenterX = leftCardX + cardW / 2;

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = PURPLE_ACCENT;
  ctx.font = `700 ${Math.round(height * 0.0165)}px ${fontFamily}`;
  ctx.fillText('مدير المدرسة', principalCenterX, principalTopY);

  const pName = toLatinDigits(data.principalName.trim() || DEFAULT_CHEATING_PRINCIPAL);
  ctx.fillStyle = NAVY_DARK;
  const pSize = fitFontSize(ctx, pName, cardW - 12, height * 0.0175, height * 0.012, '700', fontFamily);
  ctx.font = `700 ${pSize}px ${fontFamily}`;
  ctx.fillText(pName, principalCenterX, principalTopY + height * 0.028);

  // Signature / Stamp dotted line
  const lineY = principalTopY + height * 0.058;
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(principalCenterX - cardW * 0.34, lineY);
  ctx.lineTo(principalCenterX + cardW * 0.34, lineY);
  ctx.stroke();

  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `500 ${Math.round(height * 0.0118)}px ${fontFamily}`;
  ctx.fillText('التوقيع والختم', principalCenterX, lineY + height * 0.016);
  ctx.restore();

  // === OFFICIAL RCJY CROSSING LINES & FOOTER ===
  drawRcjyFormBranding(ctx, width, height, { marginX, fontFamily });
}

/**
 * Exports the Student Cheating Incident Report Form as a crisp A4 Portrait PDF.
 */
export async function exportCheatingReportPdf(
  data: CheatingReportData,
  fileName = 'نموذج_محضر_غش_طالب.pdf'
): Promise<void> {
  const logoSource = await loadRcjyLogoSourceImage();
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const offscreen = document.createElement('canvas');
  await renderCheatingReportCanvas(offscreen, data, 1950, logoSource);
  const imgData = offscreen.toDataURL('image/jpeg', 0.95);

  pdf.addImage(
    imgData,
    'JPEG',
    0,
    0,
    CHEATING_REPORT_A4_WIDTH_MM,
    CHEATING_REPORT_A4_HEIGHT_MM,
    undefined,
    'FAST'
  );

  pdf.save(fileName);
}
