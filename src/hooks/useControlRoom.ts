import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, limit, query } from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  AttendanceStatus,
  Committee,
  CommitteeRequest,
  ControlRoomState,
  ExamSession,
  PaperClassSection,
  PaperTrackingMap,
  PaperTrackingRecord,
  RequestStatus,
  RequestType,
  ServerEvent,
  StudentRecord,
  TeacherRecord,
} from '../types/control';
import { ImportedStudentRow, ImportedTeacherRow } from '../utils/excel';
import {
  AutoDistributionResult,
  DistributableStudentInput,
} from '../utils/distribution';
import { playAlertTone } from '../utils/sound';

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

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `تعذر إتمام الطلب (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

function upsertById<T extends { id: string }>(list: T[], item: T, prepend = false): T[] {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx === -1) return prepend ? [item, ...list] : [...list, item];
  const copy = [...list];
  copy[idx] = item;
  return copy;
}

async function tryOneTimeCloudCarryover(): Promise<ControlRoomState | null> {
  try {
    const status = await apiJson<{ migrated?: boolean }>('/api/state/migration-status');
    if (status.migrated) return null;

    const cachedUid = await new Promise<string | null>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, 2500);
      const unsub = onAuthStateChanged(auth, (u) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          unsub();
          resolve(u?.uid ?? null);
        }
      });
    });

    if (!cachedUid) return null;

    const workspaceId = `ws-${cachedUid}`;
    const wsSnap = await getDoc(doc(db, 'workspaces', workspaceId));
    if (!wsSnap.exists()) return null;

    const wsData = wsSnap.data();
    const [comSnap, tchSnap, reqSnap, ptSnap] = await Promise.all([
      getDocs(query(collection(db, 'workspaces', workspaceId, 'committees'), limit(100))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'teachers'), limit(200))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'requests'), limit(300))),
      getDocs(query(collection(db, 'workspaces', workspaceId, 'paperTracking'), limit(400))),
    ]);

    const committees: Committee[] = comSnap.docs
      .map((d) => {
        const raw = d.data();
        const students: StudentRecord[] = Array.isArray(raw.students)
          ? raw.students.map((s: Record<string, unknown>, idx: number) => ({
              id: String(s.id ?? `${d.id}-stu-${idx + 1}`),
              seatNumber: String(s.seatNumber ?? String(idx + 1).padStart(2, '0')),
              name: String(s.name ?? ''),
              nationalId: s.nationalId ? String(s.nationalId) : undefined,
              grade: s.grade ? String(s.grade) : undefined,
              section: s.section ? String(s.section) : undefined,
              guardianPhone: s.guardianPhone ? String(s.guardianPhone) : undefined,
              status: (s.status as AttendanceStatus) || AttendanceStatus.UNMARKED,
              updatedAt: s.updatedAt ? String(s.updatedAt) : undefined,
            }))
          : [];
        return {
          id: String(raw.id ?? d.id),
          number: Number(raw.number ?? 1),
          name: String(raw.name ?? `لجنة ${raw.number ?? 1}`),
          room: String(raw.room ?? ''),
          floor: String(raw.floor ?? ''),
          proctorName: String(raw.proctorName ?? 'مشرف اللجنة'),
          subject: String(raw.subject ?? 'الاختبار العام'),
          stageId: String(raw.stageId ?? 'stage-elementary'),
          studentCount: students.length > 0 ? students.length : Number(raw.studentCount ?? 0),
          students,
          attendanceSubmittedAt: raw.attendanceSubmittedAt ? String(raw.attendanceSubmittedAt) : undefined,
          papersReceivedAt: raw.papersReceivedAt ? String(raw.papersReceivedAt) : null,
          papersReturnedAt: raw.papersReturnedAt ? String(raw.papersReturnedAt) : null,
        };
      })
      .sort((a, b) => a.number - b.number);

    const teachers: TeacherRecord[] = tchSnap.docs.map((d) => {
      const raw = d.data();
      return {
        id: String(raw.id ?? d.id),
        name: String(raw.name ?? ''),
        specialty: raw.specialty ? String(raw.specialty) : undefined,
        phone: raw.phone ? String(raw.phone) : undefined,
        teachingClasses: raw.teachingClasses ? String(raw.teachingClasses) : undefined,
        assignedCommitteeId: raw.assignedCommitteeId ? String(raw.assignedCommitteeId) : undefined,
      };
    });

    const requests: CommitteeRequest[] = reqSnap.docs.map((d) => {
      const raw = d.data();
      return {
        id: String(raw.id ?? d.id),
        committeeId: String(raw.committeeId ?? ''),
        type: raw.type as RequestType,
        status: raw.status as RequestStatus,
        studentName: raw.studentName ? String(raw.studentName) : undefined,
        seatNumber: raw.seatNumber ? String(raw.seatNumber) : undefined,
        guardianPhone: raw.guardianPhone ? String(raw.guardianPhone) : undefined,
        items: Array.isArray(raw.items) ? raw.items.map(String) : undefined,
        notes: raw.notes ? String(raw.notes) : undefined,
        createdAt: String(raw.createdAtIso ?? new Date().toISOString()),
        acknowledgedAt: raw.acknowledgedAt ? String(raw.acknowledgedAt) : undefined,
        resolvedAt: raw.resolvedAt ? String(raw.resolvedAt) : undefined,
        handledBy: raw.handledBy ? String(raw.handledBy) : undefined,
      };
    });

    const paperTracking: PaperTrackingMap = {};
    for (const d of ptSnap.docs) {
      const raw = d.data();
      const key = String(raw.key ?? '');
      if (!key) continue;
      paperTracking[key] = {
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

    const res = await apiJson<{ state?: ControlRoomState }>('/api/state/migrate-from-cloud', {
      method: 'POST',
      body: JSON.stringify({
        session: wsData.session,
        paperClasses: wsData.paperClasses ?? {},
        committees,
        teachers,
        requests,
        paperTracking,
      }),
    });

    return res.state ?? null;
  } catch {
    return null;
  }
}

export function useControlRoom(soundEnabled: boolean) {
  const [state, setState] = useState<ControlRoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;

  const knownRequestIdsRef = useRef<Set<string> | null>(null);

  const refetch = useCallback(() => {
    setLoading(true);
    setError(null);
    setReloadNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let reconnectDelay = 1200;

    const applyServerEvent = (msg: ServerEvent) => {
      setState((prev) => {
        switch (msg.event) {
          case 'state:init': {
            knownRequestIdsRef.current = new Set(msg.payload.requests.map((r) => r.id));
            return msg.payload;
          }
          case 'request:created': {
            if (!prev) return prev;
            const known = knownRequestIdsRef.current;
            const isNew = known && !known.has(msg.payload.id);
            if (known) known.add(msg.payload.id);
            if (isNew && msg.payload.status !== RequestStatus.RESOLVED && soundRef.current) {
              playAlertTone(msg.payload.type);
            }
            return { ...prev, requests: upsertById(prev.requests, msg.payload, true) };
          }
          case 'request:updated': {
            if (!prev) return prev;
            return { ...prev, requests: upsertById(prev.requests, msg.payload) };
          }
          case 'request:deleted': {
            if (!prev) return prev;
            return { ...prev, requests: prev.requests.filter((r) => r.id !== msg.payload.id) };
          }
          case 'committee:created':
          case 'committee:updated': {
            if (!prev) return prev;
            const next = upsertById(prev.committees, msg.payload).sort(
              (a, b) => a.number - b.number
            );
            return { ...prev, committees: next };
          }
          case 'committee:deleted': {
            if (!prev) return prev;
            return {
              ...prev,
              committees: prev.committees.filter((c) => c.id !== msg.payload.id),
              requests: prev.requests.filter((r) => r.committeeId !== msg.payload.id),
            };
          }
          case 'committees:replaced': {
            if (!prev) return prev;
            const validIds = new Set(msg.payload.map((c) => c.id));
            return {
              ...prev,
              committees: [...msg.payload].sort((a, b) => a.number - b.number),
              requests: prev.requests.filter((r) => validIds.has(r.committeeId)),
            };
          }
          case 'teachers:updated': {
            if (!prev) return prev;
            return { ...prev, teachers: msg.payload };
          }
          case 'paper-classes:updated': {
            if (!prev) return prev;
            return { ...prev, paperClasses: msg.payload };
          }
          case 'paper-tracking:updated': {
            if (!prev) return prev;
            return { ...prev, paperTracking: msg.payload };
          }
          case 'session:updated': {
            if (!prev) return prev;
            return { ...prev, session: msg.payload };
          }
          default:
            return prev;
        }
      });
    };

    const connectWs = () => {
      if (cancelled) return;
      try {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
        ws.onopen = () => {
          if (cancelled) return;
          setConnected(true);
          reconnectDelay = 1200;
        };
        ws.onmessage = (evt) => {
          if (cancelled) return;
          try {
            const parsed = JSON.parse(String(evt.data)) as ServerEvent;
            applyServerEvent(parsed);
          } catch {
            // ignore malformed frames
          }
        };
        ws.onclose = () => {
          if (cancelled) return;
          setConnected(false);
          reconnectTimer = window.setTimeout(() => {
            reconnectDelay = Math.min(8000, Math.round(reconnectDelay * 1.5));
            connectWs();
          }, reconnectDelay);
        };
        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        setConnected(false);
      }
    };

    const loadInitial = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await apiJson<ControlRoomState>('/api/state');
        if (cancelled) return;
        knownRequestIdsRef.current = new Set(data.requests.map((r) => r.id));
        setState(data);
        setLoading(false);
        connectWs();

        // One-time silent carryover of any previously saved cloud workspace (never prompts login)
        void tryOneTimeCloudCarryover().then((migratedState) => {
          if (!cancelled && migratedState) {
            knownRequestIdsRef.current = new Set(migratedState.requests.map((r) => r.id));
            setState(migratedState);
          }
        });
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'تعذر الاتصال بالخادم');
        setLoading(false);
      }
    };

    void loadInitial();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
    };
  }, [reloadNonce]);

  const createRequest = useCallback(async (input: CreateRequestInput): Promise<CommitteeRequest> => {
    const created = await apiJson<CommitteeRequest>('/api/requests', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    knownRequestIdsRef.current?.add(created.id);
    setState((prev) =>
      prev ? { ...prev, requests: upsertById(prev.requests, created, true) } : prev
    );
    return created;
  }, []);

  const updateRequestStatus = useCallback(
    async (id: string, status: RequestStatus, handledBy = 'الكنترول المركزي') => {
      const updated = await apiJson<CommitteeRequest>(`/api/requests/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, handledBy }),
      });
      setState((prev) =>
        prev ? { ...prev, requests: upsertById(prev.requests, updated) } : prev
      );
      return updated;
    },
    []
  );

  const resolveCommitteeRequests = useCallback(
    async (committeeId: string, handledBy = 'الكنترول المركزي') => {
      const res = await apiJson<{ resolvedCount: number; requests: CommitteeRequest[] }>(
        `/api/requests/resolve-committee/${encodeURIComponent(committeeId)}`,
        {
          method: 'POST',
          body: JSON.stringify({ handledBy }),
        }
      );
      if (res.requests.length > 0) {
        setState((prev) => {
          if (!prev) return prev;
          let nextRequests = prev.requests;
          for (const item of res.requests) {
            nextRequests = upsertById(nextRequests, item);
          }
          return { ...prev, requests: nextRequests };
        });
      }
      return res;
    },
    []
  );

  const createCommittee = useCallback(async (input: CommitteeInput): Promise<Committee> => {
    const created = await apiJson<Committee>('/api/committees', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    setState((prev) =>
      prev
        ? {
            ...prev,
            committees: upsertById(prev.committees, created).sort((a, b) => a.number - b.number),
          }
        : prev
    );
    return created;
  }, []);

  const updateCommittee = useCallback(
    async (id: string, input: Partial<CommitteeInput>): Promise<Committee> => {
      const updated = await apiJson<Committee>(`/api/committees/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
      setState((prev) =>
        prev
          ? {
              ...prev,
              committees: upsertById(prev.committees, updated).sort(
                (a, b) => a.number - b.number
              ),
            }
          : prev
      );
      return updated;
    },
    []
  );

  const deleteCommittee = useCallback(async (id: string) => {
    await apiJson<{ ok: boolean }>(`/api/committees/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    setState((prev) =>
      prev
        ? {
            ...prev,
            committees: prev.committees.filter((c) => c.id !== id),
            requests: prev.requests.filter((r) => r.committeeId !== id),
          }
        : prev
    );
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
      const res = await apiJson<{
        committee: Committee;
        createdAbsenceRequests: CommitteeRequest[];
        resolvedAbsenceRequests: CommitteeRequest[];
      }>(`/api/committees/${encodeURIComponent(committeeId)}/attendance`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setState((prev) => {
        if (!prev) return prev;
        let nextRequests = prev.requests;
        for (const r of res.resolvedAbsenceRequests) {
          nextRequests = upsertById(nextRequests, r);
        }
        for (const r of res.createdAbsenceRequests) {
          knownRequestIdsRef.current?.add(r.id);
          nextRequests = upsertById(nextRequests, r, true);
        }
        return {
          ...prev,
          committees: upsertById(prev.committees, res.committee).sort(
            (a, b) => a.number - b.number
          ),
          requests: nextRequests,
        };
      });
      return res;
    },
    []
  );

  const addStudent = useCallback(
    async (committeeId: string, name: string, seatNumber?: string, guardianPhone?: string) => {
      const updated = await apiJson<Committee>(
        `/api/committees/${encodeURIComponent(committeeId)}/students`,
        {
          method: 'POST',
          body: JSON.stringify({ name, seatNumber, guardianPhone }),
        }
      );
      setState((prev) =>
        prev
          ? {
              ...prev,
              committees: upsertById(prev.committees, updated).sort(
                (a, b) => a.number - b.number
              ),
            }
          : prev
      );
      return updated;
    },
    []
  );

  const updateCommitteePapers = useCallback(
    async (
      committeeId: string,
      payload: { papersReceivedAt?: string | null; papersReturnedAt?: string | null }
    ): Promise<Committee> => {
      const updated = await apiJson<Committee>(
        `/api/committees/${encodeURIComponent(committeeId)}/papers`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      );
      setState((prev) =>
        prev
          ? {
              ...prev,
              committees: upsertById(prev.committees, updated).sort(
                (a, b) => a.number - b.number
              ),
            }
          : prev
      );
      return updated;
    },
    []
  );

  const updateSession = useCallback(async (patch: Partial<ExamSession>): Promise<ExamSession> => {
    const updated = await apiJson<ExamSession>('/api/session', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    setState((prev) => (prev ? { ...prev, session: updated } : prev));
    return updated;
  }, []);

  const importCommitteesStudents = useCallback(
    async (rows: ImportedStudentRow[], mode: 'replace' | 'merge', stageId?: string) => {
      const res = await apiJson<{
        committees: Committee[];
        committeesCount: number;
        studentsCount: number;
      }>('/api/import/committees-students', {
        method: 'POST',
        body: JSON.stringify({ rows, mode, stageId }),
      });
      setState((prev) => {
        if (!prev) return prev;
        const validIds = new Set(res.committees.map((c) => c.id));
        return {
          ...prev,
          committees: [...res.committees].sort((a, b) => a.number - b.number),
          requests: prev.requests.filter((r) => validIds.has(r.committeeId)),
        };
      });
      return { committeesCount: res.committeesCount, studentsCount: res.studentsCount };
    },
    []
  );

  const autoDistributeCommittees = useCallback(
    async (input: {
      elementaryCount: number;
      middleCount: number;
      rows?: DistributableStudentInput[];
    }): Promise<{ committees: Committee[]; distribution: AutoDistributionResult }> => {
      const res = await apiJson<{
        committees: Committee[];
        distribution: AutoDistributionResult;
      }>('/api/committees/auto-distribute', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      setState((prev) => {
        if (!prev) return prev;
        const validIds = new Set(res.committees.map((c) => c.id));
        return {
          ...prev,
          committees: [...res.committees].sort((a, b) => a.number - b.number),
          requests: prev.requests.filter((r) => validIds.has(r.committeeId)),
        };
      });
      return res;
    },
    []
  );

  const importTeachers = useCallback(
    async (rows: ImportedTeacherRow[], autoAssign: boolean) => {
      const res = await apiJson<{ teachers: TeacherRecord[]; assignedCount: number }>(
        '/api/import/teachers',
        {
          method: 'POST',
          body: JSON.stringify({ rows, autoAssign }),
        }
      );
      setState((prev) => (prev ? { ...prev, teachers: res.teachers } : prev));
      return res;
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
      const created = await apiJson<TeacherRecord>('/api/teachers', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      setState((prev) =>
        prev ? { ...prev, teachers: upsertById(prev.teachers, created) } : prev
      );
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
      const updated = await apiJson<TeacherRecord>(`/api/teachers/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setState((prev) =>
        prev ? { ...prev, teachers: upsertById(prev.teachers, updated) } : prev
      );
      return updated;
    },
    []
  );

  const deleteTeacher = useCallback(async (id: string) => {
    await apiJson<{ ok: boolean }>(`/api/teachers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    setState((prev) =>
      prev ? { ...prev, teachers: prev.teachers.filter((t) => t.id !== id) } : prev
    );
  }, []);

  const autoAssignTeachers = useCallback(async () => {
    const res = await apiJson<{ committees: Committee[] }>('/api/teachers/auto-assign', {
      method: 'POST',
    });
    setState((prev) =>
      prev
        ? { ...prev, committees: [...res.committees].sort((a, b) => a.number - b.number) }
        : prev
    );
  }, []);

  const updatePaperClasses = useCallback(
    async (stageId: string, classes: PaperClassSection[]) => {
      const nextMap = await apiJson<Record<string, PaperClassSection[]>>('/api/paper-classes', {
        method: 'PUT',
        body: JSON.stringify({ stageId, classes }),
      });
      setState((prev) => (prev ? { ...prev, paperClasses: nextMap } : prev));
      return nextMap;
    },
    []
  );

  const updatePaperTracking = useCallback(async (records: PaperTrackingPatchInput[]) => {
    const nextMap = await apiJson<PaperTrackingMap>('/api/paper-tracking', {
      method: 'PATCH',
      body: JSON.stringify({ records }),
    });
    setState((prev) => (prev ? { ...prev, paperTracking: nextMap } : prev));
    return nextMap;
  }, []);

  return {
    state,
    loading,
    error,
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
  };
}
