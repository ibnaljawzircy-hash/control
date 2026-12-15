import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  BellRing,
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
  Committee,
  CommitteeRequest,
  CountdownStage,
  REQUEST_TYPE_META,
  RequestStatus,
  RequestType,
} from './types/control';
import { useControlRoom } from './hooks/useControlRoom';
import { FIREBASE_AUTH_PROVIDERS_URL } from './firebase';
import {
  computeLiveScheduleState,
  formatCompactRemaining,
  getSessionStages,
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
import { CommitteeCard } from './components/CommitteeCard';
import { CommitteeDrawer } from './components/CommitteeDrawer';
import { NewRequestModal } from './components/NewRequestModal';
import { RequestsLogView } from './components/RequestsLogView';
import { ExamPapersTrackingView } from './components/ExamPapersTrackingView';
import { ProctorPortalView } from './components/ProctorPortalView';
import { SettingsSubTab, SettingsView } from './components/SettingsView';
import { QrCodeModal } from './components/QrCodeModal';

type ActiveTab = 'board' | 'log' | 'papers' | 'proctor' | 'settings';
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

  const [activeTab, setActiveTab] = useState<ActiveTab>(
    initialProctorParam ? 'proctor' : 'board'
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

  const {
    state,
    loading,
    error,
    anonymousAuthDisabled,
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
  } = useControlRoom(soundEnabled);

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

  // Keep proctorCommitteeId & selectedCommitteeId valid if a committee is deleted or replaced
  useEffect(() => {
    if (!state || state.committees.length === 0) {
      if (selectedCommitteeId) setSelectedCommitteeId(null);
      return;
    }
    if (!state.committees.some((c) => c.id === proctorCommitteeId)) {
      setProctorCommitteeId(state.committees[0].id);
    }
    if (selectedCommitteeId && !state.committees.some((c) => c.id === selectedCommitteeId)) {
      setSelectedCommitteeId(null);
    }
  }, [state?.committees, proctorCommitteeId, selectedCommitteeId]);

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

  // Resolve each committee's active proctor directly from proctorSchedule + teachers table
  const resolvedProctorByCommitteeId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof resolveCommitteeProctorDuty>>();
    if (!state || !liveSchedule) return map;
    const teachersList = state.teachers ?? [];
    for (const c of state.committees) {
      const stId = c.stageId || state.session.activeStageId;
      const sch = schedulesByStageId.get(stId) ?? liveSchedule;
      map.set(
        c.id,
        resolveCommitteeProctorDuty(state.session, c, sch, teachersList, state.committees)
      );
    }
    return map;
  }, [state, schedulesByStageId, liveSchedule]);

  // Display-enriched committees with live resolved proctor names (used in dropdowns, logs, and QR cards)
  const displayCommittees = useMemo(() => {
    if (!state) return [];
    return state.committees.map((c) => {
      const duty = resolvedProctorByCommitteeId.get(c.id);
      if (!duty || duty.proctorName === c.proctorName) return c;
      return { ...c, proctorName: duty.proctorName };
    });
  }, [state, resolvedProctorByCommitteeId]);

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

  // Detect live exam paper pickup (استلام الأسئلة) & return (تسليم الأوراق للكنترول) from teachers
  useEffect(() => {
    if (!state) return;

    if (prevPapersMapRef.current === null) {
      prevPapersMapRef.current = new Map(
        state.committees.map((c) => [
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

    for (const c of state.committees) {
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
      state.committees.map((c) => [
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
  }, [state?.committees, resolvedProctorByCommitteeId, soundEnabled, lockedProctorMode]);

  // Map active requests per committee
  const activeRequestsByCommittee = useMemo(() => {
    const map = new Map<string, CommitteeRequest[]>();
    if (!state) return map;
    for (const req of state.requests) {
      if (req.status === RequestStatus.RESOLVED) continue;
      const list = map.get(req.committeeId) ?? [];
      list.push(req);
      map.set(req.committeeId, list);
    }
    return map;
  }, [state]);

  // Dashboard summary metrics
  const stats = useMemo(() => {
    if (!state) {
      return {
        total: 0,
        alerted: 0,
        normal: 0,
        activeRequestsCount: 0,
        resolvedCount: 0,
        papersReceivedCount: 0,
        papersReturnedCount: 0,
      };
    }
    const alerted = state.committees.filter(
      (c) => (activeRequestsByCommittee.get(c.id)?.length ?? 0) > 0
    ).length;
    const activeRequestsCount = state.requests.filter(
      (r) => r.status !== RequestStatus.RESOLVED
    ).length;
    const resolvedCount = state.requests.filter(
      (r) => r.status === RequestStatus.RESOLVED
    ).length;
    const papersReceivedCount = state.committees.filter((c) => Boolean(c.papersReceivedAt)).length;
    const papersReturnedCount = state.committees.filter((c) => Boolean(c.papersReturnedAt)).length;

    return {
      total: state.committees.length,
      alerted,
      normal: state.committees.length - alerted,
      activeRequestsCount,
      resolvedCount,
      papersReceivedCount,
      papersReturnedCount,
    };
  }, [state, activeRequestsByCommittee]);

  // Filtered and sorted committees for the single-page board
  const visibleCommittees = useMemo(() => {
    if (!state) return [];
    const defaultStage = state.session.activeStageId || stages[0]?.id;
    const filtered = state.committees.filter((c) => {
      if (stageFilter !== 'all') {
        const cStage = c.stageId || defaultStage;
        if (cStage !== stageFilter) return false;
      }
      const reqs = activeRequestsByCommittee.get(c.id) ?? [];
      if (boardFilter === 'all') return true;
      if (boardFilter === 'alerts') return reqs.length > 0;
      if (boardFilter === 'normal') return reqs.length === 0;
      return reqs.some((r) => r.type === boardFilter);
    });

    if (!prioritizeAlerts) {
      return [...filtered].sort((a, b) => a.number - b.number);
    }

    return [...filtered].sort((a, b) => {
      const aReqs = activeRequestsByCommittee.get(a.id) ?? [];
      const bReqs = activeRequestsByCommittee.get(b.id) ?? [];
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
  }, [state, stages, stageFilter, activeRequestsByCommittee, boardFilter, prioritizeAlerts]);

  const selectedCommittee: Committee | null = useMemo(() => {
    if (!state || !selectedCommitteeId) return null;
    return state.committees.find((c) => c.id === selectedCommitteeId) ?? null;
  }, [state, selectedCommitteeId]);

  const selectedCommitteeRequests = useMemo(() => {
    if (!state || !selectedCommitteeId) return [];
    return state.requests.filter((r) => r.committeeId === selectedCommitteeId);
  }, [state, selectedCommitteeId]);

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
    setActiveTab('board');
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

  // Dedicated tab-free screen when teacher scans room QR code (?teacher=ID) or opens from barcode
  if (lockedProctorMode) {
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
                ? 'يلزم تفعيل الدخول المجهول (Anonymous) في Firebase'
                : 'تعذر تحميل بيانات اللجنة'}
            </p>
            {error && <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{error}</p>}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {anonymousAuthDisabled && (
                <a
                  href={FIREBASE_AUTH_PROVIDERS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-red-700 hover:bg-red-800 rounded-lg"
                >
                  فتح إعدادات Firebase للتفعيل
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
            requests={state.requests}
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
            onShowQr={handleShowSingleQr}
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
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar — Clean 3-Zone Contract on Desktop, Compact 2-Slot Bar on Mobile */}
      {!wallboardMode && (
        <header className="relative z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 print:hidden">
          <div className="max-w-[1480px] mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-4 md:gap-8">
            {/* Zone 1: Single-line Brand Wordmark */}
            <button
              type="button"
              onClick={() => setActiveTab('board')}
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 rounded"
            >
              كنترول الاختبارات
            </button>

            {/* Zone 2: Clean Single-Line Navigation Links (Desktop) */}
            <nav
              aria-label="التنقل الرئيسي"
              className="hidden md:flex items-center gap-4 lg:gap-6"
            >
              {(
                [
                  ['board', 'شاشة اللجان'],
                  ['log', 'سجل الطلبات'],
                  ['papers', 'سجل سير أوراق الاختبارات'],
                  ['proctor', 'شاشة المعلم'],
                  ['settings', 'الإعدادات'],
                ] as const
              ).map(([tab, label]) => {
                const isActive = activeTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    className={`relative py-5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'text-slate-950 dark:text-white font-semibold'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {label}
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-0.5 bg-red-700 dark:bg-red-500"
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
            : 'max-w-[1480px] px-4 sm:px-6 py-4 sm:py-5 pb-24 md:pb-6'
        }`}
      >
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
                ? 'خطوة أخيرة: تفعيل الدخول المجهول (Anonymous) في Firebase'
                : 'تعذر تحميل بيانات اللجان'}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {anonymousAuthDisabled
                ? 'لتعمل المنصة مباشرة على Vercel وجوالات المعلمين بدون أي صفحة تسجيل دخول، افتح Authentication → Sign-in method في Firebase وفعّل خيار «مجهول / Anonymous» ثم اضغط حفظ.'
                : error}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {anonymousAuthDisabled && (
                <a
                  href={FIREBASE_AUTH_PROVIDERS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-red-700 hover:bg-red-800 rounded-lg"
                >
                  فتح لوحة Firebase للتفعيل
                </a>
              )}
              <button
                type="button"
                onClick={refetch}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg cursor-pointer"
              >
                {anonymousAuthDisabled ? 'إعادة المحاولة بعد التفعيل' : 'إعادة المحاولة'}
              </button>
            </div>
          </div>
        ) : activeTab === 'board' ? (
          <div className="space-y-4">
            {/* Compact Control Room Strip (Auto Schedule Status + Summary Metrics + Operational Controls) */}
            <section
              aria-label="ملخص الفترة وأدوات التحكم"
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-4"
            >
              {/* Start side: Live Period Title + Summary Counters */}
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                    {liveSchedule.day.closed
                      ? `${liveSchedule.day.dayName}${liveSchedule.dateText ? ` (${liveSchedule.dateText})` : ''} — يوم مغلق (بدون اختبار)`
                      : liveSchedule.stage === CountdownStage.IDLE
                        ? `${liveSchedule.day.dayName}${liveSchedule.dateText ? ` (${liveSchedule.dateText})` : ''} — خارج وقت الاختبارات`
                        : `${liveSchedule.day.dayName}${liveSchedule.dateText ? ` (${liveSchedule.dateText})` : ''} — ${liveSchedule.periodLabel}${
                            liveSchedule.periodNumber ? ` (${liveSchedule.subject})` : ''
                          }`}
                  </h1>

                  {stages.length > 1 && (
                    <span className="text-xs font-semibold text-red-700 dark:text-red-400">
                      · {liveSchedule.stageName}
                    </span>
                  )}

                  {liveSchedule.stage !== CountdownStage.IDLE && (
                    <span
                      className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400"
                      dir="ltr"
                    >
                      {liveSchedule.startTime} – {liveSchedule.endTime}
                    </span>
                  )}

                  {liveSchedule.stage === CountdownStage.MIDPOINT && (
                    <span className="text-xs font-bold text-amber-700 dark:text-amber-400">
                      · منتصف الوقت
                    </span>
                  )}
                  {liveSchedule.stage === CountdownStage.FINISHED && (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 dark:text-rose-400">
                      <BellRing className="w-3.5 h-3.5" />
                      انتهى الوقت
                    </span>
                  )}
                </div>

                {/* Unboxed tabular summary metrics separated by · */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                  <span>
                    إجمالي اللجان:{' '}
                    <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {stats.total}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    لجان مستقرة:{' '}
                    <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {stats.normal}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      stats.alerted > 0
                        ? 'text-red-700 dark:text-red-400 font-bold'
                        : 'text-slate-600 dark:text-slate-400'
                    }
                  >
                    {stats.alerted > 0 && (
                      <AlertTriangle
                        className="w-3.5 h-3.5 inline ml-1 align-text-bottom"
                        aria-hidden="true"
                      />
                    )}
                    لجان بها طلبات:{' '}
                    <strong className="font-mono tabular-nums">{stats.alerted}</strong>
                    {stats.activeRequestsCount > stats.alerted && (
                      <span className="font-normal">
                        {' '}
                        ({stats.activeRequestsCount} طلب نشط)
                      </span>
                    )}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    تمت معالجتها:{' '}
                    <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {stats.resolvedCount}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    استلام الأسئلة:{' '}
                    <strong
                      className={`font-mono tabular-nums ${
                        stats.papersReceivedCount > 0
                          ? 'text-blue-700 dark:text-blue-400'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {stats.papersReceivedCount}/{stats.total}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    تسليم للكنترول:{' '}
                    <strong
                      className={`font-mono tabular-nums ${
                        stats.papersReturnedCount > 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {stats.papersReturnedCount}/{stats.total}
                    </strong>
                  </span>
                </div>
              </div>

              {/* End side: Live Auto Clock & Remaining + Utility Controls */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div
                  className={`flex items-center gap-3 px-3 py-1.5 rounded-lg border ${
                    liveSchedule.stage === CountdownStage.FINISHED
                      ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900'
                      : liveSchedule.stage === CountdownStage.MIDPOINT
                        ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="text-right">
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-none">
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
                          ? 'font-sans text-slate-500 dark:text-slate-400 font-semibold'
                          : liveSchedule.stage === CountdownStage.FINISHED
                            ? 'font-sans text-rose-700 dark:text-rose-300'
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
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-none">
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
                      onClick={() =>
                        updateSession({ simulationTime: null, simulationStartedAt: null })
                      }
                      title="العودة للتوقيت التلقائي الحقيقي"
                      className="inline-flex items-center gap-1 min-h-[30px] px-2 py-1 text-[11px] font-bold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      تلقائي
                    </button>
                  )}
                </div>

                {/* Audio Alert Toggle */}
                <button
                  type="button"
                  onClick={() => setSoundEnabled((v) => !v)}
                  title={soundEnabled ? 'التنبيه الصوتي مفعل' : 'التنبيه الصوتي مكتوم'}
                  aria-label={soundEnabled ? 'كتم التنبيه الصوتي' : 'تفعيل التنبيه الصوتي'}
                  className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    soundEnabled
                      ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 text-slate-500'
                  }`}
                >
                  {soundEnabled ? (
                    <Volume2 className="w-4 h-4 text-red-700 dark:text-red-400" />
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
                  className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>

                {/* Wallboard Fullscreen Mode */}
                <button
                  type="button"
                  onClick={handleToggleFullscreen}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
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

            {/* Live Exam Papers Pickup / Return Notifications Banner */}
            {paperNotices.length > 0 && (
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
                          : 'bg-blue-600 text-white border-blue-700'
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
                          <p className="text-[11px] text-white/90 truncate">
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
              className="flex items-center xl:justify-between gap-2 overflow-x-auto snap-x snap-proximity no-scrollbar py-0.5 px-0.5 max-w-full"
            >
              <div
                role="tablist"
                aria-label="تصفية اللجان"
                className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/60 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shrink-0"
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
                      className={`snap-center min-h-[36px] sm:min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? val === 'alerts' && stats.alerted > 0
                            ? 'bg-red-700 text-white shadow-xs font-semibold'
                            : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {stages.length > 1 && (
                  <select
                    aria-label="تصفية حسب المرحلة الدراسية"
                    value={stageFilter}
                    onChange={(e) => setStageFilter(e.target.value)}
                    className="snap-center h-[42px] sm:h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 cursor-pointer shrink-0 whitespace-nowrap"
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
                  className="snap-center inline-flex items-center gap-1.5 min-h-[42px] sm:min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                  {prioritizeAlerts ? 'الترتيب: اللجان الطارئة أولاً' : 'الترتيب: حسب رقم اللجنة'}
                </button>
                {wallboardMode && (
                  <button
                    type="button"
                    onClick={() => openQuickRequestForCommittee(undefined)}
                    className="snap-center inline-flex items-center gap-1.5 min-h-[42px] sm:min-h-[38px] px-3.5 py-1.5 text-xs font-bold text-white bg-red-700 hover:bg-red-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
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
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer"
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
                  const committeeSchedule = getScheduleForCommittee(committee) ?? liveSchedule;
                  return (
                    <CommitteeCard
                      key={committee.id}
                      committee={committee}
                      activeRequests={activeRequestsByCommittee.get(committee.id) ?? []}
                      schedule={committeeSchedule}
                      proctorDuty={
                        resolvedProctorByCommitteeId.get(committee.id) ??
                        resolveCommitteeProctorDuty(
                          state.session,
                          committee,
                          committeeSchedule,
                          state.teachers ?? [],
                          state.committees
                        )
                      }
                      paperHighlight={highlightedPaperCards[committee.id] ?? null}
                      showStageLabel={stages.length > 1}
                      nowMs={nowMs}
                      wallboardMode={wallboardMode}
                      onSelect={(c) => setSelectedCommitteeId(c.id)}
                      onQuickRequest={(c) => openQuickRequestForCommittee(c)}
                      onAcknowledge={(reqId) =>
                        updateRequestStatus(reqId, RequestStatus.IN_PROGRESS, 'الكنترول المركزي')
                      }
                      onResolveAll={(cid) => resolveCommitteeRequests(cid, 'الكنترول المركزي')}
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
            nowMs={nowMs}
            onAcknowledge={(reqId) =>
              updateRequestStatus(reqId, RequestStatus.IN_PROGRESS, 'الكنترول المركزي')
            }
            onResolve={(reqId) =>
              updateRequestStatus(reqId, RequestStatus.RESOLVED, 'الكنترول المركزي')
            }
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
        ) : activeTab === 'settings' ? (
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
              requests={state.requests}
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
              onShowQr={handleShowSingleQr}
              onBackToControl={() => setActiveTab('board')}
            />
          );
        })()}
      </main>

      {/* Mobile Thumb-Zone Bottom Tab Bar */}
      {!wallboardMode && (
        <nav
          aria-label="التنقل السريع للجوال"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe print:hidden"
        >
          <div className="grid grid-cols-5 h-[60px]">
            {(
              [
                ['board', 'اللجان', LayoutGrid],
                ['log', 'السجل', ClipboardList],
                ['papers', 'الأوراق', FileCheck2],
                ['proctor', 'المعلم', Send],
                ['settings', 'الإعدادات', Settings],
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
                      ? 'text-red-700 dark:text-red-400 font-bold'
                      : 'text-slate-500 dark:text-slate-400 font-medium'
                  }`}
                >
                  <div className="relative">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                    {tab === 'board' && stats.alerted > 0 && (
                      <span className="absolute -top-1.5 -left-2.5 min-w-[16px] h-4 px-1 rounded-full bg-red-700 text-white text-[10px] font-mono tabular-nums font-bold inline-flex items-center justify-center">
                        {stats.alerted}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] leading-none whitespace-nowrap">{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Committee Detail Drawer */}
      {(() => {
        const drawerSchedule = getScheduleForCommittee(selectedCommittee ?? undefined);
        const drawerDuty =
          state && selectedCommittee && drawerSchedule
            ? resolvedProctorByCommitteeId.get(selectedCommittee.id) ??
              resolveCommitteeProctorDuty(
                state.session,
                selectedCommittee,
                drawerSchedule,
                state.teachers ?? [],
                state.committees
              )
            : null;
        return (
          <CommitteeDrawer
            committee={selectedCommittee}
            requests={selectedCommitteeRequests}
            schedule={drawerSchedule}
            proctorDuty={drawerDuty}
            nowMs={nowMs}
        onClose={() => setSelectedCommitteeId(null)}
        onQuickRequest={(c) => {
          setSelectedCommitteeId(null);
          openQuickRequestForCommittee(c);
        }}
        onAcknowledge={(reqId) =>
          updateRequestStatus(reqId, RequestStatus.IN_PROGRESS, 'الكنترول المركزي')
        }
        onResolve={(reqId) =>
          updateRequestStatus(reqId, RequestStatus.RESOLVED, 'الكنترول المركزي')
        }
        onShowQr={handleShowSingleQr}
        onOpenProctorView={handleOpenProctorView}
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
