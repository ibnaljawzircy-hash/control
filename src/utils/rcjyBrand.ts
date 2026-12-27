import { getActiveArabicFontFamily } from './brandFont';

/**
 * Official Royal Commission for Jubail & Yanbu (RCJY) Horizontal Lockup Logo
 * uploaded by the user.
 */
export const RCJY_LOGO_URL = '/assets/aistudio/RCJY_Horizontal_Lockup_156339ec.png';

/**
 * Official RCJY Visual Identity Color Palette (Light & Institutional)
 */
export const RCJY_COLORS = {
  navy: '#0A2A66',
  navyLight: '#143D87',
  royalBlue: '#0A2A66',
  sky: '#163B80',
  emerald: '#1EB970',
  purple: '#7B3FF2',
  softTint: '#F4F7FC',
  border: '#CBD5E1',
} as const;

let cachedRcjyLogoPromise: Promise<HTMLImageElement | null> | null = null;

/**
 * Loads and caches the official RCJY horizontal lockup logo for Canvas / PDF rendering.
 */
export function loadRcjyLogoImage(): Promise<HTMLImageElement | null> {
  if (!cachedRcjyLogoPromise) {
    cachedRcjyLogoPromise = new Promise((resolve) => {
      if (typeof Image === 'undefined') {
        resolve(null);
        return;
      }
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => {
        cachedRcjyLogoPromise = null;
        resolve(null);
      };
      img.src = RCJY_LOGO_URL;
    });
  }
  return cachedRcjyLogoPromise;
}

/**
 * Draws the official RCJY horizontal lockup logo proportionally inside a target bounding box.
 */
export function drawRcjyLogoInBox(
  ctx: CanvasRenderingContext2D,
  logo: HTMLImageElement | null,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  align: 'right' | 'center' | 'left' = 'right'
): void {
  if (!logo || logo.naturalWidth <= 0 || logo.naturalHeight <= 0) return;

  const naturalRatio = logo.naturalWidth / logo.naturalHeight;
  let drawW = boxW;
  let drawH = drawW / naturalRatio;
  if (drawH > boxH) {
    drawH = boxH;
    drawW = drawH * naturalRatio;
  }

  const drawY = boxY + (boxH - drawH) / 2;
  let drawX = boxX;
  if (align === 'right') {
    drawX = boxX + boxW - drawW;
  } else if (align === 'center') {
    drawX = boxX + (boxW - drawW) / 2;
  }

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(logo, drawX, drawY, drawW, drawH);
  ctx.restore();
}

export interface RcjyFooterOptions {
  marginX?: number;
  fontFamily?: string;
}

/**
 * Draws the official RCJY page footer on printed/PDF forms:
 * - Right (يمين): «صناعة وحياة»
 * - Left (يسار): «RCJY.gov.sa»
 */
export function drawRcjyFormBranding(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options?: RcjyFooterOptions
): void {
  const isLandscape = width > height;
  const marginX = options?.marginX ?? (isLandscape ? width * 0.036 : width * 0.045);
  const fontFamily = options?.fontFamily ?? getActiveArabicFontFamily();

  ctx.save();

  // Official Footer Text: «صناعة وحياة» on the Right, «RCJY.gov.sa» on the Left
  const footerY = isLandscape ? height * 0.972 : height * 0.976;
  const arFontSize = Math.round(isLandscape ? height * 0.0175 : height * 0.0138);
  const enFontSize = Math.round(isLandscape ? height * 0.0165 : height * 0.0132);

  ctx.textBaseline = 'middle';
  ctx.fillStyle = RCJY_COLORS.purple;

  // Right side: صناعة وحياة
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.font = `700 ${arFontSize}px ${fontFamily}`;
  ctx.fillText('صناعة وحياة', width - marginX, footerY);

  // Left side: RCJY.gov.sa
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.font = `600 ${enFontSize}px "Readex Pro", "IBM Plex Sans Arabic", system-ui, sans-serif`;
  ctx.fillText('RCJY.gov.sa', marginX, footerY);

  ctx.restore();
}

/**
 * Draws the official RCJY micro footer inside a compact student sticker card
 * (without bottom-left intersecting lines).
 */
export function drawRcjyStickerBranding(
  ctx: CanvasRenderingContext2D,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  fontFamily: string
): void {
  ctx.save();
  // Clip to card bounds
  ctx.beginPath();
  ctx.rect(boxX, boxY, boxW, boxH);
  ctx.clip();

  // Micro footer labels («صناعة وحياة» right, «RCJY.gov.sa» left)
  const padX = boxW * 0.042;
  const footerY = boxY + boxH * 0.956;
  const fs = Math.max(6.5, boxH * 0.041);
  ctx.fillStyle = RCJY_COLORS.purple;
  ctx.textBaseline = 'middle';

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.font = `700 ${fs}px ${fontFamily}`;
  ctx.fillText('صناعة وحياة', boxX + boxW - padX, footerY);

  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.font = `600 ${fs * 0.92}px "Readex Pro", "IBM Plex Sans Arabic", sans-serif`;
  ctx.fillText('RCJY.gov.sa', boxX + padX, footerY);

  ctx.restore();
}
