import { jsPDF } from 'jspdf';
import { Committee } from '../types/control';
import { getActiveArabicFontFamily } from './brandFont';
import { toLatinDigits } from './digits';

export const COMMITTEE_QR_TEMPLATE_URL = '/assets/committee-qr-template.png';

// Native aspect ratio of public/assets/committee-qr-template.png (1684 x 2363)
export const QR_TEMPLATE_WIDTH_PX = 1684;
export const QR_TEMPLATE_HEIGHT_PX = 2363;

// Standard A4 Portrait dimensions in mm
const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;

// Exact visual tokens measured from the official RCJY template
const TEMPLATE_CARD_BG = '#FAFBFC';
const TEMPLATE_ACCENT_PURPLE = '#8042FF';

let cachedTemplatePromise: Promise<HTMLImageElement> | null = null;

export function loadCommitteeQrTemplateImage(): Promise<HTMLImageElement> {
  if (!cachedTemplatePromise) {
    cachedTemplatePromise = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => {
        cachedTemplatePromise = null;
        reject(new Error('تعذر تحميل نموذج الباركود الرسمي'));
      };
      img.src = COMMITTEE_QR_TEMPLATE_URL;
    });
  }
  return cachedTemplatePromise;
}

function loadSvgElementAsImage(svgEl: SVGSVGElement): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', '900');
    clone.setAttribute('height', '900');

    const serialized = new XMLSerializer().serializeToString(clone);
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;

    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('تعذر تحويل رمز الباركود إلى صورة للطباعة'));
    img.src = dataUrl;
  });
}

/**
 * Renders one official RCJY committee QR sheet onto a high-resolution canvas:
 * - Official template background (logo, rounded frame, footer branding)
 * - Committee number inside "لجنة رقم ( X )" (no teacher name / no subject)
 * - Vector-crisp QR code centered inside the white rounded square box
 */
export async function renderCommitteeQrPosterCanvas(
  canvas: HTMLCanvasElement,
  committee: Committee,
  qrSvgEl: SVGSVGElement,
  templateImg?: HTMLImageElement
): Promise<void> {
  const [tpl, qrImg] = await Promise.all([
    templateImg ? Promise.resolve(templateImg) : loadCommitteeQrTemplateImage(),
    loadSvgElementAsImage(qrSvgEl),
  ]);

  const width = QR_TEMPLATE_WIDTH_PX;
  const height = QR_TEMPLATE_HEIGHT_PX;
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('تعذر تهيئة لوحة الرسم للباركود');

  // 1. White backdrop + official RCJY template image
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(tpl, 0, 0, width, height);

  // 2. Cleanly replace the empty "( )" next to "لجنة رقم" with "( <number> )"
  // Original "( )" sits at x=[41.35%..46.88%], y=[24.37%..28.55%] on flat #FAFBFC card fill.
  ctx.fillStyle = TEMPLATE_CARD_BG;
  ctx.fillRect(width * 0.25, height * 0.232, width * 0.224, height * 0.062);

  const fontFamily = getActiveArabicFontFamily();
  const numText = toLatinDigits(String(committee.number));
  const labelText = `( ${numText} )`;
  const fontSize = Math.round(height * 0.0365);

  ctx.save();
  ctx.direction = 'ltr';
  ctx.fillStyle = TEMPLATE_ACCENT_PURPLE;
  ctx.font = `700 ${fontSize}px ${fontFamily}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(labelText, width * 0.472, height * 0.2645);
  ctx.restore();

  // 3. Draw QR code dead-center inside the inner white rounded square box
  // Inner box bounds: x=[22.64%..76.47%] (center 49.56%), y=[30.46%..70.43%] (center 50.45%)
  const qrSize = Math.round(width * 0.435);
  const qrX = Math.round(width * 0.4956 - qrSize / 2);
  const qrY = Math.round(height * 0.5045 - qrSize / 2);

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);
  ctx.imageSmoothingEnabled = true;
}

/**
 * Exports one or all committee official RCJY QR sheets into a single A4 portrait PDF.
 */
export async function exportCommitteesQrPdf(
  items: Array<{ committee: Committee; svgEl: SVGSVGElement }>,
  fileName: string,
  onProgress?: (current: number, total: number) => void
): Promise<number> {
  if (items.length === 0) return 0;

  const templateImg = await loadCommitteeQrTemplateImage();
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const aspect = QR_TEMPLATE_WIDTH_PX / QR_TEMPLATE_HEIGHT_PX;
  const drawW = A4_WIDTH_MM;
  const drawH = drawW / aspect;
  const offsetY = Math.max(0, (A4_HEIGHT_MM - drawH) / 2);

  const offscreen = document.createElement('canvas');

  for (let i = 0; i < items.length; i++) {
    await renderCommitteeQrPosterCanvas(
      offscreen,
      items[i].committee,
      items[i].svgEl,
      templateImg
    );
    const imgData = offscreen.toDataURL('image/png');

    if (i > 0) {
      pdf.addPage('a4', 'portrait');
    }
    pdf.addImage(imgData, 'PNG', 0, offsetY, drawW, drawH, undefined, 'FAST');

    onProgress?.(i + 1, items.length);
    if ((i + 1) % 3 === 0) {
      await new Promise((r) => window.setTimeout(r, 0));
    }
  }

  pdf.save(fileName);
  return items.length;
}

/**
 * Prints one or all committee official RCJY QR sheets directly (1 full A4 page per committee)
 * via a hidden print iframe without leaving the app or using window.open.
 */
export async function printCommitteesQrSheets(
  items: Array<{ committee: Committee; svgEl: SVGSVGElement }>,
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  if (items.length === 0) return;

  const templateImg = await loadCommitteeQrTemplateImage();
  const offscreen = document.createElement('canvas');
  const dataUrls: string[] = [];

  for (let i = 0; i < items.length; i++) {
    await renderCommitteeQrPosterCanvas(
      offscreen,
      items[i].committee,
      items[i].svgEl,
      templateImg
    );
    dataUrls.push(offscreen.toDataURL('image/png'));
    onProgress?.(i + 1, items.length);
    if ((i + 1) % 3 === 0) {
      await new Promise((r) => window.setTimeout(r, 0));
    }
  }

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    throw new Error('تعذر فتح إطار الطباعة في المتصفح');
  }

  const pagesHtml = dataUrls
    .map(
      (url, idx) =>
        `<div class="sheet"><img src="${url}" alt="باركود لجنة ${items[idx].committee.number}" /></div>`
    )
    .join('');

  doc.open();
  doc.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>باركود لجان الاختبار</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: #fff; }
    .sheet {
      width: 210mm;
      height: 297mm;
      display: flex;
      align-items: center;
      justify-content: center;
      page-break-after: always;
      break-after: page;
      overflow: hidden;
      background: #fff;
    }
    .sheet:last-child { page-break-after: auto; break-after: auto; }
    .sheet img {
      width: 100%;
      height: 100%;
      display: block;
      object-fit: contain;
    }
  </style>
</head>
<body>${pagesHtml}</body>
</html>`);
  doc.close();

  await new Promise((r) => window.setTimeout(r, 280));
  iframe.contentWindow?.focus();
  iframe.contentWindow?.print();

  window.setTimeout(() => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  }, 4000);
}
