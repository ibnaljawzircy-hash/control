import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  GraduationCap,
  MapPin,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Save,
  Shuffle,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  Committee,
  CommitteeProctorDuty,
  DEFAULT_EXAM_DAYS,
  DEFAULT_MORNING_BLOCKS,
  ExamSession,
  StageSchedule,
  TeacherRecord,
} from '../types/control';
import { CommitteeInput } from '../hooks/useControlRoom';
import {
  AutoDistributionResult,
  canonicalGradeLabel,
  DistributableStudentInput,
  inferStageBucketFromStudent,
} from '../utils/distribution';
import {
  computeDateFromSunday,
  getDefaultSundayISO,
  getSchoolDayOffset,
  isRealProctorName,
  LiveScheduleState,
  resolveCommitteeProctorDuty,
  resolveScheduledPeriodForDisplay,
} from '../utils/schedule';
import { RCJY_LOGO_URL } from '../utils/rcjyBrand';
import { AutoDistributeCommitteesCard } from './AutoDistributeCommitteesCard';
import { getTeacherAccessUrl } from '../utils/accessLinks';
import { parseLatinInt } from '../utils/digits';
import { copyTextToClipboard } from '../utils/clipboard';
import { formatActionError } from '../utils/errorFormat';

interface GradeRangeSummary {
  grade: string;
  count: number;
  rangeText: string;
  firstName: string;
  lastName: string;
  rank: number;
}

function buildCommitteeGradeBreakdown(committee: Committee): GradeRangeSummary[] {
  if (!committee.students || committee.students.length === 0) return [];
  const stageKey =
    committee.stageId === 'stage-middle' ? 'stage-middle' : 'stage-elementary';
  const groups = new Map<
    string,
    { label: string; rank: number; names: string[] }
  >();

  for (const s of committee.students) {
    const bucketStage = inferStageBucketFromStudent(s.grade, stageKey);
    const { label, rank } = canonicalGradeLabel(s.grade, bucketStage);
    const existing = groups.get(label);
    if (existing) {
      existing.names.push(s.name);
    } else {
      groups.set(label, { label, rank, names: [s.name] });
    }
  }

  return Array.from(groups.values())
    .sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label, 'ar'))
    .map((g) => {
      const sortedNames = [...g.names].sort((a, b) => a.localeCompare(b, 'ar'));
      const firstName = sortedNames[0] || '';
      const lastName = sortedNames[sortedNames.length - 1] || '';
      const firstChar = firstName.trim().charAt(0);
      const lastChar = lastName.trim().charAt(0);
      const rangeText =
        firstChar && lastChar
          ? firstChar === lastChar
            ? firstChar
            : `${firstChar}–${lastChar}`
          : '';
      return {
        grade: g.label,
        count: sortedNames.length,
        rangeText,
        firstName,
        lastName,
        rank: g.rank,
      };
    });
}

interface CommitteesManagerViewProps {
  session: ExamSession;
  committees: Committee[];
  stages: StageSchedule[];
  defaultStageId: string;
  teachers?: TeacherRecord[];
  schedule: LiveScheduleState;
  schedulesByStageId: Map<string, LiveScheduleState>;
  onUpdateSession: (patch: Partial<ExamSession>) => Promise<unknown>;
  onCreate: (input: CommitteeInput) => Promise<unknown>;
  onUpdate: (id: string, input: Partial<CommitteeInput>) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
  onClearOperationalData?: () => Promise<{
    deletedRequestsCount: number;
    deletedArchivesCount: number;
    deletedPaperTrackingCount: number;
    resetCommitteesCount: number;
  }>;
  onAutoDistributeCommittees?: (input: {
    elementaryCount: number;
    middleCount: number;
    rows?: DistributableStudentInput[];
  }) => Promise<{ committees: Committee[]; distribution: AutoDistributionResult }>;
  onShowQr: (committee: Committee) => void;
  onShowAllQr: () => void;
  onOpenProctorView: (committeeId: string) => void;
  onJumpToSetupTools?: () => void;
  setupToolsOpen?: boolean;
  topSlot?: React.ReactNode;
  renderTopSlot?: (actionsBelowGenerate: React.ReactNode) => React.ReactNode;
}

const STAGE_SUGGESTIONS = ['المرحلة الثانوية', 'الطفولة المبكرة', 'مسار تحفيظ القرآن'];

export function CommitteesManagerView({
  session,
  committees,
  stages,
  defaultStageId,
  teachers = [],
  schedule,
  schedulesByStageId,
  onUpdateSession,
  onCreate,
  onUpdate,
  onDelete,
  onClearOperationalData,
  onAutoDistributeCommittees,
  onShowQr,
  onShowAllQr,
  onOpenProctorView,
  onJumpToSetupTools,
  setupToolsOpen,
  topSlot,
  renderTopSlot,
}: CommitteesManagerViewProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showAutoDistribute, setShowAutoDistribute] = useState(false);
  const [printCommittee, setPrintCommittee] = useState<Committee | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearingData, setClearingData] = useState(false);

  // Stage filter & add/delete stage state
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [showAddStage, setShowAddStage] = useState(false);
  const [newStageName, setNewStageName] = useState('');
  const [copyFromStageId, setCopyFromStageId] = useState<string>(
    defaultStageId || stages[0]?.id || 'stage-elementary'
  );
  const [savingStage, setSavingStage] = useState(false);
  const [confirmDeleteStageId, setConfirmDeleteStageId] = useState<string | null>(null);

  // Add committee inline form state
  const [showAddCommittee, setShowAddCommittee] = useState(false);
  const [newCommitteeNumber, setNewCommitteeNumber] = useState<number>(1);
  const [newCommitteeName, setNewCommitteeName] = useState('');
  const [newCommitteeRoom, setNewCommitteeRoom] = useState('');
  const [newCommitteeFloor, setNewCommitteeFloor] = useState('');
  const [newCommitteeProctor, setNewCommitteeProctor] = useState('');
  const [newCommitteeStageId, setNewCommitteeStageId] = useState<string>(
    defaultStageId || stages[0]?.id || 'stage-elementary'
  );
  const [creatingCommittee, setCreatingCommittee] = useState(false);

  // Inline row editing, quick location editing, quick proctor editing, QR copy, and delete state
  const [editingCommitteeId, setEditingCommitteeId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editRoom, setEditRoom] = useState('');
  const [editFloor, setEditFloor] = useState('');
  const [editProctor, setEditProctor] = useState('');
  const [editStageId, setEditStageId] = useState('');
  const [editingLocationId, setEditingLocationId] = useState<string | null>(null);
  const [quickRoom, setQuickRoom] = useState('');
  const [quickFloor, setQuickFloor] = useState('');
  const [editingCustomProctorId, setEditingCustomProctorId] = useState<string | null>(null);
  const [customProctorDraft, setCustomProctorDraft] = useState('');
  const [busyCommitteeId, setBusyCommitteeId] = useState<string | null>(null);
  const [confirmDeleteCommitteeId, setConfirmDeleteCommitteeId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setErrorMsg(null);
    setNotice(msg);
    window.setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 4500);
  };

  const sortedCommittees = useMemo(
    () => [...committees].sort((a, b) => a.number - b.number),
    [committees]
  );

  const activeStageId = defaultStageId || stages[0]?.id || 'stage-elementary';

  const stageCommitteeCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of committees) {
      const stId = c.stageId || activeStageId;
      map.set(stId, (map.get(stId) ?? 0) + 1);
    }
    return map;
  }, [committees, activeStageId]);

  const visibleCommittees = useMemo(() => {
    if (stageFilter === 'all') return sortedCommittees;
    return sortedCommittees.filter((c) => (c.stageId || activeStageId) === stageFilter);
  }, [sortedCommittees, stageFilter, activeStageId]);

  const sortedTeachers = useMemo(() => {
    const seen = new Set<string>();
    const list: TeacherRecord[] = [];
    for (const t of teachers) {
      const cleaned = t.name.trim();
      if (!cleaned || seen.has(cleaned)) continue;
      seen.add(cleaned);
      list.push({ ...t, name: cleaned });
    }
    return list.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [teachers]);

  const resolvedProctorByCommitteeId = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of committees) {
      const stId = c.stageId || activeStageId || stages[0]?.id || 'stage-elementary';
      const sch = schedulesByStageId.get(stId) ?? schedule;
      const duty = resolveCommitteeProctorDuty(session, c, sch, teachers, committees);
      map.set(c.id, isRealProctorName(duty.proctorName) ? duty.proctorName.trim() : '');
    }
    return map;
  }, [committees, activeStageId, stages, schedulesByStageId, schedule, session, teachers]);

  const assignedCommitteeByTeacherName = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const c of sortedCommittees) {
      const name = resolvedProctorByCommitteeId.get(c.id);
      if (!name) continue;
      const existing = map.get(name);
      if (existing) existing.push(c.name);
      else map.set(name, [c.name]);
    }
    return map;
  }, [sortedCommittees, resolvedProctorByCommitteeId]);

  const getInheritedScheduleInfo = (stageId?: string) => {
    const targetId = stageId || activeStageId || stages[0]?.id;
    const live = schedulesByStageId.get(targetId) ?? schedule;
    return resolveScheduledPeriodForDisplay(live);
  };

  const getStatusToneClass = (
    tone: ReturnType<typeof resolveScheduledPeriodForDisplay>['tone']
  ) => {
    switch (tone) {
      case 'running':
        return 'text-emerald-700 dark:text-emerald-400';
      case 'midpoint':
        return 'text-amber-700 dark:text-amber-400';
      case 'break':
        return 'text-amber-700 dark:text-amber-400';
      case 'finished':
        return 'text-rose-700 dark:text-rose-400';
      case 'closed':
        return 'text-slate-500 dark:text-slate-400';
      default:
        return 'text-slate-500 dark:text-slate-400';
    }
  };

  const persistStages = async (nextStages: StageSchedule[], nextActiveStageId: string) => {
    const sundayIso = session.weekStartDate || getDefaultSundayISO();
    const datedStages = nextStages.map((st) => ({
      ...st,
      scheduleDays: st.scheduleDays.map((d, idx) => {
        const offset = Number.isFinite(d.weekdayIndex) ? d.weekdayIndex : getSchoolDayOffset(idx);
        const computed = computeDateFromSunday(sundayIso, offset);
        return computed ? { ...d, dateLabel: `${d.dayName} ${computed.hijri}` } : d;
      }),
    }));
    const activeSt = datedStages.find((s) => s.id === nextActiveStageId) ?? datedStages[0];
    await onUpdateSession({
      activeStageId: activeSt.id,
      stages: datedStages,
      morningBlocks: activeSt.morningBlocks,
      scheduleDays: activeSt.scheduleDays,
    });
  };

  const handleAddStage = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = newStageName.trim();
    if (!cleanedName) return;

    const templateSource = stages.find((s) => s.id === copyFromStageId) ?? stages[0];
    const newId = `stage-${Date.now().toString(36)}`;
    const createdStage: StageSchedule = {
      id: newId,
      name: cleanedName,
      morningBlocks: templateSource
        ? templateSource.morningBlocks.map((b) => ({ ...b }))
        : DEFAULT_MORNING_BLOCKS.map((b) => ({ ...b })),
      scheduleDays: templateSource
        ? templateSource.scheduleDays.map((d) => ({
            ...d,
            period1: { ...d.period1 },
            period2: { ...d.period2 },
          }))
        : DEFAULT_EXAM_DAYS.map((d) => ({
            ...d,
            period1: { ...d.period1 },
            period2: { ...d.period2 },
          })),
    };

    setSavingStage(true);
    setErrorMsg(null);
    try {
      await persistStages([...stages, createdStage], activeStageId);
      setNewStageName('');
      setShowAddStage(false);
      showToast(`تمت إضافة «${cleanedName}» بنجاح وأُدرج جدولها في إعدادات الجدول الأسبوعي.`);
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر إضافة المرحلة'));
    } finally {
      setSavingStage(false);
    }
  };

  const handleDeleteStage = async (stageId: string) => {
    if (stages.length <= 1) return;
    const target = stages.find((s) => s.id === stageId);
    const nextStages = stages.filter((s) => s.id !== stageId);
    const nextActive = activeStageId === stageId ? nextStages[0].id : activeStageId;
    setSavingStage(true);
    setErrorMsg(null);
    try {
      await persistStages(nextStages, nextActive);
      if (stageFilter === stageId) setStageFilter('all');
      setConfirmDeleteStageId(null);
      showToast(`تم حذف «${target?.name ?? 'المرحلة'}» ونقل لجانها تلقائياً للمرحلة الافتراضية.`);
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر حذف المرحلة'));
    } finally {
      setSavingStage(false);
    }
  };

  const openAddCommitteeForm = () => {
    const nextNum = committees.reduce((max, c) => Math.max(max, c.number), 0) + 1;
    setNewCommitteeNumber(nextNum);
    setNewCommitteeName(`لجنة ${nextNum}`);
    setNewCommitteeRoom('');
    setNewCommitteeFloor('');
    setNewCommitteeProctor('');
    setNewCommitteeStageId(
      stageFilter !== 'all' ? stageFilter : stages[0]?.id || activeStageId || 'stage-elementary'
    );
    setShowAddCommittee(true);
    setShowAddStage(false);
  };

  const syncActiveProctorSchedule = async (committee: Committee, nextProctor: string) => {
    const stId = committee.stageId || activeStageId || stages[0]?.id || 'stage-elementary';
    const sch = schedulesByStageId.get(stId) ?? schedule;
    const dayId = sch.day.id;
    const existingSchedule = session.proctorSchedule;
    const dayEntry = existingSchedule?.[dayId];
    // Sync active day's schedule slot whenever a schedule exists for today so it never overrides the user's pick
    if (!existingSchedule || !dayEntry) return;

    const displayPeriod = resolveScheduledPeriodForDisplay(sch);
    const primaryPeriod: 'period1' | 'period2' =
      displayPeriod.periodNumber === 2 ? 'period2' : 'period1';
    const existingStageEntry = dayEntry[stId] ?? { period1: {}, period2: {} };
    const existingPeriodMap = existingStageEntry[primaryPeriod] ?? {};
    const prevDuty: CommitteeProctorDuty | undefined =
      existingPeriodMap[committee.id] ?? existingPeriodMap[`com-${committee.number}`];

    const updatedPeriodMap: Record<string, CommitteeProctorDuty> = {
      ...existingPeriodMap,
      [committee.id]: {
        proctor: nextProctor,
        reserve1: prevDuty?.reserve1 ?? '',
        reserve2: prevDuty?.reserve2 ?? '',
      },
    };
    const altKey = `com-${committee.number}`;
    if (altKey !== committee.id && altKey in updatedPeriodMap) {
      updatedPeriodMap[altKey] = {
        proctor: nextProctor,
        reserve1: updatedPeriodMap[altKey]?.reserve1 ?? '',
        reserve2: updatedPeriodMap[altKey]?.reserve2 ?? '',
      };
    }

    const nextProctorSchedule = {
      ...existingSchedule,
      [dayId]: {
        ...dayEntry,
        [stId]: {
          ...existingStageEntry,
          [primaryPeriod]: updatedPeriodMap,
        },
      },
    };

    await onUpdateSession({ proctorSchedule: nextProctorSchedule });
  };

  const handleQuickProctorChange = async (committee: Committee, rawProctorName: string) => {
    const cleaned = rawProctorName.trim();
    const isReal = isRealProctorName(cleaned);
    const finalName = isReal ? cleaned : 'مشرف اللجنة';
    setBusyCommitteeId(committee.id);
    setErrorMsg(null);
    try {
      await onUpdate(committee.id, { proctorName: finalName });
      await syncActiveProctorSchedule(committee, isReal ? cleaned : '');
      setEditingCustomProctorId(null);
      setCustomProctorDraft('');
      showToast(
        isReal
          ? `تم تعيين «${cleaned}» مشرفاً لـ «${committee.name}» وتحديث الشاشات والباركود.`
          : `تم إلغاء تخصيص مشرف اللجنة لـ «${committee.name}».`
      );
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر تحديث مشرف اللجنة'));
    } finally {
      setBusyCommitteeId(null);
    }
  };

  const handleCreateCommittee = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingCommittee(true);
    setErrorMsg(null);
    try {
      const inherited = getInheritedScheduleInfo(newCommitteeStageId);
      const finalName = newCommitteeName.trim() || `لجنة ${newCommitteeNumber}`;
      const cleanedProctor = newCommitteeProctor.trim();
      await onCreate({
        number: newCommitteeNumber,
        name: finalName,
        room: newCommitteeRoom.trim(),
        floor: newCommitteeFloor.trim(),
        proctorName: isRealProctorName(cleanedProctor) ? cleanedProctor : 'مشرف اللجنة',
        subject: inherited.subject,
        stageId: newCommitteeStageId,
        studentCount: 0,
      });
      setShowAddCommittee(false);
      showToast(`تمت إضافة «${finalName}» (${inherited.stageName}) وظهرت مباشرة في شاشة اللجان.`);
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر إضافة اللجنة'));
    } finally {
      setCreatingCommittee(false);
    }
  };

  const startEditCommittee = (c: Committee) => {
    setEditingLocationId(null);
    setEditingCustomProctorId(null);
    setEditingCommitteeId(c.id);
    setEditName(c.name);
    setEditRoom(c.room);
    setEditFloor(c.floor);
    setEditProctor(resolvedProctorByCommitteeId.get(c.id) || (isRealProctorName(c.proctorName) ? c.proctorName.trim() : ''));
    setEditStageId(c.stageId || activeStageId || stages[0]?.id || 'stage-elementary');
    setConfirmDeleteCommitteeId(null);
  };

  const handleSaveCommitteeEdit = async (committee: Committee) => {
    setBusyCommitteeId(committee.id);
    setErrorMsg(null);
    try {
      const inherited = getInheritedScheduleInfo(editStageId);
      const cleanedProctor = editProctor.trim();
      const isReal = isRealProctorName(cleanedProctor);
      await onUpdate(committee.id, {
        name: editName.trim(),
        room: editRoom.trim(),
        floor: editFloor.trim(),
        proctorName: isReal ? cleanedProctor : 'مشرف اللجنة',
        stageId: editStageId,
        subject: inherited.subject,
      });
      await syncActiveProctorSchedule(
        { ...committee, stageId: editStageId },
        isReal ? cleanedProctor : ''
      );
      setEditingCommitteeId(null);
      showToast('تم حفظ تعديل اللجنة وتحديثها مباشرة في شاشة اللجان وشاشة المعلم.');
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر تعديل اللجنة'));
    } finally {
      setBusyCommitteeId(null);
    }
  };

  const startQuickLocationEdit = (c: Committee) => {
    setEditingCommitteeId(null);
    setEditingLocationId(c.id);
    setQuickRoom(c.room);
    setQuickFloor(c.floor);
    setConfirmDeleteCommitteeId(null);
  };

  const handleSaveQuickLocation = async (
    committeeId: string,
    overrideRoom?: string,
    overrideFloor?: string
  ) => {
    const nextRoom = (overrideRoom !== undefined ? overrideRoom : quickRoom).trim();
    const nextFloor = (overrideFloor !== undefined ? overrideFloor : quickFloor).trim();
    setBusyCommitteeId(committeeId);
    setErrorMsg(null);
    try {
      await onUpdate(committeeId, {
        room: nextRoom,
        floor: nextFloor,
      });
      setEditingLocationId(null);
      showToast(
        nextRoom || nextFloor
          ? 'تم تحديث موقع اللجنة بنجاح.'
          : 'تم تعيين اللجنة بدون موقع.'
      );
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر تحديث موقع اللجنة'));
    } finally {
      setBusyCommitteeId(null);
    }
  };

  const handleQuickStageChange = async (c: Committee, nextStageId: string) => {
    setBusyCommitteeId(c.id);
    setErrorMsg(null);
    try {
      const inherited = getInheritedScheduleInfo(nextStageId);
      await onUpdate(c.id, { stageId: nextStageId, subject: inherited.subject });
      showToast(
        `تم تصنيف «${c.name}» ضمن «${inherited.stageName}» واكتسبت التوقيت والمادة تلقائياً.`
      );
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر تحديث تصنيف اللجنة'));
    } finally {
      setBusyCommitteeId(null);
    }
  };

  const handleDeleteCommittee = async (c: Committee) => {
    setBusyCommitteeId(c.id);
    setErrorMsg(null);
    try {
      await onDelete(c.id);
      setConfirmDeleteCommitteeId(null);
      showToast(`تم حذف «${c.name}» وأُزيلت مباشرة من شاشة اللجان.`);
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر حذف اللجنة'));
    } finally {
      setBusyCommitteeId(null);
    }
  };

  const handleCopyProctorUrl = async (committeeId: string) => {
    const url = await getTeacherAccessUrl(committeeId).catch(() => null);
    const ok = url ? await copyTextToClipboard(url) : false;
    if (ok) {
      setErrorMsg(null);
      setCopiedId(committeeId);
      window.setTimeout(() => setCopiedId((curr) => (curr === committeeId ? null : curr)), 2000);
    } else {
      setErrorMsg('تعذر نسخ الرابط تلقائياً. افتح نافذة الباركود لنسخه يدوياً.');
    }
  };

  const handleClearOperationalData = async () => {
    if (!onClearOperationalData || clearingData) return;
    setClearingData(true);
    setErrorMsg(null);
    try {
      const res = await onClearOperationalData();
      setShowClearConfirm(false);
      showToast(
        `تم مسح جميع البيانات السابقة بنجاح (${res.deletedRequestsCount} طلب، ${res.deletedArchivesCount} سجل يومي، وتصفير التحضير والأوراق لعدد ${res.resetCommitteesCount} لجنة).`
      );
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر مسح البيانات السابقة'));
      setShowClearConfirm(false);
    } finally {
      setClearingData(false);
    }
  };

  return (
    <section className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-200/85 dark:border-slate-800/85">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#EEF2F9] dark:bg-[#0A2A66]/35 border border-[#0A2A66]/20 dark:border-[#2C5299]/60 text-[#0A2A66] dark:text-[#8FB0EC] flex items-center justify-center shrink-0">
            <GraduationCap className="w-5 h-5" />
          </div>
          <h1 className="font-display text-base sm:text-lg font-bold text-[#0A2A66] dark:text-white leading-snug">
            إدارة القاعات وتصنيف اللجان حسب المرحلة
          </h1>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
            · {committees.length} لجنة
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!(renderTopSlot && setupToolsOpen) && (
            <>
              {onJumpToSetupTools ? (
                <button
                  type="button"
                  onClick={onJumpToSetupTools}
                  className={`inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-bold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    setupToolsOpen
                      ? 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 border-red-300 dark:border-red-800'
                      : 'bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 border-red-200 dark:border-red-900/70 hover:bg-red-50/70 dark:hover:bg-red-950/30'
                  }`}
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  التوزيع التلقائي وإكسل
                </button>
              ) : (
                onAutoDistributeCommittees && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowAutoDistribute((v) => !v);
                      setShowAddCommittee(false);
                      setShowAddStage(false);
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-bold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      showAutoDistribute
                        ? 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 border-red-300 dark:border-red-800'
                        : 'bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 border-red-200 dark:border-red-900/70 hover:bg-red-50/70 dark:hover:bg-red-950/30'
                    }`}
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    توليد تلقائي للجان
                  </button>
                )
              )}
              <button
                type="button"
                onClick={onShowAllQr}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                باركود جميع القاعات
              </button>
              <button
                type="button"
                onClick={() => {
                  if (showAddCommittee) {
                    setShowAddCommittee(false);
                  } else {
                    setShowAutoDistribute(false);
                    openAddCommitteeForm();
                  }
                }}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                إضافة لجنة
              </button>
            </>
          )}
          {onClearOperationalData && (
            <button
              type="button"
              onClick={() => setShowClearConfirm(true)}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-red-700 dark:text-red-400 bg-red-50/75 dark:bg-red-950/30 border border-red-200/90 dark:border-red-900/70 hover:bg-red-100/80 dark:hover:bg-red-950/50 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              مسح البيانات السابقة
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setCopyFromStageId(stages[0]?.id || activeStageId);
              setShowAddStage((v) => !v);
              setShowAddCommittee(false);
              setShowAutoDistribute(false);
            }}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300/90 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer surface-card"
          >
            <Plus className="w-3.5 h-3.5" />
            إضافة مرحلة أخرى
          </button>
        </div>
      </div>

      {/* Feedback Banners */}
      {notice && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-800 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Auto Distribute Mixed-Grade Committees Panel */}
      {showAutoDistribute && onAutoDistributeCommittees && (
        <AutoDistributeCommitteesCard
          committees={committees}
          stages={stages}
          onAutoDistribute={onAutoDistributeCommittees}
          onSuccess={(msg) => showToast(msg)}
        />
      )}

      {/* Auto-Distribution & Excel Setup Section (directly below header, above stage filter strip) */}
      {renderTopSlot
        ? renderTopSlot(
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onShowAllQr}
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-[#F4F7FC] dark:hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5 shrink-0 text-[#0A2A66] dark:text-[#8FB0EC]" />
                  <span>باركود القاعات</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (showAddCommittee) {
                      setShowAddCommittee(false);
                    } else {
                      setShowAutoDistribute(false);
                      openAddCommitteeForm();
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-[#F0F4FA] dark:hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0 text-[#0A2A66] dark:text-[#8FB0EC]" />
                  <span>إضافة لجنة</span>
                </button>
              </div>
              {onJumpToSetupTools && (
                <button
                  type="button"
                  onClick={onJumpToSetupTools}
                  className="w-full inline-flex items-center justify-center gap-1.5 h-8 px-3 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>إخفاء لوحة التوزيع وإكسل</span>
                </button>
              )}
            </div>
          )
        : topSlot}

      {/* Stage Filter & Live Schedule Sync Strip */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setStageFilter('all')}
            className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
              stageFilter === 'all'
                ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white border-[#0A2A66] dark:border-[#1B428A]'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-[#0A2A66]/40'
            }`}
          >
            <span>جميع اللجان</span>
            <span className="font-mono tabular-nums opacity-80">({committees.length})</span>
          </button>

          {stages.map((st) => {
            const count = stageCommitteeCounts.get(st.id) ?? 0;
            const active = stageFilter === st.id;
            const canDeleteStage = stages.length > 1;
            return (
              <div
                key={st.id}
                className={`inline-flex items-center rounded-lg border transition-colors ${
                  active
                    ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white border-[#0A2A66] dark:border-[#1B428A]'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setStageFilter(st.id)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold cursor-pointer"
                >
                  <span>{st.name}</span>
                  <span className="font-mono tabular-nums opacity-80">({count})</span>
                </button>
                {canDeleteStage &&
                  (confirmDeleteStageId === st.id ? (
                    <div className="inline-flex items-center gap-1 pl-1.5">
                      <button
                        type="button"
                        disabled={savingStage}
                        onClick={() => handleDeleteStage(st.id)}
                        className="px-1.5 py-0.5 text-[10px] font-bold bg-red-600 text-white rounded cursor-pointer"
                      >
                        حذف؟
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteStageId(null)}
                        className="p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                        aria-label="إلغاء حذف المرحلة"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteStageId(st.id)}
                      title={`حذف ${st.name}`}
                      aria-label={`حذف ${st.name}`}
                      className={`pl-2 pr-0.5 h-8 inline-flex items-center cursor-pointer ${
                        active ? 'text-red-200 hover:text-white' : 'text-slate-400 hover:text-red-600'
                      }`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  ))}
              </div>
            );
          })}
        </div>

        {/* Live Date & Time Synchronization Indicator */}
        <div className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
          <Clock className="w-3.5 h-3.5 text-red-700 dark:text-red-400 shrink-0" aria-hidden="true" />
          <span className="font-bold text-slate-900 dark:text-slate-100">
            {schedule.day.dayName}
          </span>
          {schedule.dateText && (
            <>
              <span aria-hidden="true">·</span>
              <span>{schedule.dateText}</span>
            </>
          )}
          {schedule.gregorianDateText && (
            <span dir="ltr" className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              ({schedule.gregorianDateText})
            </span>
          )}
          <span aria-hidden="true">·</span>
          <span dir="ltr" className="font-mono font-semibold text-slate-900 dark:text-slate-100">
            {schedule.effectiveClockHHMMSS}
          </span>
          {schedule.isSimulated && (
            <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
              (معاينة)
            </span>
          )}
        </div>
      </div>

      {/* Inline New Stage Creator */}
      {showAddStage && (
        <form
          onSubmit={handleAddStage}
          className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
              إضافة مرحلة دراسية جديدة بجدول مستقل
            </span>
            <button
              type="button"
              onClick={() => setShowAddStage(false)}
              aria-label="إغلاق"
              className="p-1 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                اسم المرحلة
              </label>
              <input
                type="text"
                required
                value={newStageName}
                onChange={(e) => setNewStageName(e.target.value)}
                placeholder="مثال: المرحلة الثانوية"
                className="w-full h-9 px-3 py-0 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                نسخ التوقيت المبدئي من
              </label>
              <select
                value={copyFromStageId}
                onChange={(e) => setCopyFromStageId(e.target.value)}
                className="w-full h-9 px-3 py-0 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {stages.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end gap-2">
              <button
                type="submit"
                disabled={savingStage}
                className="flex-1 h-9 px-4 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {savingStage ? 'جاري الإضافة...' : 'إضافة المرحلة'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] text-slate-500">اقتراحات سريعة:</span>
            {STAGE_SUGGESTIONS.filter((sug) => !stages.some((s) => s.name === sug)).map((sug) => (
              <button
                key={sug}
                type="button"
                onClick={() => setNewStageName(sug)}
                className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-red-400 cursor-pointer"
              >
                + {sug}
              </button>
            ))}
          </div>
        </form>
      )}

      {/* Inline Add New Committee Form */}
      {showAddCommittee && (
        <form
          onSubmit={handleCreateCommittee}
          className="rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/40 dark:bg-red-950/20 p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
              إضافة لجنة جديدة (تظهر مباشرة على شاشة اللجان ويُنشأ لها باركود تلقائياً)
            </span>
            <button
              type="button"
              onClick={() => setShowAddCommittee(false)}
              aria-label="إغلاق"
              className="p-1 rounded-md text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                رقم اللجنة
              </label>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                lang="en"
                required
                value={String(newCommitteeNumber)}
                onChange={(e) => {
                  const n = Math.max(1, parseLatinInt(e.target.value, 1));
                  setNewCommitteeNumber(n);
                  setNewCommitteeName(`لجنة ${n}`);
                }}
                className="w-full h-9 px-2.5 py-0 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                اسم اللجنة
              </label>
              <input
                type="text"
                required
                value={newCommitteeName}
                onChange={(e) => setNewCommitteeName(e.target.value)}
                placeholder="مثال: لجنة 13"
                className="w-full h-9 px-2.5 py-0 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                مشرف اللجنة (اختياري)
              </label>
              {sortedTeachers.length > 0 ? (
                <select
                  value={newCommitteeProctor}
                  onChange={(e) => setNewCommitteeProctor(e.target.value)}
                  className="w-full h-9 px-2.5 py-0 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  <option value="">— اختيار مشرف اللجنة —</option>
                  {sortedTeachers.map((t) => (
                    <option key={t.id} value={t.name}>
                      {t.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={newCommitteeProctor}
                  onChange={(e) => setNewCommitteeProctor(e.target.value)}
                  placeholder="اسم مشرف اللجنة"
                  className="w-full h-9 px-2.5 py-0 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              )}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                موقع اللجنة / القاعة (اختياري)
              </label>
              <input
                type="text"
                value={newCommitteeRoom}
                onChange={(e) => setNewCommitteeRoom(e.target.value)}
                placeholder="بدون موقع"
                className="w-full h-9 px-2.5 py-0 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                الدور (اختياري)
              </label>
              <input
                type="text"
                value={newCommitteeFloor}
                onChange={(e) => setNewCommitteeFloor(e.target.value)}
                placeholder="اختياري"
                className="w-full h-9 px-2.5 py-0 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="col-span-2 sm:col-span-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                التصنيف (المرحلة)
              </label>
              <select
                value={newCommitteeStageId}
                onChange={(e) => setNewCommitteeStageId(e.target.value)}
                className="w-full h-9 px-2.5 py-0 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                {stages.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {(() => {
              const preview = getInheritedScheduleInfo(newCommitteeStageId);
              return (
                <span className="text-[11px] text-slate-600 dark:text-slate-300">
                  ستكتسب اللجنة تلقائياً من جدول <strong>{preview.stageName}</strong>: المادة{' '}
                  <strong>{preview.subject}</strong> · التوقيت{' '}
                  <span dir="ltr" className="font-mono tabular-nums font-semibold">
                    {preview.timeRange}
                  </span>
                </span>
              );
            })()}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAddCommittee(false)}
                className="h-9 px-3 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={creatingCommittee}
                className="h-9 px-4 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {creatingCommittee ? 'جاري الإضافة...' : 'حفظ وإضافة لشاشة اللجان'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Unified Stage-Grouped Hall Cards Grid (Grades + Barcode + Edit/Save + Print + Open + Copy + Delete) */}
      {visibleCommittees.length === 0 ? (
        <div className="py-12 px-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-2">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            لا توجد لجان ضمن هذا التصنيف حالياً.
          </p>
          <button
            type="button"
            onClick={openAddCommitteeForm}
            className="text-xs font-bold text-red-700 dark:text-red-400 hover:underline cursor-pointer"
          >
            + إضافة لجنة جديدة
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {(() => {
            const stageGroups: Array<{
              stageId: string;
              stageName: string;
              items: Committee[];
            }> = [];

            const knownStageIds = new Set(stages.map((s) => s.id));
            for (const st of stages) {
              const items = visibleCommittees.filter((c) => {
                const eff = c.stageId || activeStageId || stages[0]?.id || 'stage-elementary';
                return eff === st.id;
              });
              if (items.length > 0) {
                stageGroups.push({ stageId: st.id, stageName: st.name, items });
              }
            }

            const ungrouped = visibleCommittees.filter((c) => {
              const eff = c.stageId || activeStageId || stages[0]?.id || 'stage-elementary';
              return !knownStageIds.has(eff);
            });
            if (ungrouped.length > 0) {
              stageGroups.push({
                stageId: 'other',
                stageName: 'لجان أخرى',
                items: ungrouped,
              });
            }

            return stageGroups.map((group) => {
              const isMiddle = group.stageId === 'stage-middle';
              const totalStudents = group.items.reduce(
                (acc, item) => acc + (item.students?.length || item.studentCount || 0),
                0
              );

              return (
                <div key={group.stageId} className="space-y-2.5">
                  {/* Stage Group Header */}
                  <div className="flex items-center justify-between gap-2 text-xs px-0.5">
                    <span
                      className={`font-bold ${
                        isMiddle
                          ? 'text-[#0A2A66] dark:text-[#8FB0EC]'
                          : 'text-[#0A2A66] dark:text-slate-200'
                      }`}
                    >
                      {group.stageName} ({group.items.length} لجنة)
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      إجمالي الطلاب:{' '}
                      <strong className="font-mono text-slate-800 dark:text-slate-200">
                        {totalStudents}
                      </strong>
                    </span>
                  </div>

                  {/* Unified Hall Cards Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                    {group.items.map((c) => {
                      const isEditing = editingCommitteeId === c.id;
                      const isBusy = busyCommitteeId === c.id;
                      const effectiveStageId =
                        c.stageId || activeStageId || stages[0]?.id || 'stage-elementary';
                      const inherited = getInheritedScheduleInfo(
                        isEditing ? editStageId : effectiveStageId
                      );
                      const gradeBreakdown = buildCommitteeGradeBreakdown(c);
                      const countDisplay = c.students?.length || c.studentCount || 0;

                      return (
                        <article
                          key={c.id}
                          className={`rounded-xl border bg-white dark:bg-slate-900 p-3.5 flex flex-col justify-between gap-3 transition-colors ${
                            isEditing
                              ? 'border-red-400 dark:border-red-700 ring-1 ring-red-500/20'
                              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          {/* Top Section: Identity + Edit Inputs + Grades */}
                          <div className="space-y-2.5">
                            {isEditing ? (
                              <div className="space-y-2">
                                <div className="grid grid-cols-3 gap-1.5">
                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                                      اسم اللجنة
                                    </label>
                                    <input
                                      type="text"
                                      value={editName}
                                      onChange={(e) => setEditName(e.target.value)}
                                      aria-label="اسم اللجنة"
                                      className="w-full h-8 px-2 py-0 text-xs font-bold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                                      موقع اللجنة (اختياري)
                                    </label>
                                    <input
                                      type="text"
                                      value={editRoom}
                                      onChange={(e) => setEditRoom(e.target.value)}
                                      placeholder="بدون موقع"
                                      aria-label="موقع اللجنة"
                                      className="w-full h-8 px-2 py-0 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                                      الدور (اختياري)
                                    </label>
                                    <input
                                      type="text"
                                      value={editFloor}
                                      onChange={(e) => setEditFloor(e.target.value)}
                                      placeholder="اختياري"
                                      aria-label="الدور"
                                      className="w-full h-8 px-2 py-0 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                    />
                                  </div>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                                      مشرف اللجنة
                                    </label>
                                    {sortedTeachers.length > 0 ? (
                                      <select
                                        aria-label={`مشرف ${c.name}`}
                                        disabled={isBusy}
                                        value={editProctor}
                                        onChange={(e) => setEditProctor(e.target.value)}
                                        className="w-full h-8 px-2 py-0 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                      >
                                        <option value="">— بدون تحديد —</option>
                                        {editProctor &&
                                          !sortedTeachers.some((t) => t.name === editProctor) && (
                                            <option value={editProctor}>{editProctor}</option>
                                          )}
                                        {sortedTeachers.map((t) => (
                                          <option key={t.id} value={t.name}>
                                            {t.name}
                                          </option>
                                        ))}
                                      </select>
                                    ) : (
                                      <input
                                        type="text"
                                        value={editProctor}
                                        onChange={(e) => setEditProctor(e.target.value)}
                                        placeholder="اسم مشرف اللجنة"
                                        aria-label={`مشرف ${c.name}`}
                                        className="w-full h-8 px-2 py-0 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                      />
                                    )}
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                                      المرحلة
                                    </label>
                                    <select
                                      aria-label={`تصنيف ${c.name}`}
                                      disabled={isBusy}
                                      value={editStageId}
                                      onChange={(e) => setEditStageId(e.target.value)}
                                      className="w-full h-8 px-2 py-0 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                    >
                                      {stages.map((st) => (
                                        <option key={st.id} value={st.id}>
                                          {st.name}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-2">
                                {/* Committee Supervisor Selector Bar (مشرف اللجنة) */}
                                {(() => {
                                  const currentProctor = resolvedProctorByCommitteeId.get(c.id) || '';
                                  const hasProctor = isRealProctorName(currentProctor);
                                  const isEditingCustom = editingCustomProctorId === c.id;
                                  const currentInTeachers =
                                    hasProctor &&
                                    sortedTeachers.some((t) => t.name === currentProctor);

                                  return (
                                    <div className="pb-2 border-b border-slate-100 dark:border-slate-800/80">
                                      {isEditingCustom ? (
                                        <div className="flex items-center gap-1.5">
                                          <input
                                            type="text"
                                            autoFocus
                                            value={customProctorDraft}
                                            onChange={(e) => setCustomProctorDraft(e.target.value)}
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter') {
                                                e.preventDefault();
                                                handleQuickProctorChange(c, customProctorDraft);
                                              } else if (e.key === 'Escape') {
                                                setEditingCustomProctorId(null);
                                                setCustomProctorDraft('');
                                              }
                                            }}
                                            placeholder="اكتب اسم مشرف اللجنة..."
                                            aria-label={`اسم مشرف ${c.name}`}
                                            className="flex-1 min-w-0 h-8 px-2.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600/25 focus:border-red-600"
                                          />
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() =>
                                              handleQuickProctorChange(c, customProctorDraft)
                                            }
                                            className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg shrink-0 cursor-pointer"
                                          >
                                            <Check className="w-3.5 h-3.5" />
                                            حفظ
                                          </button>
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() => {
                                              setEditingCustomProctorId(null);
                                              setCustomProctorDraft('');
                                            }}
                                            aria-label="إلغاء"
                                            className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                                          >
                                            <X className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      ) : (
                                        <div className="flex items-center gap-2">
                                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0">
                                            <UserCheck
                                              className={`w-3.5 h-3.5 shrink-0 ${
                                                hasProctor
                                                  ? 'text-emerald-600 dark:text-emerald-400'
                                                  : 'text-slate-400 dark:text-slate-500'
                                              }`}
                                              aria-hidden="true"
                                            />
                                            <span>مشرف اللجنة</span>
                                          </span>

                                          {sortedTeachers.length > 0 ? (
                                            <select
                                              aria-label={`اختيار مشرف ${c.name}`}
                                              disabled={isBusy}
                                              value={hasProctor ? currentProctor : ''}
                                              onChange={(e) => {
                                                const val = e.target.value;
                                                if (val === '__custom__') {
                                                  setEditingCustomProctorId(c.id);
                                                  setCustomProctorDraft(currentProctor);
                                                  return;
                                                }
                                                handleQuickProctorChange(c, val);
                                              }}
                                              className={`flex-1 min-w-0 h-8 px-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-red-600/25 focus:border-red-600 ${
                                                hasProctor
                                                  ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/50 dark:bg-emerald-950/25 text-slate-900 dark:text-slate-100'
                                                  : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400'
                                              }`}
                                            >
                                              <option value="">— اختيار مشرف اللجنة —</option>
                                              {hasProctor && !currentInTeachers && (
                                                <option value={currentProctor}>
                                                  {currentProctor}
                                                </option>
                                              )}
                                              {sortedTeachers.map((t) => {
                                                const otherHalls = (
                                                  assignedCommitteeByTeacherName.get(t.name) ?? []
                                                ).filter((name) => name !== c.name);
                                                const suffix =
                                                  otherHalls.length > 0
                                                    ? ` (${otherHalls.join('، ')})`
                                                    : t.specialty?.trim()
                                                      ? ` — ${t.specialty.trim()}`
                                                      : '';
                                                return (
                                                  <option key={t.id} value={t.name}>
                                                    {t.name}
                                                    {suffix}
                                                  </option>
                                                );
                                              })}
                                              <option value="__custom__">
                                                + كتابة اسم مشرف يدوياً...
                                              </option>
                                            </select>
                                          ) : (
                                            <button
                                              type="button"
                                              disabled={isBusy}
                                              onClick={() => {
                                                setEditingCustomProctorId(c.id);
                                                setCustomProctorDraft(currentProctor);
                                              }}
                                              className={`flex-1 min-w-0 h-8 px-2.5 text-right text-xs font-semibold rounded-lg border truncate transition-colors cursor-pointer ${
                                                hasProctor
                                                  ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/50 dark:bg-emerald-950/25 text-slate-900 dark:text-slate-100'
                                                  : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 hover:border-red-400 hover:text-red-700'
                                              }`}
                                            >
                                              {hasProctor ? currentProctor : 'اختيار مشرف اللجنة...'}
                                            </button>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })()}

                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                                        {c.name}
                                      </h3>
                                      {editingLocationId !== c.id &&
                                        (() => {
                                          const locLabel = [c.room, c.floor]
                                            .map((v) => v.trim())
                                            .filter(Boolean)
                                            .join(' · ');
                                          return (
                                            <button
                                              type="button"
                                              onClick={() => startQuickLocationEdit(c)}
                                              title={
                                                locLabel
                                                  ? 'اضغط لتعديل أو مسح موقع اللجنة'
                                                  : 'اضغط لتحديد موقع اللجنة'
                                              }
                                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] transition-colors cursor-pointer ${
                                                locLabel
                                                  ? 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                                                  : 'text-slate-400 dark:text-slate-500 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50/70 dark:hover:bg-red-950/30'
                                              }`}
                                            >
                                              {locLabel ? (
                                                <>
                                                  <span>{locLabel}</span>
                                                  <Pencil className="w-2.5 h-2.5 opacity-60 shrink-0" />
                                                </>
                                              ) : (
                                                <>
                                                  <MapPin className="w-3 h-3 shrink-0" />
                                                  <span>تحديد الموقع</span>
                                                </>
                                              )}
                                            </button>
                                          );
                                        })()}
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                                        {inherited.subject}
                                      </span>
                                      {inherited.timeRange && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span dir="ltr" className="font-mono tabular-nums text-[10px]">
                                            {inherited.timeRange}
                                          </span>
                                        </>
                                      )}
                                    </div>
                                  </div>

                                  <span className="text-xs font-mono tabular-nums font-bold text-red-700 dark:text-red-400 whitespace-nowrap shrink-0">
                                    {countDisplay} طالب
                                  </span>
                                </div>

                                {editingLocationId === c.id && (
                                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-950/70 p-2 space-y-1.5">
                                    <div className="grid grid-cols-2 gap-1.5">
                                      <input
                                        type="text"
                                        autoFocus
                                        value={quickRoom}
                                        onChange={(e) => setQuickRoom(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            handleSaveQuickLocation(c.id);
                                          } else if (e.key === 'Escape') {
                                            setEditingLocationId(null);
                                          }
                                        }}
                                        placeholder="موقع اللجنة (مثال: قاعة 101)"
                                        aria-label="موقع اللجنة"
                                        className="w-full h-7 px-2 text-[11px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                      />
                                      <input
                                        type="text"
                                        value={quickFloor}
                                        onChange={(e) => setQuickFloor(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            handleSaveQuickLocation(c.id);
                                          } else if (e.key === 'Escape') {
                                            setEditingLocationId(null);
                                          }
                                        }}
                                        placeholder="الدور (اختياري)"
                                        aria-label="الدور"
                                        className="w-full h-7 px-2 text-[11px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                      />
                                    </div>
                                    <div className="flex items-center justify-end gap-1.5">
                                      {((c.room ?? '').trim() || (c.floor ?? '').trim() || quickRoom.trim() || quickFloor.trim()) && (
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => handleSaveQuickLocation(c.id, '', '')}
                                          className="h-7 px-2 text-[11px] font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md cursor-pointer"
                                        >
                                          بدون موقع
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => setEditingLocationId(null)}
                                        className="h-7 px-2 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                                      >
                                        إلغاء
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleSaveQuickLocation(c.id)}
                                        className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-md cursor-pointer"
                                      >
                                        <Check className="w-3 h-3" />
                                        حفظ
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Grades Breakdown (الصفوف) */}
                            {gradeBreakdown.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {gradeBreakdown.map((g) => (
                                  <span
                                    key={g.grade}
                                    title={
                                      g.firstName && g.lastName
                                        ? `${g.grade}: من «${g.firstName}» إلى «${g.lastName}»`
                                        : g.grade
                                    }
                                    className="text-[11px] px-2 py-0.5 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 tabular-nums"
                                  >
                                    {g.grade}: <strong className="font-mono">{g.count}</strong>
                                    {g.rangeText && (
                                      <span className="text-[10px] text-slate-400 dark:text-slate-500 mr-1">
                                        ({g.rangeText})
                                      </span>
                                    )}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                                لا يوجد طلاب موزّعون في هذه القاعة حالياً
                              </p>
                            )}
                          </div>

                          {/* Unified Action Bar: Barcode · Print · Copy · Open · Edit/Save · Delete */}
                          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-1.5">
                            {isEditing ? (
                              <div className="flex items-center gap-1.5 w-full">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleSaveCommitteeEdit(c)}
                                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-3 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg cursor-pointer"
                                >
                                  <Save className="w-3.5 h-3.5" />
                                  حفظ
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingCommitteeId(null)}
                                  className="h-8 px-3 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                                >
                                  إلغاء
                                </button>
                              </div>
                            ) : confirmDeleteCommitteeId === c.id ? (
                              <div className="flex items-center justify-between gap-2 w-full">
                                <span className="text-[11px] font-semibold text-red-700 dark:text-red-400">
                                  تأكيد حذف {c.name}؟
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleDeleteCommittee(c)}
                                    className="h-8 px-2.5 text-[11px] font-bold text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer"
                                  >
                                    حذف
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteCommitteeId(null)}
                                    className="h-8 px-2.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
                                  >
                                    إلغاء
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => onShowQr(c)}
                                    className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-md cursor-pointer"
                                  >
                                    <QrCode className="w-3.5 h-3.5" />
                                    <span>الباركود</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPrintCommittee(c)}
                                    title="طباعة كشف القاعة والصفوف"
                                    className="inline-flex items-center gap-1 h-8 px-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                    <span>طباعة</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyProctorUrl(c.id)}
                                    title="نسخ رابط شاشة المعلم"
                                    className="inline-flex items-center gap-1 h-8 px-2 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md cursor-pointer"
                                  >
                                    {copiedId === c.id ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                    <span>{copiedId === c.id ? 'نُسخ' : 'نسخ'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onOpenProctorView(c.id)}
                                    title="فتح شاشة المعلم"
                                    className="inline-flex items-center gap-1 h-8 px-2 text-[11px] font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>فتح</span>
                                  </button>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => startEditCommittee(c)}
                                    title="تحرير بيانات القاعة"
                                    aria-label={`تحرير ${c.name}`}
                                    className="inline-flex items-center gap-1 h-8 px-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">تحرير</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteCommitteeId(c.id)}
                                    title="حذف القاعة"
                                    aria-label={`حذف ${c.name}`}
                                    className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              );
            });
          })()}
        </div>
      )}

      {/* Printable Hall Roster & Grades Modal */}
      {printCommittee && (() => {
        const effStageId =
          printCommittee.stageId || activeStageId || stages[0]?.id || 'stage-elementary';
        const stName =
          stages.find((s) => s.id === effStageId)?.name || 'المرحلة الدراسية';
        const grades = buildCommitteeGradeBreakdown(printCommittee);
        const sortedStudents = [...(printCommittee.students || [])].sort(
          (a, b) =>
            (a.grade || '').localeCompare(b.grade || '', 'ar') ||
            a.name.localeCompare(b.name, 'ar')
        );

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`طباعة كشف ${printCommittee.name}`}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/60 backdrop-blur-[2px] print:static print:bg-white print:p-0 print:block"
            onClick={() => setPrintCommittee(null)}
          >
            <div
              className="w-full max-w-3xl max-h-[92vh] rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden pb-safe print:max-w-none print:max-h-none print:border-0 print:rounded-none print:shadow-none print:bg-white"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Controls Header (hidden on print) */}
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0 print:hidden">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    كشف القاعة — {printCommittee.name}
                    {(printCommittee.room ?? '').trim() ? ` (${(printCommittee.room ?? '').trim()})` : ''}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {stName} · {sortedStudents.length} طالب
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const target = printCommittee;
                      setPrintCommittee(null);
                      onShowQr(target);
                    }}
                    className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    الباركود
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#143D87] rounded-lg cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    طباعة الكشف
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintCommittee(null)}
                    aria-label="إغلاق"
                    className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Printable Body */}
              <div className="relative p-5 overflow-y-auto space-y-4 print:overflow-visible print:p-4">
                <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3 print:border-slate-400">
                  <div className="flex items-center gap-3">
                    <img
                      src={RCJY_LOGO_URL}
                      alt="الهيئة الملكية للجبيل وينبع"
                      className="h-10 sm:h-11 w-auto object-contain shrink-0"
                    />
                    <div className="border-r border-slate-200 dark:border-slate-800 pr-3">
                      <p className="text-xs font-semibold text-[#0A2A66] dark:text-[#8FB0EC] print:text-[#0A2A66]">
                        منصة كنترول الاختبارات · {stName}
                      </p>
                      <h3 className="text-lg font-bold text-[#0A2A66] dark:text-slate-100 print:text-black">
                        {printCommittee.name}
                        {(() => {
                          const loc = [printCommittee.room, printCommittee.floor]
                            .map((v) => v.trim())
                            .filter(Boolean)
                            .join(' · ');
                          return loc ? ` — ${loc}` : '';
                        })()}
                      </h3>
                    </div>
                  </div>
                  <div className="text-left text-xs text-slate-600 dark:text-slate-300 tabular-nums space-y-0.5 print:text-black">
                    <div>
                      إجمالي الطلاب: <strong className="font-mono">{sortedStudents.length}</strong>
                    </div>
                    {(() => {
                      const pName =
                        resolvedProctorByCommitteeId.get(printCommittee.id) ||
                        (isRealProctorName(printCommittee.proctorName)
                          ? printCommittee.proctorName.trim()
                          : '');
                      return pName ? (
                        <div>
                          مشرف اللجنة: <strong className="font-semibold">{pName}</strong>
                        </div>
                      ) : null;
                    })()}
                  </div>
                </div>

                {grades.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {grades.map((g) => (
                      <span
                        key={g.grade}
                        className="text-xs px-2.5 py-1 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 tabular-nums print:bg-white print:border-slate-400 print:text-black"
                      >
                        {g.grade}: <strong className="font-mono">{g.count}</strong>
                        {g.rangeText && <span className="mr-1 text-slate-500">({g.rangeText})</span>}
                      </span>
                    ))}
                  </div>
                )}

                {sortedStudents.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-6">
                    لا يوجد طلاب مسجلون في هذه القاعة حالياً.
                  </p>
                ) : (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto print:border-slate-400">
                    <table className="w-full text-right border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800 print:bg-slate-100 print:text-black print:border-slate-400">
                          <th className="py-2 px-2.5 text-center w-10">#</th>
                          <th className="py-2 px-3">اسم الطالب</th>
                          <th className="py-2 px-3 whitespace-nowrap">الصف</th>
                          <th className="py-2 px-2.5 text-center whitespace-nowrap">الشعبة</th>
                          <th className="py-2 px-2.5 text-center whitespace-nowrap">رقم الجلوس</th>
                          <th className="py-2 px-3 whitespace-nowrap">الهوية</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 print:divide-slate-300">
                        {sortedStudents.map((st, idx) => (
                          <tr key={st.id || idx} className="print:text-black">
                            <td className="py-1.5 px-2.5 text-center font-mono tabular-nums text-slate-500 print:text-black">
                              {idx + 1}
                            </td>
                            <td className="py-1.5 px-3 font-semibold text-slate-900 dark:text-slate-100 print:text-black">
                              {st.name}
                            </td>
                            <td className="py-1.5 px-3 whitespace-nowrap">{st.grade || '—'}</td>
                            <td className="py-1.5 px-2.5 text-center font-mono tabular-nums">
                              {st.section || '—'}
                            </td>
                            <td className="py-1.5 px-2.5 text-center font-mono tabular-nums font-bold">
                              {st.seatNumber || '—'}
                            </td>
                            <td className="py-1.5 px-3 font-mono tabular-nums">
                              {st.nationalId || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Official RCJY Footer */}
                <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800 print:border-slate-200 flex items-center justify-between text-xs font-bold text-[#7B3FF2]">
                  <span>صناعة وحياة</span>
                  <span dir="ltr" className="font-semibold">RCJY.gov.sa</span>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Confirm Clear Previous Operational Data Modal */}
      {showClearConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-data-dialog-title"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => {
            if (!clearingData) setShowClearConfirm(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-400 inline-flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                </span>
                <div>
                  <h2
                    id="clear-data-dialog-title"
                    className="text-sm font-bold text-slate-900 dark:text-slate-100"
                  >
                    مسح جميع البيانات السابقة
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    تصفير الطلبات والغياب والتحضير وسجل الأوراق لبدء جديد
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={clearingData}
                onClick={() => setShowClearConfirm(false)}
                aria-label="إغلاق"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs leading-relaxed">
              <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/25 p-3.5 space-y-1.5 text-red-900 dark:text-red-200">
                <p className="font-bold">سيتم مسح السجلات التالية نهائياً:</p>
                <ul className="list-disc pr-4 space-y-1 text-[11px]">
                  <li>جميع الطلبات المسجلة (غياب، خروج اضطراري، أدوات، حضور عاجل).</li>
                  <li>جميع حالات التحضير والغياب في كل اللجان وأرشيف الأيام السابقة.</li>
                  <li>سجلات استلام وتسليم الأوراق وسجل سير أوراق الاختبارات.</li>
                </ul>
              </div>

              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 p-3.5 space-y-1 text-emerald-900 dark:text-emerald-200">
                <p className="font-bold">سيتم الإبقاء على بيانات التأسيس دون تغيير:</p>
                <p className="text-[11px]">
                  اللجان، قوائم الطلاب وأرقام الجلوس، جدول الاختبارات والمراحل، وقائمة المعلمين
                  والمراقبين.
                </p>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={clearingData}
                onClick={() => setShowClearConfirm(false)}
                className="min-h-[38px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={clearingData}
                onClick={handleClearOperationalData}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-2 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {clearingData ? 'جاري المسح...' : 'تأكيد مسح البيانات السابقة'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
