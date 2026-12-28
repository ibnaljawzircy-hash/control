import { useCallback, useEffect, useRef, useState } from 'react';
import { formatSupabaseError, isSupabaseConfigured, supabase } from '../supabase';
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
  migrateLegacyScheduleDefaults,
  resolveCommitteeProctorDuty,
  resolveScheduledPeriodForDisplay,
} from '../utils/schedule';
import { playAlertTone } from '../utils/sound';
import { subscribeCloudBrandFonts } from '../utils/brandFont';
import { AccessInfo, resolveAccess } from '../utils/accessLinks';
import {
  createDefaultLocalState,
  loadLocalState,
  localAutoDistributeCommittees,
  localImportCommitteesStudents,
  localUpdateStudentPhones,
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

// ==================== SANITIZATION & ROW MAPPERS ====================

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

function toCommitteeRow(uid: string, committee: Committee) {
  const students = sanitizeStudentsList(committee.students);
  const num = Math.max(1, Math.min(999, Math.floor(committee.number || 1)));
  return {
    id: sanitizeDocId(committee.id || `com-${num}`, `com-${num}`, 120),
    workspace_id: SHARED_WORKSPACE_ID,
    owner_id: uid,
    number: num,
    name: clampString(committee.name || `لجنة ${num}`, 100) || `لجنة ${num}`,
    room: clampString(committee.room ?? '', 100),
    floor: clampString(committee.floor ?? '', 80),
    proctor_name: clampString(committee.proctorName ?? 'مشرف اللجنة', 120),
    subject: clampString(committee.subject ?? 'الاختبار العام', 120),
    stage_id: sanitizeDocId(committee.stageId || 'stage-elementary', 'stage', 64),
    student_count: Math.max(
      0,
      Math.min(200, students.length > 0 ? students.length : Math.floor(committee.studentCount || 0))
    ),
    students,
    attendance_submitted_at: clampNullableString(committee.attendanceSubmittedAt, 64),
    papers_received_at: clampNullableString(committee.papersReceivedAt, 64),
    papers_returned_at: clampNullableString(committee.papersReturnedAt, 64),
  };
}

function mapCommitteeRow(raw: Record<string, unknown>): Committee {
  const id = String(raw.id ?? '');
  const students: StudentRecord[] = Array.isArray(raw.students)
    ? raw.students.map((item: unknown, idx: number) => {
        const s = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        return {
          id: String(s.id ?? `${id}-stu-${idx + 1}`),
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
    id,
    number: Number(raw.number ?? 1),
    name: String(raw.name ?? `لجنة ${raw.number ?? 1}`),
    room: typeof raw.room === 'string' ? raw.room : '',
    floor: typeof raw.floor === 'string' ? raw.floor : '',
    proctorName: String(raw.proctor_name ?? 'مشرف اللجنة'),
    subject: String(raw.subject ?? 'الاختبار العام'),
    stageId: String(raw.stage_id ?? 'stage-elementary'),
    studentCount: students.length > 0 ? students.length : Number(raw.student_count ?? 0),
    students,
    attendanceSubmittedAt: raw.attendance_submitted_at
      ? String(raw.attendance_submitted_at)
      : undefined,
    papersReceivedAt: raw.papers_received_at ? String(raw.papers_received_at) : null,
    papersReturnedAt: raw.papers_returned_at ? String(raw.papers_returned_at) : null,
  };
}

function mapRequestRow(raw: Record<string, unknown>): CommitteeRequest {
  return {
    id: String(raw.id ?? ''),
    committeeId: String(raw.committee_id ?? ''),
    type: raw.type as RequestType,
    status: raw.status as RequestStatus,
    studentName: raw.student_name ? String(raw.student_name) : undefined,
    seatNumber: raw.seat_number ? String(raw.seat_number) : undefined,
    guardianPhone: raw.guardian_phone ? String(raw.guardian_phone) : undefined,
    items: Array.isArray(raw.items) ? raw.items.map(String) : undefined,
    notes: raw.notes ? String(raw.notes) : undefined,
    examDayId: raw.exam_day_id ? String(raw.exam_day_id) : undefined,
    createdAt: String(raw.created_at_iso ?? raw.created_at ?? new Date().toISOString()),
    acknowledgedAt: raw.acknowledged_at ? String(raw.acknowledged_at) : undefined,
    resolvedAt: raw.resolved_at ? String(raw.resolved_at) : undefined,
    handledBy: raw.handled_by ? String(raw.handled_by) : undefined,
  };
}

function mapTeacherRow(raw: Record<string, unknown>): TeacherRecord {
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? ''),
    specialty: raw.specialty ? String(raw.specialty) : undefined,
    phone: raw.phone ? String(raw.phone) : undefined,
    teachingClasses: raw.teaching_classes ? String(raw.teaching_classes) : undefined,
    assignedCommitteeId: raw.assigned_committee_id ? String(raw.assigned_committee_id) : undefined,
  };
}

function mapPaperTrackingRow(raw: Record<string, unknown>): PaperTrackingRecord | null {
  const key = String(raw.key ?? '');
  if (!key) return null;
  return {
    key,
    dayId: String(raw.day_id ?? ''),
    periodNumber: Number(raw.period_number) === 2 ? 2 : 1,
    stageId: String(raw.stage_id ?? ''),
    classId: String(raw.class_id ?? ''),
    teacherName: raw.teacher_name ? String(raw.teacher_name) : undefined,
    questionsCopiedAt: raw.questions_copied_at ? String(raw.questions_copied_at) : null,
    receivedFromProctorsAt: raw.received_from_proctors_at
      ? String(raw.received_from_proctors_at)
      : null,
    essayGradedAt: raw.essay_graded_at ? String(raw.essay_graded_at) : null,
    autoGradedAt: raw.auto_graded_at ? String(raw.auto_graded_at) : null,
    recordedAt: raw.recorded_at ? String(raw.recorded_at) : null,
    auditedAt: raw.audited_at ? String(raw.audited_at) : null,
    printedAt: raw.printed_at ? String(raw.printed_at) : null,
    matchedAt: raw.matched_at ? String(raw.matched_at) : null,
    answerSheetsReceivedAt: raw.answer_sheets_received_at
      ? String(raw.answer_sheets_received_at)
      : null,
    archivedAt: raw.archived_at ? String(raw.archived_at) : null,
    notes: raw.notes ? String(raw.notes) : undefined,
    updatedAt: raw.updated_at_iso ? String(raw.updated_at_iso) : undefined,
  };
}

export function makeDayArchiveId(dayId: string, committeeId: string): string {
  return sanitizeDocId(`${dayId}__${committeeId}`, 'arch', 120);
}

/**
 * Projects a committee's daily operational state strictly for `dayId`.
 * Each exam day is completely isolated: if no archive exists yet for `dayId`,
 * all students start UNMARKED and timestamps start empty.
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

function mapDayArchiveRow(raw: Record<string, unknown>): CommitteeDayArchive | null {
  const dayId = String(raw.day_id ?? '');
  const committeeId = String(raw.committee_id ?? '');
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
    id: String(raw.id ?? makeDayArchiveId(dayId, committeeId)),
    dayId,
    dayName: raw.day_name ? String(raw.day_name) : undefined,
    dateText: raw.date_text ? String(raw.date_text) : undefined,
    committeeId,
    committeeNumber: Number(raw.committee_number ?? 1),
    committeeName: String(raw.committee_name ?? `لجنة ${raw.committee_number ?? 1}`),
    room: typeof raw.room === 'string' ? raw.room : undefined,
    floor: typeof raw.floor === 'string' ? raw.floor : undefined,
    stageId: String(raw.stage_id ?? 'stage-elementary'),
    proctorName: raw.proctor_name ? String(raw.proctor_name) : undefined,
    subject: raw.subject ? String(raw.subject) : undefined,
    studentCount: students.length > 0 ? students.length : Number(raw.student_count ?? 0),
    students,
    attendanceSubmittedAt: raw.attendance_submitted_at ? String(raw.attendance_submitted_at) : null,
    papersReceivedAt: raw.papers_received_at ? String(raw.papers_received_at) : null,
    papersReturnedAt: raw.papers_returned_at ? String(raw.papers_returned_at) : null,
    completedAt: raw.completed_at ? String(raw.completed_at) : null,
    savedAtIso: String(raw.saved_at_iso ?? new Date().toISOString()),
  };
}

function buildDayArchiveObject(
  state: ControlRoomState,
  committee: Committee,
  options?: { dayId?: string; markCompleted?: boolean }
): CommitteeDayArchive {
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

  return {
    id: archiveId,
    dayId: resolvedDayId,
    dayName: clampOptionalString(sch.day.dayName, 64),
    dateText: clampOptionalString(sch.dateText, 64),
    committeeId: committee.id,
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
  };
}

function toDayArchiveRow(uid: string, archive: CommitteeDayArchive) {
  return {
    id: archive.id,
    workspace_id: SHARED_WORKSPACE_ID,
    owner_id: uid,
    day_id: archive.dayId,
    day_name: clampNullableString(archive.dayName, 64),
    date_text: clampNullableString(archive.dateText, 64),
    committee_id: archive.committeeId,
    committee_number: archive.committeeNumber,
    committee_name: archive.committeeName,
    room: clampNullableString(archive.room, 100),
    floor: clampNullableString(archive.floor, 80),
    stage_id: archive.stageId,
    proctor_name: clampNullableString(archive.proctorName, 120),
    subject: clampNullableString(archive.subject, 120),
    student_count: archive.studentCount,
    students: archive.students,
    attendance_submitted_at: clampNullableString(archive.attendanceSubmittedAt, 64),
    papers_received_at: clampNullableString(archive.papersReceivedAt, 64),
    papers_returned_at: clampNullableString(archive.papersReturnedAt, 64),
    completed_at: clampNullableString(archive.completedAt, 64),
    saved_at_iso: archive.savedAtIso,
  };
}

const PAPERS_QUEUE = 'paper-tracking';

const PAPER_STEP_COLUMNS = {
  teacherName: 'teacher_name',
  questionsCopiedAt: 'questions_copied_at',
  receivedFromProctorsAt: 'received_from_proctors_at',
  essayGradedAt: 'essay_graded_at',
  autoGradedAt: 'auto_graded_at',
  recordedAt: 'recorded_at',
  auditedAt: 'audited_at',
  printedAt: 'printed_at',
  matchedAt: 'matched_at',
  answerSheetsReceivedAt: 'answer_sheets_received_at',
  archivedAt: 'archived_at',
  notes: 'notes',
} as const;

type DbResult<T> = { data: T; error: { message?: string; code?: string } | null };

/** Repeats a request that failed on a weak connection. Database refusals (they carry a code) are final. */
async function withRetry<T>(run: () => PromiseLike<DbResult<T>>): Promise<DbResult<T>> {
  let res = await run();
  for (const waitMs of [500, 1200, 2500]) {
    if (!res.error || res.error.code) break;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    res = await run();
  }
  return res;
}

/** Inserts requests; a repeat of an insert that had already arrived is a success */
async function insertRequests(rows: Array<Record<string, unknown>>, context: string) {
  if (!supabase) return;
  const client = supabase;
  const { error } = await withRetry(() => client.from('requests').insert(rows));
  if (error && error.code !== '23505') throw formatSupabaseError(error, context);
}

async function loadBestSeedState(): Promise<ControlRoomState> {
  // 1. If local Node dev backend has existing saved data, carry it over once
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
          dayArchives: parsed.dayArchives ?? {},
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

function isSupabaseAnonymousDisabledError(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code).toLowerCase()
      : '';
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return (
    code === 'anonymous_provider_disabled' ||
    msg.includes('anonymous sign-ins are disabled') ||
    msg.includes('anonymous_provider_disabled')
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
  const [access, setAccess] = useState<AccessInfo | null>(null);
  const isTeacherRef = useRef(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const uidRef = useRef<string | null>(null);
  const stateRef = useRef<ControlRoomState | null>(null);
  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;

  const knownRequestIdsRef = useRef<Set<string> | null>(null);

  const commitState = useCallback((updater: (prev: ControlRoomState) => ControlRoomState) => {
    const curr = stateRef.current;
    if (!curr) return null;
    const next = updater(curr);
    stateRef.current = next;
    setState(next);
    if (!isTeacherRef.current) saveLocalState(next, false);
    return next;
  }, []);

  // Saves of one committee run one after another; different committees never wait for each other
  const saveQueuesRef = useRef(new Map<string, Promise<unknown>>());
  const pendingSavesRef = useRef(0);
  const ownArchiveStampsRef = useRef(new Set<string>());
  const lastSavedArchiveRef = useRef(new Map<string, CommitteeDayArchive>());
  const resyncRef = useRef<() => void>(() => undefined);
  // Committees whose attendance could not reach the server yet; sent again when the network returns
  const unsentRef = useRef(new Set<string>());
  const resendRef = useRef<(committeeId: string) => Promise<unknown>>(async () => undefined);

  const enqueueSave = useCallback(<T,>(committeeId: string, save: () => Promise<T>): Promise<T> => {
    const queues = saveQueuesRef.current;
    pendingSavesRef.current += 1;
    const result = (queues.get(committeeId) ?? Promise.resolve()).then(save);
    const settled = result
      .catch(() => undefined)
      .then(() => {
        pendingSavesRef.current -= 1;
        if (queues.get(committeeId) === settled) queues.delete(committeeId);
      });
    queues.set(committeeId, settled);
    return result;
  }, []);

  const refetch = useCallback(() => {
    setLoading(true);
    setError(null);
    setAnonymousAuthDisabled(false);
    setReloadNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const cleanups: Array<() => void> = [];

    const startLocalFallback = async () => {
      const rawSeed = await loadBestSeedState();
      if (cancelled) return;
      const { session: migratedSession } = migrateLegacyScheduleDefaults(rawSeed.session);
      const seed: ControlRoomState = { ...rawSeed, session: migratedSession };
      uidRef.current = 'local-operator';
      setAccess({ kind: 'control' });
      knownRequestIdsRef.current = new Set((seed.requests ?? []).map((r) => r.id));
      stateRef.current = seed;
      setState(seed);
      setConnected(true);
      setLoading(false);
      saveLocalState(seed, false);
    };

    const startSupabase = async () => {
      if (!isSupabaseConfigured || !supabase) {
        await startLocalFallback();
        return;
      }

      const client = supabase;
      setLoading(true);
      setError(null);
      setAnonymousAuthDisabled(false);

      try {
        // 1. Ensure authenticated session via Supabase Anonymous Sign-In
        let uid: string | null = null;
        const { data: sessionData } = await client.auth.getSession();
        if (sessionData.session?.user?.id) {
          uid = sessionData.session.user.id;
        } else {
          const { data: anonData, error: anonErr } = await client.auth.signInAnonymously();
          if (anonErr) throw anonErr;
          uid = anonData.user?.id ?? null;
        }

        if (!uid) {
          throw new Error('تعذر إنشاء جلسة اتصال مع Supabase.');
        }
        if (cancelled) return;
        uidRef.current = uid;

        // 2. Resolve what this device may open: control room, one committee (1 hour), or nothing
        const accessInfo = await resolveAccess();
        if (cancelled) return;
        const isTeacher = accessInfo.kind === 'teacher';
        isTeacherRef.current = accessInfo.kind !== 'control';
        setAccess(accessInfo);
        if (accessInfo.kind !== 'control' && accessInfo.kind !== 'screen' && !isTeacher) {
          stateRef.current = null;
          setState(null);
          setLoading(false);
          return;
        }
        if (accessInfo.kind === 'teacher') {
          const endSession = () => {
            if (cancelled) return;
            stateRef.current = null;
            setState(null);
            setAccess({ kind: 'expired' });
          };
          const expiryTimer = window.setTimeout(endSession, accessInfo.secondsLeft * 1000);
          // Picks up schedule changes, and logs out if control renewed this committee's barcode
          const pollTimer = window.setInterval(() => {
            void client.rpc('teacher_session').then(({ data, error: pollErr }) => {
              if (cancelled || pollErr) return;
              if (!data) endSession();
              else commitState((prev) => ({ ...prev, session: data as ExamSession }));
            });
          }, 60_000);
          cleanups.push(() => {
            window.clearTimeout(expiryTimer);
            window.clearInterval(pollTimer);
          });
        }

        // 3. Initial snapshot load across all workspace tables in parallel
        const [wsRes, comRes, reqRes, tchRes, ptRes, archRes] = await Promise.all([
          isTeacher
            ? client
                .rpc('teacher_session')
                .then(({ data, error: sessionErr }) => ({
                  data: { session: data, paper_classes: {} },
                  error: sessionErr,
                }))
            : client
                .from('workspaces')
                .select('workspace_id, session, paper_classes')
                .eq('workspace_id', SHARED_WORKSPACE_ID)
                .single(),
          client
            .from('committees')
            .select('*')
            .eq('workspace_id', SHARED_WORKSPACE_ID)
            .order('number', { ascending: true })
            .limit(100),
          client
            .from('requests')
            .select('*')
            .eq('workspace_id', SHARED_WORKSPACE_ID)
            .order('created_at', { ascending: false })
            .limit(300),
          client
            .from('teachers')
            .select('*')
            .eq('workspace_id', SHARED_WORKSPACE_ID)
            .limit(200),
          client
            .from('paper_tracking')
            .select('*')
            .eq('workspace_id', SHARED_WORKSPACE_ID)
            .limit(400),
          client
            .from('day_archives')
            .select('*')
            .eq('workspace_id', SHARED_WORKSPACE_ID)
            .limit(400),
        ]);

        if (wsRes.error) throw formatSupabaseError(wsRes.error, 'workspaces');
        if (comRes.error) throw formatSupabaseError(comRes.error, 'committees');
        if (reqRes.error) throw formatSupabaseError(reqRes.error, 'requests');
        if (tchRes.error) throw formatSupabaseError(tchRes.error, 'teachers');
        if (ptRes.error) throw formatSupabaseError(ptRes.error, 'paper_tracking');
        if (archRes.error) throw formatSupabaseError(archRes.error, 'day_archives');
        if (cancelled) return;

        if (!wsRes.data?.session) throw new Error('تعذر تحميل جدول الاختبارات');
        const rawInitialSession = wsRes.data.session as ExamSession;
        const { session: initialSession, migrated: didMigrateSchedule } =
          migrateLegacyScheduleDefaults(rawInitialSession);
        const initialPaperClasses = (wsRes.data.paper_classes ?? {}) as Record<
          string,
          PaperClassSection[]
        >;
        const initialCommittees = (comRes.data ?? [])
          .map((row) => mapCommitteeRow(row as Record<string, unknown>))
          .sort((a, b) => a.number - b.number);
        const initialRequests = (reqRes.data ?? [])
          .map((row) => mapRequestRow(row as Record<string, unknown>))
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        const initialTeachers = (tchRes.data ?? []).map((row) =>
          mapTeacherRow(row as Record<string, unknown>)
        );

        const initialTracking: PaperTrackingMap = {};
        for (const row of ptRes.data ?? []) {
          const mapped = mapPaperTrackingRow(row as Record<string, unknown>);
          if (mapped) initialTracking[mapped.key] = mapped;
        }

        const initialArchives: CommitteeDayArchiveMap = {};
        for (const row of archRes.data ?? []) {
          const mapped = mapDayArchiveRow(row as Record<string, unknown>);
          if (mapped) initialArchives[mapped.id] = mapped;
        }

        knownRequestIdsRef.current = new Set(initialRequests.map((r) => r.id));

        const initialState: ControlRoomState = {
          session: initialSession,
          committees: initialCommittees,
          requests: initialRequests,
          teachers: initialTeachers,
          paperClasses: initialPaperClasses,
          paperTracking: initialTracking,
          dayArchives: initialArchives,
        };

        stateRef.current = initialState;
        setState(initialState);
        setConnected(true);
        setLoading(false);
        if (accessInfo.kind === 'control') {
          saveLocalState(initialState, false);
          if (didMigrateSchedule) {
            void client
              .from('workspaces')
              .update({
                session: stripUndefinedDeep(initialSession),
                updated_at: new Date().toISOString(),
              })
              .eq('workspace_id', SHARED_WORKSPACE_ID);
          }
        }

        // 4. Shared brand identity font sync across all devices
        cleanups.push(subscribeCloudBrandFonts(SHARED_WORKSPACE_ID));

        // Reloads what this device missed while its connection was down or its screen was off
        let resyncTimer = 0;
        let resyncing = false;
        const scheduleResync = (delayMs = 300) => {
          window.clearTimeout(resyncTimer);
          resyncTimer = window.setTimeout(() => void resync(), delayMs);
        };
        const resync = async () => {
          if (cancelled || resyncing) return;
          if (pendingSavesRef.current > 0) {
            scheduleResync(1000);
            return;
          }
          if (unsentRef.current.size > 0) {
            resyncing = true;
            await Promise.allSettled([...unsentRef.current].map((id) => resendRef.current(id)));
            resyncing = false;
            scheduleResync(5000);
            return;
          }
          resyncing = true;
          const before = stateRef.current;
          const [coms, reqs, archs, papers] = await Promise.all([
            client.from('committees').select('*').eq('workspace_id', SHARED_WORKSPACE_ID).limit(100),
            client
              .from('requests')
              .select('*')
              .eq('workspace_id', SHARED_WORKSPACE_ID)
              .order('created_at', { ascending: false })
              .limit(300),
            client.from('day_archives').select('*').eq('workspace_id', SHARED_WORKSPACE_ID).limit(400),
            client.from('paper_tracking').select('*').eq('workspace_id', SHARED_WORKSPACE_ID).limit(400),
          ]);
          resyncing = false;
          if (cancelled || coms.error || reqs.error || archs.error || papers.error) return;
          // Something newer arrived while loading: load again rather than show older data
          if (stateRef.current !== before || pendingSavesRef.current > 0) {
            scheduleResync(1000);
            return;
          }
          const requests = reqs.data
            .map((row) => mapRequestRow(row as Record<string, unknown>))
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          const known = knownRequestIdsRef.current;
          for (const r of requests) {
            if (!known || known.has(r.id)) continue;
            known.add(r.id);
            if (r.status !== RequestStatus.RESOLVED && soundRef.current) playAlertTone(r.type);
          }
          const dayArchives: CommitteeDayArchiveMap = {};
          for (const row of archs.data) {
            const mapped = mapDayArchiveRow(row as Record<string, unknown>);
            if (mapped) dayArchives[mapped.id] = mapped;
          }
          const paperTracking: PaperTrackingMap = {};
          for (const row of papers.data) {
            const mapped = mapPaperTrackingRow(row as Record<string, unknown>);
            if (mapped) paperTracking[mapped.key] = mapped;
          }
          commitState((prev) => ({
            ...prev,
            committees: coms.data
              .map((row) => mapCommitteeRow(row as Record<string, unknown>))
              .sort((a, b) => a.number - b.number),
            requests,
            dayArchives,
            paperTracking,
          }));
        };
        resyncRef.current = scheduleResync;
        const onBack = () => {
          if (document.visibilityState === 'visible') scheduleResync();
        };
        document.addEventListener('visibilitychange', onBack);
        window.addEventListener('online', onBack);
        // Safety net if a live update is lost without the connection dropping
        const resyncPoll = window.setInterval(onBack, 60_000);
        cleanups.push(() => {
          window.clearTimeout(resyncTimer);
          window.clearInterval(resyncPoll);
          document.removeEventListener('visibilitychange', onBack);
          window.removeEventListener('online', onBack);
          resyncRef.current = () => undefined;
        });

        // 5. Supabase Realtime live subscription for all workspace tables
        const channel = client
          .channel(`control-room-${SHARED_WORKSPACE_ID}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'workspaces',
              filter: `workspace_id=eq.${SHARED_WORKSPACE_ID}`,
            },
            (payload) => {
              if (cancelled) return;
              const nextRow = payload.new as Record<string, unknown> | undefined;
              if (!nextRow || !nextRow.session) return;
              commitState((prev) => ({
                ...prev,
                session: nextRow.session as ExamSession,
                paperClasses: (nextRow.paper_classes ?? prev.paperClasses ?? {}) as Record<
                  string,
                  PaperClassSection[]
                >,
              }));
            }
          )
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'committees',
              filter: `workspace_id=eq.${SHARED_WORKSPACE_ID}`,
            },
            (payload) => {
              if (cancelled) return;
              if (payload.eventType === 'DELETE') {
                const deletedId = String((payload.old as Record<string, unknown>)?.id ?? '');
                if (!deletedId) return;
                commitState((prev) => ({
                  ...prev,
                  committees: prev.committees.filter((c) => c.id !== deletedId),
                }));
                return;
              }
              const mapped = mapCommitteeRow(payload.new as Record<string, unknown>);
              if (!mapped.id) return;
              commitState((prev) => {
                const rest = prev.committees.filter((c) => c.id !== mapped.id);
                return {
                  ...prev,
                  committees: [...rest, mapped].sort((a, b) => a.number - b.number),
                };
              });
            }
          )
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'requests',
              filter: `workspace_id=eq.${SHARED_WORKSPACE_ID}`,
            },
            (payload) => {
              if (cancelled) return;
              if (payload.eventType === 'DELETE') {
                const deletedId = String((payload.old as Record<string, unknown>)?.id ?? '');
                if (!deletedId) return;
                knownRequestIdsRef.current?.delete(deletedId);
                commitState((prev) => ({
                  ...prev,
                  requests: prev.requests.filter((r) => r.id !== deletedId),
                }));
                return;
              }
              const mapped = mapRequestRow(payload.new as Record<string, unknown>);
              if (!mapped.id) return;
              const known = knownRequestIdsRef.current;
              if (known && !known.has(mapped.id)) {
                known.add(mapped.id);
                if (mapped.status !== RequestStatus.RESOLVED && soundRef.current) {
                  playAlertTone(mapped.type);
                }
              }
              commitState((prev) => {
                const rest = prev.requests.filter((r) => r.id !== mapped.id);
                return {
                  ...prev,
                  requests: [...rest, mapped].sort(
                    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
                  ),
                };
              });
            }
          )
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'teachers',
              filter: `workspace_id=eq.${SHARED_WORKSPACE_ID}`,
            },
            (payload) => {
              if (cancelled) return;
              if (payload.eventType === 'DELETE') {
                const deletedId = String((payload.old as Record<string, unknown>)?.id ?? '');
                if (!deletedId) return;
                commitState((prev) => ({
                  ...prev,
                  teachers: prev.teachers.filter((t) => t.id !== deletedId),
                }));
                return;
              }
              const mapped = mapTeacherRow(payload.new as Record<string, unknown>);
              if (!mapped.id) return;
              commitState((prev) => {
                const idx = prev.teachers.findIndex((t) => t.id === mapped.id);
                const nextTeachers =
                  idx >= 0
                    ? prev.teachers.map((t, i) => (i === idx ? mapped : t))
                    : [...prev.teachers, mapped];
                return { ...prev, teachers: nextTeachers };
              });
            }
          )
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'paper_tracking',
              filter: `workspace_id=eq.${SHARED_WORKSPACE_ID}`,
            },
            (payload) => {
              if (cancelled) return;
              if (payload.eventType === 'DELETE') {
                const oldKey = String((payload.old as Record<string, unknown>)?.key ?? '');
                if (!oldKey) return;
                commitState((prev) => {
                  const nextMap = { ...(prev.paperTracking ?? {}) };
                  delete nextMap[oldKey];
                  return { ...prev, paperTracking: nextMap };
                });
                return;
              }
              const mapped = mapPaperTrackingRow(payload.new as Record<string, unknown>);
              if (!mapped) return;
              // While this device is still saving, an echo can be older than what is on the screen
              if (saveQueuesRef.current.has(PAPERS_QUEUE)) {
                resyncRef.current();
                return;
              }
              commitState((prev) => ({
                ...prev,
                paperTracking: {
                  ...(prev.paperTracking ?? {}),
                  [mapped.key]: mapped,
                },
              }));
            }
          )
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'day_archives',
              filter: `workspace_id=eq.${SHARED_WORKSPACE_ID}`,
            },
            (payload) => {
              if (cancelled) return;
              if (payload.eventType === 'DELETE') {
                const deletedId = String((payload.old as Record<string, unknown>)?.id ?? '');
                if (!deletedId) return;
                commitState((prev) => {
                  const nextArchives = { ...(prev.dayArchives ?? {}) };
                  delete nextArchives[deletedId];
                  return { ...prev, dayArchives: nextArchives };
                });
                return;
              }
              const mapped = mapDayArchiveRow(payload.new as Record<string, unknown>);
              if (!mapped) return;
              // Echo of a save from this device: the screen already shows it, or something newer
              if (ownArchiveStampsRef.current.has(mapped.savedAtIso)) return;
              if (saveQueuesRef.current.has(mapped.committeeId)) {
                resyncRef.current();
                return;
              }
              commitState((prev) => ({
                ...prev,
                dayArchives: {
                  ...(prev.dayArchives ?? {}),
                  [mapped.id]: mapped,
                },
              }));
            }
          )
          .subscribe((status) => {
            if (!cancelled) {
              setConnected(status === 'SUBSCRIBED');
              if (status === 'SUBSCRIBED') scheduleResync();
            }
          });

        cleanups.push(() => {
          void client.removeChannel(channel);
        });
      } catch (err) {
        if (cancelled) return;
        if (isSupabaseAnonymousDisabledError(err)) {
          setAnonymousAuthDisabled(true);
          setError(
            'يلزم تفعيل الدخول المجهول (Anonymous Sign-Ins) من لوحة تحكم Supabase لتعمل المنصة مباشرة على Vercel وجوالات المعلمين بدون تسجيل دخول.'
          );
        } else {
          setError(err instanceof Error ? err.message : 'تعذر الاتصال بقاعدة بيانات Supabase');
        }
        setLoading(false);
      }
    };

    void startSupabase();

    return () => {
      cancelled = true;
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, [reloadNonce, commitState]);

  const requireUid = (): string => {
    const uid = uidRef.current;
    if (!uid) throw new Error('لم يتم تهيئة جلسة الاتصال بقاعدة البيانات بعد');
    return uid;
  };

  const upsertDayArchive = useCallback(
    async (
      uid: string,
      curr: ControlRoomState,
      committee: Committee,
      options?: { dayId?: string; markCompleted?: boolean }
    ) => {
      const archive = buildDayArchiveObject(curr, committee, options);
      if (supabase) {
        const { error: upErr } = await supabase
          .from('day_archives')
          .upsert(toDayArchiveRow(uid, archive), { onConflict: 'id' });
        if (upErr) throw formatSupabaseError(upErr, `day_archives/${archive.id}`);
      }
      commitState((prev) => ({
        ...prev,
        dayArchives: {
          ...(prev.dayArchives ?? {}),
          [archive.id]: archive,
        },
      }));
    },
    [commitState]
  );

  /**
   * Saves only the given columns of a committee's day record, so attendance and paper hand-over
   * saved from two devices at once never erase each other. Creates the record on first use.
   */
  const saveArchiveColumns = useCallback(
    async (uid: string, archive: CommitteeDayArchive, columns: 'attendance' | 'papers') => {
      if (!supabase) return;
      const client = supabase;
      const row = toDayArchiveRow(uid, archive);
      const patch =
        columns === 'attendance'
          ? {
              students: row.students,
              student_count: row.student_count,
              attendance_submitted_at: row.attendance_submitted_at,
              saved_at_iso: row.saved_at_iso,
            }
          : {
              papers_received_at: row.papers_received_at,
              papers_returned_at: row.papers_returned_at,
              completed_at: row.completed_at,
              saved_at_iso: row.saved_at_iso,
            };
      const table = () => client.from('day_archives');
      const updated = await withRetry(() =>
        table()
          .update(patch)
          .eq('workspace_id', SHARED_WORKSPACE_ID)
          .eq('id', archive.id)
          .select('id')
      );
      if (updated.error) throw formatSupabaseError(updated.error, `day_archives/${archive.id}`);
      if ((updated.data ?? []).length > 0) return;
      const { error: upErr } = await withRetry(() => table().upsert(row, { onConflict: 'id' }));
      if (upErr) throw formatSupabaseError(upErr, `day_archives/${archive.id}`);
    },
    []
  );

  // ==================== MUTATIONS ====================

  const createRequest = useCallback(
    async (input: CreateRequestInput): Promise<CommitteeRequest> => {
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

      if (supabase) {
        const newRow = {
          id,
          workspace_id: SHARED_WORKSPACE_ID,
          owner_id: uid,
          committee_id: committee.id,
          type: created.type,
          status: created.status,
          student_name: created.studentName ?? null,
          seat_number: created.seatNumber ?? null,
          guardian_phone: created.guardianPhone ?? null,
          items: created.items ?? null,
          notes: created.notes ?? null,
          exam_day_id: created.examDayId ?? null,
          created_at_iso: createdAtIso,
        };
        try {
          await insertRequests([newRow], `requests/${id}`);
        } catch (insErr) {
          knownRequestIdsRef.current?.delete(id);
          throw insErr;
        }
      }

      commitState((prev) => ({
        ...prev,
        requests: [created, ...prev.requests.filter((r) => r.id !== id)],
      }));

      if (curr && activeDayId) {
        const dayScopedCommittee = projectCommitteeForDay(committee, activeDayId, curr.dayArchives);
        if (supabase) {
          // Opens the day record if it is missing; never overwrites attendance already saved in it
          void supabase
            .from('day_archives')
            .upsert(
              toDayArchiveRow(
                uid,
                buildDayArchiveObject(curr, dayScopedCommittee, { dayId: activeDayId })
              ),
              { onConflict: 'id', ignoreDuplicates: true }
            )
            .then(({ error: archiveErr }) => {
              if (archiveErr) console.warn('Non-fatal dayArchive sync after request:', archiveErr);
            });
        } else {
          void upsertDayArchive(uid, curr, dayScopedCommittee, { dayId: activeDayId });
        }
      }

      return created;
    },
    [commitState, upsertDayArchive]
  );

  const updateRequestStatus = useCallback(
    async (id: string, status: RequestStatus, handledBy = 'الكنترول المركزي') => {
      requireUid();
      const existing = stateRef.current?.requests.find((r) => r.id === id);
      if (!existing) throw new Error('الطلب غير موجود');
      const nowIso = new Date().toISOString();
      const cleanHandler = clampString(handledBy, 120);

      const patch =
        status === RequestStatus.RESOLVED
          ? {
              status: RequestStatus.RESOLVED,
              acknowledged_at: existing.acknowledgedAt ?? nowIso,
              resolved_at: nowIso,
              handled_by: cleanHandler,
            }
          : {
              status: RequestStatus.IN_PROGRESS,
              acknowledged_at: existing.acknowledgedAt ?? nowIso,
              handled_by: cleanHandler,
            };

      if (supabase) {
        const { error: upErr } = await supabase
          .from('requests')
          .update(patch)
          .eq('workspace_id', SHARED_WORKSPACE_ID)
          .eq('id', id);
        if (upErr) throw formatSupabaseError(upErr, `requests/${id}`);
      }

      const updated: CommitteeRequest = {
        ...existing,
        status,
        handledBy: cleanHandler,
        acknowledgedAt: existing.acknowledgedAt ?? nowIso,
        resolvedAt: status === RequestStatus.RESOLVED ? nowIso : existing.resolvedAt,
      };

      commitState((prev) => ({
        ...prev,
        requests: prev.requests.map((r) => (r.id === id ? updated : r)),
      }));

      return updated;
    },
    [commitState]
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
      const ids = openReqs.map((r) => r.id);

      if (supabase) {
        const { error: upErr } = await supabase
          .from('requests')
          .update({
            status: RequestStatus.RESOLVED,
            resolved_at: nowIso,
            handled_by: cleanHandler,
          })
          .eq('workspace_id', SHARED_WORKSPACE_ID)
          .in('id', ids);
        if (upErr) throw formatSupabaseError(upErr, 'requests/resolveCommittee');
      }

      const idSet = new Set(ids);
      const updatedList = openReqs.map((req) => ({
        ...req,
        status: RequestStatus.RESOLVED,
        acknowledgedAt: req.acknowledgedAt ?? nowIso,
        resolvedAt: nowIso,
        handledBy: cleanHandler,
      }));

      commitState((prev) => ({
        ...prev,
        requests: prev.requests.map((r) =>
          idSet.has(r.id)
            ? {
                ...r,
                status: RequestStatus.RESOLVED,
                acknowledgedAt: r.acknowledgedAt ?? nowIso,
                resolvedAt: nowIso,
                handledBy: cleanHandler,
              }
            : r
        ),
      }));

      return { resolvedCount: updatedList.length, requests: updatedList };
    },
    [commitState]
  );

  const createCommittee = useCallback(
    async (input: CommitteeInput): Promise<Committee> => {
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

      if (supabase) {
        const { error: insErr } = await supabase
          .from('committees')
          .insert(toCommitteeRow(uid, created));
        if (insErr) throw formatSupabaseError(insErr, `committees/${id}`);
      }

      commitState((prev) => ({
        ...prev,
        committees: [...prev.committees, created].sort((a, b) => a.number - b.number),
      }));

      return created;
    },
    [commitState]
  );

  const updateCommittee = useCallback(
    async (id: string, input: Partial<CommitteeInput>): Promise<Committee> => {
      requireUid();
      const existing = stateRef.current?.committees.find((c) => c.id === id);
      if (!existing) throw new Error('اللجنة غير موجودة');

      const patch: Record<string, unknown> = {};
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
        patch.proctor_name = updated.proctorName;
      }
      if (input.subject !== undefined) {
        updated.subject = clampString(input.subject, 120);
        patch.subject = updated.subject;
      }
      if (input.stageId !== undefined) {
        updated.stageId = sanitizeDocId(input.stageId, 'stage', 64);
        patch.stage_id = updated.stageId;
      }
      if (input.studentCount !== undefined) {
        updated.studentCount = Math.max(0, Math.min(200, Math.floor(input.studentCount)));
        patch.student_count = updated.studentCount;
      }

      if (supabase && Object.keys(patch).length > 0) {
        const { error: upErr } = await supabase
          .from('committees')
          .update(patch)
          .eq('workspace_id', SHARED_WORKSPACE_ID)
          .eq('id', id);
        if (upErr) throw formatSupabaseError(upErr, `committees/${id}`);
      }

      commitState((prev) => ({
        ...prev,
        committees: prev.committees
          .map((c) => (c.id === id ? updated : c))
          .sort((a, b) => a.number - b.number),
      }));

      return updated;
    },
    [commitState]
  );

  const deleteCommittee = useCallback(
    async (id: string) => {
      requireUid();
      if (supabase) {
        // ON DELETE CASCADE cleans up linked requests & day_archives automatically
        const { error: delErr } = await supabase
          .from('committees')
          .delete()
          .eq('workspace_id', SHARED_WORKSPACE_ID)
          .eq('id', id);
        if (delErr) throw formatSupabaseError(delErr, `committees/${id}`);
      }

      commitState((prev) => ({
        ...prev,
        committees: prev.committees.filter((c) => c.id !== id),
        requests: prev.requests.filter((r) => r.committeeId !== id),
      }));
    },
    [commitState]
  );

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

      const createdAbsenceRequests: CommitteeRequest[] = [];
      const resolvedAbsenceRequests: CommitteeRequest[] = [];
      const resolveIds: string[] = [];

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
          resolveIds.push(req.id);
          resolvedAbsenceRequests.push({
            ...req,
            status: RequestStatus.RESOLVED,
            acknowledgedAt: req.acknowledgedAt ?? nowIso,
            resolvedAt: nowIso,
            handledBy: 'تحديث التحضير (حاضر)',
          });
        }
      }

      const newReqRows: Array<Record<string, unknown>> = [];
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
          newReqRows.push({
            id: reqId,
            workspace_id: SHARED_WORKSPACE_ID,
            owner_id: uid,
            committee_id: committeeId,
            type: created.type,
            status: created.status,
            student_name: created.studentName ?? null,
            seat_number: created.seatNumber ?? null,
            guardian_phone: created.guardianPhone ?? null,
            notes: created.notes ?? null,
            exam_day_id: activeDayId,
            created_at_iso: nowIso,
          });
        }

      }

      // A full pass made after a failed save also re-creates the alerts that did not arrive
      const coversUnsent = Boolean(payload.notifyAbsence) && unsentRef.current.has(committeeId);
      const nextArchive = buildDayArchiveObject(curr, updatedCommittee, { dayId: activeDayId });
      ownArchiveStampsRef.current.add(nextArchive.savedAtIso);

      // Show the change at once, so the next tap builds on it instead of on the older list
      const resolveIdSet = new Set(resolveIds);
      commitState((prev) => ({
        ...prev,
        committees: prev.committees.map((c) => (c.id === committeeId ? updatedCommittee : c)),
        requests: [
          ...createdAbsenceRequests,
          ...prev.requests.map((r) =>
            resolveIdSet.has(r.id)
              ? {
                  ...r,
                  status: RequestStatus.RESOLVED,
                  acknowledgedAt: r.acknowledgedAt ?? nowIso,
                  resolvedAt: nowIso,
                  handledBy: 'تحديث التحضير (حاضر)',
                }
              : r
          ),
        ],
        dayArchives: { ...(prev.dayArchives ?? {}), [nextArchive.id]: nextArchive },
      }));

      if (supabase) {
        const client = supabase;
        await enqueueSave(committeeId, async () => {
          try {
            // Send the newest list: quick taps made while waiting are covered by one save
            const latest = stateRef.current?.dayArchives?.[nextArchive.id] ?? nextArchive;
            if (lastSavedArchiveRef.current.get(nextArchive.id) !== latest) {
              const now = stateRef.current ?? curr;
              // Includes a student added while this save was waiting
              const students = projectCommitteeForDay(
                now.committees.find((c) => c.id === committeeId) ?? updatedCommittee,
                activeDayId,
                now.dayArchives
              ).students;
              await saveArchiveColumns(
                uid,
                { ...latest, students, studentCount: students.length },
                'attendance'
              );
              const { error: comErr } = await withRetry(() =>
                client
                  .from('committees')
                  .update({
                    students,
                    student_count: students.length,
                    attendance_submitted_at: latest.attendanceSubmittedAt ?? null,
                    papers_received_at: latest.papersReceivedAt ?? null,
                    papers_returned_at: latest.papersReturnedAt ?? null,
                  })
                  .eq('workspace_id', SHARED_WORKSPACE_ID)
                  .eq('id', committeeId)
              );
              if (comErr) throw formatSupabaseError(comErr, `committees/${committeeId}`);
              lastSavedArchiveRef.current.set(nextArchive.id, latest);
            }
            if (resolveIds.length > 0) {
              const { error: resErr } = await withRetry(() =>
                client
                  .from('requests')
                  .update({
                    status: RequestStatus.RESOLVED,
                    resolved_at: nowIso,
                    handled_by: 'تحديث التحضير (حاضر)',
                  })
                  .eq('workspace_id', SHARED_WORKSPACE_ID)
                  .in('id', resolveIds)
              );
              if (resErr) throw formatSupabaseError(resErr, 'requests/resolveAbsence');
            }
            if (newReqRows.length > 0) await insertRequests(newReqRows, 'requests/notifyAbsence');
            if (coversUnsent) unsentRef.current.delete(committeeId);
          } catch (saveErr) {
            const refused = /\[\w+\]$/.test(saveErr instanceof Error ? saveErr.message : '');
            if (!refused) {
              unsentRef.current.add(committeeId);
              resyncRef.current();
            }
            // Undo the unsent alerts, so pressing اعتماد sends them again with the full list
            const unsentIds = new Set(createdAbsenceRequests.map((r) => r.id));
            const reopened = new Map(
              curr.requests.filter((r) => resolveIdSet.has(r.id)).map((r) => [r.id, r])
            );
            commitState((prev) => ({
              ...prev,
              requests: prev.requests
                .filter((r) => !unsentIds.has(r.id))
                .map((r) => reopened.get(r.id) ?? r),
            }));
            throw saveErr;
          }
        });
      }

      return {
        committee: updatedCommittee,
        createdAbsenceRequests,
        resolvedAbsenceRequests,
      };
    },
    [commitState, enqueueSave, saveArchiveColumns]
  );
  resendRef.current = (committeeId) => updateAttendance(committeeId, { notifyAbsence: true });

  const addStudent = useCallback(
    (committeeId: string, name: string, seatNumber?: string, guardianPhone?: string) =>
      enqueueSave(committeeId, async () => {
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

      if (supabase) {
        const { error: upErr } = await supabase
          .from('committees')
          .update({
            students: nextStudents,
            student_count: nextStudents.length,
          })
          .eq('workspace_id', SHARED_WORKSPACE_ID)
          .eq('id', committeeId);
        if (upErr) throw formatSupabaseError(upErr, `committees/${committeeId}`);
      }

      const updated: Committee = {
        ...existing,
        students: nextStudents,
        studentCount: nextStudents.length,
      };

      // Attendance may have been tapped while this was saving: add the student to the current list
      commitState((prev) => ({
        ...prev,
        committees: prev.committees.map((c) =>
          c.id === committeeId
            ? {
                ...c,
                students: [...c.students.filter((s) => s.id !== newStudent.id), newStudent],
                studentCount: nextStudents.length,
              }
            : c
        ),
      }));

      return updated;
    }),
    [commitState, enqueueSave]
  );

  const updateCommitteePapers = useCallback(
    (
      committeeId: string,
      payload: { papersReceivedAt?: string | null; papersReturnedAt?: string | null }
    ): Promise<Committee> =>
      enqueueSave(committeeId, async () => {
      const uid = requireUid();
      const curr = stateRef.current;
      const existing = curr?.committees.find((c) => c.id === committeeId);
      if (!curr || !existing) throw new Error('اللجنة غير موجودة');

      const activeDayId = sanitizeDocId(
        computeLiveScheduleState(curr.session, Date.now(), existing.stageId).day.id,
        'day',
        64
      );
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

      const nextArchive = buildDayArchiveObject(curr, updatedCommittee, {
        dayId: activeDayId,
        markCompleted: Boolean(nextReturned),
      });
      ownArchiveStampsRef.current.add(nextArchive.savedAtIso);

      if (supabase) {
        const client = supabase;
        const { error: upErr } = await withRetry(() =>
          client
            .from('committees')
            .update({
              papers_received_at: nextReceived,
              papers_returned_at: nextReturned,
            })
            .eq('workspace_id', SHARED_WORKSPACE_ID)
            .eq('id', committeeId)
        );
        if (upErr) throw formatSupabaseError(upErr, `committees/${committeeId}`);
        await saveArchiveColumns(uid, nextArchive, 'papers');
      }

      // Change the paper times only: attendance tapped meanwhile stays as it is
      const papers = { papersReceivedAt: nextReceived, papersReturnedAt: nextReturned };
      commitState((prev) => ({
        ...prev,
        committees: prev.committees.map((c) => (c.id === committeeId ? { ...c, ...papers } : c)),
        dayArchives: {
          ...(prev.dayArchives ?? {}),
          [nextArchive.id]: {
            ...(prev.dayArchives?.[nextArchive.id] ?? nextArchive),
            ...papers,
            completedAt: nextArchive.completedAt,
          },
        },
      }));

      return updatedCommittee;
    }),
    [commitState, enqueueSave, saveArchiveColumns]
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

      await upsertDayArchive(uid, curr, dayScoped, {
        dayId: resolvedDayId,
        markCompleted: options?.markCompleted ?? true,
      });
    },
    [upsertDayArchive]
  );

  const saveAllCommitteesDaySnapshot = useCallback(
    async (options?: { dayId?: string; markCompleted?: boolean }): Promise<number> => {
      const uid = requireUid();
      const curr = stateRef.current;
      if (!curr || curr.committees.length === 0) return 0;

      const archives = curr.committees.map((committee) => {
        const resolvedDayId = sanitizeDocId(
          options?.dayId ||
            computeLiveScheduleState(curr.session, Date.now(), committee.stageId).day.id,
          'day',
          64
        );
        const dayScoped = projectCommitteeForDay(committee, resolvedDayId, curr.dayArchives);
        return buildDayArchiveObject(curr, dayScoped, {
          dayId: resolvedDayId,
          markCompleted: options?.markCompleted ?? Boolean(dayScoped.papersReturnedAt),
        });
      });

      if (supabase && archives.length > 0) {
        const { error: upErr } = await supabase
          .from('day_archives')
          .upsert(
            archives.map((a) => toDayArchiveRow(uid, a)),
            { onConflict: 'id' }
          );
        if (upErr) throw formatSupabaseError(upErr, 'day_archives/batch');
      }

      commitState((prev) => {
        const nextArchives = { ...(prev.dayArchives ?? {}) };
        for (const a of archives) {
          nextArchives[a.id] = a;
        }
        return { ...prev, dayArchives: nextArchives };
      });

      return archives.length;
    },
    [commitState]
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

    const deletedRequestsCount = curr.requests.length;
    const deletedArchivesCount = Object.keys(curr.dayArchives ?? {}).length;
    const deletedPaperTrackingCount = Object.keys(curr.paperTracking ?? {}).length;

    if (supabase) {
      const [reqDel, archDel, ptDel] = await Promise.all([
        supabase.from('requests').delete().eq('workspace_id', SHARED_WORKSPACE_ID),
        supabase.from('day_archives').delete().eq('workspace_id', SHARED_WORKSPACE_ID),
        supabase.from('paper_tracking').delete().eq('workspace_id', SHARED_WORKSPACE_ID),
      ]);
      if (reqDel.error) throw formatSupabaseError(reqDel.error, 'requests/clear');
      if (archDel.error) throw formatSupabaseError(archDel.error, 'day_archives/clear');
      if (ptDel.error) throw formatSupabaseError(ptDel.error, 'paper_tracking/clear');
    }

    const resetCommittees = curr.committees.map((c) => {
      const resetStudents = sanitizeStudentsList(
        (c.students ?? []).map((s) => ({
          ...s,
          status: AttendanceStatus.UNMARKED,
          updatedAt: undefined,
        }))
      );
      return {
        ...c,
        students: resetStudents,
        studentCount:
          resetStudents.length > 0 ? resetStudents.length : Math.max(0, c.studentCount || 0),
        attendanceSubmittedAt: undefined,
        papersReceivedAt: null,
        papersReturnedAt: null,
      };
    });

    if (supabase && resetCommittees.length > 0) {
      const uid = requireUid();
      const { error: comUpErr } = await supabase
        .from('committees')
        .upsert(
          resetCommittees.map((c) => toCommitteeRow(uid, c)),
          { onConflict: 'id' }
        );
      if (comUpErr) throw formatSupabaseError(comUpErr, 'committees/reset');
    }

    knownRequestIdsRef.current = new Set();

    commitState((prev) => ({
      ...prev,
      committees: resetCommittees,
      requests: [],
      paperTracking: {},
      dayArchives: {},
    }));

    return {
      deletedRequestsCount,
      deletedArchivesCount,
      deletedPaperTrackingCount,
      resetCommitteesCount: curr.committees.length,
    };
  }, [commitState]);

  const updateSession = useCallback(
    async (patch: Partial<ExamSession>): Promise<ExamSession> => {
      requireUid();
      const curr = stateRef.current;
      if (!curr) throw new Error('لم يتم تحميل الإعدادات بعد');
      const updated: ExamSession = stripUndefinedDeep({ ...curr.session, ...patch });

      if (supabase) {
        const { error: upErr } = await supabase
          .from('workspaces')
          .update({ session: updated })
          .eq('workspace_id', SHARED_WORKSPACE_ID);
        if (upErr) throw formatSupabaseError(upErr, 'workspaces/session');
      }

      commitState((prev) => ({ ...prev, session: updated }));
      return updated;
    },
    [commitState]
  );

  const syncReplacedCommittees = useCallback(
    async (uid: string, prevState: ControlRoomState, nextCommittees: Committee[]) => {
      const bounded = nextCommittees.slice(0, 100);
      const nextIds = new Set(bounded.map((c) => c.id));
      const removedIds = prevState.committees
        .filter((old) => !nextIds.has(old.id))
        .map((old) => old.id);

      if (supabase) {
        if (bounded.length > 0) {
          const { error: upErr } = await supabase
            .from('committees')
            .upsert(
              bounded.map((c) => toCommitteeRow(uid, c)),
              { onConflict: 'id' }
            );
          if (upErr) throw formatSupabaseError(upErr, 'committees/replace');
        }
        if (removedIds.length > 0) {
          const { error: delErr } = await supabase
            .from('committees')
            .delete()
            .eq('workspace_id', SHARED_WORKSPACE_ID)
            .in('id', removedIds);
          if (delErr) throw formatSupabaseError(delErr, 'committees/removeOld');
        }
      }

      commitState((prev) => ({
        ...prev,
        committees: bounded.sort((a, b) => a.number - b.number),
        requests: prev.requests.filter((r) => nextIds.has(r.committeeId)),
      }));
    },
    [commitState]
  );

  const importCommitteesStudents = useCallback(
    async (rows: ImportedStudentRow[], mode: 'replace' | 'merge' | 'phones', stageId?: string) => {
      const uid = requireUid();
      const curr = stateRef.current;
      if (!curr) throw new Error('لم يتم تحميل البيانات بعد');

      if (mode === 'phones') {
        const { committees, updatedCount } = localUpdateStudentPhones(curr.committees, rows);
        if (updatedCount > 0) await syncReplacedCommittees(uid, curr, committees);
        return { committeesCount: committees.length, studentsCount: updatedCount };
      }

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
    [syncReplacedCommittees]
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
    [syncReplacedCommittees]
  );

  const importTeachers = useCallback(
    async (rows: ImportedTeacherRow[], autoAssign: boolean) => {
      const uid = requireUid();
      const curr = stateRef.current;
      if (!curr) throw new Error('لم يتم تحميل البيانات بعد');

      const { next, teachers, assignedCount } = localImportTeachers(curr, rows, autoAssign);
      const bounded = teachers.slice(0, 200);
      const nextTeacherIds = new Set(bounded.map((t) => t.id));
      const removedTeacherIds = curr.teachers
        .filter((old) => !nextTeacherIds.has(old.id))
        .map((old) => old.id);

      if (supabase) {
        if (bounded.length > 0) {
          const { error: upErr } = await supabase.from('teachers').upsert(
            bounded.map((t) => ({
              id: sanitizeDocId(t.id, 'tch', 120),
              workspace_id: SHARED_WORKSPACE_ID,
              owner_id: uid,
              name: clampString(t.name, 120) || 'معلم',
              specialty: clampNullableString(t.specialty, 100),
              phone: clampNullableString(t.phone, 32),
              teaching_classes: clampNullableString(t.teachingClasses, 300),
              assigned_committee_id: clampNullableString(t.assignedCommitteeId, 128),
            })),
            { onConflict: 'id' }
          );
          if (upErr) throw formatSupabaseError(upErr, 'teachers/import');
        }

        if (removedTeacherIds.length > 0) {
          const { error: delErr } = await supabase
            .from('teachers')
            .delete()
            .eq('workspace_id', SHARED_WORKSPACE_ID)
            .in('id', removedTeacherIds);
          if (delErr) throw formatSupabaseError(delErr, 'teachers/removeOld');
        }

        if (autoAssign && bounded.length > 0 && next.committees.length > 0) {
          const { error: comErr } = await supabase
            .from('committees')
            .upsert(
              next.committees.map((c) => toCommitteeRow(uid, c)),
              { onConflict: 'id' }
            );
          if (comErr) throw formatSupabaseError(comErr, 'committees/autoAssign');
        }
      }

      commitState((prev) => ({
        ...prev,
        teachers: bounded,
        committees: autoAssign ? next.committees : prev.committees,
      }));

      return { teachers: bounded, assignedCount };
    },
    [commitState]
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

      if (supabase) {
        const { error: insErr } = await supabase.from('teachers').insert({
          id,
          workspace_id: SHARED_WORKSPACE_ID,
          owner_id: uid,
          name: created.name,
          specialty: created.specialty ?? null,
          phone: created.phone ?? null,
          teaching_classes: created.teachingClasses ?? null,
        });
        if (insErr) throw formatSupabaseError(insErr, `teachers/${id}`);
      }

      commitState((prev) => ({
        ...prev,
        teachers: [...prev.teachers, created],
      }));

      return created;
    },
    [commitState]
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

      const updatePayload: Record<string, unknown> = {};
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
        updatePayload.teaching_classes = clampNullableString(patch.teachingClasses, 300);
      }

      if (supabase && Object.keys(updatePayload).length > 0) {
        const { error: upErr } = await supabase
          .from('teachers')
          .update(updatePayload)
          .eq('workspace_id', SHARED_WORKSPACE_ID)
          .eq('id', id);
        if (upErr) throw formatSupabaseError(upErr, `teachers/${id}`);
      }

      commitState((prev) => ({
        ...prev,
        teachers: prev.teachers.map((t) => (t.id === id ? updated : t)),
      }));

      return updated;
    },
    [commitState]
  );

  const deleteTeacher = useCallback(
    async (id: string) => {
      requireUid();
      if (supabase) {
        const { error: delErr } = await supabase
          .from('teachers')
          .delete()
          .eq('workspace_id', SHARED_WORKSPACE_ID)
          .eq('id', id);
        if (delErr) throw formatSupabaseError(delErr, `teachers/${id}`);
      }

      commitState((prev) => ({
        ...prev,
        teachers: prev.teachers.filter((t) => t.id !== id),
      }));
    },
    [commitState]
  );

  const autoAssignTeachers = useCallback(async () => {
    const uid = requireUid();
    const curr = stateRef.current;
    if (!curr || curr.teachers.length === 0) return;

    const updatedCommittees = curr.committees.map((c, idx) => {
      const teacher = curr.teachers[idx % curr.teachers.length];
      return {
        ...c,
        proctorName: clampString(teacher.name, 120),
      };
    });

    if (supabase && updatedCommittees.length > 0) {
      const { error: upErr } = await supabase
        .from('committees')
        .upsert(
          updatedCommittees.map((c) => toCommitteeRow(uid, c)),
          { onConflict: 'id' }
        );
      if (upErr) throw formatSupabaseError(upErr, 'committees/autoAssignTeachers');
    }

    commitState((prev) => ({ ...prev, committees: updatedCommittees }));
  }, [commitState]);

  const updatePaperClasses = useCallback(
    async (stageId: string, classes: PaperClassSection[]) => {
      requireUid();
      const curr = stateRef.current;
      if (!curr) throw new Error('لم يتم تحميل البيانات بعد');

      const nextMap: Record<string, PaperClassSection[]> = stripUndefinedDeep({
        ...(curr.paperClasses ?? {}),
        [stageId]: classes.slice(0, 60),
      });

      if (supabase) {
        const { error: upErr } = await supabase
          .from('workspaces')
          .update({ paper_classes: nextMap })
          .eq('workspace_id', SHARED_WORKSPACE_ID);
        if (upErr) throw formatSupabaseError(upErr, 'workspaces/paper_classes');
      }

      commitState((prev) => ({ ...prev, paperClasses: nextMap }));
      return nextMap;
    },
    [commitState]
  );

  const updatePaperTracking = useCallback(
    async (records: PaperTrackingPatchInput[]) => {
      const uid = requireUid();
      const curr = stateRef.current;
      if (!curr) throw new Error('لم يتم تحميل البيانات بعد');
      if (records.length === 0) return curr.paperTracking ?? {};

      const nowIso = new Date().toISOString();
      const before = curr.paperTracking ?? {};
      const keyOf = (p: PaperTrackingPatchInput) =>
        `${p.dayId}::p${p.periodNumber}::${p.stageId}::${p.classId}`;
      const apply = (map: PaperTrackingMap, list: PaperTrackingPatchInput[]) => {
        const next = { ...map };
        for (const patch of list) {
          const key = keyOf(patch);
          next[key] = { ...next[key], ...patch, key, updatedAt: nowIso };
        }
        return next;
      };

      // Only the changed columns are sent, so two devices marking different steps never erase each other
      const rows = records.map((patch) => {
        const row: Record<string, unknown> = {
          id: toTrackingDocId(keyOf(patch)),
          workspace_id: SHARED_WORKSPACE_ID,
          owner_id: uid,
          key: clampString(keyOf(patch), 200),
          day_id: clampString(patch.dayId, 64),
          period_number: patch.periodNumber === 2 ? 2 : 1,
          stage_id: clampString(patch.stageId, 64),
          class_id: clampString(patch.classId, 64),
          updated_at_iso: nowIso,
        };
        for (const [field, column] of Object.entries(PAPER_STEP_COLUMNS)) {
          if (field in patch) {
            row[column] = clampNullableString(patch[field as keyof typeof PAPER_STEP_COLUMNS], 500);
          }
        }
        return row;
      });

      // Show the mark at once, then save in the order of the taps
      commitState((prev) => ({ ...prev, paperTracking: apply(prev.paperTracking ?? {}, records) }));
      if (supabase) {
        const client = supabase;
        try {
          await enqueueSave(PAPERS_QUEUE, async () => {
            const { error: upErr } = await withRetry(() =>
              client.from('paper_tracking').upsert(rows, { onConflict: 'id' })
            );
            if (upErr) throw formatSupabaseError(upErr, 'paper_tracking/upsert');
          });
        } catch (saveErr) {
          // Put back only the steps of this tap
          const undo = records.map((patch) => {
            const old = before[keyOf(patch)];
            const restored: PaperTrackingPatchInput = { ...patch };
            for (const field of Object.keys(PAPER_STEP_COLUMNS) as Array<
              keyof typeof PAPER_STEP_COLUMNS
            >) {
              if (field in patch) Object.assign(restored, { [field]: old?.[field] ?? null });
            }
            return restored;
          });
          commitState((prev) => ({
            ...prev,
            paperTracking: apply(prev.paperTracking ?? {}, undo),
          }));
          throw saveErr;
        }
      }
      return stateRef.current?.paperTracking ?? {};
    },
    [commitState, enqueueSave]
  );

  return {
    state,
    loading,
    error,
    anonymousAuthDisabled,
    connected,
    access,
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
