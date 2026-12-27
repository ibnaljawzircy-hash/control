import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInAnonymously } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  AttendanceStatus,
  Committee,
  CommitteeDayArchive,
  CommitteeDayArchiveMap,
  CommitteeRequest,
  ControlRoomState,
  ExamSession,
  PaperClassSection,
  PaperTrackingMap,
  PaperTrackingRecord,
  RequestStatus,
  RequestType,
  StudentRecord,
  TeacherRecord,
} from '../types/control';
import { ImportedStudentRow, ImportedTeacherRow } from '../utils/excel';
import {
  AutoDistributionResult,
  DistributableStudentInput,
} from '../utils/distribution';
import {
  computeLiveScheduleState,
  inferRequestExamDayId,
  resolveCommitteeProctorDuty,
  resolveScheduledPeriodForDisplay,
} from '../utils/schedule';
import { playAlertTone } from '../utils/sound';
import { subscribeCloudBrandFonts } from '../utils/brandFont';
import {
  createDefaultLocalState,
  loadLocalState,
  localAutoDistributeCommittees,
  localImportCommitteesStudents,
  localImportTeachers,
  saveLocalState,
} from '../utils/localControlStore';

export const SHARED_WORKSPACE_ID = 'school-main';

export type PaperTrackingPatchInput = Partial<Omit<PaperTrackingRecord, 'key' | 'updatedAt'>> & {
  dayId: string;
  periodNumber: 1 | 2;
  stageId: string;
  classId: string;
};

export interface CreateRequestInput {
  committeeId: string;
  type: RequestType;
  studentName?: string;
  seatNumber?: string;
  guardianPhone?: string;
  items?: string[];
  notes?: string;
}

export interface CommitteeInput {
  number: number;
  name: string;
  room: string;
  floor: string;
  proctorName: string;
  subject: string;
  stageId?: string;
  studentCount: number;
}

// ==================== SANITIZATION & BLUEPRINT HELPERS ====================

function makeValidId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12)
      : Math.random().toString(36).replace(/[^a-zA-Z0-9]/g, '').slice(0, 10);
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'doc';
  return `${safePrefix}-${rand}`.slice(0, 120);
}

function sanitizeDocId(raw: string, fallbackPrefix = 'id', maxLen = 128): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : makeValidId(fallbackPrefix);
}

function toTrackingDocId(key: string): string {
  return sanitizeDocId(key.replace(/::/g, '__'), 'pt', 120);
}

function clampString(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function clampOptionalString(val: unknown, maxLen: number): string | undefined {
  if (val === undefined || val === null) return undefined;
  const s = String(val).trim().slice(0, maxLen);
  return s.length > 0 ? s : undefined;
}

function clampNullableString(val: unknown, maxLen: number): string | null {
  if (val === undefined || val === null) return null;
  const s = String(val).trim().slice(0, maxLen);
  return s.length > 0 ? s : null;
}

function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return value;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function sanitizeStudentsList(students: StudentRecord[]): StudentRecord[] {
  return (students ?? []).slice(0, 200).map((s, idx) =>
    stripUndefinedDeep({
      id: sanitizeDocId(s.id || `stu-${idx + 1}`, 'stu', 64),
      seatNumber: clampString(s.seatNumber || String(idx + 1).padStart(2, '0'), 32),
      name: clampString(s.name || 'طالب', 120),
      nationalId: clampOptionalString(s.nationalId, 32),
      grade: clampOptionalString(s.grade, 64),
      section: clampOptionalString(s.section, 32),
      guardianPhone: clampOptionalString(s.guardianPhone, 32),
      status: s.status || AttendanceStatus.UNMARKED,
      updatedAt: clampOptionalString(s.updatedAt, 64),
    })
  );
}

function buildCommitteeCreateDoc(
  uid: string,
  committee: Committee
): Record<string, unknown> {
  const students = sanitizeStudentsList(committee.students);
  const num = Math.max(1, Math.min(999, Math.floor(committee.number || 1)));
  return stripUndefinedDeep({
    id: committee.id,
    ownerId: uid,
    workspaceId: SHARED_WORKSPACE_ID,
    number: num,
    name: clampString(committee.name || `لجنة ${num}`, 100) || `لجنة ${num}`,
    room: clampString(committee.room ?? '', 100),
    floor: clampString(committee.floor ?? '', 80),
    proctorName: clampString(committee.proctorName ?? 'مشرف اللجنة', 120),
    subject: clampString(committee.subject ?? 'الاختبار العام', 120),
    stageId: sanitizeDocId(committee.stageId || 'stage-elementary', 'stage', 64),
    studentCount: Math.max(0, Math.min(200, students.length > 0 ? students.length : Math.floor(committee.studentCount || 0))),
    students,
    attendanceSubmittedAt: clampNullableString(committee.attendanceSubmittedAt, 64),
    papersReceivedAt: clampNullableString(committee.papersReceivedAt, 64),
    papersReturnedAt: clampNullableString(committee.papersReturnedAt, 64),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

function buildCommitteeReplacePatch(committee: Committee): Record<string, unknown> {
  const students = sanitizeStudentsList(committee.students);
  const num = Math.max(1, Math.min(999, Math.floor(committee.number || 1)));
  return stripUndefinedDeep({
    number: num,
    name: clampString(committee.name || `لجنة ${num}`, 100) || `لجنة ${num}`,
    room: clampString(committee.room ?? '', 100),
    floor: clampString(committee.floor ?? '', 80),
    proctorName: clampString(committee.proctorName ?? 'مشرف اللجنة', 120),
    subject: clampString(committee.subject ?? 'الاختبار العام', 120),
    stageId: sanitizeDocId(committee.stageId || 'stage-elementary', 'stage', 64),
    studentCount: Math.max(0, Math.min(200, students.length > 0 ? students.length : Math.floor(committee.studentCount || 0))),
    students,
    attendanceSubmittedAt: clampNullableString(committee.attendanceSubmittedAt, 64),
    papersReceivedAt: clampNullableString(committee.papersReceivedAt, 64),
    papersReturnedAt: clampNullableString(committee.papersReturnedAt, 64),
    updatedAt: serverTimestamp(),
  });
}

function mapCommitteeSnapshot(docId: string, raw: Record<string, unknown>): Committee {
  const students: StudentRecord[] = Array.isArray(raw.students)
    ? raw.students.map((item: unknown, idx: number) => {
        const s = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        return {
          id: String(s.id ?? `${docId}-stu-${idx + 1}`),
          seatNumber: String(s.seatNumber ?? String(idx + 1).padStart(2, '0')),
          name: String(s.name ?? ''),
          nationalId: s.nationalId ? String(s.nationalId) : undefined,
          grade: s.grade ? String(s.grade) : undefined,
          section: s.section ? String(s.section) : undefined,
          guardianPhone: s.guardianPhone ? String(s.guardianPhone) : undefined,
          status: (s.status as AttendanceStatus) || AttendanceStatus.UNMARKED,
          updatedAt: s.updatedAt ? String(s.updatedAt) : undefined,
        };
      })
    : [];

  return {
    id: String(raw.id ?? docId),
    number: Number(raw.number ?? 1),
    name: String(raw.name ?? `لجنة ${raw.number ?? 1}`),
    room: typeof raw.room === 'string' ? raw.room : '',
    floor: typeof raw.floor === 'string' ? raw.floor : '',
    proctorName: String(raw.proctorName ?? 'مشرف اللجنة'),
    subject: String(raw.subject ?? 'الاختبار العام'),
    stageId: String(raw.stageId ?? 'stage-elementary'),
    studentCount: students.length > 0 ? students.length : Number(raw.studentCount ?? 0),
    students,
    attendanceSubmittedAt: raw.attendanceSubmittedAt ? String(raw.attendanceSubmittedAt) : undefined,
    papersReceivedAt: raw.papersReceivedAt ? String(raw.papersReceivedAt) : null,
    papersReturnedAt: raw.papersReturnedAt ? String(raw.papersReturnedAt) : null,
  };
}

function mapRequestSnapshot(docId: string, raw: Record<string, unknown>): CommitteeRequest {
  return {
    id: String(raw.id ?? docId),
    committeeId: String(raw.committeeId ?? ''),
    type: raw.type as RequestType,
    status: raw.status as RequestStatus,
    studentName: raw.studentName ? String(raw.studentName) : undefined,
    seatNumber: raw.seatNumber ? String(raw.seatNumber) : undefined,
    guardianPhone: raw.guardianPhone ? String(raw.guardianPhone) : undefined,
    items: Array.isArray(raw.items) ? raw.items.map(String) : undefined,
    notes: raw.notes ? String(raw.notes) : undefined,
    examDayId: raw.examDayId ? String(raw.examDayId) : undefined,
    createdAt: String(raw.createdAtIso ?? new Date().toISOString()),
    acknowledgedAt: raw.acknowledgedAt ? String(raw.acknowledgedAt) : undefined,
    resolvedAt: raw.resolvedAt ? String(raw.resolvedAt) : undefined,
    handledBy: raw.handledBy ? String(raw.handledBy) : undefined,
  };
}

export function makeDayArchiveId(dayId: string, committeeId: string): string {
  return sanitizeDocId(`${dayId}__${committeeId}`, 'arch', 120);
}

/**
 * Projects a committee's daily operational state (student attendance statuses,
 * attendanceSubmittedAt, papersReceivedAt, papersReturnedAt) strictly for `dayId`.
 * Each exam day is completely isolated: if no day archive exists yet for `dayId`,
 * all students start UNMARKED and paper/submission timestamps start empty.
 */
export function projectCommitteeForDay(
  committee: Committee,
  dayId: string,
  dayArchives?: CommitteeDayArchiveMap
): Committee {
  const archive = dayArchives?.[makeDayArchiveId(dayId, committee.id)];
  if (!archive) {
    return {
      ...committee,
      students: (committee.students ?? []).map((s) => ({
        ...s,
        status: AttendanceStatus.UNMARKED,
        updatedAt: undefined,
      })),
      attendanceSubmittedAt: undefined,
      papersReceivedAt: null,
      papersReturnedAt: null,
    };
  }

  const archivedById = new Map<string, StudentRecord>();
  const archivedBySeatName = new Map<string, StudentRecord>();
  for (const stu of archive.students ?? []) {
    if (stu.id) archivedById.set(stu.id, stu);
    archivedBySeatName.set(`${stu.seatNumber}::${stu.name}`, stu);
  }

  const projectedStudents = (committee.students ?? []).map((s) => {
    const matched =
      archivedById.get(s.id) ?? archivedBySeatName.get(`${s.seatNumber}::${s.name}`);
    if (!matched) {
      return {
        ...s,
        status: AttendanceStatus.UNMARKED,
        updatedAt: undefined,
      };
    }
    return {
      ...s,
      status: matched.status || AttendanceStatus.UNMARKED,
      updatedAt: matched.updatedAt,
    };
  });

  return {
    ...committee,
    students: projectedStudents,
    studentCount:
      projectedStudents.length > 0 ? projectedStudents.length : committee.studentCount,
    attendanceSubmittedAt: archive.attendanceSubmittedAt ?? undefined,
    papersReceivedAt: archive.papersReceivedAt ?? null,
    papersReturnedAt: archive.papersReturnedAt ?? null,
  };
}

function mapDayArchiveSnapshot(
  docId: string,
  raw: Record<string, unknown>
): CommitteeDayArchive | null {
  const dayId = String(raw.dayId ?? '');
  const committeeId = String(raw.committeeId ?? '');
  if (!dayId || !committeeId) return null;

  const students: StudentRecord[] = Array.isArray(raw.students)
    ? raw.students.map((item: unknown, idx: number) => {
        const s = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        return {
          id: String(s.id ?? `${committeeId}-stu-${idx + 1}`),
          seatNumber: String(s.seatNumber ?? String(idx + 1).padStart(2, '0')),
          name: String(s.name ?? ''),
          nationalId: s.nationalId ? String(s.nationalId) : undefined,
          grade: s.grade ? String(s.grade) : undefined,
          section: s.section ? String(s.section) : undefined,
          guardianPhone: s.guardianPhone ? String(s.guardianPhone) : undefined,
          status: (s.status as AttendanceStatus) || AttendanceStatus.UNMARKED,
          updatedAt: s.updatedAt ? String(s.updatedAt) : undefined,
        };
      })
    : [];

  return {
    id: String(raw.id ?? docId),
    dayId,
    dayName: raw.dayName ? String(raw.dayName) : undefined,
    dateText: raw.dateText ? String(raw.dateText) : undefined,
    committeeId,
    committeeNumber: Number(raw.committeeNumber ?? 1),
    committeeName: String(raw.committeeName ?? `لجنة ${raw.committeeNumber ?? 1}`),
    room: typeof raw.room === 'string' ? raw.room : undefined,
    floor: typeof raw.floor === 'string' ? raw.floor : undefined,
    stageId: String(raw.stageId ?? 'stage-elementary'),
    proctorName: raw.proctorName ? String(raw.proctorName) : undefined,
    subject: raw.subject ? String(raw.subject) : undefined,
    studentCount: students.length > 0 ? students.length : Number(raw.studentCount ?? 0),
    students,
    attendanceSubmittedAt: raw.attendanceSubmittedAt ? String(raw.attendanceSubmittedAt) : null,
    papersReceivedAt: raw.papersReceivedAt ? String(raw.papersReceivedAt) : null,
    papersReturnedAt: raw.papersReturnedAt ? String(raw.papersReturnedAt) : null,
    completedAt: raw.completedAt ? String(raw.completedAt) : null,
    savedAtIso: String(raw.savedAtIso ?? new Date().toISOString()),
  };
}

function buildDayArchiveDocs(
  uid: string,
  state: ControlRoomState,
  committee: Committee,
  options?: { dayId?: string; markCompleted?: boolean }
) {
  const stageId = sanitizeDocId(
    committee.stageId || state.session.activeStageId || 'stage-elementary',
    'stage',
    64
  );
  const sch = computeLiveScheduleState(state.session, Date.now(), stageId, options?.dayId);
  const resolvedDayId = sanitizeDocId(options?.dayId || sch.day.id || 'day-sun', 'day', 64);
  const archiveId = makeDayArchiveId(resolvedDayId, committee.id);
  const existingArchive = state.dayArchives?.[archiveId];

  const duty = resolveCommitteeProctorDuty(
    state.session,
    committee,
    sch,
    state.teachers ?? [],
    state.committees
  );
  const periodInfo = resolveScheduledPeriodForDisplay(sch);
  const students = sanitizeStudentsList(committee.students);
  const nowIso = new Date().toISOString();
  const num = Math.max(1, Math.min(999, Math.floor(committee.number || 1)));

  const resolvedCompletedAt = options?.markCompleted
    ? nowIso
    : committee.papersReturnedAt
      ? existingArchive?.completedAt || committee.papersReturnedAt
      : existingArchive?.completedAt ?? null;

  const ref = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'dayArchives', archiveId);
  const path = `workspaces/${SHARED_WORKSPACE_ID}/dayArchives/${archiveId}`;

  const mutableFields = stripUndefinedDeep({
    dayName: clampOptionalString(sch.day.dayName, 64),
    dateText: clampOptionalString(sch.dateText, 64),
    committeeNumber: num,
    committeeName: clampString(committee.name || `لجنة ${num}`, 100) || `لجنة ${num}`,
    room: clampOptionalString(committee.room, 100) ?? '',
    floor: clampOptionalString(committee.floor, 80) ?? '',
    stageId,
    proctorName: clampOptionalString(duty.proctorName || committee.proctorName, 120) ?? '',
    subject: clampOptionalString(periodInfo.subject || committee.subject, 120) ?? '',
    studentCount: Math.max(
      0,
      Math.min(200, students.length > 0 ? students.length : Math.floor(committee.studentCount || 0))
    ),
    students,
    attendanceSubmittedAt: clampNullableString(committee.attendanceSubmittedAt, 64),
    papersReceivedAt: clampNullableString(committee.papersReceivedAt, 64),
    papersReturnedAt: clampNullableString(committee.papersReturnedAt, 64),
    completedAt: clampNullableString(resolvedCompletedAt, 64),
    savedAtIso: nowIso,
    updatedAt: serverTimestamp(),
  });

  const createPayload = stripUndefinedDeep({
    id: archiveId,
    ownerId: uid,
    workspaceId: SHARED_WORKSPACE_ID,
    dayId: resolvedDayId,
    committeeId: committee.id,
    ...mutableFields,
    createdAt: serverTimestamp(),
  });

  return { ref, path, mutableFields, createPayload };
}

async function upsertDayArchiveSafe(
  uid: string,
  state: ControlRoomState,
  committee: Committee,
  options?: { dayId?: string; markCompleted?: boolean }
): Promise<void> {
  const { ref, path, mutableFields, createPayload } = buildDayArchiveDocs(
    uid,
    state,
    committee,
    options
  );

  let existsInDb = false;
  try {
    const snap = await getDoc(ref);
    existsInDb = snap.exists();
  } catch {
    // Fall back to local cache hint if getDoc fails transiently
    const archiveId = String(createPayload.id ?? '');
    existsInDb = Boolean(state.dayArchives?.[archiveId]);
  }

  if (existsInDb) {
    try {
      await updateDoc(ref, mutableFields);
      return;
    } catch (err) {
      const code = String((err as { code?: string })?.code ?? '').toLowerCase();
      if (code.includes('not-found')) {
        try {
          await setDoc(ref, createPayload);
          return;
        } catch (setErr) {
          handleFirestoreError(setErr, OperationType.CREATE, path);
        }
      }
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  } else {
    try {
      await setDoc(ref, createPayload);
      return;
    } catch (err) {
      const code = String((err as { code?: string })?.code ?? '').toLowerCase();
      // If another device created the doc concurrently, retry as an update
      if (code.includes('permission-denied') || code.includes('already-exists')) {
        try {
          await updateDoc(ref, mutableFields);
          return;
        } catch (updateErr) {
          handleFirestoreError(updateErr, OperationType.UPDATE, path);
        }
      }
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  }
}

function mapTeacherSnapshot(docId: string, raw: Record<string, unknown>): TeacherRecord {
  return {
    id: String(raw.id ?? docId),
    name: String(raw.name ?? ''),
    specialty: raw.specialty ? String(raw.specialty) : undefined,
    phone: raw.phone ? String(raw.phone) : undefined,
    teachingClasses: raw.teachingClasses ? String(raw.teachingClasses) : undefined,
    assignedCommitteeId: raw.assignedCommitteeId ? String(raw.assignedCommitteeId) : undefined,
  };
}

function mapPaperTrackingSnapshot(raw: Record<string, unknown>): PaperTrackingRecord | null {
  const key = String(raw.key ?? '');
  if (!key) return null;
  return {
    key,
    dayId: String(raw.dayId ?? ''),
    periodNumber: Number(raw.periodNumber) === 2 ? 2 : 1,
    stageId: String(raw.stageId ?? ''),
    classId: String(raw.classId ?? ''),
    teacherName: raw.teacherName ? String(raw.teacherName) : undefined,
    questionsCopiedAt: raw.questionsCopiedAt ? String(raw.questionsCopiedAt) : null,
    receivedFromProctorsAt: raw.receivedFromProctorsAt ? String(raw.receivedFromProctorsAt) : null,
    essayGradedAt: raw.essayGradedAt ? String(raw.essayGradedAt) : null,
    autoGradedAt: raw.autoGradedAt ? String(raw.autoGradedAt) : null,
    recordedAt: raw.recordedAt ? String(raw.recordedAt) : null,
    auditedAt: raw.auditedAt ? String(raw.auditedAt) : null,
    printedAt: raw.printedAt ? String(raw.printedAt) : null,
    matchedAt: raw.matchedAt ? String(raw.matchedAt) : null,
    answerSheetsReceivedAt: raw.answerSheetsReceivedAt ? String(raw.answerSheetsReceivedAt) : null,
    archivedAt: raw.archivedAt ? String(raw.archivedAt) : null,
    notes: raw.notes ? String(raw.notes) : undefined,
    updatedAt: raw.updatedAtIso ? String(raw.updatedAtIso) : undefined,
  };
}

async function commitBatchedOps(
  ops: Array<(batch: WriteBatch) => void>,
  opPath: string
): Promise<void> {
  const CHUNK_SIZE = 350;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const apply of chunk) {
      apply(batch);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, opPath);
    }
  }
}

async function loadBestSeedState(): Promise<ControlRoomState> {
  // 1. If local Node backend (AI Studio) has existing saved data, carry it over into Firestore once
  try {
    const res = await fetch('/api/state', { headers: { Accept: 'application/json' } });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && ct.includes('application/json')) {
      const parsed = (await res.json()) as Partial<ControlRoomState>;
      if (parsed?.session && Array.isArray(parsed.committees) && parsed.committees.length > 0) {
        return {
          session: parsed.session,
          committees: parsed.committees,
          requests: Array.isArray(parsed.requests) ? parsed.requests : [],
          teachers: Array.isArray(parsed.teachers) ? parsed.teachers : [],
          paperClasses: parsed.paperClasses ?? {},
          paperTracking: parsed.paperTracking ?? {},
        };
      }
    }
  } catch {
    // static hosting (Vercel) has no /api/state
  }

  // 2. Fall back to local browser cache if available, otherwise clean defaults
  try {
    const local = loadLocalState();
    if (local?.session && Array.isArray(local.committees) && local.committees.length > 0) {
      return local;
    }
  } catch {
    // ignore
  }
  return createDefaultLocalState();
}

function isAnonymousAuthDisabledError(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  return (
    code === 'auth/operation-not-allowed' ||
    code === 'auth/admin-restricted-operation' ||
    msg.includes('operation-not-allowed') ||
    msg.includes('admin-restricted-operation')
  );
}

function resolveStageSubject(session: ExamSession, stageId?: string): string {
  const stage =
    session.stages?.find((s) => s.id === stageId) ??
    session.stages?.find((s) => s.id === session.activeStageId) ??
    session.stages?.[0];
  const day = stage?.scheduleDays?.[0] ?? session.scheduleDays?.[0];
  return day?.period1?.subject || 'الاختبار العام';
}

// ==================== MAIN HOOK ====================

export function useControlRoom(soundEnabled: boolean) {
  const [state, setState] = useState<ControlRoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [anonymousAuthDisabled, setAnonymousAuthDisabled] = useState(false);
  const [connected, setConnected] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const uidRef = useRef<string | null>(null);
  const stateRef = useRef<ControlRoomState | null>(null);
  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;

  const knownRequestIdsRef = useRef<Set<string> | null>(null);

  const refetch = useCallback(() => {
    setLoading(true);
    setError(null);
    setAnonymousAuthDisabled(false);
    setReloadNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const unsubs: Array<() => void> = [];

    const ensureAuthenticatedUid = (): Promise<string> =>
      new Promise((resolve, reject) => {
        let settled = false;
        const unsub = onAuthStateChanged(
          auth,
          async (user) => {
            if (settled) return;
            if (user) {
              settled = true;
              unsub();
              resolve(user.uid);
              return;
            }
            try {
              const cred = await signInAnonymously(auth);
              if (!settled) {
                settled = true;
                unsub();
                resolve(cred.user.uid);
              }
            } catch (err) {
              if (!settled) {
                settled = true;
                unsub();
                reject(err);
              }
            }
          },
          (err) => {
            if (!settled) {
              settled = true;
              unsub();
              reject(err);
            }
          }
        );
      });

    const ensureWorkspaceMembership = async (uid: string): Promise<void> => {
      const wsPath = `workspaces/${SHARED_WORKSPACE_ID}`;
      const memberPath = `${wsPath}/members/${uid}`;
      const memberRef = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'members', uid);

      // Step 1: Check if this device/session is already enrolled
      const memberSnap = await getDoc(memberRef);
      if (memberSnap.exists()) {
        return;
      }

      // Step 2: Try enrolling into existing shared workspace
      try {
        await setDoc(memberRef, {
          uid,
          workspaceId: SHARED_WORKSPACE_ID,
          role: 'operator',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return;
      } catch {
        // Workspace likely does not exist yet — proceed to bootstrap it once
      }

      // Step 3: Bootstrap shared workspace (if it doesn't exist) and enroll member
      const seed = await loadBestSeedState();
      const wsRef = doc(db, 'workspaces', SHARED_WORKSPACE_ID);
      let createdFreshWorkspace = false;

      try {
        await setDoc(
          wsRef,
          stripUndefinedDeep({
            ownerId: uid,
            workspaceId: SHARED_WORKSPACE_ID,
            session: seed.session,
            paperClasses: seed.paperClasses ?? {},
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
        createdFreshWorkspace = true;
      } catch {
        // Another device may have just created it simultaneously; enroll now
      }

      try {
        await setDoc(memberRef, {
          uid,
          workspaceId: SHARED_WORKSPACE_ID,
          role: 'operator',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, memberPath);
      }

      // Step 4: If we just created the shared workspace for the very first time, seed committees & teachers
      if (createdFreshWorkspace) {
        const seedOps: Array<(b: WriteBatch) => void> = [];

        for (const c of seed.committees.slice(0, 100)) {
          const cid = sanitizeDocId(c.id || `com-${c.number}`, `com-${c.number}`, 120);
          const ref = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'committees', cid);
          seedOps.push((b) => b.set(ref, buildCommitteeCreateDoc(uid, { ...c, id: cid })));
        }

        for (const t of (seed.teachers ?? []).slice(0, 200)) {
          const tid = sanitizeDocId(t.id, 'tch', 120);
          const ref = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'teachers', tid);
          seedOps.push((b) =>
            b.set(
              ref,
              stripUndefinedDeep({
                id: tid,
                ownerId: uid,
                workspaceId: SHARED_WORKSPACE_ID,
                name: clampString(t.name || 'معلم', 120) || 'معلم',
                specialty: clampOptionalString(t.specialty, 100),
                phone: clampOptionalString(t.phone, 32),
                teachingClasses: clampOptionalString(t.teachingClasses, 300),
                assignedCommitteeId: clampOptionalString(t.assignedCommitteeId, 128),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            )
          );
        }

        const validCommitteeIds = new Set(
          seed.committees
            .slice(0, 100)
            .map((c) => sanitizeDocId(c.id || `com-${c.number}`, `com-${c.number}`, 120))
        );

        for (const r of (seed.requests ?? []).slice(0, 150)) {
          const cid = sanitizeDocId(r.committeeId, 'com', 120);
          if (!validCommitteeIds.has(cid)) continue;
          const rid = sanitizeDocId(r.id, 'req', 120);
          const ref = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'requests', rid);
          seedOps.push((b) =>
            b.set(
              ref,
              stripUndefinedDeep({
                id: rid,
                ownerId: uid,
                workspaceId: SHARED_WORKSPACE_ID,
                committeeId: cid,
                type: r.type,
                status: r.status,
                studentName: clampOptionalString(r.studentName, 120),
                seatNumber: clampOptionalString(r.seatNumber, 32),
                guardianPhone: clampOptionalString(r.guardianPhone, 32),
                items:
                  Array.isArray(r.items) && r.items.length > 0
                    ? r.items.slice(0, 20).map((it) => clampString(it, 100))
                    : undefined,
                notes: clampOptionalString(r.notes, 500),
                createdAtIso: clampString(r.createdAt || new Date().toISOString(), 64),
                acknowledgedAt: clampOptionalString(r.acknowledgedAt, 64),
                resolvedAt: clampOptionalString(r.resolvedAt, 64),
                handledBy: clampOptionalString(r.handledBy, 120),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            )
          );
        }

        for (const rec of Object.values(seed.paperTracking ?? {}).slice(0, 250)) {
          const docId = toTrackingDocId(rec.key);
          const ref = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'paperTracking', docId);
          seedOps.push((b) =>
            b.set(
              ref,
              stripUndefinedDeep({
                key: clampString(rec.key, 200),
                ownerId: uid,
                workspaceId: SHARED_WORKSPACE_ID,
                dayId: clampString(rec.dayId, 64),
                periodNumber: rec.periodNumber === 2 ? 2 : 1,
                stageId: clampString(rec.stageId, 64),
                classId: clampString(rec.classId, 64),
                teacherName: clampOptionalString(rec.teacherName, 120),
                questionsCopiedAt: clampNullableString(rec.questionsCopiedAt, 64),
                receivedFromProctorsAt: clampNullableString(rec.receivedFromProctorsAt, 64),
                essayGradedAt: clampNullableString(rec.essayGradedAt, 64),
                autoGradedAt: clampNullableString(rec.autoGradedAt, 64),
                recordedAt: clampNullableString(rec.recordedAt, 64),
                auditedAt: clampNullableString(rec.auditedAt, 64),
                printedAt: clampNullableString(rec.printedAt, 64),
                matchedAt: clampNullableString(rec.matchedAt, 64),
                answerSheetsReceivedAt: clampNullableString(rec.answerSheetsReceivedAt, 64),
                archivedAt: clampNullableString(rec.archivedAt, 64),
                notes: clampOptionalString(rec.notes, 500),
                updatedAtIso: clampOptionalString(rec.updatedAt, 64),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            )
          );
        }

        if (seedOps.length > 0) {
          await commitBatchedOps(seedOps, wsPath);
        }
      }
    };

    const start = async () => {
      setLoading(true);
      setError(null);
      setAnonymousAuthDisabled(false);

      try {
        const uid = await ensureAuthenticatedUid();
        if (cancelled) return;
        uidRef.current = uid;

        await ensureWorkspaceMembership(uid);
        if (cancelled) return;

        // Track live pieces and publish unified state as soon as workspace + committees arrive
        let latestSession: ExamSession | null = null;
        let latestPaperClasses: Record<string, PaperClassSection[]> = {};
        let latestCommittees: Committee[] | null = null;
        let latestRequests: CommitteeRequest[] = [];
        let latestTeachers: TeacherRecord[] = [];
        let latestPaperTracking: PaperTrackingMap = {};
        let latestDayArchives: CommitteeDayArchiveMap = {};

        const flushState = () => {
          if (cancelled || !latestSession || latestCommittees === null) return;
          const next: ControlRoomState = {
            session: latestSession,
            committees: latestCommittees,
            requests: latestRequests,
            teachers: latestTeachers,
            paperClasses: latestPaperClasses,
            paperTracking: latestPaperTracking,
            dayArchives: latestDayArchives,
          };
          stateRef.current = next;
          setState(next);
          setConnected(true);
          setLoading(false);
          saveLocalState(next, false);
        };

        const wsPath = `workspaces/${SHARED_WORKSPACE_ID}`;

        // 0. Shared brand identity font sync across all devices
        unsubs.push(subscribeCloudBrandFonts(SHARED_WORKSPACE_ID));

        // 1. Workspace document listener (session + paperClasses)
        unsubs.push(
          onSnapshot(
            doc(db, 'workspaces', SHARED_WORKSPACE_ID),
            (snap) => {
              if (cancelled) return;
              if (snap.exists()) {
                const raw = snap.data();
                if (raw.session) {
                  latestSession = raw.session as ExamSession;
                }
                latestPaperClasses = (raw.paperClasses ?? {}) as Record<string, PaperClassSection[]>;
                flushState();
              }
            },
            (err) => {
              if (cancelled) return;
              try {
                handleFirestoreError(err, OperationType.GET, wsPath);
              } catch (wrapped) {
                setError(wrapped instanceof Error ? wrapped.message : 'تعذر قراءة بيانات المنصة');
                setLoading(false);
              }
            }
          )
        );

        // 2. Committees live listener (scoped & bounded)
        const comPath = `${wsPath}/committees`;
        unsubs.push(
          onSnapshot(
            query(
              collection(db, 'workspaces', SHARED_WORKSPACE_ID, 'committees'),
              where('workspaceId', '==', SHARED_WORKSPACE_ID),
              limit(100)
            ),
            (snap) => {
              if (cancelled) return;
              latestCommittees = snap.docs
                .map((d) => mapCommitteeSnapshot(d.id, d.data() as Record<string, unknown>))
                .sort((a, b) => a.number - b.number);
              flushState();
            },
            (err) => {
              if (cancelled) return;
              try {
                handleFirestoreError(err, OperationType.LIST, comPath);
              } catch (wrapped) {
                setError(wrapped instanceof Error ? wrapped.message : 'تعذر تحميل اللجان');
                setLoading(false);
              }
            }
          )
        );

        // 3. Requests live listener (scoped & bounded + instant audio alerts)
        const reqPath = `${wsPath}/requests`;
        unsubs.push(
          onSnapshot(
            query(
              collection(db, 'workspaces', SHARED_WORKSPACE_ID, 'requests'),
              where('workspaceId', '==', SHARED_WORKSPACE_ID),
              limit(300)
            ),
            (snap) => {
              if (cancelled) return;
              const list = snap.docs
                .map((d) => mapRequestSnapshot(d.id, d.data() as Record<string, unknown>))
                .sort(
                  (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
                );

              if (knownRequestIdsRef.current === null) {
                knownRequestIdsRef.current = new Set(list.map((r) => r.id));
              } else {
                const known = knownRequestIdsRef.current;
                for (const req of list) {
                  if (!known.has(req.id)) {
                    known.add(req.id);
                    if (req.status !== RequestStatus.RESOLVED && soundRef.current) {
                      playAlertTone(req.type);
                    }
                  }
                }
              }

              latestRequests = list;
              flushState();
            },
            (err) => {
              if (cancelled) return;
              try {
                handleFirestoreError(err, OperationType.LIST, reqPath);
              } catch (wrapped) {
                setError(wrapped instanceof Error ? wrapped.message : 'تعذر تحميل الطلبات');
              }
            }
          )
        );

        // 4. Teachers live listener (scoped & bounded)
        const tchPath = `${wsPath}/teachers`;
        unsubs.push(
          onSnapshot(
            query(
              collection(db, 'workspaces', SHARED_WORKSPACE_ID, 'teachers'),
              where('workspaceId', '==', SHARED_WORKSPACE_ID),
              limit(200)
            ),
            (snap) => {
              if (cancelled) return;
              latestTeachers = snap.docs.map((d) =>
                mapTeacherSnapshot(d.id, d.data() as Record<string, unknown>)
              );
              flushState();
            },
            (err) => {
              if (cancelled) return;
              try {
                handleFirestoreError(err, OperationType.LIST, tchPath);
              } catch (wrapped) {
                setError(wrapped instanceof Error ? wrapped.message : 'تعذر تحميل المعلمين');
              }
            }
          )
        );

        // 5. Paper Tracking live listener (scoped & bounded)
        const ptPath = `${wsPath}/paperTracking`;
        unsubs.push(
          onSnapshot(
            query(
              collection(db, 'workspaces', SHARED_WORKSPACE_ID, 'paperTracking'),
              where('workspaceId', '==', SHARED_WORKSPACE_ID),
              limit(400)
            ),
            (snap) => {
              if (cancelled) return;
              const nextMap: PaperTrackingMap = {};
              for (const d of snap.docs) {
                const mapped = mapPaperTrackingSnapshot(d.data() as Record<string, unknown>);
                if (mapped) nextMap[mapped.key] = mapped;
              }
              latestPaperTracking = nextMap;
              flushState();
            },
            (err) => {
              if (cancelled) return;
              try {
                handleFirestoreError(err, OperationType.LIST, ptPath);
              } catch (wrapped) {
                setError(wrapped instanceof Error ? wrapped.message : 'تعذر تحميل سجل الأوراق');
              }
            }
          )
        );

        // 6. Per-day Committee Archives live listener (scoped & bounded)
        const archPath = `${wsPath}/dayArchives`;
        unsubs.push(
          onSnapshot(
            query(
              collection(db, 'workspaces', SHARED_WORKSPACE_ID, 'dayArchives'),
              where('workspaceId', '==', SHARED_WORKSPACE_ID),
              limit(400)
            ),
            (snap) => {
              if (cancelled) return;
              const nextArchives: CommitteeDayArchiveMap = {};
              for (const d of snap.docs) {
                const mapped = mapDayArchiveSnapshot(d.id, d.data() as Record<string, unknown>);
                if (mapped) nextArchives[mapped.id] = mapped;
              }
              latestDayArchives = nextArchives;
              flushState();
            },
            (err) => {
              if (cancelled) return;
              // Non-fatal fallback if rules deployment is still propagating
              console.warn('dayArchives listener warning:', err);
              try {
                handleFirestoreError(err, OperationType.LIST, archPath);
              } catch {
                // Keep live control room operational even if archive listener fails
              }
            }
          )
        );
      } catch (err) {
        if (cancelled) return;
        if (isAnonymousAuthDisabledError(err)) {
          setAnonymousAuthDisabled(true);
          setError('يلزم تفعيل الدخول المجهول (Anonymous) من لوحة تحكم Firebase لتعمل المنصة مباشرة بدون تسجيل دخول.');
        } else {
          setError(err instanceof Error ? err.message : 'تعذر الاتصال بقاعدة البيانات');
        }
        setLoading(false);
      }
    };

    void start();

    return () => {
      cancelled = true;
      for (const unsub of unsubs) {
        unsub();
      }
    };
  }, [reloadNonce]);

  const requireUid = (): string => {
    const uid = uidRef.current ?? auth.currentUser?.uid;
    if (!uid) throw new Error('لم يتم تهيئة جلسة الاتصال بقاعدة البيانات بعد');
    return uid;
  };

  // ==================== FIRESTORE MUTATIONS ====================

  const createRequest = useCallback(async (input: CreateRequestInput): Promise<CommitteeRequest> => {
    const uid = requireUid();
    const curr = stateRef.current;
    const committee = curr?.committees.find((c) => c.id === input.committeeId);
    if (!committee) throw new Error('اللجنة المحددة غير موجودة');

    let guardianPhone = clampOptionalString(input.guardianPhone, 32);
    if (!guardianPhone && (input.studentName || input.seatNumber)) {
      const matched = committee.students.find(
        (s) =>
          (input.seatNumber && s.seatNumber === input.seatNumber.trim()) ||
          (input.studentName && s.name === input.studentName.trim())
      );
      guardianPhone = clampOptionalString(matched?.guardianPhone, 32);
    }

    const id = makeValidId('req');
    const createdAtIso = new Date().toISOString();
    const activeDayId = curr
      ? sanitizeDocId(
          computeLiveScheduleState(curr.session, Date.now(), committee.stageId).day.id,
          'day',
          64
        )
      : undefined;
    const cleanItems =
      input.items && input.items.length > 0
        ? input.items.slice(0, 20).map((it) => clampString(it, 100)).filter(Boolean)
        : undefined;

    const created: CommitteeRequest = {
      id,
      committeeId: committee.id,
      type: input.type,
      status: RequestStatus.PENDING,
      studentName: clampOptionalString(input.studentName, 120),
      seatNumber: clampOptionalString(input.seatNumber, 32),
      guardianPhone,
      items: cleanItems && cleanItems.length > 0 ? cleanItems : undefined,
      notes: clampOptionalString(input.notes, 500),
      examDayId: activeDayId,
      createdAt: createdAtIso,
    };

    knownRequestIdsRef.current?.add(id);

    const path = `workspaces/${SHARED_WORKSPACE_ID}/requests/${id}`;
    const reqRef = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'requests', id);
    const reqPayload = stripUndefinedDeep({
      id,
      ownerId: uid,
      workspaceId: SHARED_WORKSPACE_ID,
      committeeId: committee.id,
      type: created.type,
      status: created.status,
      studentName: created.studentName,
      seatNumber: created.seatNumber,
      guardianPhone: created.guardianPhone,
      items: created.items,
      notes: created.notes,
      examDayId: created.examDayId,
      createdAtIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      await setDoc(reqRef, reqPayload);
    } catch (err) {
      knownRequestIdsRef.current?.delete(id);
      handleFirestoreError(err, OperationType.CREATE, path);
    }

    // Sync day archive non-blockingly so a transient archive conflict never blocks live requests
    if (curr && activeDayId) {
      const dayScopedCommittee = projectCommitteeForDay(
        committee,
        activeDayId,
        curr.dayArchives
      );
      void upsertDayArchiveSafe(uid, curr, dayScopedCommittee, { dayId: activeDayId }).catch(
        (archiveErr) => {
          console.warn('Non-fatal dayArchive sync after request:', archiveErr);
        }
      );
    }

    return created;
  }, []);

  const updateRequestStatus = useCallback(
    async (id: string, status: RequestStatus, handledBy = 'الكنترول المركزي') => {
      requireUid();
      const existing = stateRef.current?.requests.find((r) => r.id === id);
      if (!existing) throw new Error('الطلب غير موجود');
      const nowIso = new Date().toISOString();
      const cleanHandler = clampString(handledBy, 120);

      const patch: Record<string, unknown> =
        status === RequestStatus.RESOLVED
          ? {
              status: RequestStatus.RESOLVED,
              acknowledgedAt: existing.acknowledgedAt ?? nowIso,
              resolvedAt: nowIso,
              handledBy: cleanHandler,
              updatedAt: serverTimestamp(),
            }
          : {
              status: RequestStatus.IN_PROGRESS,
              acknowledgedAt: existing.acknowledgedAt ?? nowIso,
              handledBy: cleanHandler,
              updatedAt: serverTimestamp(),
            };

      const path = `workspaces/${SHARED_WORKSPACE_ID}/requests/${id}`;
      try {
        await updateDoc(doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'requests', id), patch);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }

      return {
        ...existing,
        status,
        handledBy: cleanHandler,
        acknowledgedAt: existing.acknowledgedAt ?? nowIso,
        resolvedAt: status === RequestStatus.RESOLVED ? nowIso : existing.resolvedAt,
      };
    },
    []
  );

  const resolveCommitteeRequests = useCallback(
    async (committeeId: string, handledBy = 'الكنترول المركزي', examDayId?: string) => {
      requireUid();
      const curr = stateRef.current;
      if (!curr) return { resolvedCount: 0, requests: [] as CommitteeRequest[] };

      const committee = curr.committees.find((c) => c.id === committeeId);
      const liveDayId = sanitizeDocId(
        computeLiveScheduleState(curr.session, Date.now(), committee?.stageId).day.id,
        'day',
        64
      );
      const targetDayId = examDayId || liveDayId;

      const openReqs = curr.requests.filter(
        (r) =>
          r.committeeId === committeeId &&
          r.status !== RequestStatus.RESOLVED &&
          inferRequestExamDayId(r, curr.session, liveDayId) === targetDayId
      );
      if (openReqs.length === 0) return { resolvedCount: 0, requests: [] as CommitteeRequest[] };

      const nowIso = new Date().toISOString();
      const cleanHandler = clampString(handledBy, 120);
      const ops: Array<(b: WriteBatch) => void> = [];
      const updatedList: CommitteeRequest[] = [];

      for (const req of openReqs) {
        const ref = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'requests', req.id);
        ops.push((b) =>
          b.update(ref, {
            status: RequestStatus.RESOLVED,
            acknowledgedAt: req.acknowledgedAt ?? nowIso,
            resolvedAt: nowIso,
            handledBy: cleanHandler,
            updatedAt: serverTimestamp(),
          })
        );
        updatedList.push({
          ...req,
          status: RequestStatus.RESOLVED,
          acknowledgedAt: req.acknowledgedAt ?? nowIso,
          resolvedAt: nowIso,
          handledBy: cleanHandler,
        });
      }

      await commitBatchedOps(ops, `workspaces/${SHARED_WORKSPACE_ID}/requests`);
      return { resolvedCount: updatedList.length, requests: updatedList };
    },
    []
  );

  const createCommittee = useCallback(async (input: CommitteeInput): Promise<Committee> => {
    const uid = requireUid();
    const curr = stateRef.current;
    const num =
      Number.isFinite(input.number) && input.number > 0
        ? Math.min(999, Math.floor(input.number))
        : Math.min(999, (curr?.committees.reduce((m, c) => Math.max(m, c.number), 0) ?? 0) + 1);
    const stageId = sanitizeDocId(
      input.stageId || curr?.session.activeStageId || 'stage-elementary',
      'stage',
      64
    );
    const id = makeValidId(`com-${num}`);
    const created: Committee = {
      id,
      number: num,
      name: clampString(input.name, 100) || `لجنة ${num}`,
      room: clampString(input.room ?? '', 100),
      floor: clampString(input.floor ?? '', 80),
      proctorName: clampString(input.proctorName, 120) || 'مشرف اللجنة',
      subject:
        clampString(input.subject, 120) ||
        (curr ? resolveStageSubject(curr.session, stageId) : 'الاختبار العام'),
      stageId,
      studentCount: Math.max(0, Math.min(200, Math.floor(input.studentCount || 0))),
      students: [],
      papersReceivedAt: null,
      papersReturnedAt: null,
    };

    const path = `workspaces/${SHARED_WORKSPACE_ID}/committees/${id}`;
    try {
      await setDoc(
        doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'committees', id),
        buildCommitteeCreateDoc(uid, created)
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
    return created;
  }, []);

  const updateCommittee = useCallback(
    async (id: string, input: Partial<CommitteeInput>): Promise<Committee> => {
      requireUid();
      const existing = stateRef.current?.committees.find((c) => c.id === id);
      if (!existing) throw new Error('اللجنة غير موجودة');

      const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
      const updated: Committee = { ...existing };

      if (input.number !== undefined && Number.isFinite(input.number) && input.number > 0) {
        updated.number = Math.min(999, Math.floor(input.number));
        patch.number = updated.number;
      }
      if (input.name !== undefined) {
        updated.name = clampString(input.name, 100) || existing.name;
        patch.name = updated.name;
      }
      if (input.room !== undefined) {
        updated.room = clampString(input.room, 100);
        patch.room = updated.room;
      }
      if (input.floor !== undefined) {
        updated.floor = clampString(input.floor, 80);
        patch.floor = updated.floor;
      }
      if (input.proctorName !== undefined) {
        updated.proctorName = clampString(input.proctorName, 120);
        patch.proctorName = updated.proctorName;
      }
      if (input.subject !== undefined) {
        updated.subject = clampString(input.subject, 120);
        patch.subject = updated.subject;
      }
      if (input.stageId !== undefined) {
        updated.stageId = sanitizeDocId(input.stageId, 'stage', 64);
        patch.stageId = updated.stageId;
      }
      if (input.studentCount !== undefined) {
        updated.studentCount = Math.max(0, Math.min(200, Math.floor(input.studentCount)));
        patch.studentCount = updated.studentCount;
      }

      const path = `workspaces/${SHARED_WORKSPACE_ID}/committees/${id}`;
      try {
        await updateDoc(doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'committees', id), patch);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
      return updated;
    },
    []
  );

  const deleteCommittee = useCallback(async (id: string) => {
    requireUid();
    const curr = stateRef.current;
    const ops: Array<(b: WriteBatch) => void> = [];
    ops.push((b) => b.delete(doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'committees', id)));

    for (const req of (curr?.requests ?? []).filter((r) => r.committeeId === id)) {
      ops.push((b) => b.delete(doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'requests', req.id)));
    }

    await commitBatchedOps(ops, `workspaces/${SHARED_WORKSPACE_ID}/committees/${id}`);
  }, []);

  const updateAttendance = useCallback(
    async (
      committeeId: string,
      payload: {
        updates?: Array<{ studentId: string; status: string }>;
        markAllStatus?: string;
        submit?: boolean;
        notifyAbsence?: boolean;
      }
    ) => {
      const uid = requireUid();
      const curr = stateRef.current;
      const existing = curr?.committees.find((c) => c.id === committeeId);
      if (!curr || !existing) throw new Error('اللجنة غير موجودة');

      const activeDayId = sanitizeDocId(
        computeLiveScheduleState(curr.session, Date.now(), existing.stageId).day.id,
        'day',
        64
      );
      // Strictly isolate from prior days' statuses/timestamps
      const dayScoped = projectCommitteeForDay(existing, activeDayId, curr.dayArchives);

      const nowIso = new Date().toISOString();
      const updateMap = new Map(
        (payload.updates ?? []).map((u) => [u.studentId, u.status as AttendanceStatus])
      );

      const nextStudents = sanitizeStudentsList(
        dayScoped.students.map((s) => {
          if (payload.markAllStatus) {
            return {
              ...s,
              status: payload.markAllStatus as AttendanceStatus,
              updatedAt:
                payload.markAllStatus === AttendanceStatus.UNMARKED ? undefined : nowIso,
            };
          }
          const nextStatus = updateMap.get(s.id);
          return nextStatus
            ? {
                ...s,
                status: nextStatus,
                updatedAt: nextStatus === AttendanceStatus.UNMARKED ? undefined : nowIso,
              }
            : s;
        })
      );

      const nextSubmittedAt =
        payload.markAllStatus === AttendanceStatus.UNMARKED
          ? undefined
          : payload.submit
            ? nowIso
            : dayScoped.attendanceSubmittedAt;

      const updatedCommittee: Committee = {
        ...dayScoped,
        students: nextStudents,
        studentCount: nextStudents.length,
        attendanceSubmittedAt: nextSubmittedAt,
      };

      const ops: Array<(b: WriteBatch) => void> = [];
      const comRef = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'committees', committeeId);
      const comPatch: Record<string, unknown> = {
        students: nextStudents,
        studentCount: nextStudents.length,
        attendanceSubmittedAt: clampNullableString(nextSubmittedAt, 64),
        papersReceivedAt: clampNullableString(dayScoped.papersReceivedAt, 64),
        papersReturnedAt: clampNullableString(dayScoped.papersReturnedAt, 64),
        updatedAt: serverTimestamp(),
      };
      ops.push((b) => b.update(comRef, comPatch));

      const createdAbsenceRequests: CommitteeRequest[] = [];
      const resolvedAbsenceRequests: CommitteeRequest[] = [];

      // Resolve open absence requests ONLY for the current exam day when student is no longer ABSENT
      for (const req of curr.requests) {
        if (
          req.committeeId !== committeeId ||
          req.type !== RequestType.ABSENCE ||
          req.status === RequestStatus.RESOLVED ||
          inferRequestExamDayId(req, curr.session, activeDayId) !== activeDayId
        ) {
          continue;
        }
        const noLongerAbsent = nextStudents.some(
          (s) =>
            s.status !== AttendanceStatus.ABSENT &&
            ((req.seatNumber && req.seatNumber === s.seatNumber) ||
              (req.studentName && req.studentName === s.name))
        );
        if (noLongerAbsent) {
          const reqRef = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'requests', req.id);
          ops.push((b) =>
            b.update(reqRef, {
              status: RequestStatus.RESOLVED,
              acknowledgedAt: req.acknowledgedAt ?? nowIso,
              resolvedAt: nowIso,
              handledBy: 'تحديث التحضير (حاضر)',
              updatedAt: serverTimestamp(),
            })
          );
          resolvedAbsenceRequests.push({
            ...req,
            status: RequestStatus.RESOLVED,
            acknowledgedAt: req.acknowledgedAt ?? nowIso,
            resolvedAt: nowIso,
            handledBy: 'تحديث التحضير (حاضر)',
          });
        }
      }

      // Create new absence alerts for the current exam day only
      if (payload.notifyAbsence) {
        for (const s of nextStudents) {
          if (s.status !== AttendanceStatus.ABSENT) continue;
          const alreadyOpen = curr.requests.some(
            (r) =>
              r.committeeId === committeeId &&
              r.type === RequestType.ABSENCE &&
              r.status !== RequestStatus.RESOLVED &&
              inferRequestExamDayId(r, curr.session, activeDayId) === activeDayId &&
              ((r.seatNumber && r.seatNumber === s.seatNumber) ||
                (r.studentName && r.studentName === s.name))
          );
          if (alreadyOpen) continue;

          const reqId = makeValidId('req');
          knownRequestIdsRef.current?.add(reqId);
          const created: CommitteeRequest = {
            id: reqId,
            committeeId,
            type: RequestType.ABSENCE,
            status: RequestStatus.PENDING,
            studentName: clampOptionalString(s.name, 120),
            seatNumber: clampOptionalString(s.seatNumber, 32),
            guardianPhone: clampOptionalString(s.guardianPhone, 32),
            notes: 'تم رصد الغياب من كشف التحضير الإلكتروني',
            examDayId: activeDayId,
            createdAt: nowIso,
          };
          createdAbsenceRequests.push(created);

          const reqRef = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'requests', reqId);
          ops.push((b) =>
            b.set(
              reqRef,
              stripUndefinedDeep({
                id: reqId,
                ownerId: uid,
                workspaceId: SHARED_WORKSPACE_ID,
                committeeId,
                type: created.type,
                status: created.status,
                studentName: created.studentName,
                seatNumber: created.seatNumber,
                guardianPhone: created.guardianPhone,
                notes: created.notes,
                examDayId: activeDayId,
                createdAtIso: nowIso,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            )
          );
        }
      }

      await commitBatchedOps(ops, `workspaces/${SHARED_WORKSPACE_ID}/committees/${committeeId}`);
      await upsertDayArchiveSafe(uid, curr, updatedCommittee, { dayId: activeDayId }).catch(
        (archiveErr) => {
          console.warn('Non-fatal dayArchive sync after attendance:', archiveErr);
        }
      );
      return {
        committee: updatedCommittee,
        createdAbsenceRequests,
        resolvedAbsenceRequests,
      };
    },
    []
  );

  const addStudent = useCallback(
    async (committeeId: string, name: string, seatNumber?: string, guardianPhone?: string) => {
      requireUid();
      const existing = stateRef.current?.committees.find((c) => c.id === committeeId);
      if (!existing) throw new Error('اللجنة غير موجودة');
      const cleanedName = clampString(name, 120);
      if (!cleanedName) throw new Error('يرجى كتابة اسم الطالب');
      if (existing.students.length >= 200) throw new Error('الحد الأقصى 200 طالب في اللجنة الواحدة');

      const newStudent: StudentRecord = stripUndefinedDeep({
        id: makeValidId('stu'),
        seatNumber: clampString(
          seatNumber || String(existing.students.length + 1).padStart(2, '0'),
          32
        ),
        name: cleanedName,
        guardianPhone: clampOptionalString(guardianPhone, 32),
        status: AttendanceStatus.UNMARKED,
      });

      const nextStudents = sanitizeStudentsList([...existing.students, newStudent]);
      const path = `workspaces/${SHARED_WORKSPACE_ID}/committees/${committeeId}`;
      try {
        await updateDoc(doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'committees', committeeId), {
          students: nextStudents,
          studentCount: nextStudents.length,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }

      return {
        ...existing,
        students: nextStudents,
        studentCount: nextStudents.length,
      };
    },
    []
  );

  const updateCommitteePapers = useCallback(
    async (
      committeeId: string,
      payload: { papersReceivedAt?: string | null; papersReturnedAt?: string | null }
    ): Promise<Committee> => {
      const uid = requireUid();
      const curr = stateRef.current;
      const existing = curr?.committees.find((c) => c.id === committeeId);
      if (!curr || !existing) throw new Error('اللجنة غير موجودة');

      const activeDayId = sanitizeDocId(
        computeLiveScheduleState(curr.session, Date.now(), existing.stageId).day.id,
        'day',
        64
      );
      // Strictly isolate from prior days' paper timestamps & attendance
      const dayScoped = projectCommitteeForDay(existing, activeDayId, curr.dayArchives);

      const nextReceived =
        payload.papersReceivedAt !== undefined
          ? clampNullableString(payload.papersReceivedAt, 64)
          : dayScoped.papersReceivedAt ?? null;
      const nextReturned =
        payload.papersReturnedAt !== undefined
          ? clampNullableString(payload.papersReturnedAt, 64)
          : dayScoped.papersReturnedAt ?? null;

      const updatedCommittee: Committee = {
        ...dayScoped,
        papersReceivedAt: nextReceived,
        papersReturnedAt: nextReturned,
      };

      const patch: Record<string, unknown> = {
        papersReceivedAt: nextReceived,
        papersReturnedAt: nextReturned,
        updatedAt: serverTimestamp(),
      };

      const path = `workspaces/${SHARED_WORKSPACE_ID}/committees/${committeeId}`;
      try {
        await updateDoc(doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'committees', committeeId), patch);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }

      await upsertDayArchiveSafe(uid, curr, updatedCommittee, {
        dayId: activeDayId,
        markCompleted: Boolean(updatedCommittee.papersReturnedAt),
      }).catch((archiveErr) => {
        console.warn('Non-fatal dayArchive sync after papers update:', archiveErr);
      });

      return updatedCommittee;
    },
    []
  );

  const saveCommitteeDaySnapshot = useCallback(
    async (
      committeeId: string,
      options?: { dayId?: string; markCompleted?: boolean }
    ): Promise<void> => {
      const uid = requireUid();
      const curr = stateRef.current;
      const committee = curr?.committees.find((c) => c.id === committeeId);
      if (!curr || !committee) throw new Error('اللجنة غير موجودة');

      const resolvedDayId = sanitizeDocId(
        options?.dayId ||
          computeLiveScheduleState(curr.session, Date.now(), committee.stageId).day.id,
        'day',
        64
      );
      const dayScoped = projectCommitteeForDay(committee, resolvedDayId, curr.dayArchives);

      await upsertDayArchiveSafe(uid, curr, dayScoped, {
        dayId: resolvedDayId,
        markCompleted: options?.markCompleted ?? true,
      });
    },
    []
  );

  const saveAllCommitteesDaySnapshot = useCallback(
    async (options?: { dayId?: string; markCompleted?: boolean }): Promise<number> => {
      const uid = requireUid();
      const curr = stateRef.current;
      if (!curr || curr.committees.length === 0) return 0;

      await Promise.all(
        curr.committees.map((committee) => {
          const resolvedDayId = sanitizeDocId(
            options?.dayId ||
              computeLiveScheduleState(curr.session, Date.now(), committee.stageId).day.id,
            'day',
            64
          );
          const dayScoped = projectCommitteeForDay(committee, resolvedDayId, curr.dayArchives);
          return upsertDayArchiveSafe(uid, curr, dayScoped, {
            dayId: resolvedDayId,
            markCompleted: options?.markCompleted ?? Boolean(dayScoped.papersReturnedAt),
          });
        })
      );
      return curr.committees.length;
    },
    []
  );

  const clearAllOperationalData = useCallback(async (): Promise<{
    deletedRequestsCount: number;
    deletedArchivesCount: number;
    deletedPaperTrackingCount: number;
    resetCommitteesCount: number;
  }> => {
    requireUid();
    const curr = stateRef.current;
    if (!curr) throw new Error('لم يتم تحميل البيانات بعد');

    const deleteAllInSubcollection = async (
      subcollectionName: 'requests' | 'dayArchives' | 'paperTracking'
    ): Promise<number> => {
      const path = `workspaces/${SHARED_WORKSPACE_ID}/${subcollectionName}`;
      let totalDeleted = 0;
      for (let round = 0; round < 20; round++) {
        let snap;
        try {
          snap = await getDocs(
            query(
              collection(db, 'workspaces', SHARED_WORKSPACE_ID, subcollectionName),
              where('workspaceId', '==', SHARED_WORKSPACE_ID),
              limit(300)
            )
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, path);
          break;
        }
        if (!snap || snap.empty) break;
        const delOps: Array<(b: WriteBatch) => void> = snap.docs.map(
          (d) => (b) => b.delete(d.ref)
        );
        await commitBatchedOps(delOps, path);
        totalDeleted += snap.size;
        if (snap.size < 300) break;
      }
      return totalDeleted;
    };

    const [deletedRequestsCount, deletedArchivesCount, deletedPaperTrackingCount] =
      await Promise.all([
        deleteAllInSubcollection('requests'),
        deleteAllInSubcollection('dayArchives'),
        deleteAllInSubcollection('paperTracking'),
      ]);

    const resetOps: Array<(b: WriteBatch) => void> = [];
    for (const c of curr.committees) {
      const resetStudents = sanitizeStudentsList(
        (c.students ?? []).map((s) => ({
          ...s,
          status: AttendanceStatus.UNMARKED,
          updatedAt: undefined,
        }))
      );
      const ref = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'committees', c.id);
      resetOps.push((b) =>
        b.update(ref, {
          students: resetStudents,
          studentCount:
            resetStudents.length > 0 ? resetStudents.length : Math.max(0, c.studentCount || 0),
          attendanceSubmittedAt: null,
          papersReceivedAt: null,
          papersReturnedAt: null,
          updatedAt: serverTimestamp(),
        })
      );
    }

    if (resetOps.length > 0) {
      await commitBatchedOps(resetOps, `workspaces/${SHARED_WORKSPACE_ID}/committees`);
    }

    knownRequestIdsRef.current = new Set();

    return {
      deletedRequestsCount,
      deletedArchivesCount,
      deletedPaperTrackingCount,
      resetCommitteesCount: curr.committees.length,
    };
  }, []);

  const updateSession = useCallback(async (patch: Partial<ExamSession>): Promise<ExamSession> => {
    requireUid();
    const curr = stateRef.current;
    if (!curr) throw new Error('لم يتم تحميل الإعدادات بعد');
    const updated: ExamSession = { ...curr.session, ...patch };
    const path = `workspaces/${SHARED_WORKSPACE_ID}`;
    try {
      await updateDoc(doc(db, 'workspaces', SHARED_WORKSPACE_ID), {
        session: stripUndefinedDeep(updated),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
    return updated;
  }, []);

  const syncReplacedCommittees = async (
    uid: string,
    prevState: ControlRoomState,
    nextCommittees: Committee[]
  ) => {
    const existingIds = new Set(prevState.committees.map((c) => c.id));
    const nextIds = new Set(nextCommittees.map((c) => c.id));
    const ops: Array<(b: WriteBatch) => void> = [];

    for (const c of nextCommittees.slice(0, 100)) {
      const ref = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'committees', c.id);
      if (existingIds.has(c.id)) {
        ops.push((b) => b.update(ref, buildCommitteeReplacePatch(c)));
      } else {
        ops.push((b) => b.set(ref, buildCommitteeCreateDoc(uid, c)));
      }
    }

    for (const old of prevState.committees) {
      if (!nextIds.has(old.id)) {
        ops.push((b) =>
          b.delete(doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'committees', old.id))
        );
      }
    }

    for (const req of prevState.requests) {
      if (!nextIds.has(req.committeeId)) {
        ops.push((b) =>
          b.delete(doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'requests', req.id))
        );
      }
    }

    await commitBatchedOps(ops, `workspaces/${SHARED_WORKSPACE_ID}/committees`);
  };

  const importCommitteesStudents = useCallback(
    async (rows: ImportedStudentRow[], mode: 'replace' | 'merge', stageId?: string) => {
      const uid = requireUid();
      const curr = stateRef.current;
      if (!curr) throw new Error('لم يتم تحميل البيانات بعد');

      const { next, committeesCount, studentsCount } = localImportCommitteesStudents(
        curr,
        rows,
        mode,
        stageId
      );
      const safeCommittees = next.committees.map((c) => ({
        ...c,
        id: sanitizeDocId(c.id || `com-${c.number}`, `com-${c.number}`, 120),
      }));

      await syncReplacedCommittees(uid, curr, safeCommittees);
      return { committeesCount, studentsCount };
    },
    []
  );

  const autoDistributeCommittees = useCallback(
    async (input: {
      elementaryCount: number;
      middleCount: number;
      rows?: DistributableStudentInput[];
    }): Promise<{ committees: Committee[]; distribution: AutoDistributionResult }> => {
      const uid = requireUid();
      const curr = stateRef.current;
      if (!curr) throw new Error('لم يتم تحميل البيانات بعد');

      const { committees, distribution } = localAutoDistributeCommittees(curr, input);
      const safeCommittees = committees.map((c) => ({
        ...c,
        id: sanitizeDocId(c.id || `com-${c.number}`, `com-${c.number}`, 120),
      }));

      await syncReplacedCommittees(uid, curr, safeCommittees);
      return { committees: safeCommittees, distribution };
    },
    []
  );

  const importTeachers = useCallback(
    async (rows: ImportedTeacherRow[], autoAssign: boolean) => {
      const uid = requireUid();
      const curr = stateRef.current;
      if (!curr) throw new Error('لم يتم تحميل البيانات بعد');

      const { next, teachers, assignedCount } = localImportTeachers(curr, rows, autoAssign);
      const existingTeacherIds = new Set(curr.teachers.map((t) => t.id));
      const nextTeacherIds = new Set(teachers.map((t) => t.id));
      const ops: Array<(b: WriteBatch) => void> = [];

      for (const t of teachers.slice(0, 200)) {
        const ref = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'teachers', t.id);
        if (existingTeacherIds.has(t.id)) {
          ops.push((b) =>
            b.update(
              ref,
              stripUndefinedDeep({
                name: clampString(t.name, 120) || 'معلم',
                specialty: clampNullableString(t.specialty, 100),
                phone: clampNullableString(t.phone, 32),
                teachingClasses: clampNullableString(t.teachingClasses, 300),
                assignedCommitteeId: clampNullableString(t.assignedCommitteeId, 128),
                updatedAt: serverTimestamp(),
              })
            )
          );
        } else {
          ops.push((b) =>
            b.set(
              ref,
              stripUndefinedDeep({
                id: t.id,
                ownerId: uid,
                workspaceId: SHARED_WORKSPACE_ID,
                name: clampString(t.name, 120) || 'معلم',
                specialty: clampOptionalString(t.specialty, 100),
                phone: clampOptionalString(t.phone, 32),
                teachingClasses: clampOptionalString(t.teachingClasses, 300),
                assignedCommitteeId: clampOptionalString(t.assignedCommitteeId, 128),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            )
          );
        }
      }

      for (const old of curr.teachers) {
        if (!nextTeacherIds.has(old.id)) {
          ops.push((b) =>
            b.delete(doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'teachers', old.id))
          );
        }
      }

      if (autoAssign && teachers.length > 0) {
        for (const c of next.committees) {
          ops.push((b) =>
            b.update(doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'committees', c.id), {
              proctorName: clampString(c.proctorName, 120),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }

      await commitBatchedOps(ops, `workspaces/${SHARED_WORKSPACE_ID}/teachers`);
      return { teachers, assignedCount };
    },
    []
  );

  const addTeacher = useCallback(
    async (input: {
      name: string;
      specialty?: string;
      phone?: string;
      teachingClasses?: string;
    }): Promise<TeacherRecord> => {
      const uid = requireUid();
      const name = clampString(input.name, 120);
      if (!name) throw new Error('يرجى كتابة اسم المعلم');

      const id = makeValidId('tch');
      const created: TeacherRecord = {
        id,
        name,
        specialty: clampOptionalString(input.specialty, 100),
        phone: clampOptionalString(input.phone, 32),
        teachingClasses: clampOptionalString(input.teachingClasses, 300),
      };

      const path = `workspaces/${SHARED_WORKSPACE_ID}/teachers/${id}`;
      try {
        await setDoc(
          doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'teachers', id),
          stripUndefinedDeep({
            id,
            ownerId: uid,
            workspaceId: SHARED_WORKSPACE_ID,
            name: created.name,
            specialty: created.specialty,
            phone: created.phone,
            teachingClasses: created.teachingClasses,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
      return created;
    },
    []
  );

  const updateTeacher = useCallback(
    async (
      id: string,
      patch: {
        name?: string;
        specialty?: string;
        phone?: string;
        teachingClasses?: string;
      }
    ): Promise<TeacherRecord> => {
      requireUid();
      const existing = stateRef.current?.teachers.find((t) => t.id === id);
      if (!existing) throw new Error('المعلم غير موجود');

      const updatePayload: Record<string, unknown> = { updatedAt: serverTimestamp() };
      const updated: TeacherRecord = { ...existing };

      if (patch.name !== undefined) {
        updated.name = clampString(patch.name, 120) || existing.name;
        updatePayload.name = updated.name;
      }
      if (patch.specialty !== undefined) {
        updated.specialty = clampOptionalString(patch.specialty, 100);
        updatePayload.specialty = clampNullableString(patch.specialty, 100);
      }
      if (patch.phone !== undefined) {
        updated.phone = clampOptionalString(patch.phone, 32);
        updatePayload.phone = clampNullableString(patch.phone, 32);
      }
      if (patch.teachingClasses !== undefined) {
        updated.teachingClasses = clampOptionalString(patch.teachingClasses, 300);
        updatePayload.teachingClasses = clampNullableString(patch.teachingClasses, 300);
      }

      const path = `workspaces/${SHARED_WORKSPACE_ID}/teachers/${id}`;
      try {
        await updateDoc(doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'teachers', id), updatePayload);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
      return updated;
    },
    []
  );

  const deleteTeacher = useCallback(async (id: string) => {
    requireUid();
    const path = `workspaces/${SHARED_WORKSPACE_ID}/teachers/${id}`;
    try {
      await deleteDoc(doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'teachers', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  }, []);

  const autoAssignTeachers = useCallback(async () => {
    requireUid();
    const curr = stateRef.current;
    if (!curr || curr.teachers.length === 0) return;

    const ops: Array<(b: WriteBatch) => void> = [];
    curr.committees.forEach((c, idx) => {
      const teacher = curr.teachers[idx % curr.teachers.length];
      ops.push((b) =>
        b.update(doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'committees', c.id), {
          proctorName: clampString(teacher.name, 120),
          updatedAt: serverTimestamp(),
        })
      );
    });

    await commitBatchedOps(ops, `workspaces/${SHARED_WORKSPACE_ID}/committees`);
  }, []);

  const updatePaperClasses = useCallback(
    async (stageId: string, classes: PaperClassSection[]) => {
      requireUid();
      const curr = stateRef.current;
      if (!curr) throw new Error('لم يتم تحميل البيانات بعد');

      const nextMap: Record<string, PaperClassSection[]> = {
        ...(curr.paperClasses ?? {}),
        [stageId]: classes.slice(0, 60),
      };
      const path = `workspaces/${SHARED_WORKSPACE_ID}`;
      try {
        await updateDoc(doc(db, 'workspaces', SHARED_WORKSPACE_ID), {
          paperClasses: stripUndefinedDeep(nextMap),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
      return nextMap;
    },
    []
  );

  const updatePaperTracking = useCallback(async (records: PaperTrackingPatchInput[]) => {
    const uid = requireUid();
    const curr = stateRef.current;
    if (!curr) throw new Error('لم يتم تحميل البيانات بعد');

    const nowIso = new Date().toISOString();
    const nextMap: PaperTrackingMap = { ...(curr.paperTracking ?? {}) };
    const ops: Array<(b: WriteBatch) => void> = [];

    const prepared = await Promise.all(
      records.map(async (patch) => {
        const key = `${patch.dayId}::p${patch.periodNumber}::${patch.stageId}::${patch.classId}`;
        const docId = toTrackingDocId(key);
        const ref = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'paperTracking', docId);
        let existsInDb = Boolean(curr.paperTracking?.[key]);
        try {
          const snap = await getDoc(ref);
          existsInDb = snap.exists();
        } catch {
          // keep local cache hint if transient read error
        }
        return { patch, key, ref, existsInDb };
      })
    );

    for (const { patch, key, ref, existsInDb } of prepared) {
      const existing = curr.paperTracking?.[key];

      const fieldPatch: Record<string, unknown> = {
        updatedAtIso: nowIso,
        updatedAt: serverTimestamp(),
      };
      if (patch.teacherName !== undefined) {
        fieldPatch.teacherName = clampNullableString(patch.teacherName, 120);
      }
      if (patch.questionsCopiedAt !== undefined) {
        fieldPatch.questionsCopiedAt = clampNullableString(patch.questionsCopiedAt, 64);
      }
      if (patch.receivedFromProctorsAt !== undefined) {
        fieldPatch.receivedFromProctorsAt = clampNullableString(patch.receivedFromProctorsAt, 64);
      }
      if (patch.essayGradedAt !== undefined) {
        fieldPatch.essayGradedAt = clampNullableString(patch.essayGradedAt, 64);
      }
      if (patch.autoGradedAt !== undefined) {
        fieldPatch.autoGradedAt = clampNullableString(patch.autoGradedAt, 64);
      }
      if (patch.recordedAt !== undefined) {
        fieldPatch.recordedAt = clampNullableString(patch.recordedAt, 64);
      }
      if (patch.auditedAt !== undefined) {
        fieldPatch.auditedAt = clampNullableString(patch.auditedAt, 64);
      }
      if (patch.printedAt !== undefined) {
        fieldPatch.printedAt = clampNullableString(patch.printedAt, 64);
      }
      if (patch.matchedAt !== undefined) {
        fieldPatch.matchedAt = clampNullableString(patch.matchedAt, 64);
      }
      if (patch.answerSheetsReceivedAt !== undefined) {
        fieldPatch.answerSheetsReceivedAt = clampNullableString(patch.answerSheetsReceivedAt, 64);
      }
      if (patch.archivedAt !== undefined) {
        fieldPatch.archivedAt = clampNullableString(patch.archivedAt, 64);
      }
      if (patch.notes !== undefined) {
        fieldPatch.notes = clampNullableString(patch.notes, 500);
      }

      if (existsInDb) {
        ops.push((b) => b.update(ref, fieldPatch));
      } else {
        ops.push((b) =>
          b.set(
            ref,
            stripUndefinedDeep({
              key: clampString(key, 200),
              ownerId: uid,
              workspaceId: SHARED_WORKSPACE_ID,
              dayId: clampString(patch.dayId, 64),
              periodNumber: patch.periodNumber === 2 ? 2 : 1,
              stageId: clampString(patch.stageId, 64),
              classId: clampString(patch.classId, 64),
              ...fieldPatch,
              createdAt: serverTimestamp(),
            })
          )
        );
      }

      nextMap[key] = {
        ...(existing ?? {
          key,
          dayId: patch.dayId,
          periodNumber: patch.periodNumber,
          stageId: patch.stageId,
          classId: patch.classId,
        }),
        ...patch,
        key,
        updatedAt: nowIso,
      };
    }

    await commitBatchedOps(ops, `workspaces/${SHARED_WORKSPACE_ID}/paperTracking`);
    return nextMap;
  }, []);

  return {
    state,
    loading,
    error,
    anonymousAuthDisabled,
    connected,
    refetch,
    createRequest,
    updateRequestStatus,
    resolveCommitteeRequests,
    createCommittee,
    updateCommittee,
    deleteCommittee,
    updateAttendance,
    addStudent,
    updateCommitteePapers,
    updateSession,
    importCommitteesStudents,
    autoDistributeCommittees,
    importTeachers,
    addTeacher,
    updateTeacher,
    deleteTeacher,
    autoAssignTeachers,
    updatePaperClasses,
    updatePaperTracking,
    saveCommitteeDaySnapshot,
    saveAllCommitteesDaySnapshot,
    clearAllOperationalData,
  };
}
