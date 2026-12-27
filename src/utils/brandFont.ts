import { formatSupabaseError, supabase } from '../supabase';

export const BRAND_FONT_FAMILY = 'BrandIdentityFont';
export const DEFAULT_ARABIC_FONT = '"IBM Plex Sans Arabic", "Readex Pro", "Segoe UI", Tahoma, Arial, sans-serif';
export const DEFAULT_CSS_SANS = '"IBM Plex Sans Arabic", "Readex Pro", system-ui, -apple-system, sans-serif';

const DB_NAME = 'control_room_brand_assets_v1';
const STORE_NAME = 'fonts';
const RECORD_KEY = 'identity_font';
const BRAND_FONT_EVENT = 'brand-font-changed';
const SHARED_WORKSPACE_ID = 'school-main';
const MAX_FONT_BYTES = 15 * 1024 * 1024; // 15 MB

export type BrandFontSlot = 'regular' | 'bold';

export interface StoredFontBlob {
  fileName: string;
  size: number;
  uploadedAt: string;
  data: ArrayBuffer;
  revision?: string;
  syncedToCloud?: boolean;
}

interface StoredBrandFontRecord {
  regular: StoredFontBlob | null;
  bold: StoredFontBlob | null;
}

export interface BrandFontSlotInfo {
  fileName: string;
  size: number;
  uploadedAt: string;
  syncedToCloud: boolean;
}

export interface BrandFontStatus {
  active: boolean;
  regular: BrandFontSlotInfo | null;
  bold: BrandFontSlotInfo | null;
}

interface CloudFontMetaRow {
  workspace_id: string;
  slot: BrandFontSlot;
  file_name: string;
  size: number;
  revision: string;
  uploaded_at: string;
}

let currentStatus: BrandFontStatus = {
  active: false,
  regular: null,
  bold: null,
};

let activeWorkspaceId = SHARED_WORKSPACE_ID;
const loadedFaces: FontFace[] = [];

// Serialize local IndexedDB mutations so concurrent cloud updates never overwrite each other
let recordMutationQueue: Promise<void> = Promise.resolve();
function enqueueMutation<T>(fn: () => Promise<T>): Promise<T> {
  const next = recordMutationQueue.then(fn, fn);
  recordMutationQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const parts: string[] = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
    let chunkStr = '';
    for (let j = 0; j < slice.length; j += 1) {
      chunkStr += String.fromCharCode(slice[j]);
    }
    parts.push(chunkStr);
  }
  return btoa(parts.join(''));
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function makeRevision(): string {
  return `rev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function clampStr(val: string, maxLen: number): string {
  const trimmed = val.trim();
  return trimmed.length <= maxLen ? trimmed : trimmed.slice(0, maxLen);
}

function openFontDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('المتصفح لا يدعم حفظ ملفات الخطوط محلياً.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const dbInstance = req.result;
      if (!dbInstance.objectStoreNames.contains(STORE_NAME)) {
        dbInstance.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('تعذر فتح قاعدة حفظ الخطوط المحلية.'));
  });
}

async function readStoredRecord(): Promise<StoredBrandFontRecord> {
  try {
    const dbInstance = await openFontDb();
    return await new Promise<StoredBrandFontRecord>((resolve) => {
      const tx = dbInstance.transaction(STORE_NAME, 'readonly');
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
  try {
    const dbInstance = await openFontDb();
    await new Promise<void>((resolve, reject) => {
      const tx = dbInstance.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record, RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('تعذر حفظ ملف الخط.'));
    });
  } catch {
    // Allow app to keep working even in private browsing modes where IndexedDB is restricted
  }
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
    const family = `"${BRAND_FONT_FAMILY}", ${DEFAULT_CSS_SANS}`;
    document.documentElement.style.setProperty('--font-sans', family);
    document.documentElement.style.setProperty('--font-display', family);
  } else {
    document.documentElement.style.removeProperty('--font-sans');
    document.documentElement.style.removeProperty('--font-display');
  }
}

function emitFontChange() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(BRAND_FONT_EVENT));
}

async function applyStoredRecord(record: StoredBrandFontRecord): Promise<BrandFontStatus> {
  clearLoadedFaces();

  const hasRegular = Boolean(record.regular?.data && record.regular.data.byteLength > 0);
  const hasBold = Boolean(record.bold?.data && record.bold.data.byteLength > 0);

  if (hasRegular && hasBold) {
    await registerFace(record.regular!.data, '400');
    await registerFace(record.bold!.data, '600');
    await registerFace(record.bold!.data, '700');
  } else if (hasRegular) {
    await registerFace(record.regular!.data, 'normal');
  } else if (hasBold) {
    await registerFace(record.bold!.data, 'normal');
  }

  const active = hasRegular || hasBold;
  applyCssFontVariable(active);

  currentStatus = {
    active,
    regular:
      hasRegular && record.regular
        ? {
            fileName: record.regular.fileName,
            size: record.regular.size,
            uploadedAt: record.regular.uploadedAt,
            syncedToCloud: Boolean(record.regular.syncedToCloud),
          }
        : null,
    bold:
      hasBold && record.bold
        ? {
            fileName: record.bold.fileName,
            size: record.bold.size,
            uploadedAt: record.bold.uploadedAt,
            syncedToCloud: Boolean(record.bold.syncedToCloud),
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
    throw new Error(
      'صيغة الملف غير مدعومة. يرجى اختيار ملف خط بصيغة OTF أو TTF أو WOFF2 أو WOFF.'
    );
  }
  if (file.size <= 0) {
    throw new Error('ملف الخط فارغ.');
  }
  if (file.size > MAX_FONT_BYTES) {
    throw new Error('حجم ملف الخط كبير جداً (الحد الأقصى 15 ميجابايت).');
  }
}

async function uploadSlotToCloud(
  slot: BrandFontSlot,
  blob: StoredFontBlob,
  workspaceId: string = activeWorkspaceId
): Promise<string | null> {
  if (!supabase) return null;

  const { data: userData } = await supabase.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) {
    throw new Error(
      'جاري الاتصال بقاعدة البيانات لحفظ الخط على جميع الأجهزة، يرجى المحاولة بعد لحظة.'
    );
  }

  const totalBytes = blob.data.byteLength;
  const revision = blob.revision || makeRevision();
  const safeFileName = clampStr(blob.fileName || `${slot}.otf`, 200) || `${slot}.otf`;
  const safeUploadedAt = clampStr(blob.uploadedAt || new Date().toISOString(), 64);
  const dataBase64 = arrayBufferToBase64(blob.data);

  const { error } = await supabase.from('brand_fonts').upsert(
    {
      workspace_id: workspaceId,
      slot,
      owner_id: uid,
      file_name: safeFileName,
      size: totalBytes,
      revision,
      uploaded_at: safeUploadedAt,
      data_base64: dataBase64,
    },
    { onConflict: 'workspace_id,slot' }
  );

  if (error) {
    throw formatSupabaseError(error, `brand_fonts/${workspaceId}/${slot}`);
  }

  return revision;
}

async function deleteSlotFromCloud(
  slot: BrandFontSlot,
  workspaceId: string = activeWorkspaceId
): Promise<void> {
  if (!supabase) return;

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user?.id) return;

  const { error } = await supabase
    .from('brand_fonts')
    .delete()
    .eq('workspace_id', workspaceId)
    .eq('slot', slot);

  if (error) {
    throw formatSupabaseError(error, `brand_fonts/${workspaceId}/${slot}`);
  }
}

async function downloadSlotFromCloud(
  meta: CloudFontMetaRow
): Promise<StoredFontBlob | null> {
  if (!supabase) return null;

  const { data, error } = await supabase
    .from('brand_fonts')
    .select('file_name, size, revision, uploaded_at, data_base64')
    .eq('workspace_id', meta.workspace_id)
    .eq('slot', meta.slot)
    .maybeSingle();

  if (error || !data || typeof data.data_base64 !== 'string' || !data.data_base64) {
    return null;
  }

  const bytes = base64ToUint8Array(data.data_base64);
  if (bytes.byteLength <= 0) return null;

  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);

  return {
    fileName: String(data.file_name || meta.file_name),
    size: bytes.byteLength,
    uploadedAt: String(data.uploaded_at || meta.uploaded_at),
    data: buffer,
    revision: String(data.revision || meta.revision),
    syncedToCloud: true,
  };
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

/**
 * Subscribe to shared workspace brand font rows in Supabase.
 * Automatically downloads new font revisions to every connected device and caches them in IndexedDB.
 */
export function subscribeCloudBrandFonts(workspaceId: string = SHARED_WORKSPACE_ID): () => void {
  activeWorkspaceId = workspaceId;
  if (!supabase) return () => {};

  const client = supabase;
  let cancelled = false;
  const inFlightRevision: Record<BrandFontSlot, string | null> = {
    regular: null,
    bold: null,
  };
  const migratedSlots = new Set<BrandFontSlot>();

  const handleSlotState = (slot: BrandFontSlot, meta: CloudFontMetaRow | null) => {
    if (cancelled) return;

    if (!meta) {
      void enqueueMutation(async () => {
        if (cancelled) return;
        const local = await readStoredRecord();
        const localSlot = local[slot];
        if (!localSlot) return;

        if (localSlot.syncedToCloud) {
          const nextRecord: StoredBrandFontRecord = { ...local, [slot]: null };
          await writeStoredRecord(nextRecord);
          if (!cancelled) {
            await applyStoredRecord(nextRecord);
          }
          return;
        }

        // Auto-migrate legacy locally-uploaded font once to Supabase if cloud is empty
        if (!migratedSlots.has(slot) && localSlot.data && localSlot.data.byteLength > 0) {
          migratedSlots.add(slot);
          try {
            const revision = makeRevision();
            const migratedBlob: StoredFontBlob = {
              ...localSlot,
              revision,
              syncedToCloud: true,
            };
            await uploadSlotToCloud(slot, migratedBlob, workspaceId);
            const latestLocal = await readStoredRecord();
            if (latestLocal[slot]) {
              const updated: StoredBrandFontRecord = {
                ...latestLocal,
                [slot]: { ...latestLocal[slot]!, revision, syncedToCloud: true },
              };
              await writeStoredRecord(updated);
              if (!cancelled) {
                await applyStoredRecord(updated);
              }
            }
          } catch (err) {
            console.warn('Could not auto-migrate local brand font to Supabase:', err);
          }
        }
      });
      return;
    }

    if (inFlightRevision[slot] === meta.revision) return;

    void enqueueMutation(async () => {
      if (cancelled) return;
      const local = await readStoredRecord();
      const localSlot = local[slot];

      if (
        localSlot &&
        localSlot.revision === meta.revision &&
        localSlot.data &&
        localSlot.data.byteLength > 0
      ) {
        if (!localSlot.syncedToCloud || !currentStatus[slot]?.syncedToCloud) {
          const updated: StoredBrandFontRecord = {
            ...local,
            [slot]: { ...localSlot, syncedToCloud: true },
          };
          await writeStoredRecord(updated);
          if (!cancelled) {
            await applyStoredRecord(updated);
          }
        }
        return;
      }

      inFlightRevision[slot] = meta.revision;
      try {
        const downloaded = await downloadSlotFromCloud(meta);
        if (!downloaded || cancelled) return;

        const verifyFace = new FontFace('BrandIdentityFontCloudVerify', downloaded.data.slice(0));
        await verifyFace.load();

        const latestLocal = await readStoredRecord();
        const nextRecord: StoredBrandFontRecord = {
          ...latestLocal,
          [slot]: downloaded,
        };
        await writeStoredRecord(nextRecord);
        if (!cancelled) {
          await applyStoredRecord(nextRecord);
        }
      } catch (err) {
        console.warn(`Failed to sync Supabase brand font (${slot}):`, err);
      } finally {
        if (inFlightRevision[slot] === meta.revision) {
          inFlightRevision[slot] = null;
        }
      }
    });
  };

  const syncAllMeta = async () => {
    try {
      const { data, error } = await client
        .from('brand_fonts')
        .select('workspace_id, slot, file_name, size, revision, uploaded_at')
        .eq('workspace_id', workspaceId);

      if (error || cancelled) return;
      const rows = (data ?? []) as CloudFontMetaRow[];
      const reg = rows.find((r) => r.slot === 'regular') ?? null;
      const bold = rows.find((r) => r.slot === 'bold') ?? null;
      handleSlotState('regular', reg);
      handleSlotState('bold', bold);
    } catch (err) {
      console.warn('Brand font initial sync warning:', err);
    }
  };

  void syncAllMeta();

  const channel = client
    .channel(`brand-fonts-${workspaceId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'brand_fonts',
        filter: `workspace_id=eq.${workspaceId}`,
      },
      () => {
        void syncAllMeta();
      }
    )
    .subscribe();

  return () => {
    cancelled = true;
    void client.removeChannel(channel);
  };
}

export async function saveBrandFontFile(
  slot: BrandFontSlot,
  file: File
): Promise<BrandFontStatus> {
  validateFontFile(file);
  const buffer = await file.arrayBuffer();

  const testFace = new FontFace('BrandIdentityFontVerify', buffer.slice(0));
  try {
    await testFace.load();
  } catch {
    throw new Error(
      'تعذر قراءة ملف الخط. تأكد أن الملف سليم بصيغة OpenType (.otf) أو TrueType (.ttf).'
    );
  }

  return enqueueMutation(async () => {
    const revision = makeRevision();
    const blob: StoredFontBlob = {
      fileName: file.name,
      size: file.size,
      uploadedAt: new Date().toISOString(),
      data: buffer,
      revision,
      syncedToCloud: false,
    };

    const existing = await readStoredRecord();
    const localRecord: StoredBrandFontRecord = {
      ...existing,
      [slot]: blob,
    };
    await writeStoredRecord(localRecord);
    const localStatus = await applyStoredRecord(localRecord);

    if (!supabase) {
      return localStatus;
    }

    await uploadSlotToCloud(slot, blob, activeWorkspaceId);

    const syncedRecord: StoredBrandFontRecord = {
      ...(await readStoredRecord()),
      [slot]: { ...blob, syncedToCloud: true },
    };
    await writeStoredRecord(syncedRecord);
    return applyStoredRecord(syncedRecord);
  });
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
    const slot: BrandFontSlot =
      existing.regular && isLikelyBoldFileName(f.name) ? 'bold' : 'regular';
    return saveBrandFontFile(slot, f);
  }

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
  slot: BrandFontSlot | 'all' = 'all'
): Promise<BrandFontStatus> {
  return enqueueMutation(async () => {
    const existing = await readStoredRecord();
    const nextRecord: StoredBrandFontRecord =
      slot === 'all'
        ? { regular: null, bold: null }
        : {
            ...existing,
            [slot]: null,
          };
    await writeStoredRecord(nextRecord);
    const status = await applyStoredRecord(nextRecord);

    if (supabase) {
      if (slot === 'all') {
        await Promise.all([
          deleteSlotFromCloud('regular', activeWorkspaceId),
          deleteSlotFromCloud('bold', activeWorkspaceId),
        ]);
      } else {
        await deleteSlotFromCloud(slot, activeWorkspaceId);
      }
    }

    return status;
  });
}
