export const BRAND_FONT_FAMILY = 'BrandIdentityFont';
export const DEFAULT_ARABIC_FONT = '"IBM Plex Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif';
export const DEFAULT_CSS_SANS = '"IBM Plex Sans Arabic", system-ui, -apple-system, sans-serif';

const DB_NAME = 'control_room_brand_assets_v1';
const STORE_NAME = 'fonts';
const RECORD_KEY = 'identity_font';
const BRAND_FONT_EVENT = 'brand-font-changed';
const MAX_FONT_BYTES = 15 * 1024 * 1024; // 15 MB

export interface StoredFontBlob {
  fileName: string;
  size: number;
  uploadedAt: string;
  data: ArrayBuffer;
}

interface StoredBrandFontRecord {
  regular: StoredFontBlob | null;
  bold: StoredFontBlob | null;
}

export interface BrandFontSlotInfo {
  fileName: string;
  size: number;
  uploadedAt: string;
}

export interface BrandFontStatus {
  active: boolean;
  regular: BrandFontSlotInfo | null;
  bold: BrandFontSlotInfo | null;
}

let currentStatus: BrandFontStatus = {
  active: false,
  regular: null,
  bold: null,
};

const loadedFaces: FontFace[] = [];

function openFontDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('المتصفح لا يدعم حفظ ملفات الخطوط محلياً.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('تعذر فتح قاعدة حفظ الخطوط المحلية.'));
  });
}

async function readStoredRecord(): Promise<StoredBrandFontRecord> {
  try {
    const db = await openFontDb();
    return await new Promise<StoredBrandFontRecord>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(RECORD_KEY);
      getReq.onsuccess = () => {
        const val = getReq.result as StoredBrandFontRecord | undefined;
        resolve({
          regular: val?.regular ?? null,
          bold: val?.bold ?? null,
        });
      };
      getReq.onerror = () => resolve({ regular: null, bold: null });
    });
  } catch {
    return { regular: null, bold: null };
  }
}

async function writeStoredRecord(record: StoredBrandFontRecord): Promise<void> {
  const db = await openFontDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(record, RECORD_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('تعذر حفظ ملف الخط.'));
  });
}

function clearLoadedFaces() {
  if (typeof document === 'undefined' || !document.fonts) return;
  while (loadedFaces.length > 0) {
    const face = loadedFaces.pop();
    if (face) {
      try {
        document.fonts.delete(face);
      } catch {
        // ignore removal errors
      }
    }
  }
}

async function registerFace(buffer: ArrayBuffer, weight: string): Promise<void> {
  // Clone buffer so IndexedDB/re-loads never hit a detached ArrayBuffer
  const copy = buffer.slice(0);
  const face = new FontFace(BRAND_FONT_FAMILY, copy, {
    style: 'normal',
    weight,
  });
  const loaded = await face.load();
  document.fonts.add(loaded);
  loadedFaces.push(loaded);
}

function applyCssFontVariable(active: boolean) {
  if (typeof document === 'undefined') return;
  if (active) {
    document.documentElement.style.setProperty(
      '--font-sans',
      `"${BRAND_FONT_FAMILY}", ${DEFAULT_CSS_SANS}`
    );
  } else {
    document.documentElement.style.removeProperty('--font-sans');
  }
}

function emitFontChange() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(BRAND_FONT_EVENT));
}

async function applyStoredRecord(record: StoredBrandFontRecord): Promise<BrandFontStatus> {
  clearLoadedFaces();

  const hasRegular = Boolean(record.regular?.data);
  const hasBold = Boolean(record.bold?.data);

  if (hasRegular && hasBold) {
    await registerFace(record.regular!.data, '400');
    await registerFace(record.bold!.data, '600');
    await registerFace(record.bold!.data, '700');
  } else if (hasRegular) {
    // Register as normal so browsers cleanly synthesize bold weights on DOM & Canvas
    await registerFace(record.regular!.data, 'normal');
  } else if (hasBold) {
    await registerFace(record.bold!.data, 'normal');
  }

  const active = hasRegular || hasBold;
  applyCssFontVariable(active);

  currentStatus = {
    active,
    regular: record.regular
      ? {
          fileName: record.regular.fileName,
          size: record.regular.size,
          uploadedAt: record.regular.uploadedAt,
        }
      : null,
    bold: record.bold
      ? {
          fileName: record.bold.fileName,
          size: record.bold.size,
          uploadedAt: record.bold.uploadedAt,
        }
      : null,
  };

  emitFontChange();
  return currentStatus;
}

export function getBrandFontStatus(): BrandFontStatus {
  return currentStatus;
}

export function getActiveArabicFontFamily(): string {
  return currentStatus.active
    ? `"${BRAND_FONT_FAMILY}", ${DEFAULT_ARABIC_FONT}`
    : DEFAULT_ARABIC_FONT;
}

export function subscribeBrandFontChange(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(BRAND_FONT_EVENT, callback);
  return () => window.removeEventListener(BRAND_FONT_EVENT, callback);
}

function validateFontFile(file: File): void {
  const lower = file.name.toLowerCase();
  const validExt =
    lower.endsWith('.otf') ||
    lower.endsWith('.ttf') ||
    lower.endsWith('.woff2') ||
    lower.endsWith('.woff');
  if (!validExt) {
    throw new Error('صيغة الملف غير مدعومة. يرجى اختيار ملف خط بصيغة OTF أو TTF أو WOFF2 أو WOFF.');
  }
  if (file.size <= 0) {
    throw new Error('ملف الخط فارغ.');
  }
  if (file.size > MAX_FONT_BYTES) {
    throw new Error('حجم ملف الخط كبير جداً (الحد الأقصى 15 ميجابايت).');
  }
}

export async function initSavedBrandFont(): Promise<BrandFontStatus> {
  const record = await readStoredRecord();
  if (!record.regular && !record.bold) {
    applyCssFontVariable(false);
    return currentStatus;
  }
  try {
    return await applyStoredRecord(record);
  } catch {
    applyCssFontVariable(false);
    return currentStatus;
  }
}

export async function saveBrandFontFile(
  slot: 'regular' | 'bold',
  file: File
): Promise<BrandFontStatus> {
  validateFontFile(file);
  const buffer = await file.arrayBuffer();

  // Verify the browser can actually parse this font before saving it
  const testFace = new FontFace('BrandIdentityFontVerify', buffer.slice(0));
  try {
    await testFace.load();
  } catch {
    throw new Error('تعذر قراءة ملف الخط. تأكد أن الملف سليم بصيغة OpenType (.otf) أو TrueType (.ttf).');
  }

  const existing = await readStoredRecord();
  const nextRecord: StoredBrandFontRecord = {
    ...existing,
    [slot]: {
      fileName: file.name,
      size: file.size,
      uploadedAt: new Date().toISOString(),
      data: buffer,
    },
  };

  await writeStoredRecord(nextRecord);
  return applyStoredRecord(nextRecord);
}

function isLikelyBoldFileName(name: string): boolean {
  return /(bold|heavy|black|semibold|demibold|extra|عريض|سميك|ثقيل)/i.test(name);
}

export async function saveBrandFontFilesAuto(files: FileList | File[]): Promise<BrandFontStatus> {
  const list = Array.from(files).slice(0, 2);
  if (list.length === 0) return currentStatus;

  if (list.length === 1) {
    const f = list[0];
    const existing = await readStoredRecord();
    // If no regular exists yet, always place single upload into regular so normal & bold both work
    const slot: 'regular' | 'bold' =
      existing.regular && isLikelyBoldFileName(f.name) ? 'bold' : 'regular';
    return saveBrandFontFile(slot, f);
  }

  // Two files selected together: auto-assign Regular & Bold by filename
  const [f1, f2] = list;
  const f1Bold = isLikelyBoldFileName(f1.name);
  const f2Bold = isLikelyBoldFileName(f2.name);

  if (f1Bold && !f2Bold) {
    await saveBrandFontFile('regular', f2);
    return saveBrandFontFile('bold', f1);
  }
  await saveBrandFontFile('regular', f1);
  return saveBrandFontFile('bold', f2);
}

export async function removeBrandFont(
  slot: 'regular' | 'bold' | 'all' = 'all'
): Promise<BrandFontStatus> {
  const existing = await readStoredRecord();
  const nextRecord: StoredBrandFontRecord =
    slot === 'all'
      ? { regular: null, bold: null }
      : {
          ...existing,
          [slot]: null,
        };
  await writeStoredRecord(nextRecord);
  return applyStoredRecord(nextRecord);
}
