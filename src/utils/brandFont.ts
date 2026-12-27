import {
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';

export const BRAND_FONT_FAMILY = 'BrandIdentityFont';
export const DEFAULT_ARABIC_FONT = '"IBM Plex Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif';
export const DEFAULT_CSS_SANS = '"IBM Plex Sans Arabic", system-ui, -apple-system, sans-serif';

const DB_NAME = 'control_room_brand_assets_v1';
const STORE_NAME = 'fonts';
const RECORD_KEY = 'identity_font';
const BRAND_FONT_EVENT = 'brand-font-changed';
const SHARED_WORKSPACE_ID = 'school-main';
const MAX_FONT_BYTES = 15 * 1024 * 1024; // 15 MB
const CHUNK_RAW_BYTES = 450_000; // ~600 KB base64 per Firestore chunk doc (< 1 MiB limit)
const MAX_CHUNKS = 40;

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

interface CloudFontMetaDoc {
  id: string;
  ownerId: string;
  workspaceId: string;
  kind: 'meta';
  slot: BrandFontSlot;
  fileName: string;
  size: number;
  chunkCount: number;
  revision: string;
  uploadedAt: string;
}

let currentStatus: BrandFontStatus = {
  active: false,
  regular: null,
  bold: null,
};

let activeWorkspaceId = SHARED_WORKSPACE_ID;
const loadedFaces: FontFace[] = [];

// Serialize local IndexedDB mutations so concurrent cloud updates for regular & bold never overwrite each other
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

  const hasRegular = Boolean(record.regular?.data && record.regular.data.byteLength > 0);
  const hasBold = Boolean(record.bold?.data && record.bold.data.byteLength > 0);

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
    throw new Error('صيغة الملف غير مدعومة. يرجى اختيار ملف خط بصيغة OTF أو TTF أو WOFF2 أو WOFF.');
  }
  if (file.size <= 0) {
    throw new Error('ملف الخط فارغ.');
  }
  if (file.size > MAX_FONT_BYTES) {
    throw new Error('حجم ملف الخط كبير جداً (الحد الأقصى 15 ميجابايت).');
  }
}

async function upsertFontDoc(
  workspaceId: string,
  docId: string,
  createPayload: Record<string, unknown>,
  updatePayload: Record<string, unknown>
): Promise<void> {
  const ref = doc(db, 'workspaces', workspaceId, 'brandFonts', docId);
  const path = `workspaces/${workspaceId}/brandFonts/${docId}`;
  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch {
    exists = false;
  }

  try {
    if (exists) {
      await updateDoc(ref, updatePayload);
    } else {
      await setDoc(ref, createPayload);
    }
  } catch (err) {
    // Handle concurrent create/delete races gracefully
    const msg = err instanceof Error ? err.message : String(err);
    if (exists && (msg.includes('not-found') || msg.includes('No document to update'))) {
      try {
        await setDoc(ref, createPayload);
        return;
      } catch (retryErr) {
        handleFirestoreError(retryErr, OperationType.CREATE, path);
      }
    }
    if (!exists && (msg.includes('already-exists') || msg.includes('permission-denied'))) {
      try {
        await updateDoc(ref, updatePayload);
        return;
      } catch (retryErr) {
        handleFirestoreError(retryErr, OperationType.UPDATE, path);
      }
    }
    handleFirestoreError(err, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

async function uploadSlotToCloud(
  slot: BrandFontSlot,
  blob: StoredFontBlob,
  workspaceId: string = activeWorkspaceId
): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('جاري الاتصال بقاعدة البيانات لحفظ الخط على جميع الأجهزة، يرجى المحاولة بعد لحظة.');
  }

  const totalBytes = blob.data.byteLength;
  const chunkCount = Math.max(1, Math.ceil(totalBytes / CHUNK_RAW_BYTES));
  if (chunkCount > MAX_CHUNKS) {
    throw new Error('حجم ملف الخط يتجاوز الحد الأقصى للمزامنة السحابية.');
  }

  const revision = blob.revision || makeRevision();
  const safeFileName = clampStr(blob.fileName || `${slot}.otf`, 200) || `${slot}.otf`;
  const safeUploadedAt = clampStr(blob.uploadedAt || new Date().toISOString(), 64);

  // Read previous chunkCount so we can clean up stale trailing chunks after updating
  const metaRef = doc(db, 'workspaces', workspaceId, 'brandFonts', slot);
  let previousChunkCount = 0;
  try {
    const prevSnap = await getDoc(metaRef);
    if (prevSnap.exists()) {
      const prevData = prevSnap.data();
      if (typeof prevData.chunkCount === 'number' && prevData.chunkCount > 0) {
        previousChunkCount = prevData.chunkCount;
      }
    }
  } catch {
    previousChunkCount = 0;
  }

  // 1. Write all chunks first so any listening device reads complete chunks once meta updates
  for (let i = 0; i < chunkCount; i += 1) {
    const start = i * CHUNK_RAW_BYTES;
    const end = Math.min(start + CHUNK_RAW_BYTES, totalBytes);
    const sliceBuf = blob.data.slice(start, end);
    const dataBase64 = arrayBufferToBase64(sliceBuf);
    const chunkDocId = `${slot}__chunk_${i}`;
    await upsertFontDoc(
      workspaceId,
      chunkDocId,
      {
        id: chunkDocId,
        ownerId: uid,
        workspaceId,
        kind: 'chunk',
        slot,
        chunkIndex: i,
        revision,
        dataBase64,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      {
        chunkIndex: i,
        revision,
        dataBase64,
        updatedAt: serverTimestamp(),
      }
    );
  }

  // 2. Write metadata document last (atomic visibility trigger for all other devices)
  await upsertFontDoc(
    workspaceId,
    slot,
    {
      id: slot,
      ownerId: uid,
      workspaceId,
      kind: 'meta',
      slot,
      fileName: safeFileName,
      size: totalBytes,
      chunkCount,
      revision,
      uploadedAt: safeUploadedAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    {
      fileName: safeFileName,
      size: totalBytes,
      chunkCount,
      revision,
      uploadedAt: safeUploadedAt,
      updatedAt: serverTimestamp(),
    }
  );

  // 3. Best-effort cleanup of extra trailing chunks if the new font is smaller than the previous one
  if (previousChunkCount > chunkCount) {
    const cleanupPromises: Promise<unknown>[] = [];
    for (let i = chunkCount; i < previousChunkCount; i += 1) {
      cleanupPromises.push(
        deleteDoc(doc(db, 'workspaces', workspaceId, 'brandFonts', `${slot}__chunk_${i}`)).catch(
          () => undefined
        )
      );
    }
    await Promise.all(cleanupPromises);
  }

  return revision;
}

async function deleteSlotFromCloud(
  slot: BrandFontSlot,
  workspaceId: string = activeWorkspaceId
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;

  const metaRef = doc(db, 'workspaces', workspaceId, 'brandFonts', slot);
  const metaPath = `workspaces/${workspaceId}/brandFonts/${slot}`;
  let chunkCount = 0;
  try {
    const snap = await getDoc(metaRef);
    if (!snap.exists()) return;
    const raw = snap.data();
    if (typeof raw.chunkCount === 'number' && raw.chunkCount > 0) {
      chunkCount = raw.chunkCount;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, metaPath);
  }

  // Delete metadata first so other devices immediately restore default font
  try {
    await deleteDoc(metaRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, metaPath);
  }

  if (chunkCount > 0) {
    const deletions: Promise<unknown>[] = [];
    for (let i = 0; i < chunkCount; i += 1) {
      deletions.push(
        deleteDoc(doc(db, 'workspaces', workspaceId, 'brandFonts', `${slot}__chunk_${i}`)).catch(
          () => undefined
        )
      );
    }
    await Promise.all(deletions);
  }
}

async function downloadSlotFromCloud(
  meta: CloudFontMetaDoc,
  workspaceId: string
): Promise<StoredFontBlob | null> {
  const chunkCount = Math.max(1, Math.min(MAX_CHUNKS, Math.floor(meta.chunkCount)));
  const chunkPromises = Array.from({ length: chunkCount }, (_, i) =>
    getDoc(doc(db, 'workspaces', workspaceId, 'brandFonts', `${meta.slot}__chunk_${i}`))
  );
  const snaps = await Promise.all(chunkPromises);

  const decodedParts: Uint8Array[] = [];
  let totalLength = 0;
  for (let i = 0; i < snaps.length; i += 1) {
    const snap = snaps[i];
    if (!snap.exists()) return null;
    const data = snap.data();
    const b64 = typeof data.dataBase64 === 'string' ? data.dataBase64 : '';
    if (!b64) return null;
    const bytes = base64ToUint8Array(b64);
    decodedParts.push(bytes);
    totalLength += bytes.byteLength;
  }

  if (totalLength <= 0) return null;

  const combined = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of decodedParts) {
    combined.set(part, offset);
    offset += part.byteLength;
  }

  return {
    fileName: meta.fileName,
    size: combined.byteLength,
    uploadedAt: meta.uploadedAt,
    data: combined.buffer,
    revision: meta.revision,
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
 * Subscribe to shared workspace brand font metadata documents in Firestore.
 * Automatically downloads new font revisions to every connected device and caches them in IndexedDB.
 * Also migrates any legacy locally-uploaded font once to Firestore if the cloud has no font yet.
 */
export function subscribeCloudBrandFonts(workspaceId: string = SHARED_WORKSPACE_ID): () => void {
  activeWorkspaceId = workspaceId;
  let cancelled = false;
  const inFlightRevision: Record<BrandFontSlot, string | null> = {
    regular: null,
    bold: null,
  };
  const migratedSlots = new Set<BrandFontSlot>();

  const handleSlotSnapshot = (slot: BrandFontSlot, raw: Record<string, unknown> | null) => {
    if (cancelled) return;

    if (!raw) {
      // Cloud slot does not exist
      void enqueueMutation(async () => {
        if (cancelled) return;
        const local = await readStoredRecord();
        const localSlot = local[slot];
        if (!localSlot) return;

        if (localSlot.syncedToCloud) {
          // Was previously synced and has now been deleted on another device -> clear locally
          const nextRecord: StoredBrandFontRecord = { ...local, [slot]: null };
          await writeStoredRecord(nextRecord);
          if (!cancelled) {
            await applyStoredRecord(nextRecord);
          }
          return;
        }

        // Legacy pre-cloud font found locally while cloud is empty -> auto-migrate once to all devices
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
            console.warn('Could not auto-migrate local brand font to cloud:', err);
          }
        }
      });
      return;
    }

    if (raw.kind !== 'meta' || typeof raw.revision !== 'string') return;
    const meta: CloudFontMetaDoc = {
      id: String(raw.id ?? slot),
      ownerId: String(raw.ownerId ?? ''),
      workspaceId: String(raw.workspaceId ?? workspaceId),
      kind: 'meta',
      slot,
      fileName: String(raw.fileName ?? `${slot}.otf`),
      size: typeof raw.size === 'number' ? raw.size : 0,
      chunkCount: typeof raw.chunkCount === 'number' ? raw.chunkCount : 1,
      revision: raw.revision,
      uploadedAt: String(raw.uploadedAt ?? new Date().toISOString()),
    };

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
        // Already cached locally at exact revision; ensure it's applied & marked synced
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
        const downloaded = await downloadSlotFromCloud(meta, workspaceId);
        if (!downloaded || cancelled) return;

        // Verify browser can parse downloaded font before applying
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
        console.warn(`Failed to sync cloud brand font (${slot}):`, err);
      } finally {
        if (inFlightRevision[slot] === meta.revision) {
          inFlightRevision[slot] = null;
        }
      }
    });
  };

  const unsubRegular = onSnapshot(
    doc(db, 'workspaces', workspaceId, 'brandFonts', 'regular'),
    (snap) => {
      handleSlotSnapshot('regular', snap.exists() ? (snap.data() as Record<string, unknown>) : null);
    },
    (err) => {
      console.warn('Brand font (regular) sync listener error:', err);
    }
  );

  const unsubBold = onSnapshot(
    doc(db, 'workspaces', workspaceId, 'brandFonts', 'bold'),
    (snap) => {
      handleSlotSnapshot('bold', snap.exists() ? (snap.data() as Record<string, unknown>) : null);
    },
    (err) => {
      console.warn('Brand font (bold) sync listener error:', err);
    }
  );

  return () => {
    cancelled = true;
    unsubRegular();
    unsubBold();
  };
}

export async function saveBrandFontFile(
  slot: BrandFontSlot,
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

    // Save locally and apply immediately for instant visual feedback
    const existing = await readStoredRecord();
    const localRecord: StoredBrandFontRecord = {
      ...existing,
      [slot]: blob,
    };
    await writeStoredRecord(localRecord);
    await applyStoredRecord(localRecord);

    // Upload to Firestore so every other device receives this font automatically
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
    // If no regular exists yet, always place single upload into regular so normal & bold both work
    const slot: BrandFontSlot =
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

    // Remove from Firestore so all other devices also revert cleanly
    if (slot === 'all') {
      await Promise.all([
        deleteSlotFromCloud('regular', activeWorkspaceId),
        deleteSlotFromCloud('bold', activeWorkspaceId),
      ]);
    } else {
      await deleteSlotFromCloud(slot, activeWorkspaceId);
    }

    return status;
  });
}
