import { jsPDF } from 'jspdf';
import { Committee } from '../types/control';
import { getActiveArabicFontFamily } from './brandFont';
import { toLatinDigits } from './digits';
import { drawRcjyStickerBranding, loadRcjyLogoImage, RCJY_COLORS } from './rcjyBrand';

export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const STICKER_WIDTH_MM = 101.4;
export const STICKER_HEIGHT_MM = 74.0;
export const STICKER_COLS = 2;
export const STICKER_ROWS = 4;
export const STICKERS_PER_PAGE = STICKER_COLS * STICKER_ROWS;

// Center the 2x4 grid (202.8mm x 296.0mm) on an A4 page (210mm x 297mm) with zero page margins
export const GRID_OFFSET_X_MM = (A4_WIDTH_MM - STICKER_COLS * STICKER_WIDTH_MM) / 2; // 3.6mm
export const GRID_OFFSET_Y_MM = (A4_HEIGHT_MM - STICKER_ROWS * STICKER_HEIGHT_MM) / 2; // 0.5mm

export interface StickerStudentItem {
  id: string;
  studentName: string;
  nationalId: string;
  grade: string;
  committeeNumber: number;
  committeeName: string;
  seatNumber: string;
}

export interface StickerRenderOptions {
  logoDataUrl?: string | null;
  headerTitle?: string;
  showInnerBorder?: boolean;
  showCutGuides?: boolean;
}

const MONO_FONT = '"IBM Plex Mono", "IBM Plex Sans Arabic", monospace';

export function buildStickerItemsFromCommittees(
  committees: Committee[],
  filterCommitteeId?: string
): StickerStudentItem[] {
  const sorted = [...committees]
    .filter((c) => (!filterCommitteeId || filterCommitteeId === 'all' ? true : c.id === filterCommitteeId))
    .sort((a, b) => a.number - b.number);

  const items: StickerStudentItem[] = [];
  for (const committee of sorted) {
    for (const student of committee.students) {
      items.push({
        id: `${committee.id}-${student.id}`,
        studentName: student.name?.trim() || '—',
        nationalId: toLatinDigits(student.nationalId?.trim() || ''),
        grade: toLatinDigits(student.grade?.trim() || ''),
        committeeNumber: committee.number,
        committeeName: toLatinDigits(committee.name?.trim() || `لجنة ${committee.number}`),
        seatNumber: toLatinDigits(student.seatNumber?.trim() || ''),
      });
    }
  }
  return items;
}

export function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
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

function truncateToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidthPx: number
): string {
  if (ctx.measureText(text).width <= maxWidthPx) return text;
  let trimmed = text;
  while (trimmed.length > 3 && ctx.measureText(`${trimmed}…`).width > maxWidthPx) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

/**
 * Draws a single 101.4mm × 74.0mm student sticker cell onto a 2D canvas context.
 * All printed content is centered inside generous inner safe margins so printer
 * non-printable edges never clip any text or frame.
 */
export function drawStickerCell(
  ctx: CanvasRenderingContext2D,
  originXMm: number,
  originYMm: number,
  pxPerMm: number,
  item: StickerStudentItem,
  options: StickerRenderOptions,
  logoImg: HTMLImageElement | null
) {
  const ARABIC_FONT = getActiveArabicFontFamily();
  const mm = (v: number) => v * pxPerMm;
  const cellX = mm(originXMm);
  const cellY = mm(originYMm);
  const cellW = mm(STICKER_WIDTH_MM);
  const cellH = mm(STICKER_HEIGHT_MM);

  ctx.save();
  ctx.direction = 'rtl';

  // Optional outer cut guide for the exact 101.4mm × 74.0mm sticker boundary
  if (options.showCutGuides) {
    ctx.save();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(0.75, mm(0.22));
    ctx.setLineDash([mm(1.8), mm(1.4)]);
    ctx.strokeRect(cellX + mm(0.15), cellY + mm(0.15), cellW - mm(0.3), cellH - mm(0.3));
    ctx.restore();
  }

  // Generous centered safe zone inside the 101.4mm × 74.0mm rectangle
  // Leaves 7.5mm left/right and 6.5mm top/bottom inside each cell for printer margins
  const safePadX = 7.5;
  const safePadY = 6.5;
  const innerX = mm(originXMm + safePadX);
  const innerY = mm(originYMm + safePadY);
  const innerW = mm(STICKER_WIDTH_MM - safePadX * 2); // 86.4mm
  const innerH = mm(STICKER_HEIGHT_MM - safePadY * 2); // 61.0mm
  const innerCenterX = innerX + innerW / 2;

  // Inner card frame (well within safe printable area)
  if (options.showInnerBorder !== false) {
    drawRoundedRect(ctx, innerX, innerY, innerW, innerH, mm(2.6));
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = RCJY_COLORS.navy;
    ctx.lineWidth = Math.max(1, mm(0.38));
    ctx.stroke();

    // Subtle top accent bar inside inner card (RCJY Navy)
    ctx.save();
    drawRoundedRect(ctx, innerX, innerY, innerW, innerH, mm(2.6));
    ctx.clip();
    ctx.fillStyle = RCJY_COLORS.navy;
    ctx.fillRect(innerX, innerY, innerW, mm(1.5));
    ctx.restore();
  }

  const contentPadX = mm(3.6);
  const contentLeft = innerX + contentPadX;
  const contentRight = innerX + innerW - contentPadX;
  const contentW = innerW - contentPadX * 2; // ~79.2mm

  // 1. HEADER AREA: Optional logo image and/or optional custom title
  const headerTitle = options.headerTitle?.trim() || '';
  const hasLogo = Boolean(logoImg && logoImg.naturalWidth > 0 && logoImg.naturalHeight > 0);
  const hasHeader = hasLogo || Boolean(headerTitle);
  const headerTop = innerY + mm(2.8);
  const headerH = hasLogo ? mm(11.6) : headerTitle ? mm(7.2) : 0;

  let bodyTop = innerY + mm(3.4);

  if (hasHeader) {
    if (hasLogo && logoImg) {
      const maxLogoH = mm(10.6);
      const maxLogoW = headerTitle ? mm(26) : mm(34);
      const ratio = Math.min(maxLogoW / logoImg.naturalWidth, maxLogoH / logoImg.naturalHeight);
      const drawW = logoImg.naturalWidth * ratio;
      const drawH = logoImg.naturalHeight * ratio;

      // Always align logo cleanly to the right edge (محاذاة يمين)
      const logoX = contentRight - drawW;
      const logoY = headerTop + (headerH - drawH) / 2;
      ctx.drawImage(logoImg, logoX, logoY, drawW, drawH);

      if (headerTitle) {
        const titleAreaW = contentW - drawW - mm(3);
        const titleCenterX = contentLeft + titleAreaW / 2;
        const titleSize = fitFontSize(
          ctx,
          headerTitle,
          titleAreaW,
          mm(3.45),
          mm(2.4),
          '700',
          ARABIC_FONT
        );
        ctx.font = `700 ${titleSize}px ${ARABIC_FONT}`;
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(truncateToWidth(ctx, headerTitle, titleAreaW), titleCenterX, headerTop + headerH / 2);
      }
    } else if (headerTitle) {
      const titleSize = fitFontSize(ctx, headerTitle, contentW, mm(3.55), mm(2.5), '700', ARABIC_FONT);
      ctx.font = `700 ${titleSize}px ${ARABIC_FONT}`;
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(truncateToWidth(ctx, headerTitle, contentW), innerCenterX, headerTop + headerH / 2);
    }

    // Divider line under header
    const dividerY = headerTop + headerH + mm(1.1);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(0.75, mm(0.25));
    ctx.beginPath();
    ctx.moveTo(contentLeft, dividerY);
    ctx.lineTo(contentRight, dividerY);
    ctx.stroke();

    bodyTop = dividerY + mm(1.6);
  }

  // Compute remaining vertical space for Name + National ID + Grade/Committee + Seat Number
  // Reserve clean bottom strip for RCJY crossing lines + «صناعة وحياة» / «RCJY.gov.sa»
  const bodyBottom = innerY + innerH - mm(5.6);
  const bodyH = bodyBottom - bodyTop;

  // Vertical allocations (proportional so whether logo is present or not, spacing stays airy and balanced)
  const nameBlockH = bodyH * 0.29;
  const idRowH = bodyH * 0.19;
  const metaRowH = bodyH * 0.21;
  const seatRowH = bodyH * 0.31;

  // 2. STUDENT NAME (Prominent, centered)
  const nameLabelY = bodyTop + nameBlockH * 0.24;
  ctx.font = `600 ${mm(2.45)}px ${ARABIC_FONT}`;
  ctx.fillStyle = '#475569';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('بطاقة مقعد اختبار', innerCenterX, nameLabelY);

  const studentNameText = item.studentName || '—';
  const nameValueY = bodyTop + nameBlockH * 0.72;
  const nameFontSize = fitFontSize(
    ctx,
    studentNameText,
    contentW - mm(1),
    mm(4.55),
    mm(2.9),
    '700',
    ARABIC_FONT
  );
  ctx.font = `700 ${nameFontSize}px ${ARABIC_FONT}`;
  ctx.fillStyle = '#020617';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(truncateToWidth(ctx, studentNameText, contentW - mm(1)), innerCenterX, nameValueY);

  // 3. NATIONAL ID ROW (السجل المدني)
  const idTop = bodyTop + nameBlockH + mm(0.6);
  const idCenterY = idTop + idRowH / 2;
  drawRoundedRect(ctx, contentLeft, idTop + mm(0.4), contentW, idRowH - mm(1.2), mm(1.5));
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = Math.max(0.6, mm(0.22));
  ctx.stroke();

  ctx.font = `600 ${mm(2.75)}px ${ARABIC_FONT}`;
  ctx.fillStyle = '#475569';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText('السجل المدني:', contentRight - mm(2.6), idCenterY);

  const idDisplay = item.nationalId || '—';
  ctx.save();
  ctx.direction = 'ltr';
  const idFontSize = fitFontSize(ctx, idDisplay, contentW * 0.56, mm(3.5), mm(2.5), '700', MONO_FONT);
  ctx.font = `700 ${idFontSize}px ${MONO_FONT}`;
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(idDisplay, contentLeft + mm(2.6), idCenterY);
  ctx.restore();

  // 4. GRADE + COMMITTEE NUMBER ROW (الصف | رقم اللجنة)
  const metaTop = idTop + idRowH + mm(0.6);
  const metaBoxH = metaRowH - mm(1.2);
  const metaCenterY = metaTop + metaBoxH / 2;
  const colGap = mm(2.2);
  const rightBoxW = contentW * 0.54 - colGap / 2; // Grade gets slightly more room for Arabic grade text
  const leftBoxW = contentW * 0.46 - colGap / 2; // Committee number
  const rightBoxX = contentRight - rightBoxW;
  const leftBoxX = contentLeft;

  // Grade box (right in RTL)
  drawRoundedRect(ctx, rightBoxX, metaTop, rightBoxW, metaBoxH, mm(1.5));
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = Math.max(0.6, mm(0.22));
  ctx.stroke();

  const gradeText = item.grade ? `الصف: ${item.grade}` : 'الصف: —';
  const gradeFontSize = fitFontSize(
    ctx,
    gradeText,
    rightBoxW - mm(3),
    mm(3.15),
    mm(2.25),
    '700',
    ARABIC_FONT
  );
  ctx.font = `700 ${gradeFontSize}px ${ARABIC_FONT}`;
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(truncateToWidth(ctx, gradeText, rightBoxW - mm(3)), rightBoxX + rightBoxW / 2, metaCenterY);

  // Committee box (left in RTL)
  drawRoundedRect(ctx, leftBoxX, metaTop, leftBoxW, metaBoxH, mm(1.5));
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = Math.max(0.6, mm(0.22));
  ctx.stroke();

  const committeeText = `اللجنة: ${item.committeeNumber}`;
  const committeeFontSize = fitFontSize(
    ctx,
    committeeText,
    leftBoxW - mm(3),
    mm(3.25),
    mm(2.35),
    '700',
    ARABIC_FONT
  );
  ctx.font = `700 ${committeeFontSize}px ${ARABIC_FONT}`;
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    truncateToWidth(ctx, committeeText, leftBoxW - mm(3)),
    leftBoxX + leftBoxW / 2,
    metaCenterY
  );

  // 5. SEAT NUMBER BAND (رقم الجلوس — High prominence)
  const seatTop = metaTop + metaRowH + mm(0.4);
  const seatBoxH = Math.max(mm(8.8), bodyBottom - seatTop);
  const seatCenterY = seatTop + seatBoxH / 2;

  drawRoundedRect(ctx, contentLeft, seatTop, contentW, seatBoxH, mm(2.0));
  ctx.fillStyle = '#EEF4FF';
  ctx.fill();
  ctx.strokeStyle = RCJY_COLORS.navy;
  ctx.lineWidth = Math.max(1, mm(0.36));
  ctx.stroke();

  ctx.font = `700 ${mm(3.35)}px ${ARABIC_FONT}`;
  ctx.fillStyle = '#1e293b';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText('رقم الجلوس', contentRight - mm(4.0), seatCenterY);

  const seatDisplay = item.seatNumber || '—';
  ctx.save();
  ctx.direction = 'ltr';
  const seatFontSize = fitFontSize(
    ctx,
    seatDisplay,
    contentW * 0.52,
    mm(5.6),
    mm(3.4),
    '700',
    MONO_FONT
  );
  ctx.font = `700 ${seatFontSize}px ${MONO_FONT}`;
  ctx.fillStyle = '#020617';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(seatDisplay, contentLeft + mm(4.0), seatCenterY + mm(0.2));
  ctx.restore();

  // Official RCJY micro footer («صناعة وحياة» / «RCJY.gov.sa») inside sticker
  drawRcjyStickerBranding(ctx, innerX, innerY, innerW, innerH, ARABIC_FONT);

  ctx.restore();
}

/**
 * Renders a single sticker card (101.4mm × 74.0mm) onto a canvas for crisp zoomed preview.
 */
export async function renderSingleStickerCanvas(
  canvas: HTMLCanvasElement,
  item: StickerStudentItem,
  options: StickerRenderOptions,
  dpi = 200
) {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const logoImg = options.logoDataUrl
    ? await loadImageElement(options.logoDataUrl)
    : await loadRcjyLogoImage();
  const pxPerMm = dpi / 25.4;

  canvas.width = Math.round(STICKER_WIDTH_MM * pxPerMm);
  canvas.height = Math.round(STICKER_HEIGHT_MM * pxPerMm);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  drawStickerCell(ctx, 0, 0, pxPerMm, item, options, logoImg);
}

/**
 * Renders a full A4 page (210mm × 297mm, 0 margins) containing up to 8 stickers (2 cols × 4 rows).
 */
export async function renderA4StickerPageCanvas(
  canvas: HTMLCanvasElement,
  pageItems: StickerStudentItem[],
  options: StickerRenderOptions,
  dpi = 150,
  preloadedLogo?: HTMLImageElement | null
) {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const logoImg =
    preloadedLogo !== undefined
      ? preloadedLogo
      : options.logoDataUrl
        ? await loadImageElement(options.logoDataUrl)
        : await loadRcjyLogoImage();

  const pxPerMm = dpi / 25.4;
  canvas.width = Math.round(A4_WIDTH_MM * pxPerMm);
  canvas.height = Math.round(A4_HEIGHT_MM * pxPerMm);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Fill RTL per row: right column (colIndex=1) first, then left column (colIndex=0)
  for (let i = 0; i < Math.min(STICKERS_PER_PAGE, pageItems.length); i++) {
    const row = Math.floor(i / STICKER_COLS);
    const colInRtl = i % STICKER_COLS; // 0 => right column, 1 => left column
    const physicalCol = STICKER_COLS - 1 - colInRtl;

    const xMm = GRID_OFFSET_X_MM + physicalCol * STICKER_WIDTH_MM;
    const yMm = GRID_OFFSET_Y_MM + row * STICKER_HEIGHT_MM;

    drawStickerCell(ctx, xMm, yMm, pxPerMm, pageItems[i], options, logoImg);
  }
}

/**
 * Exports all provided student stickers into a real A4 zero-margin PDF file (8 stickers/page).
 */
export async function exportCommitteesStickersPdf(
  items: StickerStudentItem[],
  options: StickerRenderOptions,
  onProgress?: (currentPage: number, totalPages: number) => void,
  fileName = 'استكرات_اللجان.pdf'
): Promise<number> {
  if (items.length === 0) {
    throw new Error('لا يوجد طلاب متاحون لتصدير الاستكرات.');
  }

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const logoImg = options.logoDataUrl
    ? await loadImageElement(options.logoDataUrl)
    : await loadRcjyLogoImage();
  const totalPages = Math.ceil(items.length / STICKERS_PER_PAGE);

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const offscreenCanvas = document.createElement('canvas');
  // 220 DPI produces razor-sharp print quality (~1819×2572 px) while staying fast and lightweight
  const exportDpi = 220;

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    const start = pageIdx * STICKERS_PER_PAGE;
    const pageItems = items.slice(start, start + STICKERS_PER_PAGE);

    await renderA4StickerPageCanvas(offscreenCanvas, pageItems, options, exportDpi, logoImg);

    const imgData = offscreenCanvas.toDataURL('image/jpeg', 0.95);
    if (pageIdx > 0) {
      pdf.addPage('a4', 'portrait');
    }
    // Exact A4 zero-margin placement (210mm × 297mm)
    pdf.addImage(imgData, 'JPEG', 0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, undefined, 'FAST');

    onProgress?.(pageIdx + 1, totalPages);

    // Yield briefly to keep UI responsive and progress bar smooth on large schools
    if ((pageIdx + 1) % 3 === 0) {
      await new Promise((r) => window.setTimeout(r, 0));
    }
  }

  pdf.save(fileName);
  return totalPages;
}
