import { jsPDF } from 'jspdf';
import { getActiveArabicFontFamily } from './brandFont';
import { toLatinDigits } from './digits';
import { loadRcjyLogoSourceImage } from './questionsSubmissionPdf';

export const QUESTION_ERROR_A4_WIDTH_MM = 210;
export const QUESTION_ERROR_A4_HEIGHT_MM = 297;

export interface QuestionErrorRow {
  id: string;
  questionNumber: string;
  itemLabel: string;
  errorDescription: string;
  allocatedGrade: string;
}

export interface GradeRedistributionRow {
  id: string;
  questionNumber: string;
  itemLabel: string;
  previousGrade: string;
  currentGrade: string;
}

export interface QuestionErrorReportData {
  subject: string;
  gradeLabel: string;
  semester: string;
  academicYear: string;
  errorRows: QuestionErrorRow[];
  decisionGiftGrade: boolean;
  decisionRedistribute: boolean;
  redistributionRows: GradeRedistributionRow[];
  subjectTeacherName: string;
  controlCommitteeName: string;
  vicePrincipalName: string;
  principalName: string;
}

export const DEFAULT_ERROR_CONTROL_NAME = 'حسن محمد الزهراني';
export const DEFAULT_ERROR_PRINCIPAL_NAME = 'عبدالعزيز بن محمد الشهري';

export function createDefaultErrorRows(count = 3): QuestionErrorRow[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `err-${idx + 1}`,
    questionNumber: '',
    itemLabel: '',
    errorDescription: '',
    allocatedGrade: '',
  }));
}

export function createDefaultRedistributionRows(count = 3): GradeRedistributionRow[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `red-${idx + 1}`,
    questionNumber: '',
    itemLabel: '',
    previousGrade: '',
    currentGrade: '',
  }));
}

export function createDefaultQuestionErrorReportData(
  overrides?: Partial<QuestionErrorReportData>
): QuestionErrorReportData {
  return {
    subject: '',
    gradeLabel: '',
    semester: 'الثاني',
    academicYear: '1447',
    errorRows: createDefaultErrorRows(3),
    decisionGiftGrade: false,
    decisionRedistribute: false,
    redistributionRows: createDefaultRedistributionRows(3),
    subjectTeacherName: '',
    controlCommitteeName: DEFAULT_ERROR_CONTROL_NAME,
    vicePrincipalName: '',
    principalName: DEFAULT_ERROR_PRINCIPAL_NAME,
    ...overrides,
  };
}

export function createBlankQuestionErrorReportData(
  controlCommitteeName = DEFAULT_ERROR_CONTROL_NAME,
  vicePrincipalName = '',
  principalName = DEFAULT_ERROR_PRINCIPAL_NAME
): QuestionErrorReportData {
  return {
    subject: '',
    gradeLabel: '',
    semester: '',
    academicYear: '',
    errorRows: createDefaultErrorRows(3),
    decisionGiftGrade: false,
    decisionRedistribute: false,
    redistributionRows: createDefaultRedistributionRows(3),
    subjectTeacherName: '',
    controlCommitteeName,
    vicePrincipalName,
    principalName,
  };
}

const NAVY_DARK = '#17365D';
const NAVY_HEADER_BG = '#1B3A63';
const ROW_ALT_BG = '#F8FAFC';
const BORDER_COLOR = '#94A3B8';
const TEXT_MAIN = '#0F172A';
const TEXT_MUTED = '#475569';
const PURPLE_ACCENT = '#7030A0';
const AMBER_ACCENT = '#B45309';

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
  accentColor = NAVY_DARK
) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, size * 0.18);
  ctx.fillStyle = checked ? '#FEF3C7' : '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = checked ? accentColor : NAVY_DARK;
  ctx.lineWidth = Math.max(1.5, size * 0.08);
  ctx.stroke();

  if (checked) {
    ctx.beginPath();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = Math.max(2.3, size * 0.14);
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
 * Renders one A4 Portrait page of "نموذج محضر حدوث خطأ في الأسئلة".
 */
export async function renderQuestionErrorReportCanvas(
  canvas: HTMLCanvasElement,
  data: QuestionErrorReportData,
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

  const aspect = QUESTION_ERROR_A4_HEIGHT_MM / QUESTION_ERROR_A4_WIDTH_MM;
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

  const marginX = width * 0.055;
  const marginTop = height * 0.032;
  const contentW = width - marginX * 2;

  // === TOP OFFICIAL HEADER ===
  const headerH = height * 0.086;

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

  const titleBoxW = contentW * 0.50;
  const titleBoxH = headerH * 0.64;
  const titleBoxX = marginX;
  const titleBoxY = marginTop + (headerH - titleBoxH) * 0.45;

  ctx.beginPath();
  ctx.roundRect(titleBoxX, titleBoxY, titleBoxW, titleBoxH, 12);
  ctx.fillStyle = '#FFFBEB';
  ctx.fill();
  ctx.strokeStyle = AMBER_ACCENT;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = AMBER_ACCENT;
  const titleSize = fitFontSize(
    ctx,
    'نموذج محضر حدوث خطأ في الأسئلة',
    titleBoxW - 24,
    height * 0.0195,
    height * 0.013,
    '700',
    fontFamily
  );
  ctx.font = `700 ${titleSize}px ${fontFamily}`;
  ctx.fillText(
    'نموذج محضر حدوث خطأ في الأسئلة',
    titleBoxX + titleBoxW / 2,
    titleBoxY + titleBoxH * 0.52
  );
  ctx.restore();

  // Header divider line
  const ruleY = marginTop + headerH + height * 0.012;
  ctx.save();
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = Math.max(2, height * 0.0014);
  ctx.beginPath();
  ctx.moveTo(marginX, ruleY);
  ctx.lineTo(width - marginX, ruleY);
  ctx.stroke();
  ctx.restore();

  // === OPENING STATEMENT WITH FILLABLE BLANKS ===
  const introTopY = ruleY + height * 0.024;
  const subjectText = toLatinDigits(data.subject.trim()) || '............................';
  const gradeText = toLatinDigits(data.gradeLabel.trim()) || '......................';
  const semesterText = toLatinDigits(data.semester.trim()) || '.............';
  const yearClean = toLatinDigits(data.academicYear.trim()).replace(/هـ$/u, '').trim();
  const yearText = yearClean ? `${yearClean} هـ` : '................ هـ';

  const introSentence = `نحن - الموقعين - أدناه بعد الاطلاع على أسئلة مادة ${subjectText} للصف ${gradeText} للفصل الدراسي ${semesterText} من العام ${yearText} تبين وجود خطأ في الأسئلة على النحو الآتي :`;

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = TEXT_MAIN;
  const introFont = Math.round(height * 0.0155);
  ctx.font = `700 ${introFont}px ${fontFamily}`;
  const introLines = wrapTextToLines(ctx, introSentence, contentW, 3);
  const introStepY = height * 0.028;
  introLines.forEach((line, idx) => {
    ctx.fillText(line, width - marginX, introTopY + idx * introStepY);
  });
  ctx.restore();

  // === TABLE 1: رقم السؤال | الفقرة | الخطأ | الدرجة المخصصة ===
  const t1TopY = introTopY + Math.max(2, introLines.length) * introStepY + height * 0.008;
  const t1HdrH = height * 0.036;
  const errRows =
    data.errorRows.length > 0 ? data.errorRows : createDefaultErrorRows(3);
  const t1MaxBodyH = height * 0.160;
  const t1RowH = Math.min(height * 0.042, t1MaxBodyH / Math.max(3, errRows.length));

  const t1Cols = [
    { key: 'qNum', label: 'رقم السؤال', ratio: 0.16, align: 'center' as const },
    { key: 'item', label: 'الفقرة', ratio: 0.15, align: 'center' as const },
    { key: 'err', label: 'الخطأ', ratio: 0.51, align: 'right' as const },
    { key: 'grade', label: 'الدرجة المخصصة', ratio: 0.18, align: 'center' as const },
  ];

  const t1Edges: Array<{ key: string; label: string; x: number; w: number; align: 'center' | 'right' }> = [];
  let t1Right = width - marginX;
  for (const c of t1Cols) {
    const w = contentW * c.ratio;
    const x = t1Right - w;
    t1Edges.push({ ...c, x, w });
    t1Right = x;
  }

  ctx.save();
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(marginX, t1TopY, contentW, t1HdrH);
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(height * 0.0145)}px ${fontFamily}`;

  t1Edges.forEach((col, idx) => {
    ctx.fillText(col.label, col.x + col.w / 2, t1TopY + t1HdrH * 0.52);
    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(col.x + col.w, t1TopY);
      ctx.lineTo(col.x + col.w, t1TopY + t1HdrH);
      ctx.stroke();
    }
  });

  errRows.forEach((row, rIdx) => {
    const ry = t1TopY + t1HdrH + rIdx * t1RowH;
    const midY = ry + t1RowH * 0.52;
    ctx.fillStyle = rIdx % 2 === 1 ? ROW_ALT_BG : '#FFFFFF';
    ctx.fillRect(marginX, ry, contentW, t1RowH);

    ctx.strokeStyle = BORDER_COLOR;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(marginX, ry + t1RowH);
    ctx.lineTo(width - marginX, ry + t1RowH);
    ctx.stroke();

    t1Edges.forEach((col, cIdx) => {
      if (cIdx > 0) {
        ctx.strokeStyle = BORDER_COLOR;
        ctx.beginPath();
        ctx.moveTo(col.x + col.w, ry);
        ctx.lineTo(col.x + col.w, ry + t1RowH);
        ctx.stroke();
      }
      let val = '';
      if (col.key === 'qNum') val = toLatinDigits(row.questionNumber.trim());
      else if (col.key === 'item') val = toLatinDigits(row.itemLabel.trim());
      else if (col.key === 'err') val = toLatinDigits(row.errorDescription.trim());
      else if (col.key === 'grade') val = toLatinDigits(row.allocatedGrade.trim());

      if (val) {
        ctx.fillStyle = TEXT_MAIN;
        const pad = 14;
        const fSize = fitFontSize(
          ctx,
          val,
          col.w - pad * 2,
          height * 0.014,
          height * 0.010,
          '600',
          fontFamily
        );
        ctx.font = `600 ${fSize}px ${fontFamily}`;
        if (col.align === 'right') {
          ctx.textAlign = 'right';
          ctx.fillText(val, col.x + col.w - pad, midY);
        } else {
          ctx.textAlign = 'center';
          ctx.fillText(val, col.x + col.w / 2, midY);
        }
      }
    });
  });

  const t1BottomY = t1TopY + t1HdrH + errRows.length * t1RowH;
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, t1TopY, contentW, t1BottomY - t1TopY);
  ctx.restore();

  // === COMMITTEE DECISION SECTION ===
  const decTopY = t1BottomY + height * 0.022;
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.015)}px ${fontFamily}`;
  ctx.fillText(
    'وبناءً على ما ورد في دليل أنظمة وتعليمات الاختبارات في مراحل التعليم العام فقد رأت اللجنة :',
    width - marginX,
    decTopY
  );

  const cbSize = height * 0.0195;
  const opt1Y = decTopY + height * 0.031;
  drawCheckbox(
    ctx,
    data.decisionGiftGrade,
    width - marginX - cbSize - 8,
    opt1Y - cbSize / 2,
    cbSize,
    AMBER_ACCENT
  );
  ctx.fillStyle = data.decisionGiftGrade ? AMBER_ACCENT : TEXT_MAIN;
  ctx.font = `700 ${Math.round(height * 0.0145)}px ${fontFamily}`;
  ctx.fillText('إهداء درجة السؤال لجميع الطلاب .', width - marginX - cbSize - 22, opt1Y);

  const opt2Y = opt1Y + height * 0.031;
  drawCheckbox(
    ctx,
    data.decisionRedistribute,
    width - marginX - cbSize - 8,
    opt2Y - cbSize / 2,
    cbSize,
    AMBER_ACCENT
  );
  ctx.fillStyle = data.decisionRedistribute ? AMBER_ACCENT : TEXT_MAIN;
  const opt2Text =
    'الإبقاء على الفقرة الخاطئة ، وتوزيع درجتها على إحدى فقرات الأسئلة على النحو الآتي :';
  const opt2Font = fitFontSize(
    ctx,
    opt2Text,
    contentW - cbSize - 32,
    height * 0.0145,
    height * 0.0112,
    '700',
    fontFamily
  );
  ctx.font = `700 ${opt2Font}px ${fontFamily}`;
  ctx.fillText(opt2Text, width - marginX - cbSize - 22, opt2Y);
  ctx.restore();

  // === TABLE 2: رقم السؤال | الفقرة | الدرجة السابقة | الدرجة الحالية ===
  const t2TopY = opt2Y + height * 0.022;
  const t2HdrH = height * 0.036;
  const redRows =
    data.redistributionRows.length > 0
      ? data.redistributionRows
      : createDefaultRedistributionRows(3);
  const t2MaxBodyH = height * 0.145;
  const t2RowH = Math.min(height * 0.040, t2MaxBodyH / Math.max(3, redRows.length));

  const t2Cols = [
    { key: 'qNum', label: 'رقم السؤال', ratio: 0.25 },
    { key: 'item', label: 'الفقرة', ratio: 0.25 },
    { key: 'prev', label: 'الدرجة السابقة', ratio: 0.25 },
    { key: 'curr', label: 'الدرجة الحالية', ratio: 0.25 },
  ];

  const t2Edges: Array<{ key: string; label: string; x: number; w: number }> = [];
  let t2Right = width - marginX;
  for (const c of t2Cols) {
    const w = contentW * c.ratio;
    const x = t2Right - w;
    t2Edges.push({ ...c, x, w });
    t2Right = x;
  }

  ctx.save();
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(marginX, t2TopY, contentW, t2HdrH);
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(height * 0.0145)}px ${fontFamily}`;

  t2Edges.forEach((col, idx) => {
    ctx.fillText(col.label, col.x + col.w / 2, t2TopY + t2HdrH * 0.52);
    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(col.x + col.w, t2TopY);
      ctx.lineTo(col.x + col.w, t2TopY + t2HdrH);
      ctx.stroke();
    }
  });

  redRows.forEach((row, rIdx) => {
    const ry = t2TopY + t2HdrH + rIdx * t2RowH;
    const midY = ry + t2RowH * 0.52;
    ctx.fillStyle = rIdx % 2 === 1 ? ROW_ALT_BG : '#FFFFFF';
    ctx.fillRect(marginX, ry, contentW, t2RowH);

    ctx.strokeStyle = BORDER_COLOR;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(marginX, ry + t2RowH);
    ctx.lineTo(width - marginX, ry + t2RowH);
    ctx.stroke();

    t2Edges.forEach((col, cIdx) => {
      if (cIdx > 0) {
        ctx.strokeStyle = BORDER_COLOR;
        ctx.beginPath();
        ctx.moveTo(col.x + col.w, ry);
        ctx.lineTo(col.x + col.w, ry + t2RowH);
        ctx.stroke();
      }
      let val = '';
      if (col.key === 'qNum') val = toLatinDigits(row.questionNumber.trim());
      else if (col.key === 'item') val = toLatinDigits(row.itemLabel.trim());
      else if (col.key === 'prev') val = toLatinDigits(row.previousGrade.trim());
      else if (col.key === 'curr') val = toLatinDigits(row.currentGrade.trim());

      if (val) {
        ctx.fillStyle = TEXT_MAIN;
        const fSize = fitFontSize(
          ctx,
          val,
          col.w - 20,
          height * 0.0145,
          height * 0.0105,
          '700',
          fontFamily
        );
        ctx.font = `700 ${fSize}px ${fontFamily}`;
        ctx.fillText(val, col.x + col.w / 2, midY);
      }
    });
  });

  const t2BottomY = t2TopY + t2HdrH + redRows.length * t2RowH;
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, t2TopY, contentW, t2BottomY - t2TopY);
  ctx.restore();

  // === CLOSING PHRASE & COMMITTEE MEMBERS SIGNATURES ===
  const sigTableH = height * 0.158;
  const sigHdrH = height * 0.035;
  const sigRowH = (sigTableH - sigHdrH) / 3;
  const sigTopY = t2BottomY + height * 0.042;

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.015)}px ${fontFamily}`;
  ctx.fillText('وعلى ذلك جرى التوقيع .', width / 2, sigTopY - height * 0.020);
  ctx.restore();

  const sigRows = [
    { label: 'اسم معلم المادة', name: toLatinDigits(data.subjectTeacherName.trim()) },
    { label: 'لجنة الكنترول', name: toLatinDigits(data.controlCommitteeName.trim()) },
    { label: 'وكيل المدرسة', name: toLatinDigits(data.vicePrincipalName.trim()) },
  ];

  // Columns RTL: Role Label (24%) | Name (36%) | "التوقيع" label (13%) | Signature blank (27%)
  const sigColRatios = [0.24, 0.36, 0.13, 0.27];
  const sigColRects: Array<{ x: number; w: number }> = [];
  let sigRight = width - marginX;
  for (const r of sigColRatios) {
    const w = contentW * r;
    const x = sigRight - w;
    sigColRects.push({ x, w });
    sigRight = x;
  }

  ctx.save();
  // Header bar: أعضاء اللجنة
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(marginX, sigTopY, contentW, sigHdrH);
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(height * 0.015)}px ${fontFamily}`;
  ctx.fillText('أعضاء اللجنة', width / 2, sigTopY + sigHdrH * 0.52);

  sigRows.forEach((row, rIdx) => {
    const ry = sigTopY + sigHdrH + rIdx * sigRowH;
    const midY = ry + sigRowH * 0.52;

    // Role label cell
    ctx.fillStyle = ROW_ALT_BG;
    ctx.fillRect(sigColRects[0].x, ry, sigColRects[0].w, sigRowH);
    // Name cell
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(sigColRects[1].x, ry, sigColRects[1].w, sigRowH);
    // Signature label cell
    ctx.fillStyle = ROW_ALT_BG;
    ctx.fillRect(sigColRects[2].x, ry, sigColRects[2].w, sigRowH);
    // Signature blank cell
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(sigColRects[3].x, ry, sigColRects[3].w, sigRowH);

    // Row divider
    ctx.strokeStyle = BORDER_COLOR;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(marginX, ry + sigRowH);
    ctx.lineTo(width - marginX, ry + sigRowH);
    ctx.stroke();

    // Vertical dividers
    for (let c = 1; c < sigColRects.length; c++) {
      ctx.beginPath();
      ctx.moveTo(sigColRects[c].x + sigColRects[c].w, ry);
      ctx.lineTo(sigColRects[c].x + sigColRects[c].w, ry + sigRowH);
      ctx.stroke();
    }

    // Role text
    ctx.fillStyle = NAVY_DARK;
    ctx.textAlign = 'center';
    ctx.font = `700 ${Math.round(height * 0.0138)}px ${fontFamily}`;
    ctx.fillText(row.label, sigColRects[0].x + sigColRects[0].w / 2, midY);

    // Name text
    if (row.name) {
      ctx.fillStyle = TEXT_MAIN;
      ctx.textAlign = 'right';
      const fSize = fitFontSize(
        ctx,
        row.name,
        sigColRects[1].w - 24,
        height * 0.0145,
        height * 0.0102,
        '700',
        fontFamily
      );
      ctx.font = `700 ${fSize}px ${fontFamily}`;
      ctx.fillText(row.name, sigColRects[1].x + sigColRects[1].w - 14, midY);
    }

    // "التوقيع" label
    ctx.fillStyle = NAVY_DARK;
    ctx.textAlign = 'center';
    ctx.font = `700 ${Math.round(height * 0.0135)}px ${fontFamily}`;
    ctx.fillText('التوقيع', sigColRects[2].x + sigColRects[2].w / 2, midY);
  });

  // Outer border
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, sigTopY, contentW, sigTableH);
  ctx.restore();

  // === BOTTOM LEFT: يعتمد مدير المدرسة (عبدالعزيز بن محمد الشهري) ===
  const principalBlockW = contentW * 0.44;
  const principalCenterX = marginX + principalBlockW / 2;
  const principalTopY = Math.max(
    sigTopY + sigTableH + height * 0.026,
    height - height * 0.118
  );

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = PURPLE_ACCENT;
  ctx.font = `700 ${Math.round(height * 0.0158)}px ${fontFamily}`;
  ctx.fillText('يعتمد   مدير المدرسة', principalCenterX, principalTopY);

  const pName = toLatinDigits(data.principalName.trim() || DEFAULT_ERROR_PRINCIPAL_NAME);
  ctx.fillStyle = NAVY_DARK;
  const pSize = fitFontSize(
    ctx,
    pName,
    principalBlockW - 12,
    height * 0.0168,
    height * 0.0115,
    '700',
    fontFamily
  );
  ctx.font = `700 ${pSize}px ${fontFamily}`;
  ctx.fillText(pName, principalCenterX, principalTopY + height * 0.031);

  const sigLineY = principalTopY + height * 0.064;
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(principalCenterX - principalBlockW * 0.34, sigLineY);
  ctx.lineTo(principalCenterX + principalBlockW * 0.34, sigLineY);
  ctx.stroke();

  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `500 ${Math.round(height * 0.0115)}px ${fontFamily}`;
  ctx.fillText('التوقيع والختم', principalCenterX, sigLineY + height * 0.016);
  ctx.restore();
}

/**
 * Exports the Question Error Report Form as a crisp A4 Portrait PDF.
 */
export async function exportQuestionErrorReportPdf(
  data: QuestionErrorReportData,
  fileName = 'محضر_حدوث_خطأ_في_الأسئلة.pdf'
): Promise<void> {
  const logoSource = await loadRcjyLogoSourceImage();
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const offscreen = document.createElement('canvas');
  await renderQuestionErrorReportCanvas(offscreen, data, 1950, logoSource);
  const imgData = offscreen.toDataURL('image/jpeg', 0.95);

  pdf.addImage(
    imgData,
    'JPEG',
    0,
    0,
    QUESTION_ERROR_A4_WIDTH_MM,
    QUESTION_ERROR_A4_HEIGHT_MM,
    undefined,
    'FAST'
  );

  pdf.save(fileName);
}
