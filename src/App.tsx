import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowUpDown,
  BarChart3,
  BellRing,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileCheck2,
  FileInput,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Moon,
  Plus,
  RotateCcw,
  Send,
  Settings,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AttendanceStatus,
  Committee,
  CommitteeRequest,
  CountdownStage,
  REQUEST_TYPE_META,
  RequestStatus,
  RequestType,
} from './types/control';
import {
  makeDayArchiveId,
  projectCommitteeForDay,
  useControlRoom,
} from './hooks/useControlRoom';
import { SUPABASE_DASHBOARD_AUTH_URL } from './supabase';
import {
  computeLiveScheduleState,
  formatCompactRemaining,
  getExamDaysList,
  getSessionStages,
  inferRequestExamDayId,
  LiveScheduleState,
  resolveCommitteeProctorDuty,
} from './utils/schedule';
import {
  playDispatchNoticeTone,
  playFinishTone,
  playMidpointTone,
  playResolvedNoticeTone,
  unlockAudioContext,
} from './utils/sound';
import { formatTimeShort } from './utils/time';
import { initSavedBrandFont } from './utils/brandFont';
import { formatActionError } from './utils/errorFormat';
import { CommitteeCard } from './components/CommitteeCard';
import { CommitteeDrawer } from './components/CommitteeDrawer';
import { NewRequestModal } from './components/NewRequestModal';
import { RequestsLogView } from './components/RequestsLogView';
import { ExamPapersTrackingView } from './components/ExamPapersTrackingView';
import { ProctorPortalView } from './components/ProctorPortalView';
import { SettingsSubTab, SettingsView } from './components/SettingsView';
import { ReportsView } from './components/ReportsView';
import { PinLoginForm } from './components/PinLoginForm';
import { getScreenFromUrl } from './utils/accessLinks';
import { QrCodeModal } from './components/QrCodeModal';

type ActiveTab = 'board' | 'log' | 'papers' | 'proctor' | 'settings' | 'reports';
type BoardFilter = 'all' | 'alerts' | 'normal' | RequestType;

function getInitialTeacherFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const searchParams = new URLSearchParams(window.location.search);
  const fromSearch = searchParams.get('teacher') || searchParams.get('proctor');
  if (fromSearch) return fromSearch;
  const rawHash = window.location.hash.replace(/^#\/?\??/, '');
  if (rawHash) {
    const hashParams = new URLSearchParams(rawHash);
    const fromHash = hashParams.get('teacher') || hashParams.get('proctor');
    if (fromHash) return fromHash;
  }
  return null;
}

export default function App() {
  const initialProctorParam = useMemo(() => getInitialTeacherFromUrl(), []);

  // ?screen=papers opens that screen alone, without any navigation tabs
  const [singleScreen] = useState(getScreenFromUrl);
  const [activeTab, setActiveTab] = useState<ActiveTab>(
    initialProctorParam ? 'proctor' : singleScreen ?? 'board'
  );
  const [proctorCommitteeId, setProctorCommitteeId] = useState<string>(
    initialProctorParam || 'com-1'
  );
  const [lockedProctorMode, setLockedProctorMode] = useState<boolean>(
    Boolean(initialProctorParam)
  );
  const [canReturnToControl, setCanReturnToControl] = useState<boolean>(false);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('control_room_sound_enabled');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('control_room_dark_mode') === 'true';
    } catch {
      return false;
    }
  });
  const [wallboardMode, setWallboardMode] = useState(false);
  const [boardFilter, setBoardFilter] = useState<BoardFilter>('all');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [prioritizeAlerts, setPrioritizeAlerts] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [settingsSubTabTarget, setSettingsSubTabTarget] = useState<{
    tab: SettingsSubTab;
    nonce: number;
  } | null>(null);

  const [selectedCommitteeId, setSelectedCommitteeId] = useState<string | null>(null);
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [requestModalCommitteeId, setRequestModalCommitteeId] = useState<string | undefined>(
    undefined
  );
  const [qrModalMode, setQrModalMode] = useState<'single' | 'all' | null>(null);
  const [qrSelectedCommittee, setQrSelectedCommittee] = useState<Committee | null>(null);

  // Real-time exam papers handover notifications (استلام الأسئلة / تسليم الأوراق للكنترول)
  interface PaperHandoverNotice {
    id: string;
    committeeId: string;
    committeeName: string;
    proctorName: string;
    kind: 'received' | 'returned';
    timestamp: string;
  }
  const [paperNotices, setPaperNotices] = useState<PaperHandoverNotice[]>([]);
  const [highlightedPaperCards, setHighlightedPaperCards] = useState<
    Record<string, 'received' | 'returned'>
  >({});
  const prevPapersMapRef = useRef<Map<
    string,
    { receivedAt: string | null; returnedAt: string | null }
  > | null>(null);
  const prevPapersDayIdRef = useRef<string | null>(null);

  const [boardDayId, setBoardDayId] = useState<string | null>(null);
  const [savingDayArchive, setSavingDayArchive] = useState(false);
  const [dayArchiveToast, setDayArchiveToast] = useState<{
    message: string;
    tone: 'success' | 'error';
  } | null>(null);
  const [actionErrorToast, setActionErrorToast] = useState<string | null>(null);

  const {
    state,
    loading,
    error,
    anonymousAuthDisabled,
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
    updatePaperClasses,
    updatePaperTracking,
    saveCommitteeDaySnapshot,
    saveAllCommitteesDaySnapshot,
    clearAllOperationalData,
  } = useControlRoom(soundEnabled);

  // Teacher devices are always locked to the single committee their barcode opened
  const isTeacherDevice = access?.kind === 'teacher';
  // Opened by a screen link: that screen alone, without barcodes or a way to other screens
  const isScreenLink = access?.kind === 'screen';
  const accessBlocked =
    access?.kind === 'none' || access?.kind === 'expired' || access?.kind === 'invalid';
  useEffect(() => {
    if (access?.kind !== 'teacher') return;
    setProctorCommitteeId(access.committeeId);
    setCanReturnToControl(false);
    setLockedProctorMode(true);
    setActiveTab('proctor');
  }, [access]);

  // Live 1-second clock tick for circular countdowns & alert timers
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Sync & persist dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem('control_room_dark_mode', String(darkMode));
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  // Persist audio alert preference
  useEffect(() => {
    try {
      window.localStorage.setItem('control_room_sound_enabled', String(soundEnabled));
    } catch {
      // ignore storage errors
    }
  }, [soundEnabled]);

  // Restore saved custom identity font (.otf / .ttf) on app startup
  useEffect(() => {
    void initSavedBrandFont();
  }, []);

  // Unlock Web Audio on first user interaction so control room notifications play reliably
  useEffect(() => {
    const handleGesture = () => unlockAudioContext();
    window.addEventListener('pointerdown', handleGesture, { once: true, passive: true });
    window.addEventListener('keydown', handleGesture, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleGesture);
      window.removeEventListener('keydown', handleGesture);
    };
  }, []);

  // Keep proctorCommitteeId valid if a committee is deleted or replaced
  useEffect(() => {
    if (!state || state.committees.length === 0) {
      return;
    }
    if (!state.committees.some((c) => c.id === proctorCommitteeId)) {
      setProctorCommitteeId(state.committees[0].id);
    }
  }, [state?.committees, proctorCommitteeId]);

  // React to URL query/hash changes (e.g. browser back/forward or QR deep link)
  useEffect(() => {
    const syncFromUrl = () => {
      const param = getInitialTeacherFromUrl();
      if (param) {
        setProctorCommitteeId(param);
        setLockedProctorMode(true);
        setCanReturnToControl(false);
        setActiveTab('proctor');
      } else if (lockedProctorMode && !canReturnToControl) {
        setLockedProctorMode(false);
        setActiveTab('board');
      }
    };
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener('hashchange', syncFromUrl);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener('hashchange', syncFromUrl);
    };
  }, [lockedProctorMode, canReturnToControl]);

  // Global Escape key shortcut for closing overlays or exiting wallboard fullscreen
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (qrModalMode) {
        setQrModalMode(null);
      } else if (requestModalOpen) {
        setRequestModalOpen(false);
      } else if (selectedCommitteeId) {
        setSelectedCommitteeId(null);
      } else if (wallboardMode) {
        setWallboardMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [qrModalMode, requestModalOpen, selectedCommitteeId, wallboardMode]);

  // Scroll to top cleanly when switching primary tabs
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeTab]);

  // All configured educational stages (Elementary, Middle, custom...)
  const stages = useMemo(
    () => (state ? getSessionStages(state.session) : []),
    [state?.session]
  );

  // Reset stageFilter if the filtered stage was deleted
  useEffect(() => {
    if (stageFilter !== 'all' && stages.length > 0 && !stages.some((s) => s.id === stageFilter)) {
      setStageFilter('all');
    }
  }, [stageFilter, stages]);

  // Smoothly scroll the selected filter tab fully into view inside the horizontal sliding strip
  const boardFilterStripRef = useRef<HTMLDivElement | null>(null);
  const boardFilterBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hasCenteredBoardFilterRef = useRef(false);

  useEffect(() => {
    const container = boardFilterStripRef.current;
    const btn = boardFilterBtnRefs.current[boardFilter];
    if (!container || !btn) return;
    const behavior: ScrollBehavior = hasCenteredBoardFilterRef.current ? 'smooth' : 'auto';
    const rafId = window.requestAnimationFrame(() => {
      const containerRect = container.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      if (containerRect.width === 0 || btnRect.width === 0) return;
      const delta =
        btnRect.left + btnRect.width / 2 - (containerRect.left + containerRect.width / 2);
      if (Math.abs(delta) >= 1) {
        container.scrollBy({ left: delta, behavior });
      }
      hasCenteredBoardFilterRef.current = true;
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [boardFilter, activeTab]);

  // Compute live schedule & circular countdown state per stage
  const schedulesByStageId = useMemo(() => {
    const map = new Map<string, LiveScheduleState>();
    if (!state) return map;
    for (const st of stages) {
      map.set(st.id, computeLiveScheduleState(state.session, nowMs, st.id));
    }
    return map;
  }, [state, stages, nowMs]);

  const liveSchedule = useMemo(() => {
    if (!state) return null;
    const targetStageId =
      stageFilter !== 'all' ? stageFilter : state.session.activeStageId;
    return (
      schedulesByStageId.get(targetStageId) ??
      computeLiveScheduleState(state.session, nowMs, targetStageId)
    );
  }, [state, stageFilter, schedulesByStageId, nowMs]);

  const getScheduleForCommittee = (committee?: Committee): LiveScheduleState | null => {
    if (!state || !liveSchedule) return liveSchedule;
    const stId = committee?.stageId || state.session.activeStageId;
    return schedulesByStageId.get(stId) ?? liveSchedule;
  };

  // Ordered list of exam days for navigation (previous / current / upcoming)
  const examDays = useMemo(() => {
    if (!state) return [];
    const targetStageId = stageFilter !== 'all' ? stageFilter : state.session.activeStageId;
    return getExamDaysList(state.session, targetStageId);
  }, [state?.session, stageFilter]);

  const liveDayId = liveSchedule?.day.id ?? examDays[0]?.id ?? 'day-sun';
  const selectedDayId =
    boardDayId && examDays.some((d) => d.id === boardDayId) ? boardDayId : liveDayId;

  const liveDayIndex = examDays.findIndex((d) => d.id === liveDayId);
  const selectedDayIndex = examDays.findIndex((d) => d.id === selectedDayId);

  // Strictly day-isolated live committees: each exam day starts completely fresh (UNMARKED & empty papers)
  const liveDayCommittees = useMemo(() => {
    if (!state) return [];
    return state.committees.map((c) => {
      const stId = c.stageId || state.session.activeStageId;
      const committeeLiveDayId = schedulesByStageId.get(stId)?.day.id ?? liveDayId;
      return projectCommitteeForDay(c, committeeLiveDayId, state.dayArchives);
    });
  }, [state, schedulesByStageId, liveDayId]);

  // Strictly day-isolated live requests (matches each committee's own stage live day)
  const liveDayRequests = useMemo(() => {
    if (!state) return [];
    const committeeStageById = new Map<string, string>();
    for (const c of state.committees) {
      committeeStageById.set(c.id, c.stageId || state.session.activeStageId);
    }
    return state.requests.filter((req) => {
      const stId = committeeStageById.get(req.committeeId) || state.session.activeStageId;
      const committeeLiveDayId = schedulesByStageId.get(stId)?.day.id ?? liveDayId;
      return inferRequestExamDayId(req, state.session, committeeLiveDayId) === committeeLiveDayId;
    });
  }, [state, schedulesByStageId, liveDayId]);

  // Resolve each committee's active proctor directly from proctorSchedule + teachers table
  const resolvedProctorByCommitteeId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof resolveCommitteeProctorDuty>>();
    if (!state || !liveSchedule) return map;
    const teachersList = state.teachers ?? [];
    for (const c of liveDayCommittees) {
      const stId = c.stageId || state.session.activeStageId;
      const sch = schedulesByStageId.get(stId) ?? liveSchedule;
      map.set(
        c.id,
        resolveCommitteeProctorDuty(state.session, c, sch, teachersList, liveDayCommittees)
      );
    }
    return map;
  }, [state, liveDayCommittees, schedulesByStageId, liveSchedule]);

  // Display-enriched day-isolated committees with live resolved proctor names (used in Proctor screen, modals, logs, QR)
  const displayCommittees = useMemo(() => {
    return liveDayCommittees.map((c) => {
      const duty = resolvedProctorByCommitteeId.get(c.id);
      if (!duty || duty.proctorName === c.proctorName) return c;
      return { ...c, proctorName: duty.proctorName };
    });
  }, [liveDayCommittees, resolvedProctorByCommitteeId]);

  // Trigger audio cues automatically when any stage crosses into Midpoint or Time Finished
  const lastCuesRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (schedulesByStageId.size === 0) return;
    const activeCues = new Set<string>();
    for (const sch of schedulesByStageId.values()) {
      if (sch.cueKey) activeCues.add(sch.cueKey);
    }

    if (lastCuesRef.current === null) {
      // First load: initialize baseline without firing stale sound
      lastCuesRef.current = activeCues;
      return;
    }

    if (soundEnabled) {
      let playedMidpoint = false;
      let playedFinish = false;
      for (const cue of activeCues) {
        if (!lastCuesRef.current.has(cue)) {
          if (cue.endsWith(':midpoint') && !playedMidpoint) {
            playMidpointTone();
            playedMidpoint = true;
          } else if (cue.endsWith(':finished') && !playedFinish) {
            playFinishTone();
            playedFinish = true;
          }
        }
      }
    }
    lastCuesRef.current = activeCues;
  }, [schedulesByStageId, soundEnabled]);

  // Detect live exam paper pickup (استلام الأسئلة) & return (تسليم الأوراق للكنترول) for the active exam day
  useEffect(() => {
    if (!state) return;

    if (prevPapersMapRef.current === null || prevPapersDayIdRef.current !== liveDayId) {
      prevPapersDayIdRef.current = liveDayId;
      prevPapersMapRef.current = new Map(
        liveDayCommittees.map((c) => [
          c.id,
          {
            receivedAt: c.papersReceivedAt ?? null,
            returnedAt: c.papersReturnedAt ?? null,
          },
        ])
      );
      return;
    }

    const prevMap = prevPapersMapRef.current;
    const newlyTriggered: PaperHandoverNotice[] = [];

    for (const c of liveDayCommittees) {
      const prev = prevMap.get(c.id);
      const currReceived = c.papersReceivedAt ?? null;
      const currReturned = c.papersReturnedAt ?? null;
      const resolvedName =
        resolvedProctorByCommitteeId.get(c.id)?.proctorName || c.proctorName;

      if (prev && !prev.receivedAt && currReceived) {
        newlyTriggered.push({
          id: `rcv-${c.id}-${currReceived}`,
          committeeId: c.id,
          committeeName: c.name,
          proctorName: resolvedName,
          kind: 'received',
          timestamp: currReceived,
        });
      }
      if (prev && !prev.returnedAt && currReturned) {
        newlyTriggered.push({
          id: `ret-${c.id}-${currReturned}`,
          committeeId: c.id,
          committeeName: c.name,
          proctorName: resolvedName,
          kind: 'returned',
          timestamp: currReturned,
        });
      }
    }

    prevPapersMapRef.current = new Map(
      liveDayCommittees.map((c) => [
        c.id,
        {
          receivedAt: c.papersReceivedAt ?? null,
          returnedAt: c.papersReturnedAt ?? null,
        },
      ])
    );

    if (newlyTriggered.length === 0) return;

    if (soundEnabled && !lockedProctorMode) {
      if (newlyTriggered.some((n) => n.kind === 'returned')) {
        playResolvedNoticeTone();
      } else {
        playDispatchNoticeTone();
      }
    }

    setPaperNotices((curr) => [...newlyTriggered, ...curr].slice(0, 5));

    setHighlightedPaperCards((curr) => {
      const next = { ...curr };
      for (const n of newlyTriggered) {
        next[n.committeeId] = n.kind;
      }
      return next;
    });

    for (const n of newlyTriggered) {
      window.setTimeout(() => {
        setPaperNotices((curr) => curr.filter((item) => item.id !== n.id));
      }, 9000);
      window.setTimeout(() => {
        setHighlightedPaperCards((curr) => {
          if (curr[n.committeeId] !== n.kind) return curr;
          const next = { ...curr };
          delete next[n.committeeId];
          return next;
        });
      }, 6500);
    }
  }, [state, liveDayCommittees, liveDayId, resolvedProctorByCommitteeId, soundEnabled, lockedProctorMode]);

  const dayViewMode: 'live' | 'past' | 'upcoming' = useMemo(() => {
    if (selectedDayId === liveDayId) return 'live';
    if (selectedDayIndex !== -1 && liveDayIndex !== -1 && selectedDayIndex < liveDayIndex) {
      return 'past';
    }
    return 'upcoming';
  }, [selectedDayId, liveDayId, selectedDayIndex, liveDayIndex]);

  // Day-scoped schedule map for the board (reuses live schedule on current day)
  const boardSchedulesByStageId = useMemo(() => {
    if (dayViewMode === 'live') return schedulesByStageId;
    const map = new Map<string, LiveScheduleState>();
    if (!state) return map;
    for (const st of stages) {
      map.set(st.id, computeLiveScheduleState(state.session, nowMs, st.id, selectedDayId));
    }
    return map;
  }, [dayViewMode, schedulesByStageId, state, stages, nowMs, selectedDayId]);

  const boardSchedule = useMemo(() => {
    if (dayViewMode === 'live') return liveSchedule;
    if (!state) return null;
    const targetStageId =
      stageFilter !== 'all' ? stageFilter : state.session.activeStageId;
    return (
      boardSchedulesByStageId.get(targetStageId) ??
      computeLiveScheduleState(state.session, nowMs, targetStageId, selectedDayId)
    );
  }, [dayViewMode, liveSchedule, state, stageFilter, boardSchedulesByStageId, nowMs, selectedDayId]);

  const getBoardScheduleForCommittee = (committee?: Committee): LiveScheduleState | null => {
    if (dayViewMode === 'live') return getScheduleForCommittee(committee);
    if (!state || !boardSchedule) return boardSchedule;
    const stId = committee?.stageId || state.session.activeStageId;
    return boardSchedulesByStageId.get(stId) ?? boardSchedule;
  };

  // Count saved archives & requests per exam day for the day switcher dropdown
  const dayMetaByDayId = useMemo(() => {
    const map = new Map<string, { savedCount: number; requestsCount: number }>();
    if (!state) return map;
    for (const arch of Object.values(state.dayArchives ?? {})) {
      const entry = map.get(arch.dayId) ?? { savedCount: 0, requestsCount: 0 };
      entry.savedCount += 1;
      map.set(arch.dayId, entry);
    }
    for (const req of state.requests) {
      const dId = inferRequestExamDayId(req, state.session, liveDayId);
      const entry = map.get(dId) ?? { savedCount: 0, requestsCount: 0 };
      entry.requestsCount += 1;
      map.set(dId, entry);
    }
    return map;
  }, [state, liveDayId]);

  // Live active requests per committee (for live nav badge)
  const activeRequestsByCommittee = useMemo(() => {
    const map = new Map<string, CommitteeRequest[]>();
    if (!state) return map;
    for (const req of state.requests) {
      if (req.status === RequestStatus.RESOLVED) continue;
      if (inferRequestExamDayId(req, state.session, liveDayId) !== liveDayId) continue;
      const list = map.get(req.committeeId) ?? [];
      list.push(req);
      map.set(req.committeeId, list);
    }
    return map;
  }, [state, liveDayId]);

  const liveAlertedCount = useMemo(() => {
    if (!state) return 0;
    return state.committees.filter((c) => (activeRequestsByCommittee.get(c.id)?.length ?? 0) > 0)
      .length;
  }, [state, activeRequestsByCommittee]);

  // Day-scoped requests for the currently viewed exam day on the board
  const boardRequests = useMemo(() => {
    if (!state) return [];
    return state.requests.filter(
      (req) => inferRequestExamDayId(req, state.session, liveDayId) === selectedDayId
    );
  }, [state, liveDayId, selectedDayId]);

  const boardRequestsByCommittee = useMemo(() => {
    const map = new Map<string, CommitteeRequest[]>();
    for (const req of boardRequests) {
      const list = map.get(req.committeeId) ?? [];
      list.push(req);
      map.set(req.committeeId, list);
    }
    return map;
  }, [boardRequests]);

  const boardActiveRequestsByCommittee = useMemo(() => {
    const map = new Map<string, CommitteeRequest[]>();
    for (const req of boardRequests) {
      if (req.status === RequestStatus.RESOLVED) continue;
      const list = map.get(req.committeeId) ?? [];
      list.push(req);
      map.set(req.committeeId, list);
    }
    return map;
  }, [boardRequests]);

  // Day-scoped committees & completion timestamps (live vs past archive vs upcoming preview)
  const { boardCommittees, completedAtByCommitteeId, savedCountForSelectedDay } = useMemo(() => {
    const completedMap = new Map<string, string | null>();
    if (!state) {
      return {
        boardCommittees: [] as Committee[],
        completedAtByCommitteeId: completedMap,
        savedCountForSelectedDay: 0,
      };
    }

    const archivesMap = state.dayArchives ?? {};

    if (dayViewMode === 'live') {
      let savedCount = 0;
      for (const c of liveDayCommittees) {
        const stId = c.stageId || state.session.activeStageId;
        const committeeLiveDayId = schedulesByStageId.get(stId)?.day.id ?? liveDayId;
        const arch = archivesMap[makeDayArchiveId(committeeLiveDayId, c.id)];
        if (arch) savedCount += 1;
        completedMap.set(c.id, arch?.completedAt ?? c.papersReturnedAt ?? null);
      }
      return {
        boardCommittees: liveDayCommittees,
        completedAtByCommitteeId: completedMap,
        savedCountForSelectedDay: savedCount,
      };
    }

    if (dayViewMode === 'upcoming') {
      const upcoming = state.committees.map((c) => {
        completedMap.set(c.id, null);
        return {
          ...c,
          students: (c.students ?? []).map((s) => ({
            ...s,
            status: AttendanceStatus.UNMARKED,
          })),
          attendanceSubmittedAt: undefined,
          papersReceivedAt: null,
          papersReturnedAt: null,
        };
      });
      return {
        boardCommittees: upcoming,
        completedAtByCommitteeId: completedMap,
        savedCountForSelectedDay: 0,
      };
    }

    // Past day: reconstruct each committee from dayArchives snapshot if saved, plus any archived committee deleted later
    const seenIds = new Set<string>();
    const list: Committee[] = [];
    let savedCount = 0;

    for (const c of state.committees) {
      seenIds.add(c.id);
      const arch = archivesMap[makeDayArchiveId(selectedDayId, c.id)];
      if (arch) {
        savedCount += 1;
        completedMap.set(c.id, arch.completedAt ?? arch.papersReturnedAt ?? null);
        list.push({
          id: arch.committeeId,
          number: arch.committeeNumber,
          name: arch.committeeName,
          room: arch.room ?? c.room,
          floor: arch.floor ?? c.floor,
          stageId: arch.stageId ?? c.stageId,
          proctorName: arch.proctorName ?? c.proctorName,
          subject: arch.subject ?? c.subject,
          studentCount: arch.studentCount,
          students: arch.students,
          attendanceSubmittedAt: arch.attendanceSubmittedAt ?? undefined,
          papersReceivedAt: arch.papersReceivedAt ?? null,
          papersReturnedAt: arch.papersReturnedAt ?? null,
        });
      } else {
        completedMap.set(c.id, null);
        list.push({
          ...c,
          students: (c.students ?? []).map((s) => ({
            ...s,
            status: AttendanceStatus.UNMARKED,
          })),
          attendanceSubmittedAt: undefined,
          papersReceivedAt: null,
          papersReturnedAt: null,
        });
      }
    }

    for (const arch of Object.values(archivesMap)) {
      if (arch.dayId !== selectedDayId || seenIds.has(arch.committeeId)) continue;
      seenIds.add(arch.committeeId);
      savedCount += 1;
      completedMap.set(arch.committeeId, arch.completedAt ?? arch.papersReturnedAt ?? null);
      list.push({
        id: arch.committeeId,
        number: arch.committeeNumber,
        name: arch.committeeName,
        room: arch.room ?? '',
        floor: arch.floor ?? '',
        stageId: arch.stageId,
        proctorName: arch.proctorName ?? 'مشرف اللجنة',
        subject: arch.subject ?? '',
        studentCount: arch.studentCount,
        students: arch.students,
        attendanceSubmittedAt: arch.attendanceSubmittedAt ?? undefined,
        papersReceivedAt: arch.papersReceivedAt ?? null,
        papersReturnedAt: arch.papersReturnedAt ?? null,
      });
    }

    list.sort((a, b) => a.number - b.number);
    return {
      boardCommittees: list,
      completedAtByCommitteeId: completedMap,
      savedCountForSelectedDay: savedCount,
    };
  }, [state, dayViewMode, liveDayId, selectedDayId, liveDayCommittees, schedulesByStageId]);

  // Keep selectedCommitteeId valid against currently visible board committees
  useEffect(() => {
    if (!selectedCommitteeId) return;
    if (activeTab === 'board') {
      if (!boardCommittees.some((c) => c.id === selectedCommitteeId)) {
        setSelectedCommitteeId(null);
      }
    } else if (state && !state.committees.some((c) => c.id === selectedCommitteeId)) {
      setSelectedCommitteeId(null);
    }
  }, [activeTab, boardCommittees, state?.committees, selectedCommitteeId]);

  // Day-scoped proctor resolution for the board
  const boardProctorByCommitteeId = useMemo(() => {
    if (dayViewMode === 'live') return resolvedProctorByCommitteeId;
    const map = new Map<string, ReturnType<typeof resolveCommitteeProctorDuty>>();
    if (!state || !boardSchedule) return map;
    const teachersList = state.teachers ?? [];
    const archivesMap = state.dayArchives ?? {};

    for (const c of boardCommittees) {
      const stId = c.stageId || state.session.activeStageId;
      const sch = boardSchedulesByStageId.get(stId) ?? boardSchedule;
      const scheduledDuty = resolveCommitteeProctorDuty(
        state.session,
        c,
        sch,
        teachersList,
        boardCommittees
      );
      if (dayViewMode === 'past') {
        const arch = archivesMap[makeDayArchiveId(selectedDayId, c.id)];
        const archivedName = arch?.proctorName?.trim();
        if (archivedName && archivedName !== 'مشرف اللجنة') {
          map.set(c.id, {
            ...scheduledDuty,
            proctorName: archivedName,
          });
          continue;
        }
      }
      map.set(c.id, scheduledDuty);
    }
    return map;
  }, [
    dayViewMode,
    resolvedProctorByCommitteeId,
    state,
    boardSchedule,
    boardCommittees,
    boardSchedulesByStageId,
    selectedDayId,
  ]);

  // Dashboard summary metrics (scoped to currently selected exam day)
  const stats = useMemo(() => {
    if (!state) {
      return {
        total: 0,
        alerted: 0,
        normal: 0,
        activeRequestsCount: 0,
        resolvedCount: 0,
        totalRequestsCount: 0,
        papersReceivedCount: 0,
        papersReturnedCount: 0,
        savedCount: 0,
        absentCount: 0,
      };
    }
    const absentCount = boardCommittees.reduce(
      (sum, c) =>
        sum + (c.students ?? []).filter((st) => st.status === AttendanceStatus.ABSENT).length,
      0
    );
    const alerted = boardCommittees.filter((c) => {
      const list =
        dayViewMode === 'past'
          ? boardRequestsByCommittee.get(c.id)
          : boardActiveRequestsByCommittee.get(c.id);
      return (list?.length ?? 0) > 0;
    }).length;
    const activeRequestsCount = boardRequests.filter(
      (r) => r.status !== RequestStatus.RESOLVED
    ).length;
    const resolvedCount = boardRequests.filter(
      (r) => r.status === RequestStatus.RESOLVED
    ).length;
    const papersReceivedCount = boardCommittees.filter((c) => Boolean(c.papersReceivedAt)).length;
    const papersReturnedCount = boardCommittees.filter((c) => Boolean(c.papersReturnedAt)).length;

    return {
      absentCount,
      total: boardCommittees.length,
      alerted,
      normal: boardCommittees.length - alerted,
      activeRequestsCount,
      resolvedCount,
      totalRequestsCount: boardRequests.length,
      papersReceivedCount,
      papersReturnedCount,
      savedCount: savedCountForSelectedDay,
    };
  }, [
    state,
    dayViewMode,
    boardCommittees,
    boardRequests,
    boardRequestsByCommittee,
    boardActiveRequestsByCommittee,
    savedCountForSelectedDay,
  ]);

  // Filtered and sorted committees for the single-page board
  const visibleCommittees = useMemo(() => {
    if (!state) return [];
    const defaultStage = state.session.activeStageId || stages[0]?.id;
    const filtered = boardCommittees.filter((c) => {
      if (stageFilter !== 'all') {
        const cStage = c.stageId || defaultStage;
        if (cStage !== stageFilter) return false;
      }
      const activeReqs = boardActiveRequestsByCommittee.get(c.id) ?? [];
      const dayReqs = boardRequestsByCommittee.get(c.id) ?? [];
      const matchReqs = dayViewMode === 'past' ? dayReqs : activeReqs;
      if (boardFilter === 'all') return true;
      if (boardFilter === 'alerts') return matchReqs.length > 0;
      if (boardFilter === 'normal') return matchReqs.length === 0;
      return matchReqs.some((r) => r.type === boardFilter);
    });

    if (!prioritizeAlerts) {
      return [...filtered].sort((a, b) => a.number - b.number);
    }

    return [...filtered].sort((a, b) => {
      const aReqs =
        dayViewMode === 'past'
          ? boardRequestsByCommittee.get(a.id) ?? []
          : boardActiveRequestsByCommittee.get(a.id) ?? [];
      const bReqs =
        dayViewMode === 'past'
          ? boardRequestsByCommittee.get(b.id) ?? []
          : boardActiveRequestsByCommittee.get(b.id) ?? [];
      const aHas = aReqs.length > 0 ? 1 : 0;
      const bHas = bReqs.length > 0 ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      if (aHas && bHas) {
        const aOldest = Math.min(...aReqs.map((r) => new Date(r.createdAt).getTime()));
        const bOldest = Math.min(...bReqs.map((r) => new Date(r.createdAt).getTime()));
        return aOldest - bOldest;
      }
      return a.number - b.number;
    });
  }, [
    state,
    stages,
    stageFilter,
    boardCommittees,
    boardActiveRequestsByCommittee,
    boardRequestsByCommittee,
    dayViewMode,
    boardFilter,
    prioritizeAlerts,
  ]);

  const selectedCommittee: Committee | null = useMemo(() => {
    if (!state || !selectedCommitteeId) return null;
    if (activeTab === 'board') {
      return boardCommittees.find((c) => c.id === selectedCommitteeId) ?? null;
    }
    return liveDayCommittees.find((c) => c.id === selectedCommitteeId) ?? null;
  }, [state, activeTab, boardCommittees, liveDayCommittees, selectedCommitteeId]);

  const selectedCommitteeRequests = useMemo(() => {
    if (!state || !selectedCommitteeId) return [];
    const source = activeTab === 'board' ? boardRequests : liveDayRequests;
    return source.filter((r) => r.committeeId === selectedCommitteeId);
  }, [state, activeTab, boardRequests, liveDayRequests, selectedCommitteeId]);

  const handleNavigateExamDay = (delta: -1 | 1) => {
    if (examDays.length === 0 || selectedDayIndex === -1) return;
    const nextIdx = selectedDayIndex + delta;
    if (nextIdx < 0 || nextIdx >= examDays.length) return;
    const nextDay = examDays[nextIdx];
    setBoardDayId(nextDay.id === liveDayId ? null : nextDay.id);
  };

  const showActionError = (err: unknown, fallback: string) => {
    const msg = formatActionError(err, fallback);
    setActionErrorToast(msg);
    window.setTimeout(() => {
      setActionErrorToast((curr) => (curr === msg ? null : curr));
    }, 5500);
  };

  const handleAcknowledgeRequest = async (reqId: string) => {
    try {
      await updateRequestStatus(reqId, RequestStatus.IN_PROGRESS, 'الكنترول المركزي');
    } catch (err) {
      showActionError(err, 'تعذر تحديث حالة الطلب إلى «تم التوجيه»');
    }
  };

  const handleResolveRequest = async (reqId: string) => {
    try {
      await updateRequestStatus(reqId, RequestStatus.RESOLVED, 'الكنترول المركزي');
    } catch (err) {
      showActionError(err, 'تعذر إنهاء ومعالجة الطلب');
    }
  };

  const handleResolveCommitteeAll = async (committeeId: string) => {
    try {
      await resolveCommitteeRequests(committeeId, 'الكنترول المركزي', selectedDayId);
    } catch (err) {
      showActionError(err, 'تعذر إنهاء طلبات اللجنة');
    }
  };

  const handleResetSimulationTime = async () => {
    try {
      await updateSession({ simulationTime: null, simulationStartedAt: null });
    } catch (err) {
      showActionError(err, 'تعذر العودة للتوقيت التلقائي');
    }
  };

  const handleSaveAllDayArchive = async () => {
    if (savingDayArchive || !state) return;
    setSavingDayArchive(true);
    try {
      const count = await saveAllCommitteesDaySnapshot({ dayId: liveDayId });
      setDayArchiveToast({
        message: `تم حفظ بيانات ${count} لجنة لليوم بنجاح`,
        tone: 'success',
      });
      window.setTimeout(() => setDayArchiveToast(null), 4000);
    } catch (err) {
      setDayArchiveToast({
        message: formatActionError(err, 'تعذر حفظ سجل اليوم، يرجى المحاولة مجدداً'),
        tone: 'error',
      });
      window.setTimeout(() => setDayArchiveToast(null), 5000);
    } finally {
      setSavingDayArchive(false);
    }
  };

  const openQuickRequestForCommittee = (committee?: Committee) => {
    setRequestModalCommitteeId(committee?.id);
    setRequestModalOpen(true);
  };

  const handleOpenProctorView = (committeeId: string) => {
    setSelectedCommitteeId(null);
    setProctorCommitteeId(committeeId);
    setCanReturnToControl(!initialProctorParam);
    setLockedProctorMode(true);
    setActiveTab('proctor');
  };

  const handleExitProctorPreview = () => {
    setLockedProctorMode(false);
    setCanReturnToControl(false);
    setActiveTab(singleScreen ?? 'board');
  };

  const handleToggleFullscreen = () => {
    setWallboardMode((prev) => !prev);
  };

  const handleShowSingleQr = (committee: Committee) => {
    setSelectedCommitteeId(null);
    setQrSelectedCommittee(committee);
    setQrModalMode('single');
  };

  const handleShowAllQr = () => {
    setQrSelectedCommittee(null);
    setQrModalMode('all');
  };

  if (accessBlocked) {
    const title =
      access?.kind === 'expired'
        ? 'انتهت صلاحية الدخول'
        : access?.kind === 'invalid'
          ? 'الباركود أو الرابط لم يعد صالحاً'
          : 'منصة كنترول الاختبارات';
    const hint =
      access?.kind === 'expired'
        ? 'مدة الدخول ساعة واحدة. امسح باركود اللجنة مرة أخرى للمتابعة.'
        : access?.kind === 'invalid'
          ? 'اطلب من الكنترول الباركود أو الرابط الجديد.'
          : 'المعلم: امسح باركود لجنتك. الكنترول: أدخل الرقم السري لفتح كل التبويبات.';
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center space-y-3">
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">{title}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{hint}</p>
          <PinLoginForm onSignedIn={refetch} />
        </div>
      </div>
    );
  }

  // Dedicated tab-free screen when teacher scans room QR code (?teacher=ID) or opens from barcode
  if (lockedProctorMode || isTeacherDevice) {
    if (loading) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center space-y-3">
            <div className="w-9 h-9 rounded-full border-2 border-red-700 border-t-transparent animate-spin mx-auto" />
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              جاري تحميل شاشة المعلم مشرف اللجنة...
            </p>
          </div>
        </div>
      );
    }

    if (error || !state || !liveSchedule) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center space-y-3">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {anonymousAuthDisabled
                ? 'يلزم تفعيل الدخول المجهول (Anonymous Sign-Ins) في Supabase'
                : 'تعذر تحميل بيانات اللجنة'}
            </p>
            {error && <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{error}</p>}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {anonymousAuthDisabled && (
                <a
                  href={SUPABASE_DASHBOARD_AUTH_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg"
                >
                  فتح إعدادات Supabase للتفعيل
                </a>
              )}
              <button
                type="button"
                onClick={refetch}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
              >
                {anonymousAuthDisabled ? 'إعادة المحاولة بعد التفعيل' : 'إعادة المحاولة'}
              </button>
            </div>
          </div>
        </div>
      );
    }

    const activeProctorCommittee =
      displayCommittees.find((c) => c.id === proctorCommitteeId) ?? displayCommittees[0];
    const proctorSchedule = getScheduleForCommittee(activeProctorCommittee) ?? liveSchedule;
    const resolvedQrSelected = qrSelectedCommittee
      ? displayCommittees.find((c) => c.id === qrSelectedCommittee.id) ?? qrSelectedCommittee
      : null;

    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-3 sm:p-6">
        <div className={qrModalMode ? 'print:hidden' : ''}>
          <ProctorPortalView
            committees={displayCommittees}
            requests={liveDayRequests}
            selectedCommitteeId={proctorCommitteeId}
            lockedCommittee={true}
            schedule={proctorSchedule}
            proctorDuty={
              activeProctorCommittee
                ? resolvedProctorByCommitteeId.get(activeProctorCommittee.id) ?? null
                : null
            }
            nowMs={nowMs}
            onSelectCommittee={setProctorCommitteeId}
            onSubmitRequest={createRequest}
            onUpdateAttendance={updateAttendance}
            onAddStudent={addStudent}
            onUpdatePapers={updateCommitteePapers}
            onShowQr={isTeacherDevice ? undefined : handleShowSingleQr}
            onBackToControl={canReturnToControl ? handleExitProctorPreview : undefined}
          />
        </div>
        <QrCodeModal
          committees={displayCommittees}
          mode={qrModalMode}
          selectedCommittee={resolvedQrSelected}
          onClose={() => setQrModalMode(null)}
          onOpenTeacherScreen={handleOpenProctorView}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F9FC] dark:bg-[#080D18] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar — Light Institutional RCJY Header */}
      {!wallboardMode && !singleScreen && (
        <header className="sticky top-0 z-30 bg-white/92 dark:bg-slate-900/92 backdrop-blur-md border-b border-[#0A2A66]/10 dark:border-slate-800/90 shadow-[0_1px_3px_rgba(10,42,102,0.04)] print:hidden">
          <div aria-hidden="true" className="h-[3px] w-full rcjy-top-ribbon" />
          <div className="max-w-[1480px] mx-auto px-4 sm:px-6 h-15 md:h-16 flex items-center justify-between gap-4 md:gap-8">
            {/* Zone 1: Official RCJY Lockup + Platform Title */}
            <button
              type="button"
              onClick={() => setActiveTab('board')}
              className="inline-flex items-center gap-3 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66]/35 rounded-lg py-1"
            >
              <span className="inline-flex items-center justify-center rounded-lg bg-white px-1.5 py-0.5 dark:px-2 dark:py-1 dark:shadow-2xs">
                <img
                  src="/assets/aistudio/RCJY_Horizontal_Lockup_156339ec.png"
                  alt="الهيئة الملكية للجبيل وينبع"
                  className="h-8 sm:h-9 w-auto object-contain select-none"
                />
              </span>
              <span
                aria-hidden="true"
                className="hidden sm:block h-6 w-px bg-slate-200 dark:bg-slate-700"
              />
              <span className="font-display text-sm sm:text-base font-bold text-[#0A2A66] dark:text-white">
                كنترول الاختبارات
              </span>
            </button>

            {/* Zone 2: Clean Single-Line Navigation Links (Desktop) */}
            <nav
              aria-label="التنقل الرئيسي"
              className="hidden lg:flex items-center gap-5 xl:gap-7"
            >
              {(
                [
                  ['board', 'شاشة اللجان'],
                  ['log', 'سجل الطلبات'],
                  ['papers', 'سجل سير أوراق الاختبارات'],
                  ['proctor', 'شاشة المعلم'],
                  ['settings', 'الإعدادات'],
                  ['reports', 'التقارير'],
                ] as const
              ).map(([tab, label]) => {
                const isActive = activeTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    className={`relative py-5 font-display text-xs lg:text-[13.5px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'text-[#0A2A66] dark:text-white font-semibold'
                        : 'text-slate-600 dark:text-slate-300 font-medium hover:text-[#0A2A66] dark:hover:text-slate-100'
                    }`}
                  >
                    {label}
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[2.5px] rounded-t-full bg-[#0A2A66] dark:bg-[#5B80C4]"
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </header>
      )}

      {/* Main Content Viewport */}
      <main
        className={`flex-1 w-full mx-auto ${qrModalMode ? 'print:hidden' : ''} ${
          wallboardMode
            ? 'max-w-none px-4 sm:px-5 py-4 pb-6'
            : 'max-w-[1480px] px-4 sm:px-6 py-5 sm:py-6 pb-24 lg:pb-8'
        }`}
      >
        {actionErrorToast && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-800 dark:text-red-200"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-700 dark:text-red-400" />
              <span>{actionErrorToast}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionErrorToast(null)}
              aria-label="إغلاق رسالة الخطأ"
              className="p-1 rounded-md hover:bg-red-100 dark:hover:bg-red-900/50 shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 pt-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="h-[198px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 animate-pulse"
              />
            ))}
          </div>
        ) : error || !state || !liveSchedule ? (
          <div className="max-w-lg mx-auto my-16 p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-3.5">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {anonymousAuthDisabled
                ? 'خطوة أخيرة: تفعيل الدخول المجهول (Anonymous Sign-Ins) في Supabase'
                : 'تعذر تحميل بيانات اللجان'}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {anonymousAuthDisabled
                ? 'لتعمل المنصة مباشرة على Vercel وجوالات المعلمين بدون أي صفحة تسجيل دخول، افتح Authentication → Providers في لوحة Supabase وفعّل خيار «Allow anonymous sign-ins» ثم اضغط حفظ.'
                : error}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {anonymousAuthDisabled && (
                <a
                  href={SUPABASE_DASHBOARD_AUTH_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg"
                >
                  فتح لوحة Supabase للتفعيل
                </a>
              )}
              <button
                type="button"
                onClick={refetch}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg cursor-pointer"
              >
                {anonymousAuthDisabled ? 'إعادة المحاولة بعد التفعيل' : 'إعادة المحاولة'}
              </button>
            </div>
          </div>
        ) : activeTab === 'board' ? (
          <div className="space-y-4">
            {/* Executive Control Room Strip (Day Navigation + Auto Schedule Status + Summary Metrics + Operational Controls) */}
            <section
              aria-label="ملخص الفترة وأدوات التحكم"
              className="rounded-2xl border border-slate-200/85 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card px-4 sm:px-5 py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4"
            >
              {/* Start side: Day Switcher (Past / Current / Upcoming) + Period Title + Summary Counters */}
              <div className="space-y-2 min-w-0">
                {/* Exam Days Navigation Bar */}
                {examDays.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div
                      className="inline-flex items-center max-w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5"
                      role="group"
                      aria-label="التنقل بين أيام الاختبارات"
                    >
                      <button
                        type="button"
                        onClick={() => handleNavigateExamDay(-1)}
                        disabled={selectedDayIndex <= 0}
                        title="اليوم السابق"
                        aria-label="اليوم السابق"
                        className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>

                      <div className="relative flex items-center min-w-0">
                        <CalendarDays
                          className="w-3.5 h-3.5 text-slate-400 mr-1.5 pointer-events-none shrink-0"
                          aria-hidden="true"
                        />
                        <select
                          aria-label="اختيار يوم الاختبار"
                          value={selectedDayId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setBoardDayId(val === liveDayId ? null : val);
                          }}
                          className="min-w-0 max-w-full truncate bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 pl-2 pr-1 py-1 focus:outline-none cursor-pointer"
                        >
                          {examDays.map((d) => {
                            const meta = dayMetaByDayId.get(d.id);
                            const isToday = d.id === liveDayId;
                            const suffixParts: string[] = [];
                            if (isToday) suffixParts.push('اليوم');
                            if (d.closed) suffixParts.push('مغلق');
                            else if (meta && meta.savedCount > 0) suffixParts.push('محفوظ');
                            return (
                              <option
                                key={d.id}
                                value={d.id}
                                className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              >
                                {d.dayName}
                                {d.dateText ? ` (${d.dateText})` : ''}
                                {suffixParts.length > 0 ? ` — ${suffixParts.join(' · ')}` : ''}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleNavigateExamDay(1)}
                        disabled={selectedDayIndex === -1 || selectedDayIndex >= examDays.length - 1}
                        title="اليوم التالي"
                        aria-label="اليوم التالي"
                        className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                    </div>

                    {dayViewMode === 'live' ? (
                      <>
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-emerald-50/90 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-900/60 text-xs font-semibold">
                          اليوم الحالي
                        </span>
                        <button
                          type="button"
                          onClick={handleSaveAllDayArchive}
                          disabled={savingDayArchive || stats.total === 0}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 hover:border-slate-300 dark:hover:border-slate-600 disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          <Archive className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                          {savingDayArchive ? 'جاري الحفظ...' : 'حفظ يوم الاختبار'}
                        </button>
                      </>
                    ) : (
                      <>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-bold border ${
                            dayViewMode === 'past'
                              ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900/60'
                              : 'bg-[#0A2A66]/[0.06] dark:bg-[#0A2A66]/35 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/20 dark:border-[#2C5299]/60'
                          }`}
                        >
                          {dayViewMode === 'past' ? (
                            <>
                              <Archive className="w-3 h-3" />
                              أرشيف · يوم سابق
                            </>
                          ) : (
                            <>
                              <CalendarDays className="w-3 h-3" />
                              يوم قادم (مجدول)
                            </>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => setBoardDayId(null)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          العودة لليوم الحالي
                        </button>
                      </>
                    )}

                    {dayArchiveToast && (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-white text-xs font-bold ${
                          dayArchiveToast.tone === 'error' ? 'bg-red-700' : 'bg-emerald-600'
                        }`}
                      >
                        {dayArchiveToast.tone === 'error' ? (
                          <AlertTriangle className="w-3 h-3" />
                        ) : (
                          <Check className="w-3 h-3" />
                        )}
                        {dayArchiveToast.message}
                      </span>
                    )}
                  </div>
                )}

                {(() => {
                  const activeSch = boardSchedule ?? liveSchedule;
                  const subjectText =
                    activeSch.day.period1?.subject || activeSch.subject || 'الفترة الأولى';
                  return (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                        {activeSch.day.closed
                          ? `${activeSch.day.dayName}${activeSch.dateText ? ` (${activeSch.dateText})` : ''} — يوم مغلق (بدون اختبار)`
                          : dayViewMode !== 'live'
                            ? `${activeSch.day.dayName}${activeSch.dateText ? ` (${activeSch.dateText})` : ''} — ${subjectText}`
                            : activeSch.stage === CountdownStage.IDLE
                              ? `${activeSch.day.dayName}${activeSch.dateText ? ` (${activeSch.dateText})` : ''} — خارج وقت الاختبارات`
                              : `${activeSch.day.dayName}${activeSch.dateText ? ` (${activeSch.dateText})` : ''} — ${activeSch.periodLabel}${
                                  activeSch.periodNumber ? ` (${activeSch.subject})` : ''
                                }`}
                      </h1>

                      {stages.length > 1 && (
                        <span className="text-xs font-semibold text-[#0A2A66] dark:text-slate-200">
                          · {activeSch.stageName}
                        </span>
                      )}

                      {!activeSch.day.closed &&
                        (dayViewMode !== 'live' ? (
                          <span
                            className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300"
                            dir="ltr"
                          >
                            {activeSch.day.period1.startTime} – {activeSch.day.period1.endTime}
                          </span>
                        ) : (
                          activeSch.stage !== CountdownStage.IDLE && (
                            <span
                              className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300"
                              dir="ltr"
                            >
                              {activeSch.startTime} – {activeSch.endTime}
                            </span>
                          )
                        ))}

                      {dayViewMode === 'live' && activeSch.stage === CountdownStage.MIDPOINT && (
                        <span className="text-xs font-bold text-amber-700 dark:text-amber-400">
                          · منتصف الوقت
                        </span>
                      )}
                      {dayViewMode === 'live' && activeSch.stage === CountdownStage.FINISHED && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 dark:text-slate-300">
                          <BellRing className="w-3.5 h-3.5" />
                          انتهى الوقت
                        </span>
                      )}
                    </div>
                  );
                })()}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600 dark:text-slate-300">
                  {(
                    [
                      ['إجمالي اللجان', stats.total],
                      ['مستقرة', stats.normal],
                      ['طلبات تمت معالجتها', stats.resolvedCount],
                      ...(dayViewMode !== 'upcoming'
                        ? [['محفوظة', `${stats.savedCount}/${stats.total}`]]
                        : []),
                    ] as [string, string | number][]
                  ).map(([label, value]) => (
                    <span key={label}>
                      {label}:{' '}
                      <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {value}
                      </strong>
                    </span>
                  ))}
                </div>
              </div>

              {/* End side: Live Auto Clock & Remaining (or Day Archive / Upcoming Summary) + Utility Controls */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {dayViewMode === 'live' ? (
                  <div
                    className={`flex items-center gap-3.5 px-3.5 py-2 rounded-xl border ${
                      liveSchedule.stage === CountdownStage.FINISHED
                        ? 'bg-slate-100 dark:bg-slate-950/80 border-slate-300 dark:border-slate-700'
                        : liveSchedule.stage === CountdownStage.MIDPOINT
                          ? 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-200/90 dark:border-amber-900'
                          : 'bg-slate-50/90 dark:bg-slate-950/80 border-slate-200/80 dark:border-slate-800'
                    }`}
                  >
                    <div className="text-right">
                      <div className="text-xs text-slate-600 dark:text-slate-400 leading-none">
                        {liveSchedule.stage === CountdownStage.IDLE ||
                        liveSchedule.stage === CountdownStage.FINISHED
                          ? 'الحالة'
                          : `متبقي (${liveSchedule.periodLabel})`}
                      </div>
                      <div
                        dir={
                          liveSchedule.stage === CountdownStage.IDLE ||
                          liveSchedule.stage === CountdownStage.FINISHED
                            ? 'rtl'
                            : 'ltr'
                        }
                        className={`font-mono tabular-nums text-sm font-bold mt-0.5 ${
                          liveSchedule.stage === CountdownStage.IDLE
                            ? 'font-sans text-slate-600 dark:text-slate-300 font-semibold'
                            : liveSchedule.stage === CountdownStage.FINISHED
                              ? 'font-sans text-slate-700 dark:text-slate-200'
                              : liveSchedule.stage === CountdownStage.MIDPOINT
                                ? 'text-amber-700 dark:text-amber-300'
                                : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {liveSchedule.day.closed
                          ? 'بدون اختبار'
                          : liveSchedule.stage === CountdownStage.IDLE
                            ? 'خاملة'
                            : liveSchedule.stage === CountdownStage.FINISHED
                              ? 'انتهى الوقت'
                              : formatCompactRemaining(liveSchedule.remainingSeconds)}
                      </div>
                    </div>

                    <div className="hidden sm:block border-r border-slate-200 dark:border-slate-800 pr-2.5">
                      <div className="text-xs text-slate-600 dark:text-slate-400 leading-none">
                        {liveSchedule.isSimulated ? 'ساعة المعاينة' : 'الساعة الآن'}
                      </div>
                      <div
                        dir="ltr"
                        className="font-mono tabular-nums text-sm font-semibold text-slate-700 dark:text-slate-300 mt-0.5"
                      >
                        {liveSchedule.effectiveClockHHMMSS}
                      </div>
                    </div>

                    {liveSchedule.isSimulated && (
                      <button
                        type="button"
                        onClick={handleResetSimulationTime}
                        title="العودة للتوقيت التلقائي الحقيقي"
                        className="inline-flex items-center gap-1 min-h-[30px] px-2 py-1 text-xs font-bold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        تلقائي
                      </button>
                    )}
                  </div>
                ) : (
                  <div
                    className={`flex items-center gap-3 px-3 py-1.5 rounded-lg border ${
                      dayViewMode === 'past'
                        ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60'
                        : 'bg-[#0A2A66]/[0.05] dark:bg-[#0A2A66]/30 border-[#0A2A66]/20 dark:border-[#2C5299]/60'
                    }`}
                  >
                    <div className="text-right">
                      <div className="text-xs text-slate-600 dark:text-slate-400 leading-none">
                        {dayViewMode === 'past' ? 'وضع الأرشيف' : 'جدول اليوم القادم'}
                      </div>
                      <div
                        className={`text-xs font-bold mt-1 ${
                          dayViewMode === 'past'
                            ? 'text-amber-800 dark:text-amber-300'
                            : 'text-[#0A2A66] dark:text-slate-200'
                        }`}
                      >
                        {dayViewMode === 'past'
                          ? `${stats.savedCount}/${stats.total} لجنة محفوظة · ${stats.totalRequestsCount} طلب`
                          : boardSchedule?.day.closed
                            ? 'يوم مغلق (بدون اختبار)'
                            : `مجدول · ${boardSchedule?.day.period1.subject || 'فترة أولى'}`}
                      </div>
                    </div>
                  </div>
                )}

                {/* Audio Alert Toggle */}
                <button
                  type="button"
                  onClick={() => setSoundEnabled((v) => !v)}
                  title={soundEnabled ? 'التنبيه الصوتي مفعل' : 'التنبيه الصوتي مكتوم'}
                  aria-label={soundEnabled ? 'كتم التنبيه الصوتي' : 'تفعيل التنبيه الصوتي'}
                  className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                    soundEnabled
                      ? 'border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 hover:border-slate-300 dark:hover:bg-slate-800'
                      : 'border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950 text-slate-500'
                  }`}
                >
                  {soundEnabled ? (
                    <Volume2 className="w-4 h-4 text-[#0A2A66] dark:text-slate-200" />
                  ) : (
                    <VolumeX className="w-4 h-4" />
                  )}
                  <span className="hidden sm:inline">{soundEnabled ? 'الصوت مفعل' : 'صامت'}</span>
                </button>

                {/* Theme Switch */}
                <button
                  type="button"
                  onClick={() => setDarkMode((d) => !d)}
                  aria-label={darkMode ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}
                  className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 hover:border-slate-300 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>

                {/* Wallboard Fullscreen Mode */}
                <button
                  type="button"
                  onClick={handleToggleFullscreen}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 hover:border-slate-300 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {wallboardMode ? (
                    <>
                      <Minimize2 className="w-4 h-4" />
                      <span>إنهاء العرض</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-4 h-4" />
                      <span className="hidden sm:inline">شاشة العرض</span>
                    </>
                  )}
                </button>
              </div>
            </section>

            {/* Four headline numbers for the selected exam day */}
            {dayViewMode !== 'upcoming' && stats.total > 0 && (
              <section aria-label="الأرقام الرئيسية" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {(
                  [
                    dayViewMode === 'past'
                      ? ['طلبات اليوم', stats.totalRequestsCount, 'text-[#0A2A66] dark:text-white']
                      : ['لجان بها طلبات', stats.alerted, 'text-red-700 dark:text-red-400'],
                    ['طلاب غائبون', stats.absentCount, 'text-amber-700 dark:text-amber-400'],
                    [
                      'لجان لم تستلم الأسئلة',
                      stats.total - stats.papersReceivedCount,
                      'text-[#0A2A66] dark:text-white',
                    ],
                    [
                      'لجان لم تسلّم الأوراق',
                      stats.total - stats.papersReturnedCount,
                      'text-[#0A2A66] dark:text-white',
                    ],
                  ] as [string, number, string][]
                ).map(([label, value, tone]) => (
                  <div
                    key={label}
                    className="rounded-2xl border border-slate-200/85 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card px-4 py-3 sm:px-5 sm:py-4"
                  >
                    <p
                      className={`font-display tabular-nums font-bold leading-none ${
                        wallboardMode ? 'text-6xl' : 'text-4xl'
                      } ${value === 0 ? 'text-emerald-700 dark:text-emerald-400' : tone}`}
                    >
                      {value}
                    </p>
                    <p
                      className={`mt-2 font-semibold text-slate-700 dark:text-slate-200 ${
                        wallboardMode ? 'text-xl' : 'text-sm sm:text-base'
                      }`}
                    >
                      {label}
                    </p>
                  </div>
                ))}
              </section>
            )}

            {/* Live Exam Papers Pickup / Return Notifications Banner */}
            {dayViewMode === 'live' && paperNotices.length > 0 && (
              <section
                aria-label="إشعارات استلام وتسليم أوراق الاختبارات"
                aria-live="polite"
                className="space-y-2"
              >
                {paperNotices.map((notice) => {
                  const isReturned = notice.kind === 'returned';
                  return (
                    <div
                      key={notice.id}
                      role="status"
                      className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border shadow-sm transition-all ${
                        isReturned
                          ? 'bg-emerald-600 text-white border-emerald-700'
                          : 'bg-[#0A2A66] text-white border-[#0A2A66]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedCommitteeId(notice.committeeId)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-right cursor-pointer"
                      >
                        <span className="w-8 h-8 rounded-lg bg-white/15 inline-flex items-center justify-center shrink-0">
                          {isReturned ? (
                            <FileCheck2 className="w-4 h-4 animate-bounce" aria-hidden="true" />
                          ) : (
                            <FileInput className="w-4 h-4 animate-bounce" aria-hidden="true" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold truncate">
                            {isReturned
                              ? `تم تسليم أوراق الاختبار للكنترول — ${notice.committeeName}`
                              : `تم استلام أوراق الأسئلة — ${notice.committeeName}`}
                          </p>
                          <p className="text-xs text-white/90 truncate">
                            {notice.proctorName} · الساعة{' '}
                            <span dir="ltr" className="font-mono tabular-nums">
                              {formatTimeShort(notice.timestamp)}
                            </span>
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPaperNotices((curr) => curr.filter((item) => item.id !== notice.id))
                        }
                        aria-label="إغلاق الإشعار"
                        className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 inline-flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </section>
            )}

            {/* Unified Horizontal Sliding Filter & Sort Strip */}
            <div
              ref={boardFilterStripRef}
              className="flex items-center xl:justify-between gap-2.5 overflow-x-auto snap-x snap-proximity no-scrollbar py-0.5 px-0.5 max-w-full"
            >
              <div
                role="tablist"
                aria-label="تصفية اللجان"
                className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/65 dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 shrink-0"
              >
                {(
                  [
                    ['all', `الكل (${stats.total})`],
                    ['alerts', `بها طلبات (${stats.alerted})`],
                    ['normal', `مستقرة (${stats.normal})`],
                    [RequestType.ABSENCE, REQUEST_TYPE_META[RequestType.ABSENCE].shortLabel],
                    [
                      RequestType.EMERGENCY_EXIT,
                      REQUEST_TYPE_META[RequestType.EMERGENCY_EXIT].shortLabel,
                    ],
                    [
                      RequestType.URGENT_ATTENDANCE,
                      REQUEST_TYPE_META[RequestType.URGENT_ATTENDANCE].shortLabel,
                    ],
                    [RequestType.SUPPLIES, REQUEST_TYPE_META[RequestType.SUPPLIES].shortLabel],
                  ] as [BoardFilter, string][]
                ).map(([val, label]) => {
                  const active = boardFilter === val;
                  return (
                    <button
                      key={val}
                      ref={(el) => {
                        boardFilterBtnRefs.current[val] = el;
                      }}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setBoardFilter(val)}
                      className={`snap-center min-h-[36px] sm:min-h-[34px] px-3.5 py-1.5 text-xs rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? val === 'alerts' && stats.alerted > 0
                            ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white shadow-xs font-semibold'
                            : 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-[0_1px_2px_rgba(15,23,42,0.08)] font-semibold'
                          : 'text-slate-600 dark:text-slate-400 font-medium hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {stages.length > 1 && (
                  <select
                    aria-label="تصفية حسب المرحلة الدراسية"
                    value={stageFilter}
                    onChange={(e) => setStageFilter(e.target.value)}
                    className="snap-center h-[42px] sm:h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 surface-card cursor-pointer shrink-0 whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/20"
                  >
                    <option value="all">جميع المراحل ({stages.length})</option>
                    {stages.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => setPrioritizeAlerts((p) => !p)}
                  className="snap-center inline-flex items-center gap-1.5 min-h-[42px] sm:min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 surface-card hover:bg-slate-50 hover:border-slate-300 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" aria-hidden="true" />
                  {prioritizeAlerts ? 'الترتيب: اللجان الطارئة أولاً' : 'الترتيب: حسب رقم اللجنة'}
                </button>
                {wallboardMode && (
                  <button
                    type="button"
                    onClick={() => openQuickRequestForCommittee(undefined)}
                    className="snap-center inline-flex items-center gap-1.5 min-h-[42px] sm:min-h-[38px] px-4 py-1.5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] rounded-xl shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    تسجيل طلب
                  </button>
                )}
              </div>
            </div>

            {/* Single-Page Committees Grid */}
            {visibleCommittees.length === 0 ? (
              <div className="py-16 px-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-3">
                {stats.total === 0 ? (
                  <>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                      لا توجد لجان مضافة حالياً
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsSubTabTarget((prev) => ({
                          tab: 'committees_excel',
                          nonce: (prev?.nonce ?? 0) + 1,
                        }));
                        setActiveTab('settings');
                      }}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      إضافة اللجان من الإعدادات
                    </button>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                      لا توجد لجان تطابق التصفية المحددة
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setBoardFilter('all');
                        setStageFilter('all');
                      }}
                      className="text-xs font-semibold text-red-700 dark:text-red-400 hover:underline cursor-pointer"
                    >
                      عرض جميع اللجان
                    </button>
                  </>
                )}
              </div>
            ) : (
              <section
                aria-label="شبكة لجان الاختبارات"
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4"
              >
                {visibleCommittees.map((committee) => {
                  const committeeSchedule =
                    getBoardScheduleForCommittee(committee) ?? boardSchedule ?? liveSchedule;
                  return (
                    <CommitteeCard
                      key={committee.id}
                      committee={committee}
                      activeRequests={boardActiveRequestsByCommittee.get(committee.id) ?? []}
                      dayRequestsCount={boardRequestsByCommittee.get(committee.id)?.length ?? 0}
                      dayViewMode={dayViewMode}
                      completedAt={completedAtByCommitteeId.get(committee.id) ?? null}
                      schedule={committeeSchedule}
                      proctorDuty={
                        boardProctorByCommitteeId.get(committee.id) ??
                        resolveCommitteeProctorDuty(
                          state.session,
                          committee,
                          committeeSchedule,
                          state.teachers ?? [],
                          boardCommittees
                        )
                      }
                      paperHighlight={
                        dayViewMode === 'live' ? highlightedPaperCards[committee.id] ?? null : null
                      }
                      showStageLabel={stages.length > 1}
                      nowMs={nowMs}
                      wallboardMode={wallboardMode}
                      onSelect={(c) => setSelectedCommitteeId(c.id)}
                      onQuickRequest={(c) => openQuickRequestForCommittee(c)}
                      onAcknowledge={handleAcknowledgeRequest}
                      onResolveAll={handleResolveCommitteeAll}
                    />
                  );
                })}
              </section>
            )}
          </div>
        ) : activeTab === 'log' ? (
          <RequestsLogView
            requests={state.requests}
            committees={displayCommittees}
            session={state.session}
            examDays={examDays}
            liveDayId={liveDayId}
            nowMs={nowMs}
            onAcknowledge={handleAcknowledgeRequest}
            onResolve={handleResolveRequest}
            onNewRequest={() => openQuickRequestForCommittee(undefined)}
          />
        ) : activeTab === 'papers' ? (
          <ExamPapersTrackingView
            session={state.session}
            committees={state.committees}
            stages={stages}
            teachers={state.teachers ?? []}
            paperClasses={state.paperClasses ?? {}}
            paperTracking={state.paperTracking ?? {}}
            schedule={liveSchedule}
            onUpdatePaperClasses={updatePaperClasses}
            onUpdatePaperTracking={updatePaperTracking}
          />
        ) : activeTab === 'reports' ? (
          <ReportsView
            session={state.session}
            committees={state.committees}
            stages={stages}
            paperClasses={state.paperClasses ?? {}}
            paperTracking={state.paperTracking ?? {}}
            dayArchives={state.dayArchives ?? {}}
            liveDayId={liveDayId}
            onUpdateSession={updateSession}
          />
        ) : activeTab === 'settings' && !isScreenLink ? (
          <SettingsView
            initialSubTab={settingsSubTabTarget?.tab}
            initialSubTabNonce={settingsSubTabTarget?.nonce}
            session={state.session}
            committees={state.committees}
            sessionStages={stages}
            defaultStageId={state.session.activeStageId}
            teachers={state.teachers ?? []}
            paperClasses={state.paperClasses ?? {}}
            schedule={liveSchedule}
            schedulesByStageId={schedulesByStageId}
            onUpdateSession={updateSession}
            onCreateCommittee={createCommittee}
            onUpdateCommittee={updateCommittee}
            onDeleteCommittee={deleteCommittee}
            onClearOperationalData={clearAllOperationalData}
            onShowQr={handleShowSingleQr}
            onShowAllQr={handleShowAllQr}
            onOpenProctorView={handleOpenProctorView}
            onImportCommitteesStudents={importCommitteesStudents}
            onAutoDistributeCommittees={autoDistributeCommittees}
            onImportTeachers={importTeachers}
            onAddTeacher={addTeacher}
            onUpdateTeacher={updateTeacher}
            onDeleteTeacher={deleteTeacher}
          />
        ) : (() => {
          const activeProctorCommittee =
            displayCommittees.find((c) => c.id === proctorCommitteeId) ?? displayCommittees[0];
          const proctorSchedule =
            getScheduleForCommittee(activeProctorCommittee) ?? liveSchedule;
          return (
            <ProctorPortalView
              committees={displayCommittees}
              requests={liveDayRequests}
              selectedCommitteeId={proctorCommitteeId}
              lockedCommittee={false}
              schedule={proctorSchedule}
              proctorDuty={
                activeProctorCommittee
                  ? resolvedProctorByCommitteeId.get(activeProctorCommittee.id) ?? null
                  : null
              }
              nowMs={nowMs}
              onSelectCommittee={setProctorCommitteeId}
              onSubmitRequest={createRequest}
              onUpdateAttendance={updateAttendance}
              onAddStudent={addStudent}
              onUpdatePapers={updateCommitteePapers}
              onShowQr={isScreenLink ? undefined : handleShowSingleQr}
              onBackToControl={singleScreen ? undefined : () => setActiveTab('board')}
            />
          );
        })()}
      </main>

      {/* Subtle Official RCJY Footer (Desktop) */}
      {!wallboardMode && (
        <footer className="hidden lg:block border-t border-[#0A2A66]/10 dark:border-slate-800/80 bg-white/70 dark:bg-slate-900/50 print:hidden">
          <div className="max-w-[1480px] mx-auto px-6 py-3 flex items-center justify-between text-xs">
            <span className="font-display font-semibold text-[#7B3FF2] dark:text-violet-300">
              صناعة وحياة
            </span>
            <span
              dir="ltr"
              className="font-display font-medium text-[#7B3FF2] dark:text-violet-300"
            >
              RCJY.gov.sa
            </span>
          </div>
        </footer>
      )}

      {/* Mobile Thumb-Zone Bottom Tab Bar */}
      {!wallboardMode && !singleScreen && (
        <nav
          aria-label="التنقل السريع للجوال"
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-[#0A2A66]/10 dark:border-slate-800/80 shadow-[0_-2px_10px_rgba(10,42,102,0.05)] pb-safe print:hidden"
        >
          <div className="grid grid-cols-6 h-[62px]">
            {(
              [
                ['board', 'اللجان', LayoutGrid],
                ['log', 'السجل', ClipboardList],
                ['papers', 'الأوراق', FileCheck2],
                ['proctor', 'المعلم', Send],
                ['settings', 'الإعدادات', Settings],
                ['reports', 'التقارير', BarChart3],
              ] as const
            ).map(([tab, label, Icon]) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors cursor-pointer ${
                    active
                      ? 'text-[#0A2A66] dark:text-white font-bold'
                      : 'text-slate-600 dark:text-slate-300 font-medium'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 inset-x-4 h-[2.5px] rounded-b-full bg-[#0A2A66] dark:bg-[#5B80C4]"
                    />
                  )}
                  <div className="relative">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                    {tab === 'board' && liveAlertedCount > 0 && (
                      <span className="absolute -top-1.5 -left-2.5 min-w-[16px] h-4 px-1 rounded-full bg-red-700 text-white text-[10px] font-mono tabular-nums font-bold inline-flex items-center justify-center shadow-xs">
                        {liveAlertedCount}
                      </span>
                    )}
                  </div>
                  <span className="text-xs leading-none whitespace-nowrap">{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Committee Detail Drawer */}
      {(() => {
        const isBoardContext = activeTab === 'board';
        const drawerMode = isBoardContext ? dayViewMode : 'live';
        const drawerSchedule = isBoardContext
          ? getBoardScheduleForCommittee(selectedCommittee ?? undefined)
          : getScheduleForCommittee(selectedCommittee ?? undefined);
        const drawerDuty =
          state && selectedCommittee && drawerSchedule
            ? (isBoardContext
                ? boardProctorByCommitteeId.get(selectedCommittee.id)
                : resolvedProctorByCommitteeId.get(selectedCommittee.id)) ??
              resolveCommitteeProctorDuty(
                state.session,
                selectedCommittee,
                drawerSchedule,
                state.teachers ?? [],
                isBoardContext ? boardCommittees : state.committees
              )
            : null;
        const drawerDayLabel = drawerSchedule
          ? `${drawerSchedule.day.dayName}${drawerSchedule.dateText ? ` (${drawerSchedule.dateText})` : ''}`
          : undefined;
        return (
          <CommitteeDrawer
            committee={selectedCommittee}
            requests={selectedCommitteeRequests}
            schedule={drawerSchedule}
            proctorDuty={drawerDuty}
            dayViewMode={drawerMode}
            completedAt={
              selectedCommittee
                ? completedAtByCommitteeId.get(selectedCommittee.id) ?? null
                : null
            }
            dayLabel={drawerDayLabel}
            nowMs={nowMs}
            onClose={() => setSelectedCommitteeId(null)}
            onQuickRequest={(c) => {
              setSelectedCommitteeId(null);
              openQuickRequestForCommittee(c);
            }}
            onAcknowledge={handleAcknowledgeRequest}
            onResolve={handleResolveRequest}
            onShowQr={isScreenLink ? undefined : handleShowSingleQr}
            onOpenProctorView={isScreenLink ? undefined : handleOpenProctorView}
            onArchiveCommittee={
              drawerMode === 'live'
                ? (cid) =>
                    saveCommitteeDaySnapshot(cid, {
                      dayId: liveDayId,
                      markCompleted: true,
                    })
                : undefined
            }
          />
        );
      })()}

      {/* New Request Modal */}
      {state && (
        <NewRequestModal
          open={requestModalOpen}
          committees={displayCommittees}
          initialCommitteeId={requestModalCommitteeId}
          onClose={() => setRequestModalOpen(false)}
          onSubmit={createRequest}
        />
      )}

      {/* Scannable & Printable QR Code Modal */}
      {state && (
        <QrCodeModal
          committees={displayCommittees}
          mode={qrModalMode}
          selectedCommittee={
            qrSelectedCommittee
              ? displayCommittees.find((c) => c.id === qrSelectedCommittee.id) ?? qrSelectedCommittee
              : null
          }
          onClose={() => setQrModalMode(null)}
          onOpenTeacherScreen={handleOpenProctorView}
        />
      )}
    </div>
  );
}
