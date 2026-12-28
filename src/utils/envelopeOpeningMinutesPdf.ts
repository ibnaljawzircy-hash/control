import { jsPDF } from 'jspdf';
import { getActiveArabicFontFamily } from './brandFont';
import { toLatinDigits } from './digits';
import { loadRcjyLogoSourceImage } from './questionsSubmissionPdf';
import { drawRcjyFormBranding, drawRcjyLogoInBox } from './rcjyBrand';

export const MINUTES_A4_WIDTH_MM = 210;
export const MINUTES_A4_HEIGHT_MM = 297;

export type EnvelopeIntegrityState = 'none' | 'intact' | 'compromised';

export interface OpeningCommitteeMember {
  id: string;
  name: string;
  role: string;
}

export interface EnvelopeOpeningMinutesData {
  dayName: string;
  dateText: string;
  timeText: string;
  subject: string;
  gradeLabel: string;
  semester: string;
  academicYear?: string;
  roundLabel: string;
  integrity: EnvelopeIntegrityState;
  members: OpeningCommitteeMember[];
  controlHeadTitle: string;
  controlHeadName: string;
  principalTitle: string;
  principalName: string;
}

export const DEFAULT_CONTROL_HEAD_NAME = '';
export const DEFAULT_PRINCIPAL_NAME = 'عبدالعزيز محمد الشهري';

export function createDefaultOpeningMembers(): OpeningCommitteeMember[] {
  return [
    { id: 'mem-1', name: '', role: 'رئيس اللجنة' },
    { id: 'mem-2', name: '', role: 'عضو' },
    { id: 'mem-3', name: '', role: 'عضو' },
    { id: 'mem-4', name: '', role: 'عضو' },
  ];
}

export function createDefaultMinutesData(
  overrides?: Partial<EnvelopeOpeningMinutesData>
): EnvelopeOpeningMinutesData {
  return {
    dayName: '',
    dateText: '',
    timeText: '',
    subject: '',
    gradeLabel: '',
    semester: 'الثاني',
    roundLabel: 'الأول',
    integrity: 'none',
    members: createDefaultOpeningMembers(),
    controlHeadTitle: 'رئيس لجنة الاختبارات',
    controlHeadName: DEFAULT_CONTROL_HEAD_NAME,
    principalTitle: 'يعتمد ... مدير المدرسة',
    principalName: DEFAULT_PRINCIPAL_NAME,
    ...overrides,
  };
}

const NAVY_DARK = '#17365D';
const NAVY_HEADER_BG = '#1B3A63';
const ROW_ALT_BG = '#F8FAFC';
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
  size: number,
  accentColor = '#047857'
) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, size * 0.18);
  ctx.fillStyle = checked ? (accentColor === '#047857' ? '#ECFDF5' : '#FEF2F2') : '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = checked ? accentColor : NAVY_DARK;
  ctx.lineWidth = Math.max(1.6, size * 0.08);
  ctx.stroke();

  if (checked) {
    ctx.beginPath();
    ctx.strokeStyle = accentColor;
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

/**
 * Renders one A4 Portrait page of "نموذج محضر فتح المظاريف".
 */
export async function renderEnvelopeOpeningMinutesCanvas(
  canvas: HTMLCanvasElement,
  data: EnvelopeOpeningMinutesData,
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

  const aspect = MINUTES_A4_HEIGHT_MM / MINUTES_A4_WIDTH_MM;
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

  const marginX = width * 0.06;
  const marginTop = height * 0.036;
  const contentW = width - marginX * 2;

  // === TOP OFFICIAL HEADER ===
  const headerH = height * 0.092;

  drawRcjyLogoInBox(
    ctx,
    logoSource,
    width - marginX - contentW * 0.46,
    marginTop + headerH * 0.08,
    contentW * 0.46,
    headerH * 0.84,
    'right'
  );

  // Title Badge on Left
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const titleBoxW = contentW * 0.48;
  const titleBoxH = headerH * 0.64;
  const titleBoxX = marginX;
  const titleBoxY = marginTop + (headerH - titleBoxH) * 0.45;

  ctx.beginPath();
  ctx.roundRect(titleBoxX, titleBoxY, titleBoxW, titleBoxH, 12);
  ctx.fillStyle = '#F1F5F9';
  ctx.fill();
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.021)}px ${fontFamily}`;
  ctx.fillText('نموذج محضر فتح المظاريف', titleBoxX + titleBoxW / 2, titleBoxY + titleBoxH * 0.52);
  ctx.restore();

  // Accent divider
  const ruleY = marginTop + headerH + height * 0.014;
  ctx.save();
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = Math.max(2, height * 0.0014);
  ctx.beginPath();
  ctx.moveTo(marginX, ruleY);
  ctx.lineTo(width - marginX, ruleY);
  ctx.stroke();
  ctx.restore();

  // === TABLE 1: اليوم | التاريخ | الساعة ===
  const t1TopY = ruleY + height * 0.032;
  const t1HdrH = height * 0.044;
  const t1ValH = height * 0.052;
  const t1ColW = contentW / 3;
  const t1Cols = [
    { label: 'اليوم', value: toLatinDigits(data.dayName.trim()) },
    { label: 'التاريخ', value: toLatinDigits(data.dateText.trim()) },
    { label: 'الساعة', value: toLatinDigits(data.timeText.trim()) },
  ];

  ctx.save();
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(marginX, t1TopY, contentW, t1HdrH);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(marginX, t1TopY + t1HdrH, contentW, t1ValH);

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  t1Cols.forEach((col, idx) => {
    // RTL: idx 0 rightmost, idx 2 leftmost
    const cxLeft = width - marginX - t1ColW * (idx + 1);
    const centerX = cxLeft + t1ColW / 2;

    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cxLeft + t1ColW, t1TopY);
      ctx.lineTo(cxLeft + t1ColW, t1TopY + t1HdrH);
      ctx.stroke();

      ctx.strokeStyle = BORDER_COLOR;
      ctx.beginPath();
      ctx.moveTo(cxLeft + t1ColW, t1TopY + t1HdrH);
      ctx.lineTo(cxLeft + t1ColW, t1TopY + t1HdrH + t1ValH);
      ctx.stroke();
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(height * 0.0155)}px ${fontFamily}`;
    ctx.fillText(col.label, centerX, t1TopY + t1HdrH * 0.52);

    if (col.value) {
      ctx.fillStyle = TEXT_MAIN;
      const vSize = fitFontSize(
        ctx,
        col.value,
        t1ColW - 20,
        height * 0.016,
        height * 0.011,
        '700',
        fontFamily
      );
      ctx.font = `700 ${vSize}px ${fontFamily}`;
      ctx.fillText(col.value, centerX, t1TopY + t1HdrH + t1ValH * 0.53);
    }
  });

  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, t1TopY, contentW, t1HdrH + t1ValH);
  ctx.restore();

  // === STATEMENT LINE ===
  const stmtY = t1TopY + t1HdrH + t1ValH + height * 0.042;
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.0175)}px ${fontFamily}`;
  ctx.fillText('إنه في اليوم المذكور أعلاه تم بحمد الله فتح مظروف أسئلة :', width - marginX, stmtY);
  ctx.restore();

  // === TABLE 2: المادة | الصف | الفصل الدراسي | الدور ===
  const t2TopY = stmtY + height * 0.028;
  const t2HdrH = height * 0.044;
  const t2ValH = height * 0.056;
  const t2Specs = [
    { label: 'المادة', value: toLatinDigits(data.subject.trim()), ratio: 0.30 },
    { label: 'الصف', value: toLatinDigits(data.gradeLabel.trim()), ratio: 0.28 },
    { label: 'الفصل الدراسي', value: toLatinDigits(`${data.semester} ${data.academicYear || ''}`.trim()), ratio: 0.23 },
    { label: 'الدور', value: toLatinDigits(data.roundLabel.trim()), ratio: 0.19 },
  ];

  ctx.save();
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(marginX, t2TopY, contentW, t2HdrH);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(marginX, t2TopY + t2HdrH, contentW, t2ValH);

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let cursorRight = width - marginX;
  t2Specs.forEach((col, idx) => {
    const colW = contentW * col.ratio;
    const colX = cursorRight - colW;
    const centerX = colX + colW / 2;

    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cursorRight, t2TopY);
      ctx.lineTo(cursorRight, t2TopY + t2HdrH);
      ctx.stroke();

      ctx.strokeStyle = BORDER_COLOR;
      ctx.beginPath();
      ctx.moveTo(cursorRight, t2TopY + t2HdrH);
      ctx.lineTo(cursorRight, t2TopY + t2HdrH + t2ValH);
      ctx.stroke();
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(height * 0.0155)}px ${fontFamily}`;
    ctx.fillText(col.label, centerX, t2TopY + t2HdrH * 0.52);

    if (col.value) {
      ctx.fillStyle = idx === 0 ? NAVY_DARK : TEXT_MAIN;
      const vSize = fitFontSize(
        ctx,
        col.value,
        colW - 18,
        height * 0.0165,
        height * 0.011,
        '700',
        fontFamily
      );
      ctx.font = `700 ${vSize}px ${fontFamily}`;
      ctx.fillText(col.value, centerX, t2TopY + t2HdrH + t2ValH * 0.53);
    }

    cursorRight = colX;
  });

  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, t2TopY, contentW, t2HdrH + t2ValH);
  ctx.restore();

  // === INTEGRITY CHECK BOX: ووجد  ☐ سليماً    ☐ غير سليم ===
  const integrityTopY = t2TopY + t2HdrH + t2ValH + height * 0.032;
  const integrityBoxH = height * 0.062;
  const integrityMidY = integrityTopY + integrityBoxH * 0.52;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(marginX, integrityTopY, contentW, integrityBoxH, 10);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = NAVY_DARK;
  ctx.font = `700 ${Math.round(height * 0.0175)}px ${fontFamily}`;
  ctx.fillText('ووجد المظروف :', width - marginX - 24, integrityMidY);

  const cbSize = height * 0.025;
  // Option 1: سليماً
  const opt1CbX = width - marginX - contentW * 0.30 - cbSize;
  drawCheckbox(ctx, data.integrity === 'intact', opt1CbX, integrityMidY - cbSize / 2, cbSize, '#047857');
  ctx.fillStyle = data.integrity === 'intact' ? '#047857' : TEXT_MAIN;
  ctx.font = `700 ${Math.round(height * 0.017)}px ${fontFamily}`;
  ctx.fillText('سليماً', opt1CbX - 14, integrityMidY);

  // Option 2: غير سليم
  const opt2CbX = width - marginX - contentW * 0.58 - cbSize;
  drawCheckbox(
    ctx,
    data.integrity === 'compromised',
    opt2CbX,
    integrityMidY - cbSize / 2,
    cbSize,
    '#B91C1C'
  );
  ctx.fillStyle = data.integrity === 'compromised' ? '#B91C1C' : TEXT_MAIN;
  ctx.fillText('غير سليم', opt2CbX - 14, integrityMidY);
  ctx.restore();

  // === TABLE 3: COMMITTEE MEMBERS (م | أعضاء اللجنة | العمل | التوقيع) ===
  const t3TopY = integrityTopY + integrityBoxH + height * 0.034;
  const t3HdrH = height * 0.046;
  const membersList =
    data.members.length > 0 ? data.members : createDefaultOpeningMembers();
  const maxMembersAreaH = height * 0.28;
  const t3RowH = Math.min(height * 0.058, (height * 0.775 - t3TopY - t3HdrH) / Math.max(4, membersList.length));

  const t3Cols = [
    { key: 'index', label: 'م', ratio: 0.075, align: 'center' as const },
    { key: 'name', label: 'أعضاء اللجنة', ratio: 0.435, align: 'right' as const },
    { key: 'role', label: 'العمل', ratio: 0.22, align: 'center' as const },
    { key: 'sig', label: 'التوقيع', ratio: 0.27, align: 'center' as const },
  ];

  const t3Edges: Array<{ key: string; label: string; x: number; w: number; align: 'center' | 'right' }> = [];
  let t3Right = width - marginX;
  for (const c of t3Cols) {
    const w = contentW * c.ratio;
    const x = t3Right - w;
    t3Edges.push({ ...c, x, w });
    t3Right = x;
  }

  ctx.save();
  // Header row
  ctx.fillStyle = NAVY_HEADER_BG;
  ctx.fillRect(marginX, t3TopY, contentW, t3HdrH);

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(height * 0.016)}px ${fontFamily}`;

  t3Edges.forEach((col, idx) => {
    ctx.fillText(col.label, col.x + col.w / 2, t3TopY + t3HdrH * 0.52);
    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(col.x + col.w, t3TopY);
      ctx.lineTo(col.x + col.w, t3TopY + t3HdrH);
      ctx.stroke();
    }
  });

  // Member rows
  membersList.forEach((member, rowIdx) => {
    const ry = t3TopY + t3HdrH + rowIdx * t3RowH;
    const midY = ry + t3RowH * 0.52;

    ctx.fillStyle = rowIdx % 2 === 1 ? ROW_ALT_BG : '#FFFFFF';
    ctx.fillRect(marginX, ry, contentW, t3RowH);

    ctx.strokeStyle = BORDER_COLOR;
    ctx.lineWidth = 1.1;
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

      let val = '';
      let weight = '600';
      let color = TEXT_MAIN;

      if (col.key === 'index') {
        val = String(rowIdx + 1);
        weight = '700';
        color = TEXT_MUTED;
      } else if (col.key === 'name') {
        val = toLatinDigits(member.name.trim());
        weight = '700';
        color = NAVY_DARK;
      } else if (col.key === 'role') {
        val = toLatinDigits(member.role.trim());
        weight = '600';
        color = TEXT_MAIN;
      }

      if (val) {
        ctx.fillStyle = color;
        const padX = 16;
        const fSize = fitFontSize(
          ctx,
          val,
          col.w - padX * 2,
          height * 0.0155,
          height * 0.011,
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

  // Outer frame for Table 3
  ctx.strokeStyle = NAVY_DARK;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(marginX, t3TopY, contentW, t3HdrH + membersList.length * t3RowH);
  ctx.restore();

  // === OFFICIAL SIGNATURES FOOTER (2 Columns: Right = Control Head, Left = Principal) ===
  const footerBoxH = height * 0.135;
  const footerTopY = height - height * 0.072 - footerBoxH;
  const halfW = contentW / 2;
  const rightCenterX = width - marginX - halfW / 2;
  const leftCenterX = marginX + halfW / 2;

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Right Side: رئيس لجنة الاختبارات + Name
  ctx.fillStyle = PURPLE_ACCENT;
  ctx.font = `700 ${Math.round(height * 0.0165)}px ${fontFamily}`;
  ctx.fillText(
    'رئيس لجنة الاختبارات',
    rightCenterX,
    footerTopY + footerBoxH * 0.18
  );

  ctx.fillStyle = NAVY_DARK;
  const chName = toLatinDigits(data.controlHeadName.trim() || DEFAULT_CONTROL_HEAD_NAME);
  const chSize = fitFontSize(
    ctx,
    chName,
    halfW - 24,
    height * 0.0175,
    height * 0.012,
    '700',
    fontFamily
  );
  ctx.font = `700 ${chSize}px ${fontFamily}`;
  ctx.fillText(chName, rightCenterX, footerTopY + footerBoxH * 0.48);

  // Signature line under Control Head
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(rightCenterX - halfW * 0.32, footerTopY + footerBoxH * 0.80);
  ctx.lineTo(rightCenterX + halfW * 0.32, footerTopY + footerBoxH * 0.80);
  ctx.stroke();
  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `500 ${Math.round(height * 0.012)}px ${fontFamily}`;
  ctx.fillText('التوقيع', rightCenterX, footerTopY + footerBoxH * 0.94);

  // Left Side: يعتمد ... مدير المدرسة + Name
  ctx.fillStyle = PURPLE_ACCENT;
  ctx.font = `700 ${Math.round(height * 0.0165)}px ${fontFamily}`;
  ctx.fillText(
    toLatinDigits(data.principalTitle.trim() || 'يعتمد ... مدير المدرسة'),
    leftCenterX,
    footerTopY + footerBoxH * 0.18
  );

  ctx.fillStyle = NAVY_DARK;
  const pName = toLatinDigits(data.principalName.trim() || DEFAULT_PRINCIPAL_NAME);
  const pSize = fitFontSize(
    ctx,
    pName,
    halfW - 24,
    height * 0.0175,
    height * 0.012,
    '700',
    fontFamily
  );
  ctx.font = `700 ${pSize}px ${fontFamily}`;
  ctx.fillText(pName, leftCenterX, footerTopY + footerBoxH * 0.48);

  // Signature line under Principal
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(leftCenterX - halfW * 0.32, footerTopY + footerBoxH * 0.80);
  ctx.lineTo(leftCenterX + halfW * 0.32, footerTopY + footerBoxH * 0.80);
  ctx.stroke();
  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `500 ${Math.round(height * 0.012)}px ${fontFamily}`;
  ctx.fillText('التوقيع والختم', leftCenterX, footerTopY + footerBoxH * 0.94);

  ctx.restore();

  // === OFFICIAL RCJY CROSSING LINES & FOOTER ===
  drawRcjyFormBranding(ctx, width, height, { marginX, fontFamily });
}

/**
 * Exports the Envelope Opening Minutes Form as a crisp A4 Portrait PDF.
 */
export async function exportEnvelopeOpeningMinutesPdf(
  data: EnvelopeOpeningMinutesData | EnvelopeOpeningMinutesData[],
  fileName = 'محضر_فتح_المظاريف.pdf'
): Promise<void> {
  const logoSource = await loadRcjyLogoSourceImage();
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const offscreen = document.createElement('canvas');
  const pages = Array.isArray(data) ? data : [data];
  for (let i = 0; i < pages.length; i++) {
    await renderEnvelopeOpeningMinutesCanvas(offscreen, pages[i], 1950, logoSource);
    if (i > 0) pdf.addPage('a4', 'portrait');
    pdf.addImage(
      offscreen.toDataURL('image/jpeg', 0.95),
      'JPEG',
      0,
      0,
      MINUTES_A4_WIDTH_MM,
      MINUTES_A4_HEIGHT_MM,
      undefined,
      'FAST'
    );
  }

  pdf.save(fileName);
}
