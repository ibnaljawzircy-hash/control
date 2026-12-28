import { jsPDF } from 'jspdf';
import { getActiveArabicFontFamily } from './brandFont';
import { toLatinDigits } from './digits';
import { loadRcjyLogoSourceImage } from './questionsSubmissionPdf';
import { drawRcjyFormBranding, drawRcjyLogoInBox } from './rcjyBrand';

export const ABSENCE_REPORT_A4_WIDTH_MM = 210;
export const ABSENCE_REPORT_A4_HEIGHT_MM = 297;

export type AbsenceSemesterChoice = 'none' | 'first' | 'second' | 'third';
export type AbsenceRoundChoice = 'none' | 'first' | 'second';
export type CallStatusChoice = 'none' | 'done' | 'not_done';
export type CallResultChoice = 'none' | 'answered' | 'no_answer';
export type AttendanceOutcomeChoice = 'none' | 'attended' | 'did_not_attend';

export interface AbsenteeCallRow {
  id: string;
  studentName: string;
  phone: string;
  callStatus: CallStatusChoice;
  callTime: string;
  callResult: CallResultChoice;
  outcome: AttendanceOutcomeChoice;
}

export interface CommitteeStatCell {
  committeeNumber: string;
  registeredCount: string;
  absentCount?: string;
}

export interface AttendanceAbsenceReportData {
  dayName: string;
  dateText: string;
  examTypeFinal: boolean;
  semester: AbsenceSemesterChoice;
  round: AbsenceRoundChoice;
  period1Subject: string;
  period1AbsenceCount: string;
  period1Proctor: string;
  period2Subject: string;
  period2AbsenceCount: string;
  period2Proctor: string;
  callRows: AbsenteeCallRow[];
  statsGradeLabel: string;
  committeeStats: CommitteeStatCell[];
  controlSupervisorName: string;
  callerName: string;
  controlHeadName: string;
  principalName: string;
}

export const DEFAULT_ABSENCE_CONTROL_HEAD = '';
export const DEFAULT_ABSENCE_PRINCIPAL = 'عبدالعزيز بن محمد الشهري';

export function createDefaultAbsenteeCallRows(count = 10): AbsenteeCallRow[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `abs-row-${idx + 1}`,
    studentName: '',
    phone: '',
    callStatus: 'none',
    callTime: '',
    callResult: 'none',
    outcome: 'none',
  }));
}

export function createDefaultCommitteeStats(count = 11): CommitteeStatCell[] {
  return Array.from({ length: count }, (_, idx) => ({
    committeeNumber: String(idx + 1),
    registeredCount: '',
  }));
}

export function createDefaultAttendanceAbsenceReportData(
  overrides?: Partial<AttendanceAbsenceReportData>
): AttendanceAbsenceReportData {
  return {
    dayName: '',
    dateText: '',
    examTypeFinal: true,
    semester: 'second',
    round: 'first',
    period1Subject: '',
    period1AbsenceCount: '',
    period1Proctor: '',
    period2Subject: '',
    period2AbsenceCount: '',
    period2Proctor: '',
    callRows: createDefaultAbsenteeCallRows(10),
    statsGradeLabel: '',
    committeeStats: createDefaultCommitteeStats(11),
    controlSupervisorName: '',
    callerName: '',
    controlHeadName: DEFAULT_ABSENCE_CONTROL_HEAD,
    principalName: DEFAULT_ABSENCE_PRINCIPAL,
    ...overrides,
  };
}

export function createBlankAttendanceAbsenceReportData(
  controlHeadName = DEFAULT_ABSENCE_CONTROL_HEAD,
  principalName = DEFAULT_ABSENCE_PRINCIPAL
): AttendanceAbsenceReportData {
  return {
    dayName: '',
    dateText: '',
    examTypeFinal: false,
    semester: 'none',
    round: 'none',
    period1Subject: '',
    period1AbsenceCount: '',
    period1Proctor: '',
    period2Subject: '',
    period2AbsenceCount: '',
    period2Proctor: '',
    callRows: createDefaultAbsenteeCallRows(10),
    statsGradeLabel: '',
    committeeStats: createDefaultCommitteeStats(11),
    controlSupervisorName: '',
    callerName: '',
    controlHeadName,
    principalName,
  };
}

const NAVY_DARK = '#17365D';
const NAVY_HEADER_BG = '#1B3A63';
const SUB_HEADER_BG = '#E2E8F0';
const SOFT_BG = '#F8FAFC';
const BORDER_COLOR = '#94A3B8';
const TEXT_MAIN = '#0F172A';
const TEXT_MUTED = '#475569';
const PURPLE_ACCENT = '#7030A0';
const INDIGO_ACCENT = '#3730A3';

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
  ctx.fillStyle = checked ? '#EEF2FF' : '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = checked ? accentColor : NAVY_DARK;
  ctx.lineWidth = Math.max(1.2, size * 0.08);
  ctx.stroke();

  if (checked) {
    ctx.beginPath();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = Math.max(1.9, size * 0.15);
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
 * Renders one A4 Portrait page of "تقرير عن حضور وغياب الطلاب أثناء الاختبارات".
 */
export async function renderAttendanceAbsenceReportCanvas(
  canvas: HTMLCanvasElement,
  data: AttendanceAbsenceReportData,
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

  const aspect = ABSENCE_REPORT_A4_HEIGHT_MM / ABSENCE_REPORT_A4_WIDTH_MM;
  const width = Math.round(targetWidthPx);
  const height = Math.round(width * aspect);

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const fontFamily = getActiveArabicFontFamily();

  // White A4 Portrait background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const marginX = width * 0.04;
  const marginTop = height * 0.022;
  const contentW = width - marginX * 2;

  // === TOP OFFICIAL HEADER ===
  const headerH = height * 0.068;

  drawRcjyLogoInBox(
    ctx,
    logoSource,
    width - marginX - contentW * 0.40,
    marginTop + headerH * 0.08,
    contentW * 0.40,
    headerH * 0.84,
    'right'
  );

  // Title Badge on Left
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const titleBoxW = contentW * 0.56;
  const titleBoxH = headerH * 0.68;
  const titleBoxX = marginX;
  const titleBoxY = marginTop + (headerH - titleBoxH) * 0.45;

  ctx.beginPath();
  ctx.roundRect(titleBoxX, titleBoxY, titleBoxW, titleBoxH, 10);
  ctx.fillStyle = '#EEF2FF';
  ctx.fill();
  ctx.strokeStyle = INDIGO_ACCENT;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = INDIGO_ACCENT;
  const titleText = 'تقرير عن حضور وغياب الطلاب أثناء الاختبارات';
  const titleFont = fitFontSize(
    ctx,
    titleText,
    titleBoxW - 20,
    height * 0.0175,
    height * 0.0115,
    '700',
    fontFamily
  );
  ctx.font = `700 ${titleFont}px ${fontFamily}`;
  ctx.fillText(titleText, titleBoxX + titleBoxW / 2, titleBoxY + titleBoxH * 0.52);
  ctx.restore();

  const ruleY = marginTop + headerH + height * 0.008;
  ctx.save();
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = Math.max(1.8, height * 0.0012);
  ctx.beginPath();
  ctx.moveTo(marginX, ruleY);
  ctx.lineTo(width - marginX, ruleY);
  ctx.stroke();
  ctx.restore();

  // === TABLE 1: اليوم | التاريخ | نوع الاختبار | الفصل الدراسي | الدور ===
  const t1TopY = ruleY + height * 0.010;
  const t1HdrH = height * 0.027;
  const t1ValH = height * 0.032;
  const t1Specs = [
    { key: 'day', label: 'اليوم', ratio: 0.14 },
    { key: 'date', label: 'التاريخ', ratio: 0.19 },
    { key: 'examType', label: 'نوع الاختبار', ratio: 0.14 },
    { key: 'semester', label: 'الفصل الدراسي', ratio: 0.31 },
    { key: 'round', label: 'الدور', ratio: 0.22 },
  ];

  ctx.save();
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(marginX, t1TopY, contentW, t1HdrH);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(marginX, t1TopY + t1HdrH, contentW, t1ValH);

  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';

  let t1Right = width - marginX;
  const miniCb = height * 0.0125;

  t1Specs.forEach((col, idx) => {
    const w = contentW * col.ratio;
    const x = t1Right - w;
    const cx = x + w / 2;
    const valMidY = t1TopY + t1HdrH + t1ValH * 0.52;

    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.1;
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

    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(height * 0.0122)}px ${fontFamily}`;
    ctx.fillText(col.label, cx, t1TopY + t1HdrH * 0.52);

    if (col.key === 'day') {
      const val = toLatinDigits(data.dayName.trim());
      if (val) {
        ctx.fillStyle = TEXT_MAIN;
        ctx.font = `700 ${fitFontSize(ctx, val, w - 10, height * 0.0125, height * 0.009, '700', fontFamily)}px ${fontFamily}`;
        ctx.fillText(val, cx, valMidY);
      }
    } else if (col.key === 'date') {
      const val = toLatinDigits(data.dateText.trim());
      if (val) {
        ctx.fillStyle = TEXT_MAIN;
        ctx.font = `700 ${fitFontSize(ctx, val, w - 10, height * 0.0125, height * 0.009, '700', fontFamily)}px ${fontFamily}`;
        ctx.fillText(val, cx, valMidY);
      }
    } else if (col.key === 'examType') {
      ctx.textAlign = 'right';
      ctx.font = `700 ${Math.round(height * 0.0118)}px ${fontFamily}`;
      const cbX = t1Right - w * 0.24 - miniCb;
      drawCheckbox(ctx, data.examTypeFinal, cbX, valMidY - miniCb / 2, miniCb, INDIGO_ACCENT);
      ctx.fillStyle = data.examTypeFinal ? INDIGO_ACCENT : TEXT_MAIN;
      ctx.fillText('نهائي', cbX - 6, valMidY);
    } else if (col.key === 'semester') {
      const opts: Array<{ id: AbsenceSemesterChoice; label: string }> = [
        { id: 'first', label: 'الأول' },
        { id: 'second', label: 'الثاني' },
        { id: 'third', label: 'الثالث' },
      ];
      const segW = w / 3;
      ctx.textAlign = 'right';
      ctx.font = `700 ${Math.round(height * 0.0115)}px ${fontFamily}`;
      opts.forEach((opt, oIdx) => {
        const segRight = t1Right - segW * oIdx;
        const cbX = segRight - 10 - miniCb;
        const checked = data.semester === opt.id;
        drawCheckbox(ctx, checked, cbX, valMidY - miniCb / 2, miniCb, INDIGO_ACCENT);
        ctx.fillStyle = checked ? INDIGO_ACCENT : TEXT_MAIN;
        ctx.fillText(opt.label, cbX - 5, valMidY);
      });
    } else if (col.key === 'round') {
      const opts: Array<{ id: AbsenceRoundChoice; label: string }> = [
        { id: 'first', label: 'الأول' },
        { id: 'second', label: 'الثاني' },
      ];
      const segW = w / 2;
      ctx.textAlign = 'right';
      ctx.font = `700 ${Math.round(height * 0.0115)}px ${fontFamily}`;
      opts.forEach((opt, oIdx) => {
        const segRight = t1Right - segW * oIdx;
        const cbX = segRight - 12 - miniCb;
        const checked = data.round === opt.id;
        drawCheckbox(ctx, checked, cbX, valMidY - miniCb / 2, miniCb, INDIGO_ACCENT);
        ctx.fillStyle = checked ? INDIGO_ACCENT : TEXT_MAIN;
        ctx.fillText(opt.label, cbX - 5, valMidY);
      });
    }

    t1Right = x;
  });

  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(marginX, t1TopY, contentW, t1HdrH + t1ValH);
  ctx.restore();

  // === TABLE 2: الفترة الأولى (Right) | الفترة الثانية (Left) ===
  const t2TopY = t1TopY + t1HdrH + t1ValH + height * 0.010;
  const t2Gap = width * 0.016;
  const halfTblW = (contentW - t2Gap) / 2;
  const t2GrpH = height * 0.024;
  const t2SubH = height * 0.023;
  const t2ValH = height * 0.032;
  const t2TotalH = t2GrpH + t2SubH + t2ValH;

  const drawPeriodBox = (
    x: number,
    title: string,
    subject: string,
    absenceCount: string,
    proctor: string
  ) => {
    ctx.save();
    ctx.fillStyle = NAVY_HEADER_BG;
    ctx.fillRect(x, t2TopY, halfTblW, t2GrpH);
    ctx.fillStyle = SUB_HEADER_BG;
    ctx.fillRect(x, t2TopY + t2GrpH, halfTblW, t2SubH);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, t2TopY + t2GrpH + t2SubH, halfTblW, t2ValH);

    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(height * 0.0122)}px ${fontFamily}`;
    ctx.fillText(title, x + halfTblW / 2, t2TopY + t2GrpH * 0.52);

    const subCols = [
      { label: 'المادة', val: toLatinDigits(subject.trim()), ratio: 0.28 },
      { label: 'عدد الغياب', val: toLatinDigits(absenceCount.trim()), ratio: 0.20 },
      { label: 'اسم الملاحظ', val: toLatinDigits(proctor.trim()), ratio: 0.32 },
      { label: 'التوقيع', val: '', ratio: 0.20 },
    ];

    let cr = x + halfTblW;
    subCols.forEach((sc, idx) => {
      const cw = halfTblW * sc.ratio;
      const cx = cr - cw;
      if (idx > 0) {
        ctx.strokeStyle = BORDER_COLOR;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(cr, t2TopY + t2GrpH);
        ctx.lineTo(cr, t2TopY + t2TotalH);
        ctx.stroke();
      }
      ctx.fillStyle = NAVY_DARK;
      ctx.font = `700 ${Math.round(height * 0.0108)}px ${fontFamily}`;
      ctx.fillText(sc.label, cx + cw / 2, t2TopY + t2GrpH + t2SubH * 0.52);

      if (sc.val) {
        ctx.fillStyle = TEXT_MAIN;
        const fSize = fitFontSize(ctx, sc.val, cw - 8, height * 0.0118, height * 0.0085, '700', fontFamily);
        ctx.font = `700 ${fSize}px ${fontFamily}`;
        ctx.fillText(sc.val, cx + cw / 2, t2TopY + t2GrpH + t2SubH + t2ValH * 0.52);
      }
      cr = cx;
    });

    ctx.strokeStyle = BORDER_COLOR;
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(x, t2TopY + t2GrpH + t2SubH);
    ctx.lineTo(x + halfTblW, t2TopY + t2GrpH + t2SubH);
    ctx.stroke();

    ctx.strokeStyle = NAVY_DARK;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, t2TopY, halfTblW, t2TotalH);
    ctx.restore();
  };

  // Period 1 on Right, Period 2 on Left
  drawPeriodBox(
    width - marginX - halfTblW,
    'الفترة الأولى',
    data.period1Subject,
    data.period1AbsenceCount,
    data.period1Proctor
  );
  drawPeriodBox(
    marginX,
    'الفترة الثانية',
    data.period2Subject,
    data.period2AbsenceCount,
    data.period2Proctor
  );

  // === TABLE 3: الاتصال بالطلاب الغائبين (10 rows) ===
  const t3TitleY = t2TopY + t2TotalH + height * 0.017;
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.0142)}px ${fontFamily}`;
  ctx.fillText('الاتصال بالطلاب الغائبين', width / 2, t3TitleY);
  ctx.restore();

  const t3TopY = t3TitleY + height * 0.013;
  const t3HdrH = height * 0.027;
  const rows =
    data.callRows.length > 0 ? data.callRows.slice(0, 10) : createDefaultAbsenteeCallRows(10);
  const t3RowH = height * 0.0355;

  // 7 columns RTL: م (4.5%) | اسم الطالب (25%) | رقم الهاتف (15.5%) | الاتصال (13.5%) | الساعة (10.5%) | نتيجة الاتصال (15.5%) | الحالة (15.5%)
  const t3Cols = [
    { key: 'idx', label: 'م', ratio: 0.045 },
    { key: 'student', label: 'اسم الطالب', ratio: 0.250 },
    { key: 'phone', label: 'رقم الهاتف', ratio: 0.155 },
    { key: 'callStatus', label: 'الاتصال', ratio: 0.135 },
    { key: 'time', label: 'الساعة', ratio: 0.105 },
    { key: 'result', label: 'نتيجة الاتصال', ratio: 0.155 },
    { key: 'outcome', label: 'الحالة', ratio: 0.155 },
  ];

  const t3Edges: Array<{ key: string; label: string; x: number; w: number }> = [];
  let t3Right = width - marginX;
  for (const c of t3Cols) {
    const w = contentW * c.ratio;
    const x = t3Right - w;
    t3Edges.push({ ...c, x, w });
    t3Right = x;
  }

  ctx.save();
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(marginX, t3TopY, contentW, t3HdrH);
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(height * 0.012)}px ${fontFamily}`;

  t3Edges.forEach((col, idx) => {
    ctx.fillText(col.label, col.x + col.w / 2, t3TopY + t3HdrH * 0.52);
    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(col.x + col.w, t3TopY);
      ctx.lineTo(col.x + col.w, t3TopY + t3HdrH);
      ctx.stroke();
    }
  });

  const cellCb = height * 0.011;
  const drawStackedChoiceCell = (
    colX: number,
    colW: number,
    rowY: number,
    topLabel: string,
    topChecked: boolean,
    botLabel: string,
    botChecked: boolean
  ) => {
    const topY = rowY + t3RowH * 0.28;
    const botY = rowY + t3RowH * 0.74;
    const cbX = colX + colW - 10 - cellCb;

    ctx.textAlign = 'right';
    ctx.font = `600 ${Math.round(height * 0.0102)}px ${fontFamily}`;

    drawCheckbox(ctx, topChecked, cbX, topY - cellCb / 2, cellCb, '#047857');
    ctx.fillStyle = topChecked ? '#047857' : TEXT_MAIN;
    ctx.fillText(topLabel, cbX - 5, topY);

    drawCheckbox(ctx, botChecked, cbX, botY - cellCb / 2, cellCb, '#B91C1C');
    ctx.fillStyle = botChecked ? '#B91C1C' : TEXT_MAIN;
    ctx.fillText(botLabel, cbX - 5, botY);
  };

  rows.forEach((row, rIdx) => {
    const ry = t3TopY + t3HdrH + rIdx * t3RowH;
    const midY = ry + t3RowH * 0.52;

    ctx.fillStyle = rIdx % 2 === 1 ? SOFT_BG : '#FFFFFF';
    ctx.fillRect(marginX, ry, contentW, t3RowH);

    ctx.strokeStyle = BORDER_COLOR;
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(marginX, ry + t3RowH);
    ctx.lineTo(width - marginX, ry + t3RowH);
    ctx.stroke();

    t3Edges.forEach((col, cIdx) => {
      if (cIdx > 0) {
        ctx.strokeStyle = BORDER_COLOR;
        ctx.beginPath();
        ctx.moveTo(col.x + col.w, ry);
        ctx.lineTo(col.x + col.w, ry + t3RowH);
        ctx.stroke();
      }

      if (col.key === 'idx') {
        ctx.textAlign = 'center';
        ctx.fillStyle = TEXT_MUTED;
        ctx.font = `700 ${Math.round(height * 0.0115)}px ${fontFamily}`;
        ctx.fillText(String(rIdx + 1), col.x + col.w / 2, midY);
      } else if (col.key === 'student') {
        const val = toLatinDigits(row.studentName.trim());
        if (val) {
          ctx.textAlign = 'right';
          ctx.fillStyle = NAVY_DARK;
          const fSize = fitFontSize(ctx, val, col.w - 16, height * 0.0118, height * 0.0085, '700', fontFamily);
          ctx.font = `700 ${fSize}px ${fontFamily}`;
          ctx.fillText(val, col.x + col.w - 8, midY);
        }
      } else if (col.key === 'phone') {
        const val = toLatinDigits(row.phone.trim());
        if (val) {
          ctx.textAlign = 'center';
          ctx.fillStyle = TEXT_MAIN;
          const fSize = fitFontSize(ctx, val, col.w - 12, height * 0.0115, height * 0.0085, '600', fontFamily);
          ctx.font = `600 ${fSize}px ${fontFamily}`;
          ctx.fillText(val, col.x + col.w / 2, midY);
        }
      } else if (col.key === 'callStatus') {
        drawStackedChoiceCell(
          col.x,
          col.w,
          ry,
          'تم',
          row.callStatus === 'done',
          'لم يتم',
          row.callStatus === 'not_done'
        );
      } else if (col.key === 'time') {
        const val = toLatinDigits(row.callTime.trim());
        if (val) {
          ctx.textAlign = 'center';
          ctx.fillStyle = TEXT_MAIN;
          ctx.font = `700 ${Math.round(height * 0.0112)}px ${fontFamily}`;
          ctx.fillText(val, col.x + col.w / 2, midY);
        }
      } else if (col.key === 'result') {
        drawStackedChoiceCell(
          col.x,
          col.w,
          ry,
          'رد',
          row.callResult === 'answered',
          'لم يرد',
          row.callResult === 'no_answer'
        );
      } else if (col.key === 'outcome') {
        drawStackedChoiceCell(
          col.x,
          col.w,
          ry,
          'حضر',
          row.outcome === 'attended',
          'لم يحضر',
          row.outcome === 'did_not_attend'
        );
      }
    });
  });

  const t3BottomY = t3TopY + t3HdrH + rows.length * t3RowH;
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(marginX, t3TopY, contentW, t3BottomY - t3TopY);
  ctx.restore();

  // === TABLE 4: إحصائية عامة عن لجان الصف ............ ===
  const statsTitleY = t3BottomY + height * 0.018;
  const gText = toLatinDigits(data.statsGradeLabel.trim());
  const statsHeading = gText
    ? `إحصائية عامة عن لجان الصف : ${gText}`
    : 'إحصائية عامة عن لجان الصف ........................................';

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.0128)}px ${fontFamily}`;
  ctx.fillText(statsHeading, width - marginX, statsTitleY);
  ctx.restore();

  const t4TopY = statsTitleY + height * 0.012;
  const t4RowH = height * 0.0185;
  const statsList =
    data.committeeStats.length > 0 ? data.committeeStats : createDefaultCommitteeStats(11);
  const labelW = contentW * 0.14;
  const cellW = (contentW - labelW) / statsList.length;

  ctx.save();
  // Label column background
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(width - marginX - labelW, t4TopY, labelW, t4RowH * 3);
  ctx.fillStyle = SUB_HEADER_BG;
  ctx.fillRect(marginX, t4TopY, contentW - labelW, t4RowH);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(marginX, t4TopY + t4RowH, contentW - labelW, t4RowH * 2);

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Horizontal divider
  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(marginX, t4TopY + t4RowH);
  ctx.lineTo(width - marginX, t4TopY + t4RowH);
  ctx.moveTo(marginX, t4TopY + t4RowH * 2);
  ctx.lineTo(width - marginX, t4TopY + t4RowH * 2);
  ctx.stroke();

  // Row labels
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(height * 0.0112)}px ${fontFamily}`;
  ctx.fillText('رقم اللجنة', width - marginX - labelW / 2, t4TopY + t4RowH * 0.52);
  ctx.fillText('المسجلون', width - marginX - labelW / 2, t4TopY + t4RowH * 1.52);
  ctx.fillText('الغائبون', width - marginX - labelW / 2, t4TopY + t4RowH * 2.52);

  // Committee columns RTL
  statsList.forEach((cell, idx) => {
    const cxRight = width - marginX - labelW - idx * cellW;
    const cxLeft = cxRight - cellW;

    ctx.strokeStyle = BORDER_COLOR;
    ctx.beginPath();
    ctx.moveTo(cxRight, t4TopY);
    ctx.lineTo(cxRight, t4TopY + t4RowH * 3);
    ctx.stroke();

    ctx.fillStyle = NAVY_DARK;
    ctx.font = `700 ${Math.round(height * 0.0112)}px ${fontFamily}`;
    ctx.fillText(
      toLatinDigits(cell.committeeNumber.trim() || String(idx + 1)),
      cxLeft + cellW / 2,
      t4TopY + t4RowH * 0.52
    );

    const reg = toLatinDigits(cell.registeredCount.trim());
    if (reg) {
      ctx.fillStyle = TEXT_MAIN;
      ctx.font = `700 ${Math.round(height * 0.0112)}px ${fontFamily}`;
      ctx.fillText(reg, cxLeft + cellW / 2, t4TopY + t4RowH * 1.52);
    }
    const abs = toLatinDigits((cell.absentCount || '').trim());
    if (abs) {
      ctx.fillStyle = '#B91C1C';
      ctx.font = `700 ${Math.round(height * 0.0112)}px ${fontFamily}`;
      ctx.fillText(abs, cxLeft + cellW / 2, t4TopY + t4RowH * 2.52);
    }
  });

  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(marginX, t4TopY, contentW, t4RowH * 3);
  ctx.restore();

  // === SIGNATURES 2x2 GRID ===
  const sigTopY = t4TopY + t4RowH * 3 + height * 0.016;
  const sigRowH = height * 0.062;
  const halfW = contentW / 2;
  const rightCX = width - marginX - halfW / 2;
  const leftCX = marginX + halfW / 2;

  const drawSigSlot = (
    centerX: number,
    topY: number,
    title: string,
    name: string,
    sigHint: string,
    accentTitle = false
  ) => {
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = accentTitle ? PURPLE_ACCENT : NAVY_DARK;
    ctx.font = `700 ${Math.round(height * 0.0124)}px ${fontFamily}`;
    ctx.fillText(title, centerX, topY + sigRowH * 0.16);

    const cleanName = toLatinDigits(name.trim());
    if (cleanName) {
      ctx.fillStyle = TEXT_MAIN;
      const nSize = fitFontSize(ctx, cleanName, halfW - 24, height * 0.0128, height * 0.0095, '700', fontFamily);
      ctx.font = `700 ${nSize}px ${fontFamily}`;
      ctx.fillText(cleanName, centerX, topY + sigRowH * 0.48);
    }

    const lineY = topY + sigRowH * 0.76;
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(centerX - halfW * 0.30, lineY);
    ctx.lineTo(centerX + halfW * 0.30, lineY);
    ctx.stroke();

    ctx.fillStyle = TEXT_MUTED;
    ctx.font = `500 ${Math.round(height * 0.0096)}px ${fontFamily}`;
    ctx.fillText(sigHint, centerX, topY + sigRowH * 0.92);
    ctx.restore();
  };

  // Row 1: اسم مشرف الكنترول | اسم المتصل
  drawSigSlot(rightCX, sigTopY, 'اسم مشرف الكنترول', data.controlSupervisorName, 'التوقيع');
  drawSigSlot(leftCX, sigTopY, 'اسم المتصل', data.callerName, 'التوقيع');

  // Row 2: رئيس لجنة الاختبارات | يعتمد ،، مدير المدرسة
  const sigRow2Y = sigTopY + sigRowH + height * 0.008;
  drawSigSlot(
    rightCX,
    sigRow2Y,
    'رئيس لجنة الاختبارات',
    data.controlHeadName || DEFAULT_ABSENCE_CONTROL_HEAD,
    'التوقيع',
    true
  );
  drawSigSlot(
    leftCX,
    sigRow2Y,
    'يعتمد ،، مدير المدرسة',
    data.principalName || DEFAULT_ABSENCE_PRINCIPAL,
    'التوقيع والختم',
    true
  );

  // === BOTTOM PROCEDURAL INSTRUCTIONS BOX (4 NUMBERED ITEMS) ===
  const notesTopY = sigRow2Y + sigRowH + height * 0.008;
  const maxNotesBottomY = height - height * 0.056;
  const notesBoxH = Math.max(height * 0.056, maxNotesBottomY - notesTopY);

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(marginX, notesTopY, contentW, notesBoxH, 8);
  ctx.fillStyle = SOFT_BG;
  ctx.fill();
  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const instructions = [
    '1) يتم حصر الطلاب الغائبين من قبل مشرف الكنترول وأخذ توقيع الملاحظ مع كتابة اسم الطالب الغائب.',
    '2) يقوم مشرف الكنترول بتسليمه للمتصل لعمل اللازم.',
    '3) بعد الاتصال يقوم المتصل بتسليمه لرئيس لجنة الاختبارات.',
    '4) يقوم رئيس لجنة الاختبارات بمتابعة نتائج الاتصال مع المتصل ثم حفظه نهاية اليوم.',
  ];

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = TEXT_MAIN;
  const instFont = Math.round(height * 0.0102);
  ctx.font = `600 ${instFont}px ${fontFamily}`;

  const stepY = notesBoxH / 4.4;
  instructions.forEach((line, idx) => {
    ctx.fillText(line, width - marginX - 16, notesTopY + stepY * (idx + 0.7));
  });
  ctx.restore();

  // === OFFICIAL RCJY CROSSING LINES & FOOTER ===
  drawRcjyFormBranding(ctx, width, height, { marginX, fontFamily });
}

/**
 * Exports the Student Attendance & Absence Report as a crisp A4 Portrait PDF.
 */
export async function exportAttendanceAbsenceReportPdf(
  data: AttendanceAbsenceReportData,
  fileName = 'تقرير_حضور_وغياب_الطلاب_أثناء_الاختبارات.pdf'
): Promise<void> {
  const logoSource = await loadRcjyLogoSourceImage();
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const offscreen = document.createElement('canvas');
  await renderAttendanceAbsenceReportCanvas(offscreen, data, 1950, logoSource);
  const imgData = offscreen.toDataURL('image/jpeg', 0.95);

  pdf.addImage(
    imgData,
    'JPEG',
    0,
    0,
    ABSENCE_REPORT_A4_WIDTH_MM,
    ABSENCE_REPORT_A4_HEIGHT_MM,
    undefined,
    'FAST'
  );

  pdf.save(fileName);
}
