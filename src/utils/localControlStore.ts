import {
  AttendanceStatus,
  Committee,
  CommitteeRequest,
  ControlRoomState,
  DEFAULT_EXAM_DAYS,
  DEFAULT_MORNING_BLOCKS,
  DEFAULT_STAGE_SCHEDULES,
  ExamSession,
  PaperClassSection,
  PaperTrackingMap,
  PaperTrackingRecord,
  RequestStatus,
  RequestType,
  StudentRecord,
  TeacherRecord,
} from '../types/control';
import {
  AutoDistributionResult,
  DistributableStudentInput,
  distributeStudentsAcrossStages,
  inferCommitteeStageFromRows,
} from './distribution';
import { ImportedStudentRow, ImportedTeacherRow } from './excel';
import { matchStudentPhones } from './phone';
import { getDefaultSundayISO } from './schedule';
import type { CommitteeInput, CreateRequestInput, PaperTrackingPatchInput } from '../hooks/useControlRoom';

const STORAGE_KEY = 'exam_control_room_state_v1';
const SYNC_CHANNEL = 'exam_control_room_sync_v1';

const DEFAULT_TEACHER_NAMES = [
  'أ. علي محمد الشهري',
  'أ. سعد عبدالله القحطاني',
  'أ. خالد فهد العتيبي',
  'أ. محمد ناصر الدوسري',
  'أ. فهد سلمان الحربي',
  'أ. عبدالله راشد الزهراني',
  'أ. عمر صالح الغامدي',
  'أ. إبراهيم تركي العنزي',
  'أ. يوسف بندر المطيري',
  'أ. سلطان ماجد السبيعي',
  'أ. فيصل عادل المالكي',
  'أ. ناصر طلال الرشيد',
];

const FIRST_NAMES = [
  'أحمد', 'محمد', 'عبدالله', 'فهد', 'خالد', 'سعود', 'عمر', 'يوسف',
  'سلمان', 'ناصر', 'إبراهيم', 'تركي', 'فيصل', 'ماجد', 'سلطان', 'بندر',
];
const MIDDLE_NAMES = [
  'سعد', 'فهد', 'عبدالعزيز', 'محمد', 'خالد', 'بندر', 'صالح', 'حمد',
];
const LAST_NAMES = [
  'العتيبي', 'القحطاني', 'الشمري', 'الدوسري', 'الحربي', 'الزهراني',
  'الغامدي', 'العنزي', 'المطيري', 'السبيعي', 'المالكي', 'الشهري',
];
const PHONE_PREFIXES = ['050', '055', '054', '056', '053', '059'];
const ELEM_GRADES = ['الصف الرابع', 'الصف الخامس', 'الصف السادس'];
const MID_GRADES = ['الأول المتوسط', 'الثاني المتوسط', 'الثالث المتوسط'];

function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rand}`;
}

function generateDefaultRoster(
  committeeId: string,
  committeeNum: number,
  count: number,
  stageId: string
): StudentRecord[] {
  const grades = stageId === 'stage-middle' ? MID_GRADES : ELEM_GRADES;
  const list: StudentRecord[] = [];
  for (let i = 0; i < count; i++) {
    const seed = committeeNum * 31 + i * 7;
    const prefix = PHONE_PREFIXES[(committeeNum + i) % PHONE_PREFIXES.length];
    const tail = String(1000000 + ((committeeNum * 7919 + (i + 1) * 3571) % 8999999)).slice(0, 7);
    list.push({
      id: `${committeeId}-stu-${i + 1}`,
      seatNumber: String(i + 1).padStart(2, '0'),
      name: `${FIRST_NAMES[seed % FIRST_NAMES.length]} ${MIDDLE_NAMES[(seed + i * 3) % MIDDLE_NAMES.length]} ${LAST_NAMES[(seed + i * 5) % LAST_NAMES.length]}`,
      grade: grades[(committeeNum + i) % grades.length],
      section: i % 2 === 0 ? '1' : '2',
      guardianPhone: `${prefix}${tail}`,
      status: AttendanceStatus.UNMARKED,
    });
  }
  return list;
}

export function createDefaultLocalState(): ControlRoomState {
  const teachers: TeacherRecord[] = DEFAULT_TEACHER_NAMES.map((name, idx) => ({
    id: `tch-${idx + 1}`,
    name,
  }));

  const stages = DEFAULT_STAGE_SCHEDULES.map((st) => ({
    ...st,
    morningBlocks: st.morningBlocks.map((b) => ({ ...b })),
    scheduleDays: st.scheduleDays.map((d) => ({
      ...d,
      period1: { ...d.period1 },
      period2: { ...d.period2 },
    })),
  }));

  const session: ExamSession = {
    title: 'اختبارات نهاية الفصل الدراسي — الفترة الأولى',
    period: 'الفترة الأولى',
    dateLabel: 'الأسبوع الدراسي',
    durationMinutes: 120,
    timerRunning: false,
    timerStartedAt: null,
    remainingSeconds: 7200,
    activeDayId: 'auto',
    weekStartDate: getDefaultSundayISO(),
    activeStageId: 'stage-elementary',
    stages,
    morningBlocks: DEFAULT_MORNING_BLOCKS.map((b) => ({ ...b })),
    scheduleDays: DEFAULT_EXAM_DAYS.map((d) => ({
      ...d,
      period1: { ...d.period1 },
      period2: { ...d.period2 },
    })),
    controlProfile: {
      schoolPrincipal: 'عبدالعزيز بن محمد الشهري',
      examCommitteeChair: '',
      controlHead: 'حسن محمد الزهراني',
      controlMembers: [],
    },
    simulationTime: null,
    simulationStartedAt: null,
  };

  const committees: Committee[] = Array.from({ length: 12 }, (_, idx) => {
    const num = idx + 1;
    const stageId = num <= 6 ? 'stage-elementary' : 'stage-middle';
    const id = `com-${num}`;
    const students = generateDefaultRoster(id, num, 15, stageId);
    return {
      id,
      number: num,
      name: `لجنة ${num}`,
      room: '',
      floor: '',
      proctorName: teachers[idx % teachers.length]?.name ?? 'مشرف اللجنة',
      subject: resolveStageSubjectLocal(session, stageId),
      stageId,
      studentCount: students.length,
      students,
      papersReceivedAt: null,
      papersReturnedAt: null,
    };
  });

  return {
    session,
    committees,
    requests: [],
    teachers,
    paperClasses: {},
    paperTracking: {},
  };
}

function resolveStageSubjectLocal(session: ExamSession, stageId?: string): string {
  const stage =
    session.stages.find((s) => s.id === stageId) ??
    session.stages.find((s) => s.id === session.activeStageId) ??
    session.stages[0];
  const day = stage?.scheduleDays?.[0] ?? session.scheduleDays?.[0];
  return day?.period1?.subject || 'الاختبار العام';
}

export function loadLocalState(): ControlRoomState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ControlRoomState>;
      if (parsed && parsed.session && Array.isArray(parsed.committees)) {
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
    // fallback to clean defaults
  }
  const initial = createDefaultLocalState();
  saveLocalState(initial, false);
  return initial;
}

export function saveLocalState(next: ControlRoomState, broadcast = true): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  if (broadcast && typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(SYNC_CHANNEL);
      ch.postMessage({ type: 'state:sync', state: next });
      ch.close();
    } catch {
      // ignore broadcast errors
    }
  }
}

export function subscribeLocalSync(onState: (next: ControlRoomState) => void): () => void {
  let ch: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      ch = new BroadcastChannel(SYNC_CHANNEL);
      ch.onmessage = (evt) => {
        if (evt.data?.type === 'state:sync' && evt.data.state) {
          onState(evt.data.state as ControlRoomState);
        }
      };
    } catch {
      ch = null;
    }
  }

  const onStorage = (evt: StorageEvent) => {
    if (evt.key === STORAGE_KEY && evt.newValue) {
      try {
        const parsed = JSON.parse(evt.newValue) as ControlRoomState;
        if (parsed?.session && Array.isArray(parsed.committees)) {
          onState(parsed);
        }
      } catch {
        // ignore invalid json
      }
    }
  };
  window.addEventListener('storage', onStorage);

  return () => {
    window.removeEventListener('storage', onStorage);
    ch?.close();
  };
}

// ==================== LOCAL CRUD OPERATIONS ====================

export function localCreateRequest(
  prev: ControlRoomState,
  input: CreateRequestInput
): { next: ControlRoomState; created: CommitteeRequest } {
  const committee = prev.committees.find((c) => c.id === input.committeeId);
  if (!committee) throw new Error('اللجنة المحددة غير موجودة');

  let guardianPhone = input.guardianPhone?.trim() || undefined;
  if (!guardianPhone && (input.studentName || input.seatNumber)) {
    const matched = committee.students.find(
      (s) =>
        (input.seatNumber && s.seatNumber === input.seatNumber.trim()) ||
        (input.studentName && s.name === input.studentName.trim())
    );
    guardianPhone = matched?.guardianPhone || undefined;
  }

  const created: CommitteeRequest = {
    id: makeId('req'),
    committeeId: input.committeeId,
    type: input.type,
    status: RequestStatus.PENDING,
    studentName: input.studentName?.trim() || undefined,
    seatNumber: input.seatNumber?.trim() || undefined,
    guardianPhone,
    items: input.items && input.items.length > 0 ? input.items : undefined,
    notes: input.notes?.trim() || undefined,
    createdAt: new Date().toISOString(),
  };

  const next: ControlRoomState = {
    ...prev,
    requests: [created, ...prev.requests],
  };
  return { next, created };
}

export function localUpdateRequestStatus(
  prev: ControlRoomState,
  id: string,
  status: RequestStatus,
  handledBy: string
): { next: ControlRoomState; updated: CommitteeRequest } {
  const existing = prev.requests.find((r) => r.id === id);
  if (!existing) throw new Error('الطلب غير موجود');
  const nowIso = new Date().toISOString();
  const updated: CommitteeRequest = {
    ...existing,
    status,
    handledBy,
    acknowledgedAt:
      status === RequestStatus.IN_PROGRESS || status === RequestStatus.RESOLVED
        ? existing.acknowledgedAt ?? nowIso
        : existing.acknowledgedAt,
    resolvedAt: status === RequestStatus.RESOLVED ? nowIso : undefined,
  };
  const next: ControlRoomState = {
    ...prev,
    requests: prev.requests.map((r) => (r.id === id ? updated : r)),
  };
  return { next, updated };
}

export function localResolveCommitteeRequests(
  prev: ControlRoomState,
  committeeId: string,
  handledBy: string
): { next: ControlRoomState; resolvedCount: number; requests: CommitteeRequest[] } {
  const nowIso = new Date().toISOString();
  const resolved: CommitteeRequest[] = [];
  const nextRequests = prev.requests.map((r) => {
    if (r.committeeId === committeeId && r.status !== RequestStatus.RESOLVED) {
      const u: CommitteeRequest = {
        ...r,
        status: RequestStatus.RESOLVED,
        acknowledgedAt: r.acknowledgedAt ?? nowIso,
        resolvedAt: nowIso,
        handledBy,
      };
      resolved.push(u);
      return u;
    }
    return r;
  });
  return {
    next: { ...prev, requests: nextRequests },
    resolvedCount: resolved.length,
    requests: resolved,
  };
}

export function localCreateCommittee(
  prev: ControlRoomState,
  input: CommitteeInput
): { next: ControlRoomState; created: Committee } {
  const num =
    Number.isFinite(input.number) && input.number > 0
      ? Math.floor(input.number)
      : prev.committees.reduce((m, c) => Math.max(m, c.number), 0) + 1;
  const stageId = input.stageId || prev.session.activeStageId || 'stage-elementary';
  const id = makeId(`com-${num}`);
  const created: Committee = {
    id,
    number: num,
    name: input.name.trim() || `لجنة ${num}`,
    room: input.room.trim(),
    floor: input.floor.trim(),
    proctorName: input.proctorName.trim() || 'مشرف اللجنة',
    subject: input.subject.trim() || resolveStageSubjectLocal(prev.session, stageId),
    stageId,
    studentCount: Math.max(0, Math.floor(input.studentCount || 0)),
    students: [],
    papersReceivedAt: null,
    papersReturnedAt: null,
  };
  const next: ControlRoomState = {
    ...prev,
    committees: [...prev.committees, created].sort((a, b) => a.number - b.number),
  };
  return { next, created };
}

export function localUpdateCommittee(
  prev: ControlRoomState,
  id: string,
  input: Partial<CommitteeInput>
): { next: ControlRoomState; updated: Committee } {
  const existing = prev.committees.find((c) => c.id === id);
  if (!existing) throw new Error('اللجنة غير موجودة');
  const updated: Committee = {
    ...existing,
    number:
      input.number !== undefined && Number.isFinite(input.number) && input.number > 0
        ? Math.floor(input.number)
        : existing.number,
    name: input.name !== undefined ? input.name.trim() || existing.name : existing.name,
    room: input.room !== undefined ? input.room.trim() : existing.room,
    floor: input.floor !== undefined ? input.floor.trim() : existing.floor,
    proctorName:
      input.proctorName !== undefined ? input.proctorName.trim() : existing.proctorName,
    subject: input.subject !== undefined ? input.subject.trim() : existing.subject,
    stageId: input.stageId !== undefined ? input.stageId : existing.stageId,
    studentCount:
      input.studentCount !== undefined
        ? Math.max(0, Math.floor(input.studentCount))
        : existing.studentCount,
  };
  const next: ControlRoomState = {
    ...prev,
    committees: prev.committees
      .map((c) => (c.id === id ? updated : c))
      .sort((a, b) => a.number - b.number),
  };
  return { next, updated };
}

export function localDeleteCommittee(prev: ControlRoomState, id: string): ControlRoomState {
  return {
    ...prev,
    committees: prev.committees.filter((c) => c.id !== id),
    requests: prev.requests.filter((r) => r.committeeId !== id),
  };
}

export function localUpdateAttendance(
  prev: ControlRoomState,
  committeeId: string,
  payload: {
    updates?: Array<{ studentId: string; status: string }>;
    markAllStatus?: string;
    submit?: boolean;
    notifyAbsence?: boolean;
  }
): {
  next: ControlRoomState;
  committee: Committee;
  createdAbsenceRequests: CommitteeRequest[];
  resolvedAbsenceRequests: CommitteeRequest[];
} {
  const existing = prev.committees.find((c) => c.id === committeeId);
  if (!existing) throw new Error('اللجنة غير موجودة');

  const nowIso = new Date().toISOString();
  const updateMap = new Map(
    (payload.updates ?? []).map((u) => [u.studentId, u.status as AttendanceStatus])
  );

  const nextStudents = existing.students.map((s) => {
    if (payload.markAllStatus) {
      return { ...s, status: payload.markAllStatus as AttendanceStatus, updatedAt: nowIso };
    }
    const nextStatus = updateMap.get(s.id);
    return nextStatus ? { ...s, status: nextStatus, updatedAt: nowIso } : s;
  });

  const updatedCommittee: Committee = {
    ...existing,
    students: nextStudents,
    studentCount: nextStudents.length,
    attendanceSubmittedAt: payload.submit ? nowIso : existing.attendanceSubmittedAt,
  };

  const createdAbsenceRequests: CommitteeRequest[] = [];
  const resolvedAbsenceRequests: CommitteeRequest[] = [];

  let nextRequests = prev.requests.map((req) => {
    if (
      req.committeeId !== committeeId ||
      req.type !== RequestType.ABSENCE ||
      req.status === RequestStatus.RESOLVED
    ) {
      return req;
    }
    const nowPresent = nextStudents.some(
      (s) =>
        s.status === AttendanceStatus.PRESENT &&
        ((req.seatNumber && req.seatNumber === s.seatNumber) ||
          (req.studentName && req.studentName === s.name))
    );
    if (nowPresent) {
      const resolved: CommitteeRequest = {
        ...req,
        status: RequestStatus.RESOLVED,
        acknowledgedAt: req.acknowledgedAt ?? nowIso,
        resolvedAt: nowIso,
        handledBy: 'تحديث التحضير (حاضر)',
      };
      resolvedAbsenceRequests.push(resolved);
      return resolved;
    }
    return req;
  });

  if (payload.notifyAbsence) {
    for (const s of nextStudents) {
      if (s.status !== AttendanceStatus.ABSENT) continue;
      const alreadyOpen = nextRequests.some(
        (r) =>
          r.committeeId === committeeId &&
          r.type === RequestType.ABSENCE &&
          r.status !== RequestStatus.RESOLVED &&
          ((r.seatNumber && r.seatNumber === s.seatNumber) ||
            (r.studentName && r.studentName === s.name))
      );
      if (alreadyOpen) continue;
      const created: CommitteeRequest = {
        id: makeId('req'),
        committeeId,
        type: RequestType.ABSENCE,
        status: RequestStatus.PENDING,
        studentName: s.name,
        seatNumber: s.seatNumber,
        guardianPhone: s.guardianPhone,
        notes: 'تم رصد الغياب من كشف التحضير الإلكتروني',
        createdAt: nowIso,
      };
      createdAbsenceRequests.push(created);
    }
    if (createdAbsenceRequests.length > 0) {
      nextRequests = [...createdAbsenceRequests, ...nextRequests];
    }
  }

  return {
    next: {
      ...prev,
      committees: prev.committees.map((c) => (c.id === committeeId ? updatedCommittee : c)),
      requests: nextRequests,
    },
    committee: updatedCommittee,
    createdAbsenceRequests,
    resolvedAbsenceRequests,
  };
}

export function localAddStudent(
  prev: ControlRoomState,
  committeeId: string,
  name: string,
  seatNumber?: string,
  guardianPhone?: string
): { next: ControlRoomState; updated: Committee } {
  const existing = prev.committees.find((c) => c.id === committeeId);
  if (!existing) throw new Error('اللجنة غير موجودة');
  const cleanedName = name.trim();
  if (!cleanedName) throw new Error('يرجى كتابة اسم الطالب');

  const newStudent: StudentRecord = {
    id: makeId('stu'),
    seatNumber: seatNumber?.trim() || String(existing.students.length + 1).padStart(2, '0'),
    name: cleanedName,
    guardianPhone: guardianPhone?.trim() || undefined,
    status: AttendanceStatus.UNMARKED,
  };
  const updated: Committee = {
    ...existing,
    students: [...existing.students, newStudent],
    studentCount: existing.students.length + 1,
  };
  return {
    next: {
      ...prev,
      committees: prev.committees.map((c) => (c.id === committeeId ? updated : c)),
    },
    updated,
  };
}

export function localUpdateCommitteePapers(
  prev: ControlRoomState,
  committeeId: string,
  payload: { papersReceivedAt?: string | null; papersReturnedAt?: string | null }
): { next: ControlRoomState; updated: Committee } {
  const existing = prev.committees.find((c) => c.id === committeeId);
  if (!existing) throw new Error('اللجنة غير موجودة');
  const updated: Committee = {
    ...existing,
    papersReceivedAt:
      payload.papersReceivedAt !== undefined ? payload.papersReceivedAt : existing.papersReceivedAt,
    papersReturnedAt:
      payload.papersReturnedAt !== undefined ? payload.papersReturnedAt : existing.papersReturnedAt,
  };
  return {
    next: {
      ...prev,
      committees: prev.committees.map((c) => (c.id === committeeId ? updated : c)),
    },
    updated,
  };
}

export function localUpdateSession(
  prev: ControlRoomState,
  patch: Partial<ExamSession>
): { next: ControlRoomState; updated: ExamSession } {
  const updated: ExamSession = { ...prev.session, ...patch };
  return {
    next: { ...prev, session: updated },
    updated,
  };
}

/** Adds mobiles to the current students only: committees, seats and attendance stay as they are. */
export function localUpdateStudentPhones(
  committees: Committee[],
  rows: ImportedStudentRow[]
): { committees: Committee[]; updatedCount: number } {
  const { phones } = matchStudentPhones(committees, rows);
  return {
    updatedCount: phones.size,
    committees: committees.map((c) => ({
      ...c,
      students: (c.students ?? []).map((s) => {
        const guardianPhone = phones.get(`${c.id}::${s.id}`);
        return guardianPhone ? { ...s, guardianPhone } : s;
      }),
    })),
  };
}

export function localImportCommitteesStudents(
  prev: ControlRoomState,
  rows: ImportedStudentRow[],
  mode: 'replace' | 'merge',
  stageId?: string
): { next: ControlRoomState; committeesCount: number; studentsCount: number } {
  const existingByNum = new Map(prev.committees.map((c) => [c.number, c]));
  const existingStudentByNationalId = new Map<string, StudentRecord>();
  const existingStudentByName = new Map<string, StudentRecord>();
  for (const c of prev.committees) {
    for (const s of c.students) {
      if (s.nationalId?.trim()) {
        existingStudentByNationalId.set(s.nationalId.trim(), s);
      }
      if (s.name?.trim()) {
        existingStudentByName.set(s.name.trim(), s);
      }
    }
  }

  const grouped = new Map<number, { label: string; rows: ImportedStudentRow[] }>();

  for (const r of rows.slice(0, 2500)) {
    const num = r.committeeNumber > 0 ? Math.floor(r.committeeNumber) : 1;
    const entry = grouped.get(num) ?? {
      label: r.committeeLabel || `لجنة ${num}`,
      rows: [],
    };
    entry.rows.push(r);
    grouped.set(num, entry);
  }

  const imported: Committee[] = Array.from(grouped.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([num, grp], idx) => {
      const existing = existingByNum.get(num);
      const fallbackStage: 'stage-elementary' | 'stage-middle' =
        mode === 'merge' && existing?.stageId === 'stage-middle'
          ? 'stage-middle'
          : 'stage-elementary';
      const inferredStage =
        stageId || inferCommitteeStageFromRows(grp.rows, fallbackStage);

      const students: StudentRecord[] = grp.rows.slice(0, 200).map((r, sIdx) => {
        const cleanNatId = r.nationalId?.trim() || '';
        const cleanName = r.name.trim();
        const prevMatch =
          (cleanNatId ? existingStudentByNationalId.get(cleanNatId) : undefined) ??
          existingStudentByName.get(cleanName);
        return {
          id: makeId(`c${num}s${sIdx + 1}`),
          seatNumber: r.seatNumber?.trim() || String(sIdx + 1).padStart(2, '0'),
          name: cleanName,
          nationalId: cleanNatId || prevMatch?.nationalId || undefined,
          grade: r.grade?.trim() || prevMatch?.grade || undefined,
          section: r.section?.trim() || prevMatch?.section || undefined,
          guardianPhone: r.guardianPhone?.trim() || prevMatch?.guardianPhone || undefined,
          status: AttendanceStatus.UNMARKED,
        };
      });
      return {
        id: existing?.id ?? `com-${num}`,
        number: num,
        name: grp.label || `لجنة ${num}`,
        room: existing?.room ?? '',
        floor: existing?.floor ?? '',
        proctorName:
          existing?.proctorName ??
          prev.teachers[idx % Math.max(1, prev.teachers.length)]?.name ??
          'مشرف اللجنة',
        subject:
          existing && existing.stageId === inferredStage && existing.subject
            ? existing.subject
            : resolveStageSubjectLocal(prev.session, inferredStage),
        stageId: inferredStage,
        studentCount: students.length,
        students,
        papersReceivedAt: null,
        papersReturnedAt: null,
      };
    });

  const nextCommittees =
    mode === 'merge'
      ? [
          ...prev.committees.filter((c) => !grouped.has(c.number)),
          ...imported,
        ].sort((a, b) => a.number - b.number)
      : imported;

  const validIds = new Set(nextCommittees.map((c) => c.id));
  const studentsCount = imported.reduce((acc, c) => acc + c.students.length, 0);

  return {
    next: {
      ...prev,
      committees: nextCommittees,
      requests: prev.requests.filter((r) => validIds.has(r.committeeId)),
    },
    committeesCount: imported.length,
    studentsCount,
  };
}

export function localAutoDistributeCommittees(
  prev: ControlRoomState,
  input: {
    elementaryCount: number;
    middleCount: number;
    rows?: DistributableStudentInput[];
  }
): { next: ControlRoomState; committees: Committee[]; distribution: AutoDistributionResult } {
  const elemCount = Math.max(0, Math.min(60, Math.floor(input.elementaryCount || 0)));
  const midCount = Math.max(0, Math.min(60, Math.floor(input.middleCount || 0)));
  if (elemCount === 0 && midCount === 0) {
    throw new Error('يرجى تحديد عدد اللجان للمرحلة الابتدائية أو المتوسطة');
  }

  const pool: DistributableStudentInput[] =
    input.rows && input.rows.length > 0
      ? input.rows
      : prev.committees.flatMap((c) =>
          c.students.map((s) => ({
            id: s.id,
            name: s.name,
            seatNumber: s.seatNumber,
            nationalId: s.nationalId,
            grade: s.grade,
            section: s.section,
            guardianPhone: s.guardianPhone,
            sourceStageId: c.stageId,
          }))
        );

  if (pool.length === 0) {
    throw new Error('لا يوجد طلاب مسجلون لتوزيعهم على اللجان');
  }

  const elemStage = prev.session.stages.find((s) => s.id === 'stage-elementary');
  const midStage = prev.session.stages.find((s) => s.id === 'stage-middle');
  const distribution = distributeStudentsAcrossStages(pool, elemCount, midCount, {
    elementary: elemStage?.name || 'المرحلة الابتدائية',
    middle: midStage?.name || 'المرحلة المتوسطة',
  });

  const existingByNum = new Map(prev.committees.map((c) => [c.number, c]));
  const committees: Committee[] = distribution.buckets.map((bucket, idx) => {
    const existing = existingByNum.get(bucket.number);
    const prevRoom = (existing?.room ?? '').trim();
    const prevFloor = (existing?.floor ?? '').trim();
    const isLegacyAutoLocation =
      /^قاعة\s*\d+$/.test(prevRoom) &&
      (prevFloor === 'الدور الأول' ||
        prevFloor === 'الدور الثاني' ||
        prevFloor === 'الدور الثالث');

    return {
      id: existing?.id ?? `com-${bucket.number}`,
      number: bucket.number,
      name: bucket.name,
      room: existing && !isLegacyAutoLocation ? existing.room : '',
      floor: existing && !isLegacyAutoLocation ? existing.floor : '',
      proctorName:
        existing?.proctorName ??
        prev.teachers[idx % Math.max(1, prev.teachers.length)]?.name ??
        'مشرف اللجنة',
      subject: resolveStageSubjectLocal(prev.session, bucket.stageId),
      stageId: bucket.stageId,
      studentCount: bucket.students.length,
      students: bucket.students.slice(0, 200).map((stu, stuIdx) => ({
        ...stu,
        id: makeId(`c${bucket.number}s${stuIdx + 1}`),
        seatNumber: stu.seatNumber,
        status: AttendanceStatus.UNMARKED,
      })),
      papersReceivedAt: null,
      papersReturnedAt: null,
    };
  });

  const validIds = new Set(committees.map((c) => c.id));
  return {
    next: {
      ...prev,
      committees,
      requests: prev.requests.filter((r) => validIds.has(r.committeeId)),
    },
    committees,
    distribution,
  };
}

export function localImportTeachers(
  prev: ControlRoomState,
  rows: ImportedTeacherRow[],
  autoAssign: boolean
): { next: ControlRoomState; teachers: TeacherRecord[]; assignedCount: number } {
  const existingByName = new Map(prev.teachers.map((t) => [t.name.trim(), t]));
  const imported: TeacherRecord[] = [];
  for (const r of rows.slice(0, 200)) {
    const name = r.name.trim();
    if (!name) continue;
    const old = existingByName.get(name);
    imported.push({
      id: old?.id ?? makeId('tch'),
      name,
      specialty: r.specialty?.trim() || old?.specialty,
      phone: r.phone?.trim() || old?.phone,
      teachingClasses: r.teachingClasses?.trim() || old?.teachingClasses,
      assignedCommitteeId: old?.assignedCommitteeId,
    });
  }

  let assignedCount = 0;
  const nextCommittees =
    autoAssign && imported.length > 0
      ? prev.committees.map((c, idx) => {
          assignedCount += 1;
          return { ...c, proctorName: imported[idx % imported.length].name };
        })
      : prev.committees;

  return {
    next: { ...prev, teachers: imported, committees: nextCommittees },
    teachers: imported,
    assignedCount,
  };
}

export function localAddTeacher(
  prev: ControlRoomState,
  input: { name: string; specialty?: string; phone?: string; teachingClasses?: string }
): { next: ControlRoomState; created: TeacherRecord } {
  const name = input.name.trim();
  if (!name) throw new Error('يرجى كتابة اسم المعلم');
  const created: TeacherRecord = {
    id: makeId('tch'),
    name,
    specialty: input.specialty?.trim() || undefined,
    phone: input.phone?.trim() || undefined,
    teachingClasses: input.teachingClasses?.trim() || undefined,
  };
  return {
    next: { ...prev, teachers: [...prev.teachers, created] },
    created,
  };
}

export function localUpdateTeacher(
  prev: ControlRoomState,
  id: string,
  patch: { name?: string; specialty?: string; phone?: string; teachingClasses?: string }
): { next: ControlRoomState; updated: TeacherRecord } {
  const existing = prev.teachers.find((t) => t.id === id);
  if (!existing) throw new Error('المعلم غير موجود');
  const updated: TeacherRecord = {
    ...existing,
    name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
    specialty: patch.specialty !== undefined ? patch.specialty.trim() || undefined : existing.specialty,
    phone: patch.phone !== undefined ? patch.phone.trim() || undefined : existing.phone,
    teachingClasses:
      patch.teachingClasses !== undefined
        ? patch.teachingClasses.trim() || undefined
        : existing.teachingClasses,
  };
  return {
    next: { ...prev, teachers: prev.teachers.map((t) => (t.id === id ? updated : t)) },
    updated,
  };
}

export function localDeleteTeacher(prev: ControlRoomState, id: string): ControlRoomState {
  return { ...prev, teachers: prev.teachers.filter((t) => t.id !== id) };
}

export function localAutoAssignTeachers(prev: ControlRoomState): ControlRoomState {
  if (prev.teachers.length === 0) return prev;
  return {
    ...prev,
    committees: prev.committees.map((c, idx) => ({
      ...c,
      proctorName: prev.teachers[idx % prev.teachers.length].name,
    })),
  };
}

export function localUpdatePaperClasses(
  prev: ControlRoomState,
  stageId: string,
  classes: PaperClassSection[]
): { next: ControlRoomState; paperClasses: Record<string, PaperClassSection[]> } {
  const paperClasses = {
    ...(prev.paperClasses ?? {}),
    [stageId]: classes.slice(0, 60),
  };
  return {
    next: { ...prev, paperClasses },
    paperClasses,
  };
}

export function localUpdatePaperTracking(
  prev: ControlRoomState,
  records: PaperTrackingPatchInput[]
): { next: ControlRoomState; paperTracking: PaperTrackingMap } {
  const paperTracking: PaperTrackingMap = { ...(prev.paperTracking ?? {}) };
  const nowIso = new Date().toISOString();
  for (const patch of records) {
    const key = `${patch.dayId}::p${patch.periodNumber}::${patch.stageId}::${patch.classId}`;
    const existing: PaperTrackingRecord = paperTracking[key] ?? {
      key,
      dayId: patch.dayId,
      periodNumber: patch.periodNumber,
      stageId: patch.stageId,
      classId: patch.classId,
    };
    paperTracking[key] = {
      ...existing,
      ...patch,
      key,
      updatedAt: nowIso,
    };
  }
  return {
    next: { ...prev, paperTracking },
    paperTracking,
  };
}
