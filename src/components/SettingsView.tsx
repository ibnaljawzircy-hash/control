import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  LockOpen,
  Play,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Type,
  Upload,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {
  Committee,
  DEFAULT_EXAM_DAYS,
  DEFAULT_MIDDLE_EXAM_DAYS,
  DEFAULT_MORNING_BLOCKS,
  ExamDaySchedule,
  ExamSession,
  PaperClassSection,
  StageSchedule,
  TeacherRecord,
} from '../types/control';
import {
  downloadCommitteesExcelTemplate,
  downloadPreDistributedCommitteesTemplate,
  ImportedStudentRow,
  ImportedTeacherRow,
  parseCommitteesExcelFile,
  parsePreDistributedCommitteesExcelFile,
} from '../utils/excel';
import { matchStudentPhones } from '../utils/phone';
import {
  buildAutoProctorSchedule,
  computeDateFromSunday,
  formatSecondsToHHMMSS,
  getDefaultSundayISO,
  getDurationMinutes,
  getMidpointHHMM,
  getSchoolDayName,
  getSchoolDayOffset,
  getSessionStages,
  LiveScheduleState,
  parseTimeToSeconds,
} from '../utils/schedule';
import { playFinishTone, playMidpointTone } from '../utils/sound';
import { AutoDistributionResult, DistributableStudentInput } from '../utils/distribution';
import { CommitteeInput } from '../hooks/useControlRoom';
import { AutoDistributeCommitteesCard } from './AutoDistributeCommitteesCard';
import { CommitteesManagerView } from './CommitteesManagerView';
import { CommitteeStickersModal } from './CommitteeStickersModal';
import { QuestionEnvelopeModal } from './QuestionEnvelopeModal';
import { EnvelopeStickersModal } from './EnvelopeStickersModal';
import { QuestionsSubmissionModal } from './QuestionsSubmissionModal';
import { GradeAdjustmentModal } from './GradeAdjustmentModal';
import { LateStudentReportModal } from './LateStudentReportModal';
import { EnvelopeOpeningMinutesModal } from './EnvelopeOpeningMinutesModal';
import { CheatingReportModal } from './CheatingReportModal';
import { QuestionErrorReportModal } from './QuestionErrorReportModal';
import { AnswerSheetsReceiptModal } from './AnswerSheetsReceiptModal';
import { DailyPapersFlowModal } from './DailyPapersFlowModal';
import { AttendanceAbsenceReportModal } from './AttendanceAbsenceReportModal';
import { AnswerSheetHandoverModal } from './AnswerSheetHandoverModal';
import { BrandFontModal } from './BrandFontModal';
import { ControlMembersPanel } from './ControlMembersPanel';
import { ExamFormsView } from './ExamFormsView';
import { ProctorScheduleMatrix } from './ProctorScheduleMatrix';
import { TeachersManagementPanel } from './TeachersManagementPanel';
import { LatinDateInput, LatinTimeInput } from './LatinDateTimeInputs';
import { getBrandFontStatus, subscribeBrandFontChange } from '../utils/brandFont';
import { formatActionError } from '../utils/errorFormat';

interface SettingsViewProps {
  mode?: 'settings' | 'halls';
  initialSubTab?: SettingsSubTab;
  initialSubTabNonce?: number;
  session: ExamSession;
  committees: Committee[];
  sessionStages: StageSchedule[];
  defaultStageId: string;
  teachers: TeacherRecord[];
  paperClasses: Record<string, PaperClassSection[]>;
  schedule: LiveScheduleState;
  schedulesByStageId: Map<string, LiveScheduleState>;
  onUpdateSession: (patch: Partial<ExamSession>) => Promise<unknown>;
  onCreateCommittee: (input: CommitteeInput) => Promise<unknown>;
  onUpdateCommittee: (id: string, input: Partial<CommitteeInput>) => Promise<unknown>;
  onDeleteCommittee: (id: string) => Promise<unknown>;
  onClearOperationalData?: () => Promise<{
    deletedRequestsCount: number;
    deletedArchivesCount: number;
    deletedPaperTrackingCount: number;
    resetCommitteesCount: number;
  }>;
  onShowQr: (committee: Committee) => void;
  onShowAllQr: () => void;
  onOpenProctorView: (committeeId: string) => void;
  onImportCommitteesStudents: (
    rows: ImportedStudentRow[],
    mode: 'replace' | 'merge' | 'phones',
    stageId?: string
  ) => Promise<{ committeesCount: number; studentsCount: number }>;
  onAutoDistributeCommittees: (input: {
    elementaryCount: number;
    middleCount: number;
    rows?: DistributableStudentInput[];
  }) => Promise<{ committees: Committee[]; distribution: AutoDistributionResult }>;
  onImportTeachers: (
    rows: ImportedTeacherRow[],
    autoAssign: boolean
  ) => Promise<{ teachers: TeacherRecord[]; assignedCount: number }>;
  onAddTeacher: (input: {
    name: string;
    specialty?: string;
    phone?: string;
    teachingClasses?: string;
  }) => Promise<unknown>;
  onUpdateTeacher: (
    id: string,
    patch: {
      name?: string;
      specialty?: string;
      phone?: string;
      teachingClasses?: string;
    }
  ) => Promise<unknown>;
  onDeleteTeacher: (id: string) => Promise<unknown>;
}

export type SettingsSubTab =
  | 'control_members'
  | 'forms'
  | 'schedule'
  | 'committees_excel'
  | 'teachers';

const STAGE_HEADER_STYLES = [
  'bg-[#EEF2F9] dark:bg-[#0A2A66]/35 text-[#0A2A66] dark:text-slate-100 border-[#0A2A66]/20 dark:border-[#2C5299]/60',
  'bg-[#E6ECF7] dark:bg-[#0A2A66]/50 text-[#0A2A66] dark:text-slate-100 border-[#0A2A66]/25 dark:border-[#2C5299]/70',
  'bg-emerald-50/90 dark:bg-emerald-950/35 text-emerald-950 dark:text-emerald-100 border-emerald-200 dark:border-emerald-900/70',
  'bg-amber-50/90 dark:bg-amber-950/35 text-amber-950 dark:text-amber-100 border-amber-200 dark:border-amber-900/70',
];

function cloneStage(stage: StageSchedule): StageSchedule {
  return {
    id: stage.id,
    name: stage.name,
    morningBlocks: stage.morningBlocks.map((b) => ({ ...b })),
    scheduleDays: stage.scheduleDays.map((d) => ({
      ...d,
      period1: { ...d.period1 },
      period2: { ...d.period2 },
    })),
  };
}

/** One-row tab strip: slides by finger or arrows, and brings the open tab into view by itself */
function SlidingTabStrip({ activeKey, children }: { activeKey: string; children: React.ReactNode }) {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const [more, setMore] = useState({ right: false, left: false });

  const measure = () => {
    const el = stripRef.current;
    if (!el) return;
    // Right-to-left strip: it starts at the right edge and scrolls towards the left
    const moved = Math.abs(el.scrollLeft);
    const max = el.scrollWidth - el.clientWidth;
    const next = { right: moved > 4, left: moved < max - 4 };
    setMore((prev) => (prev.right === next.right && prev.left === next.left ? prev : next));
  };

  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const showActive = () => {
      const tab = el.querySelector('[aria-selected="true"]');
      if (tab) {
        const box = el.getBoundingClientRect();
        const rect = tab.getBoundingClientRect();
        el.scrollBy({ left: rect.left + rect.width / 2 - (box.left + box.width / 2) });
      }
      measure();
    };
    showActive();
    const observer = new ResizeObserver(showActive);
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeKey]);

  const arrow = (side: 'right' | 'left') => (
    <button
      type="button"
      aria-label={side === 'right' ? 'الأقسام السابقة' : 'بقية الأقسام'}
      onClick={() =>
        stripRef.current?.scrollBy({ left: side === 'right' ? 180 : -180, behavior: 'smooth' })
      }
      className={`absolute inset-y-0 ${side === 'right' ? 'right-0' : 'left-0'} z-10 w-10 inline-flex items-center justify-center rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0A2A66] dark:text-[#8FB0EC] shadow-[0_0_10px_rgba(10,42,102,0.18)] cursor-pointer`}
    >
      {side === 'right' ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />}
    </button>
  );

  return (
    <div className="relative w-fit max-w-full">
      {more.right && arrow('right')}
      <div
        ref={stripRef}
        role="tablist"
        aria-label="أقسام الإعدادات"
        onScroll={measure}
        className="flex max-w-full items-center gap-1 p-1 rounded-xl bg-slate-200/65 dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 overflow-x-auto overscroll-x-contain no-scrollbar"
      >
        {children}
      </div>
      {more.left && arrow('left')}
    </div>
  );
}

export function SettingsView({
  mode = 'settings',
  initialSubTab,
  initialSubTabNonce,
  session,
  committees,
  sessionStages,
  defaultStageId,
  teachers,
  paperClasses,
  schedule,
  schedulesByStageId,
  onUpdateSession,
  onCreateCommittee,
  onUpdateCommittee,
  onDeleteCommittee,
  onClearOperationalData,
  onShowQr,
  onShowAllQr,
  onOpenProctorView,
  onImportCommitteesStudents,
  onAutoDistributeCommittees,
  onImportTeachers,
  onAddTeacher,
  onUpdateTeacher,
  onDeleteTeacher,
}: SettingsViewProps) {
  const [subTab, setSubTab] = useState<SettingsSubTab>(initialSubTab ?? 'schedule');
  const effectiveSubTab: SettingsSubTab = mode === 'halls' ? 'committees_excel' : subTab;

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab, initialSubTabNonce]);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showHallSetupTools, setShowHallSetupTools] = useState<boolean>(true);
  const hallSetupToolsRef = useRef<HTMLDivElement | null>(null);

  // Multi-stage schedule local draft state
  const initialStages = useMemo(() => getSessionStages(session).map(cloneStage), [session]);
  const [stages, setStages] = useState<StageSchedule[]>(initialStages);
  const [activeStageId, setActiveStageId] = useState<string>(
    session.activeStageId || initialStages[0]?.id || 'stage-elementary'
  );
  const [selectedStageId, setSelectedStageId] = useState<string>(
    session.activeStageId || initialStages[0]?.id || 'stage-elementary'
  );
  const [activeDayId, setActiveDayId] = useState<string>(session.activeDayId || 'auto');
  const [weekStartDate, setWeekStartDate] = useState<string>(
    session.weekStartDate || getDefaultSundayISO()
  );
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Sync draft when server session changes externally
  useEffect(() => {
    const resolved = getSessionStages(session).map(cloneStage);
    setStages(resolved);
    setActiveDayId(session.activeDayId || 'auto');
    if (session.weekStartDate) {
      setWeekStartDate(session.weekStartDate);
    }
    const nextActive = session.activeStageId || resolved[0]?.id || 'stage-elementary';
    setActiveStageId(nextActive);
    setSelectedStageId((curr) => (resolved.some((s) => s.id === curr) ? curr : nextActive));
  }, [session.activeDayId, session.weekStartDate, session.activeStageId, session.stages]);

  const selectedStage = useMemo(
    () => stages.find((s) => s.id === selectedStageId) ?? stages[0],
    [stages, selectedStageId]
  );

  // Committees Excel import state
  const committeeFileInputRef = useRef<HTMLInputElement | null>(null);
  const [parsedStudentRows, setParsedStudentRows] = useState<ImportedStudentRow[]>([]);
  const [parsedSummary, setParsedSummary] = useState<
    Array<{
      number: number;
      label: string;
      count: number;
      stageId: 'stage-elementary' | 'stage-middle';
    }>
  >([]);
  const [parsedHasUnassigned, setParsedHasUnassigned] = useState<boolean>(false);
  const [importMode, setImportMode] = useState<'replace' | 'merge'>('replace');
  const [importStageId, setImportStageId] = useState<string>('auto');
  const [importingCommittees, setImportingCommittees] = useState(false);

  // Dedicated state for pre-distributed committees Excel import («استيراد اللجان»)
  const preDistributedFileInputRef = useRef<HTMLInputElement | null>(null);
  const [preDistributedRows, setPreDistributedRows] = useState<ImportedStudentRow[]>([]);
  const [preDistributedSummary, setPreDistributedSummary] = useState<
    Array<{
      number: number;
      label: string;
      count: number;
      firstSeat: string;
      lastSeat: string;
      grades: string[];
      stageId: 'stage-elementary' | 'stage-middle';
    }>
  >([]);
  const [preDistImportMode, setPreDistImportMode] = useState<'replace' | 'merge' | 'phones'>(
    'replace'
  );
  const preDistPhones = useMemo(
    () => matchStudentPhones(committees, preDistributedRows),
    [committees, preDistributedRows]
  );
  const committeesToRemove = committees.filter(
    (c) => !preDistributedSummary.some((item) => item.number === c.number)
  );
  const [importingPreDistributed, setImportingPreDistributed] = useState(false);
  const [stickersModalOpen, setStickersModalOpen] = useState(false);
  const [envelopeModalOpen, setEnvelopeModalOpen] = useState(false);
  const [envelopeStickersModalOpen, setEnvelopeStickersModalOpen] = useState(false);
  const [questionsSubmissionModalOpen, setQuestionsSubmissionModalOpen] = useState(false);
  const [gradeAdjustmentModalOpen, setGradeAdjustmentModalOpen] = useState(false);
  const [lateStudentReportModalOpen, setLateStudentReportModalOpen] = useState(false);
  const [envelopeOpeningMinutesModalOpen, setEnvelopeOpeningMinutesModalOpen] = useState(false);
  const [cheatingReportModalOpen, setCheatingReportModalOpen] = useState(false);
  const [questionErrorReportModalOpen, setQuestionErrorReportModalOpen] = useState(false);
  const [answerSheetsReceiptModalOpen, setAnswerSheetsReceiptModalOpen] = useState(false);
  const [dailyPapersFlowModalOpen, setDailyPapersFlowModalOpen] = useState(false);
  const [attendanceAbsenceReportModalOpen, setAttendanceAbsenceReportModalOpen] = useState(false);
  const [answerSheetHandoverModalOpen, setAnswerSheetHandoverModalOpen] = useState(false);
  const [brandFontModalOpen, setBrandFontModalOpen] = useState(false);
  const [brandFontActive, setBrandFontActive] = useState<boolean>(
    () => getBrandFontStatus().active
  );

  useEffect(() => {
    setBrandFontActive(getBrandFontStatus().active);
    return subscribeBrandFontChange(() => {
      setBrandFontActive(getBrandFontStatus().active);
    });
  }, []);

  const showToast = (msg: string) => {
    setErrorMsg(null);
    setNotice(msg);
    window.setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 5000);
  };

  const updateStageById = (stageId: string, updater: (stage: StageSchedule) => StageSchedule) => {
    setStages((prev) => prev.map((st) => (st.id === stageId ? updater(st) : st)));
  };

  const handleStageDayPeriodChange = (
    stageId: string,
    dayId: string,
    periodKey: 'period1' | 'period2',
    field: 'subject' | 'startTime' | 'endTime' | 'enabled',
    val: string | boolean
  ) => {
    updateStageById(stageId, (st) => ({
      ...st,
      scheduleDays: st.scheduleDays.map((d) => {
        if (d.id !== dayId) return d;
        const nextPeriod = { ...d[periodKey], [field]: val };
        const nextDay: ExamDaySchedule = { ...d, [periodKey]: nextPeriod };
        // Keep breakStart aligned with period1.endTime and breakEnd aligned with period2.startTime
        if (periodKey === 'period1' && field === 'endTime' && typeof val === 'string') {
          nextDay.breakStart = val;
        }
        if (periodKey === 'period2' && field === 'startTime' && typeof val === 'string') {
          nextDay.breakEnd = val;
        }
        return nextDay;
      }),
    }));
  };

  const handleStageDayBreakChange = (
    stageId: string,
    dayId: string,
    field: 'breakStart' | 'breakEnd',
    val: string
  ) => {
    updateStageById(stageId, (st) => ({
      ...st,
      scheduleDays: st.scheduleDays.map((d) => {
        if (d.id !== dayId) return d;
        const nextDay: ExamDaySchedule = { ...d, [field]: val };
        // Keep Period 1 end and Period 2 start consistent when break boundaries change
        if (field === 'breakStart') {
          nextDay.period1 = { ...d.period1, endTime: val };
        }
        if (field === 'breakEnd') {
          nextDay.period2 = { ...d.period2, startTime: val };
        }
        return nextDay;
      }),
    }));
  };

  const handleToggleDayClosedAllStages = async (dayId: string, dayName: string) => {
    const allClosed = stages.every((st) => {
      const d = st.scheduleDays.find((item) => item.id === dayId);
      return Boolean(d?.closed);
    });
    const nextClosed = !allClosed;
    const nextStages = stages.map((st) => ({
      ...st,
      scheduleDays: st.scheduleDays.map((d) =>
        d.id === dayId ? { ...d, closed: nextClosed } : d
      ),
    }));
    setStages(nextStages);
    setSavingSchedule(true);
    setErrorMsg(null);
    try {
      await persistStages(nextStages, activeStageId);
      showToast(
        nextClosed
          ? `تم إغلاق يوم ${dayName} (بدون اختبار) وتحديث الجدول وشاشات اللجان فوراً.`
          : `تم فتح يوم ${dayName} للاختبارات وتحديث الجدول وشاشات اللجان فوراً.`
      );
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر تحديث حالة اليوم'));
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleToggleStageDayClosed = async (
    stageId: string,
    dayId: string,
    stageName: string,
    dayName: string
  ) => {
    const targetStage = stages.find((st) => st.id === stageId);
    const targetDay = targetStage?.scheduleDays.find((d) => d.id === dayId);
    const nextClosed = !Boolean(targetDay?.closed);
    const nextStages = stages.map((st) =>
      st.id === stageId
        ? {
            ...st,
            scheduleDays: st.scheduleDays.map((d) =>
              d.id === dayId ? { ...d, closed: nextClosed } : d
            ),
          }
        : st
    );
    setStages(nextStages);
    setSavingSchedule(true);
    setErrorMsg(null);
    try {
      await persistStages(nextStages, activeStageId);
      showToast(
        nextClosed
          ? `تم إغلاق يوم ${dayName} لـ «${stageName}» (بدون اختبار).`
          : `تم فتح يوم ${dayName} لـ «${stageName}» للاختبارات.`
      );
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر تحديث حالة اليوم'));
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleAddExamDay = async () => {
    const nextIdx = Math.max(...stages.map((st) => st.scheduleDays.length), 0);
    const nextOffset = getSchoolDayOffset(nextIdx);
    const nextDayName = getSchoolDayName(nextIdx);
    const computed = computeDateFromSunday(weekStartDate, nextOffset);
    const newDayId = `day-extra-${Date.now().toString(36)}-${nextIdx + 1}`;

    const nextStages = stages.map((st) => {
      const prevDay = st.scheduleDays[st.scheduleDays.length - 1];
      const newDay: ExamDaySchedule = {
        id: newDayId,
        weekdayIndex: nextOffset,
        dayName: nextDayName,
        dateLabel: computed ? `${nextDayName} ${computed.hijri}` : nextDayName,
        closed: false,
        period1: {
          subject: '',
          startTime: prevDay?.period1.startTime || '07:30',
          endTime: prevDay?.period1.endTime || '09:30',
          enabled: true,
        },
        breakStart: prevDay?.breakStart || prevDay?.period1.endTime || '09:30',
        breakEnd: prevDay?.breakEnd || prevDay?.period2.startTime || '09:50',
        period2: {
          subject: '',
          startTime: prevDay?.period2.startTime || '09:50',
          endTime: prevDay?.period2.endTime || '11:20',
          enabled: false,
        },
      };
      return {
        ...st,
        scheduleDays: [...st.scheduleDays, newDay],
      };
    });

    setStages(nextStages);
    setSavingSchedule(true);
    setErrorMsg(null);
    try {
      await persistStages(nextStages, activeStageId);
      showToast(
        `تمت إضافة يوم ${nextDayName}${computed ? ` (${computed.hijri})` : ''} إلى جدول الاختبارات.`
      );
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر إضافة اليوم'));
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleRemoveExamDay = async (dayId: string, dayName: string) => {
    const baseLen = stages[0]?.scheduleDays.length ?? 0;
    if (baseLen <= 1) return;
    const nextStages = stages.map((st) => ({
      ...st,
      scheduleDays: st.scheduleDays.filter((d) => d.id !== dayId),
    }));
    const nextActiveDayId = activeDayId === dayId ? 'auto' : activeDayId;
    setStages(nextStages);
    if (nextActiveDayId !== activeDayId) {
      setActiveDayId(nextActiveDayId);
    }
    setSavingSchedule(true);
    setErrorMsg(null);
    try {
      await persistStages(nextStages, activeStageId, { activeDayId: nextActiveDayId });
      showToast(`تم حذف يوم ${dayName} الإضافي من جدول الاختبارات.`);
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر حذف اليوم'));
    } finally {
      setSavingSchedule(false);
    }
  };

  const applyWeekDatesToStages = (list: StageSchedule[], sundayIso: string): StageSchedule[] => {
    return list.map((st) => ({
      ...st,
      scheduleDays: st.scheduleDays.map((d, idx) => {
        const offset = Number.isFinite(d.weekdayIndex) ? d.weekdayIndex : getSchoolDayOffset(idx);
        const computed = computeDateFromSunday(sundayIso, offset);
        return computed ? { ...d, dateLabel: `${d.dayName} ${computed.hijri}` } : d;
      }),
    }));
  };

  const handleSundayDateChange = (nextDate: string) => {
    if (!nextDate) return;
    setWeekStartDate(nextDate);
    setStages((prev) => applyWeekDatesToStages(prev, nextDate));
  };

  const persistStages = async (
    nextStages: StageSchedule[],
    nextActiveStageId: string,
    extraPatch?: Partial<ExamSession>
  ) => {
    const datedStages = applyWeekDatesToStages(nextStages, weekStartDate);
    const activeSt = datedStages.find((s) => s.id === nextActiveStageId) ?? datedStages[0];
    await onUpdateSession({
      activeDayId,
      weekStartDate,
      activeStageId: activeSt.id,
      stages: datedStages,
      morningBlocks: activeSt.morningBlocks,
      scheduleDays: activeSt.scheduleDays,
      ...extraPatch,
    });
  };

  const handleSaveSchedule = async () => {
    setSavingSchedule(true);
    setErrorMsg(null);
    try {
      await persistStages(stages, activeStageId);
      showToast(
        'تم حفظ جداول جميع المراحل الدراسية وأوقات الفسحة وتعميمها لحظياً على اللجان وشاشات المعلمين.'
      );
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر حفظ الجدول'));
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleRestoreDefaultSchedule = async () => {
    const nextStages = stages.map((st) => {
      const baseDays =
        st.id === 'stage-middle' || st.name.includes('متوسط')
          ? DEFAULT_MIDDLE_EXAM_DAYS
          : DEFAULT_EXAM_DAYS;
      return {
        ...st,
        morningBlocks: DEFAULT_MORNING_BLOCKS.map((b) => ({ ...b })),
        scheduleDays: baseDays.map((d) => ({
          ...d,
          period1: { ...d.period1 },
          period2: { ...d.period2 },
        })),
      };
    });
    setStages(nextStages);
    setSavingSchedule(true);
    setErrorMsg(null);
    try {
      await persistStages(nextStages, activeStageId);
      showToast(
        'تمت استعادة الجدول والتوقيت الافتراضي (الحضور 07:00، بداية الاختبار 07:30: الأحد رياضيات، الاثنين لغة إنجليزية، الثلاثاء علوم، الأربعاء لغة عربية/لغتي، مع إغلاق الخميس والفترة الثانية).'
      );
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر استعادة الجدول الافتراضي'));
    } finally {
      setSavingSchedule(false);
    }
  };

  // Sorted committees synchronized 1:1 with the live Committees Board
  const sortedCommittees = useMemo(
    () => [...committees].sort((a, b) => a.number - b.number),
    [committees]
  );

  // Simulation controls computed from the currently selected stage
  const startSimulationAt = async (hhmmss: string, label: string) => {
    setErrorMsg(null);
    try {
      await persistStages(stages, selectedStage.id, {
        simulationTime: hhmmss,
        simulationStartedAt: new Date().toISOString(),
      });
      setActiveStageId(selectedStage.id);
      showToast(
        `تم تفعيل المعاينة الحية (${selectedStage.name}): ${label} — راقب العداد الدائري على شاشة اللجان وشاشة المعلم.`
      );
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر تفعيل المعاينة'));
    }
  };

  const resetToLiveClock = async () => {
    setErrorMsg(null);
    try {
      await onUpdateSession({
        simulationTime: null,
        simulationStartedAt: null,
      });
      showToast('تمت العودة للتوقيت التلقائي الحقيقي حسب الساعة.');
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر إعادة الضبط'));
    }
  };

  const previewDay = useMemo(() => {
    const days = selectedStage?.scheduleDays ?? DEFAULT_EXAM_DAYS;
    if (activeDayId && activeDayId !== 'auto') {
      const exact = days.find((d) => d.id === activeDayId);
      if (exact) return exact;
    }
    const matched = days.find((d) => d.id === schedule.day.id);
    return matched ?? days[0];
  }, [selectedStage, activeDayId, schedule.day.id]);

  const p1StartSec = parseTimeToSeconds(previewDay.period1.startTime);
  const p1EndSec = Math.max(p1StartSec + 60, parseTimeToSeconds(previewDay.period1.endTime));
  const p1MidSec = p1StartSec + Math.floor((p1EndSec - p1StartSec) / 2);

  // Reference week days list (base days + any extra added days) with auto-computed Hijri + Gregorian dates
  const weekDays = useMemo(() => {
    const baseDays = stages[0]?.scheduleDays ?? DEFAULT_EXAM_DAYS;
    return baseDays.map((d, idx) => {
      const offset = Number.isFinite(d.weekdayIndex) ? d.weekdayIndex : getSchoolDayOffset(idx);
      return {
        id: d.id,
        dayName: d.dayName,
        isExtra: idx >= 5,
        computedDate: computeDateFromSunday(weekStartDate, offset),
      };
    });
  }, [stages, weekStartDate]);

  const isSelectedDateSunday = useMemo(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStartDate)) return true;
    const [y, m, d] = weekStartDate.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay() === 0;
  }, [weekStartDate]);

  const snapToNearestSunday = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStartDate)) return;
    const [y, m, d] = weekStartDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    dt.setUTCDate(dt.getUTCDate() - dt.getUTCDay());
    const iso = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
      dt.getUTCDate()
    ).padStart(2, '0')}`;
    handleSundayDateChange(iso);
  };

  // Count committees linked to each stage
  const stageCommitteeCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of committees) {
      const stId = c.stageId || activeStageId;
      map.set(stId, (map.get(stId) ?? 0) + 1);
    }
    return map;
  }, [committees, activeStageId]);

  // Excel Handlers — Committees & Students
  const handleCommitteeFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const result = await parseCommitteesExcelFile(file);
      setParsedStudentRows(result.rows);
      setParsedSummary(result.committeeSummary);
      setParsedHasUnassigned(result.hasUnassignedCommittees);
      if (result.hasUnassignedCommittees) {
        setShowHallSetupTools(true);
        showToast(
          `تم استيراد ${result.rows.length} طالب بنجاح. اضغط «توليد تلقائي وتوزيع اللجان» لتوزيعهم على اللجان الموجودة وإصدار رقم اللجنة ورقم الجلوس تلقائياً.`
        );
      } else {
        showToast(
          `تمت قراءة الملف بنجاح: ${result.rows.length} طالب موزعين على ${result.committeeSummary.length} لجنة. راجع المعاينة ثم اضغط اعتماد الاستيراد.`
        );
      }
    } catch (err) {
      setParsedStudentRows([]);
      setParsedSummary([]);
      setParsedHasUnassigned(false);
      setErrorMsg(formatActionError(err, 'تعذر قراءة ملف الإكسل'));
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmCommitteesImport = async () => {
    if (parsedStudentRows.length === 0 || importingCommittees) return;
    setImportingCommittees(true);
    setErrorMsg(null);
    try {
      if (parsedHasUnassigned) {
        const elemCount = committees.filter((c) => c.stageId !== 'stage-middle').length;
        const midCount = committees.filter((c) => c.stageId === 'stage-middle').length;
        const res = await onAutoDistributeCommittees({
          elementaryCount: elemCount > 0 ? elemCount : 5,
          middleCount: midCount > 0 ? midCount : 5,
          rows: parsedStudentRows.map((r) => ({
            name: r.name,
            seatNumber: r.seatNumber || undefined,
            nationalId: r.nationalId || undefined,
            grade: r.grade || undefined,
            section: r.section || undefined,
            guardianPhone: r.guardianPhone || undefined,
          })),
        });
        setParsedStudentRows([]);
        setParsedSummary([]);
        setParsedHasUnassigned(false);
        showToast(
          `تم توزيع ${res.distribution.totalStudents} طالب على ${res.distribution.totalCommittees} لجنة وإصدار أرقام اللجان وأرقام الجلوس تلقائياً.`
        );
      } else {
        const res = await onImportCommitteesStudents(
          parsedStudentRows,
          importMode,
          importStageId === 'auto' ? undefined : importStageId
        );
        setParsedStudentRows([]);
        setParsedSummary([]);
        setParsedHasUnassigned(false);
        showToast(
          `تم استيراد جدول اللجان بنجاح (${res.committeesCount} لجنة · ${res.studentsCount} طالب) وتحديث جميع شاشات المعلمين.`
        );
      }
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر اعتماد استيراد اللجان'));
    } finally {
      setImportingCommittees(false);
    }
  };

  // Dedicated Excel Handlers — Pre-distributed Committees («استيراد اللجان»)
  const handlePreDistributedFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const result = await parsePreDistributedCommitteesExcelFile(file);
      setPreDistributedRows(result.rows);
      setPreDistributedSummary(result.committeeSummary);
      // A file of the current students with mobiles only needs the mobiles added
      const phoneMatch = matchStudentPhones(committees, result.rows);
      setPreDistImportMode(phoneMatch.phones.size > 0 ? 'phones' : 'replace');
      setShowHallSetupTools(true);
      showToast(
        `تمت قراءة ملف اللجان بنجاح: ${result.rows.length} طالب موزعين على ${result.committeeSummary.length} لجنة مع أرقام الجلوس والبيانات. راجع المعاينة ثم اضغط اعتماد.`
      );
    } catch (err) {
      setPreDistributedRows([]);
      setPreDistributedSummary([]);
      setErrorMsg(formatActionError(err, 'تعذر قراءة ملف اللجان'));
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmPreDistributedImport = async () => {
    if (preDistributedRows.length === 0 || importingPreDistributed) return;
    setImportingPreDistributed(true);
    setErrorMsg(null);
    try {
      const midCount = preDistributedSummary.filter((c) => c.stageId === 'stage-middle').length;
      const elemCount = preDistributedSummary.length - midCount;
      const res = await onImportCommitteesStudents(
        preDistributedRows,
        preDistImportMode,
        undefined
      );
      setPreDistributedRows([]);
      setPreDistributedSummary([]);
      if (preDistImportMode === 'phones') {
        showToast(`تمت إضافة أرقام الجوال لـ ${res.studentsCount} طالب دون تغيير اللجان.`);
        return;
      }
      showToast(
        `تم استيراد ${res.committeesCount} لجنة (${elemCount} ابتدائي · ${midCount} متوسط) و ${res.studentsCount} طالب بأرقام جلوسهم وجميع بياناتهم بنجاح.`
      );
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر اعتماد استيراد اللجان'));
    } finally {
      setImportingPreDistributed(false);
    }
  };

  return (
    <section className="space-y-5">
      {/* Header (shown only in Settings mode; Halls mode opens directly at the top) */}
      {mode === 'settings' && (
        <div className="space-y-4 pb-5 border-b border-slate-200/85 dark:border-slate-800/85">
          {/* Row 1: Single-line Title + Brand Identity Font Control (zero wrapping / zero clipping) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-display text-lg sm:text-xl font-bold text-slate-950 dark:text-white whitespace-nowrap">
              إعدادات منصة الكنترول والجدول
            </h1>

            <button
              type="button"
              onClick={() => setBrandFontModalOpen(true)}
              className={`inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer surface-card ${
                brandFontActive
                  ? 'border-emerald-300/90 dark:border-emerald-800 bg-emerald-50/90 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/90 dark:hover:bg-emerald-950/60'
                  : 'border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 hover:border-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Type className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {brandFontActive ? 'خط الهوية (مُفعّل)' : 'خط الهوية'}
            </button>
          </div>

          {/* Row 2: Full-width Clean Segmented Sub-Tab Navigation */}
          <SlidingTabStrip activeKey={effectiveSubTab}>
            {(
              [
                ['control_members', 'أعضاء الكنترول', ShieldCheck],
                ['forms', 'النماذج', FileText],
                ['committees_excel', 'القاعات والتوزيع', SlidersHorizontal],
                ['schedule', 'الجدول والتوقيت', CalendarClock],
                ['teachers', 'المعلمون والمراقبون', Users],
              ] as const
            ).map(([id, label, Icon]) => {
              const active = effectiveSubTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSubTab(id)}
                  className={`inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                      : 'text-slate-600 dark:text-slate-400 font-medium hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? 'text-[#0A2A66] dark:text-[#8FB0EC]' : ''
                    }`}
                    aria-hidden="true"
                  />
                  {label}
                </button>
              );
            })}
          </SlidingTabStrip>
        </div>
      )}

      {/* Feedback Banner */}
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

      {/* SUB-TAB -1: CONTROL ROOM BASIC PROFILE & MEMBERS */}
      {effectiveSubTab === 'control_members' && (
        <ControlMembersPanel
          session={session}
          teachers={teachers}
          onSaveProfile={async (controlProfile) => {
            await onUpdateSession({ controlProfile });
          }}
          onSuccess={(msg) => showToast(msg)}
          onError={(msg) => setErrorMsg(msg)}
        />
      )}

      {/* SUB-TAB 0: EXAM FORMS & OFFICIAL TEMPLATES */}
      {effectiveSubTab === 'forms' && (
        <ExamFormsView
          session={session}
          stages={stages}
          committees={sortedCommittees}
          teachers={teachers}
          onOpenAnswerSheetHandover={() => setAnswerSheetHandoverModalOpen(true)}
          onOpenAttendanceAbsenceReport={() => setAttendanceAbsenceReportModalOpen(true)}
          onOpenDailyPapersFlow={() => setDailyPapersFlowModalOpen(true)}
          onOpenAnswerSheetsReceipt={() => setAnswerSheetsReceiptModalOpen(true)}
          onOpenQuestionErrorReport={() => setQuestionErrorReportModalOpen(true)}
          onOpenCheatingReport={() => setCheatingReportModalOpen(true)}
          onOpenEnvelopeOpeningMinutes={() => setEnvelopeOpeningMinutesModalOpen(true)}
          onOpenLateStudentReport={() => setLateStudentReportModalOpen(true)}
          onOpenGradeAdjustment={() => setGradeAdjustmentModalOpen(true)}
          onOpenQuestionsSubmission={() => setQuestionsSubmissionModalOpen(true)}
          onOpenQuestionEnvelope={() => setEnvelopeModalOpen(true)}
          onOpenEnvelopeStickers={() => setEnvelopeStickersModalOpen(true)}
          onOpenCommitteeStickers={() => setStickersModalOpen(true)}
          onShowAllQr={onShowAllQr}
        />
      )}

      {/* SUB-TAB 1: MULTI-STAGE SCHEDULE & TIMINGS */}
      {effectiveSubTab === 'schedule' && selectedStage && (
        <div className="space-y-5">
          {/* UNIFIED SIDE-BY-SIDE MULTI-STAGE WEEKLY SCHEDULE TABLE */}
          <div className="rounded-2xl border border-slate-200/85 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <label
                  htmlFor="exam-sunday-date"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap"
                >
                  تاريخ يوم الأحد:
                </label>
                <LatinDateInput
                  id="exam-sunday-date"
                  highlightSunday
                  ariaLabel="تاريخ يوم الأحد"
                  value={weekStartDate}
                  onChange={handleSundayDateChange}
                  className="h-9 px-2.5 py-0 text-xs font-mono tabular-nums font-semibold rounded-lg border border-red-300 dark:border-red-900/70 bg-red-50/40 dark:bg-red-950/20 text-slate-900 dark:text-slate-100"
                />
                {!isSelectedDateSunday && (
                  <button
                    type="button"
                    onClick={snapToNearestSunday}
                    className="h-9 px-2.5 text-[11px] font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    ضبط ليوم الأحد
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={savingSchedule}
                onClick={handleRestoreDefaultSchedule}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#EEF2F9] dark:bg-[#0A2A66]/35 border border-[#0A2A66]/25 dark:border-[#2C5299]/60 hover:bg-[#E2E9F5] dark:hover:bg-[#0A2A66]/50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                استعادة التوقيت الافتراضي (07:30)
              </button>
            </div>

            {/* Desktop & Tablet Side-by-Side Table */}
            {(() => {
              const hasAnyPeriod2Enabled = stages.some((st) =>
                st.scheduleDays.some((d) => d.period2.enabled)
              );
              const colsPerStage = hasAnyPeriod2Enabled ? 3 : 1;

              return (
            <div className="hidden md:block rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
              <table className="w-full border-collapse text-right">
                <thead>
                  {/* Row 1: Stage Group Headers */}
                  <tr className="border-b border-slate-200 dark:border-slate-800">
                    <th
                      rowSpan={hasAnyPeriod2Enabled ? 2 : 1}
                      className="min-w-[118px] py-3 px-3 text-center text-xs font-bold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 align-middle"
                    >
                      أيام الأسبوع
                    </th>
                    {stages.map((st, sIdx) => (
                      <th
                        key={st.id}
                        colSpan={colsPerStage}
                        className={`py-2.5 px-3 text-center text-sm font-bold border-l last:border-l-0 ${
                          STAGE_HEADER_STYLES[sIdx % STAGE_HEADER_STYLES.length]
                        }`}
                      >
                        <div className="inline-flex items-center justify-center gap-1.5">
                          <span>{st.name}</span>
                          <span className="text-[11px] font-mono font-semibold opacity-75">
                            ({stageCommitteeCounts.get(st.id) ?? 0} لجنة)
                          </span>
                        </div>
                      </th>
                    ))}
                  </tr>

                  {/* Row 2: Period 1 | Break (الفسحة) | Period 2 for each stage (shown only when Period 2 is active) */}
                  {hasAnyPeriod2Enabled && (
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/70">
                      {stages.map((st) => (
                        <React.Fragment key={`${st.id}-sub`}>
                          <th className="py-2 px-2.5 text-center border-l border-slate-200 dark:border-slate-800 min-w-[195px]">
                            الفترة الأولى
                          </th>
                          <th className="py-2 px-2 text-center border-l border-slate-200 dark:border-slate-800 bg-amber-50/70 dark:bg-amber-950/25 text-amber-900 dark:text-amber-300 min-w-[118px]">
                            <span className="inline-flex items-center justify-center gap-1">
                              <Coffee className="w-3 h-3" aria-hidden="true" />
                              الفسحة
                            </span>
                          </th>
                          <th className="py-2 px-2.5 text-center border-l last:border-l-0 border-slate-200 dark:border-slate-800 min-w-[195px]">
                            الفترة الثانية
                          </th>
                        </React.Fragment>
                      ))}
                    </tr>
                  )}
                </thead>

                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {weekDays.map((wk, dayIdx) => {
                    const isTodayActive = previewDay.id === wk.id;
                    const allStagesClosed =
                      stages.length > 0 &&
                      stages.every((st) => {
                        const d = st.scheduleDays.find((item) => item.id === wk.id) ?? st.scheduleDays[dayIdx];
                        return Boolean(d?.closed);
                      });

                    return (
                      <tr
                        key={wk.id}
                        className={
                          allStagesClosed
                            ? 'bg-slate-100/75 dark:bg-slate-900/60'
                            : isTodayActive
                              ? 'bg-red-50/25 dark:bg-red-950/10'
                              : 'bg-white dark:bg-slate-900 hover:bg-slate-50/50 dark:hover:bg-slate-800/20'
                        }
                      >
                        {/* Day Column with Corner Lock/Unlock Toggle & Auto-Computed Hijri & Gregorian Dates */}
                        <td
                          className={`relative min-w-[132px] py-3.5 px-3 text-center align-middle border-l border-slate-200 dark:border-slate-800 ${
                            allStagesClosed
                              ? 'bg-slate-100 dark:bg-slate-900'
                              : isTodayActive
                                ? 'bg-red-50 dark:bg-red-950/40'
                                : 'bg-slate-50/90 dark:bg-slate-950/90'
                          }`}
                        >
                          {/* Corner Lock / Unlock Day Button */}
                          <button
                            type="button"
                            disabled={savingSchedule}
                            onClick={() => handleToggleDayClosedAllStages(wk.id, wk.dayName)}
                            title={
                              allStagesClosed
                                ? `فتح يوم ${wk.dayName} للاختبارات`
                                : `إغلاق يوم ${wk.dayName} (بدون اختبار)`
                            }
                            aria-label={
                              allStagesClosed
                                ? `فتح يوم ${wk.dayName} للاختبارات`
                                : `إغلاق يوم ${wk.dayName} (بدون اختبار)`
                            }
                            className={`absolute top-1.5 left-1.5 w-6 h-6 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer disabled:opacity-50 ${
                              allStagesClosed
                                ? 'border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 dark:hover:border-emerald-800 dark:hover:bg-emerald-950/50 dark:hover:text-emerald-300'
                                : 'border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-900 text-slate-400 dark:text-slate-400 hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:hover:border-red-800 dark:hover:bg-red-950/40 dark:hover:text-red-300'
                            }`}
                          >
                            {allStagesClosed ? (
                              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <LockOpen className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                          </button>

                          {/* Remove Button for Extra Added Days */}
                          {wk.isExtra && weekDays.length > 1 && (
                            <button
                              type="button"
                              disabled={savingSchedule}
                              onClick={() => handleRemoveExamDay(wk.id, wk.dayName)}
                              title={`حذف يوم ${wk.dayName} الإضافي`}
                              aria-label={`حذف يوم ${wk.dayName} الإضافي`}
                              className="absolute top-1.5 right-1.5 w-6 h-6 inline-flex items-center justify-center rounded-md border border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-900 text-slate-400 hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:hover:border-red-800 dark:hover:bg-red-950/40 dark:hover:text-red-300 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <X className="w-3 h-3" aria-hidden="true" />
                            </button>
                          )}

                          <div className="font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap pt-1">
                            {wk.dayName}
                          </div>
                          {wk.computedDate && (
                            <div className="mt-1 space-y-0.5 tabular-nums">
                              <div
                                lang="en"
                                className="text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap"
                              >
                                {wk.computedDate.hijri}
                              </div>
                              <div
                                dir="ltr"
                                lang="en"
                                className="text-[10px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap"
                              >
                                {wk.computedDate.gregorian}
                              </div>
                            </div>
                          )}
                          {isTodayActive && !allStagesClosed && (
                            <div className="mt-1 text-[10px] font-bold text-red-700 dark:text-red-400 whitespace-nowrap">
                              اليوم النشط
                            </div>
                          )}
                        </td>

                        {/* If the entire day is closed across all stages */}
                        {allStagesClosed ? (
                          <td
                            colSpan={stages.length * colsPerStage}
                            className="py-5 px-4 text-center align-middle"
                          >
                            <div className="inline-flex flex-wrap items-center justify-center gap-3">
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                                <Lock className="w-4 h-4 text-slate-500" />
                                يوم {wk.dayName} مغلق — بدون اختبار
                              </span>
                              <button
                                type="button"
                                disabled={savingSchedule}
                                onClick={() => handleToggleDayClosedAllStages(wk.id, wk.dayName)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold text-emerald-800 dark:text-emerald-200 bg-white dark:bg-slate-950 border border-emerald-300 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                              >
                                <LockOpen className="w-3.5 h-3.5" />
                                فتح اليوم للاختبارات
                              </button>
                            </div>
                          </td>
                        ) : (
                          /* Stage Cells */
                          stages.map((st) => {
                            const day =
                              st.scheduleDays.find((d) => d.id === wk.id) ??
                              st.scheduleDays[dayIdx] ??
                              DEFAULT_EXAM_DAYS[dayIdx % DEFAULT_EXAM_DAYS.length];

                            if (day.closed) {
                              return (
                                <td
                                  key={`${st.id}-${day.id}`}
                                  colSpan={colsPerStage}
                                  className="p-3 text-center align-middle border-l last:border-l-0 border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70"
                                >
                                  <div className="flex flex-col items-center justify-center gap-2">
                                    <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 dark:text-slate-300">
                                      <Lock className="w-3.5 h-3.5 text-slate-400" />
                                      بدون اختبار ({st.name})
                                    </span>
                                    <button
                                      type="button"
                                      disabled={savingSchedule}
                                      onClick={() =>
                                        handleToggleStageDayClosed(st.id, day.id, st.name, day.dayName)
                                      }
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-bold text-emerald-800 dark:text-emerald-300 bg-white dark:bg-slate-950 border border-emerald-300 dark:border-emerald-800 hover:bg-emerald-50 cursor-pointer"
                                    >
                                      <LockOpen className="w-3 h-3" />
                                      فتح لهذه المرحلة
                                    </button>
                                  </div>
                                </td>
                              );
                            }

                            const p1Dur = getDurationMinutes(day.period1.startTime, day.period1.endTime);
                            const p1Mid = getMidpointHHMM(day.period1.startTime, day.period1.endTime);
                            const breakDur = getDurationMinutes(
                              day.breakStart || day.period1.endTime,
                              day.breakEnd || day.period2.startTime
                            );
                            const p2Dur = getDurationMinutes(day.period2.startTime, day.period2.endTime);
                            const p2Mid = getMidpointHHMM(day.period2.startTime, day.period2.endTime);

                            return (
                              <React.Fragment key={`${st.id}-${day.id}`}>
                                {/* Period 1 Cell */}
                                <td className="p-2.5 align-top border-l last:border-l-0 border-slate-200 dark:border-slate-800">
                                  <div className="space-y-1.5">
                                    <div className="flex items-center gap-1">
                                      <input
                                        type="text"
                                        aria-label={`مادة الفترة الأولى — ${st.name} — ${day.dayName}`}
                                        value={day.period1.subject}
                                        onChange={(e) =>
                                          handleStageDayPeriodChange(
                                            st.id,
                                            day.id,
                                            'period1',
                                            'subject',
                                            e.target.value
                                          )
                                        }
                                        placeholder="المادة"
                                        className="w-full h-8 px-2 py-0 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                      />
                                    </div>
                                    <div className="grid grid-cols-2 gap-1.5">
                                      <LatinTimeInput
                                        ariaLabel={`بداية الفترة الأولى — ${st.name} — ${day.dayName}`}
                                        value={day.period1.startTime}
                                        onChange={(val) =>
                                          handleStageDayPeriodChange(
                                            st.id,
                                            day.id,
                                            'period1',
                                            'startTime',
                                            val
                                          )
                                        }
                                        className="w-full h-8 px-1.5 py-0 text-[11px] font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                      />
                                      <LatinTimeInput
                                        ariaLabel={`نهاية الفترة الأولى — ${st.name} — ${day.dayName}`}
                                        value={day.period1.endTime}
                                        onChange={(val) =>
                                          handleStageDayPeriodChange(
                                            st.id,
                                            day.id,
                                            'period1',
                                            'endTime',
                                            val
                                          )
                                        }
                                        className="w-full h-8 px-1.5 py-0 text-[11px] font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                      />
                                    </div>
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums flex items-center justify-between">
                                      <span>{p1Dur} د</span>
                                      <span>
                                        منتصف{' '}
                                        <strong className="font-mono text-amber-700 dark:text-amber-400">
                                          {p1Mid}
                                        </strong>
                                      </span>
                                    </div>
                                  </div>
                                </td>

                                {/* Break & Period 2 Cells (shown only when Period 2 is active) */}
                                {hasAnyPeriod2Enabled && (
                                  <>
                                <td
                                  className={`p-2 align-top border-l border-slate-200 dark:border-slate-800 bg-amber-50/40 dark:bg-amber-950/15 transition-opacity ${
                                    day.period2.enabled ? '' : 'opacity-40 pointer-events-none'
                                  }`}
                                >
                                  <div className="space-y-1.5">
                                    <div className="text-[10px] font-bold text-amber-800 dark:text-amber-300 text-center tabular-nums">
                                      {breakDur > 0 ? `${breakDur} دقيقة` : 'الفسحة'}
                                    </div>
                                    <LatinTimeInput
                                      ariaLabel={`بداية الفسحة — ${st.name} — ${day.dayName}`}
                                      value={day.breakStart || day.period1.endTime}
                                      onChange={(val) =>
                                        handleStageDayBreakChange(
                                          st.id,
                                          day.id,
                                          'breakStart',
                                          val
                                        )
                                      }
                                      className="w-full h-8 px-1.5 py-0 text-[11px] font-mono tabular-nums rounded-md border border-amber-300/80 dark:border-amber-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                    />
                                    <LatinTimeInput
                                      ariaLabel={`نهاية الفسحة — ${st.name} — ${day.dayName}`}
                                      value={day.breakEnd || day.period2.startTime}
                                      onChange={(val) =>
                                        handleStageDayBreakChange(
                                          st.id,
                                          day.id,
                                          'breakEnd',
                                          val
                                        )
                                      }
                                      className="w-full h-8 px-1.5 py-0 text-[11px] font-mono tabular-nums rounded-md border border-amber-300/80 dark:border-amber-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                    />
                                  </div>
                                </td>

                                {/* Period 2 Cell */}
                                <td className="p-2.5 align-top border-l last:border-l-0 border-slate-200 dark:border-slate-800">
                                  <div className="space-y-1.5">
                                    <div className="flex items-center justify-between gap-1.5">
                                      <input
                                        type="text"
                                        disabled={!day.period2.enabled}
                                        aria-label={`مادة الفترة الثانية — ${st.name} — ${day.dayName}`}
                                        value={day.period2.subject}
                                        onChange={(e) =>
                                          handleStageDayPeriodChange(
                                            st.id,
                                            day.id,
                                            'period2',
                                            'subject',
                                            e.target.value
                                          )
                                        }
                                        placeholder="المادة"
                                        className="w-full h-8 px-2 py-0 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-40"
                                      />
                                    </div>
                                    <div
                                      className={`grid grid-cols-2 gap-1.5 ${
                                        day.period2.enabled ? '' : 'opacity-40 pointer-events-none'
                                      }`}
                                    >
                                      <LatinTimeInput
                                        disabled={!day.period2.enabled}
                                        ariaLabel={`بداية الفترة الثانية — ${st.name} — ${day.dayName}`}
                                        value={day.period2.startTime}
                                        onChange={(val) =>
                                          handleStageDayPeriodChange(
                                            st.id,
                                            day.id,
                                            'period2',
                                            'startTime',
                                            val
                                          )
                                        }
                                        className="w-full h-8 px-1.5 py-0 text-[11px] font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                      />
                                      <LatinTimeInput
                                        disabled={!day.period2.enabled}
                                        ariaLabel={`نهاية الفترة الثانية — ${st.name} — ${day.dayName}`}
                                        value={day.period2.endTime}
                                        onChange={(val) =>
                                          handleStageDayPeriodChange(
                                            st.id,
                                            day.id,
                                            'period2',
                                            'endTime',
                                            val
                                          )
                                        }
                                        className="w-full h-8 px-1.5 py-0 text-[11px] font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                      />
                                    </div>
                                    <div
                                      className={`text-[10px] text-slate-500 dark:text-slate-400 tabular-nums flex items-center justify-between ${
                                        day.period2.enabled ? '' : 'opacity-40'
                                      }`}
                                    >
                                      <span>{day.period2.enabled ? `${p2Dur} د` : 'غير مفعّلة'}</span>
                                      {day.period2.enabled && (
                                        <span>
                                          منتصف{' '}
                                          <strong className="font-mono text-amber-700 dark:text-amber-400">
                                            {p2Mid}
                                          </strong>
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </td>
                                  </>
                                )}
                              </React.Fragment>
                            );
                          })
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
              );
            })()}

            {/* Mobile Responsive Stacked View (< md) showing Period 1 → الفسحة → Period 2 for each stage */}
            <div className="md:hidden space-y-4">
              {weekDays.map((wk, dayIdx) => {
                const isTodayActive = previewDay.id === wk.id;
                const allStagesClosed =
                  stages.length > 0 &&
                  stages.every((st) => {
                    const d = st.scheduleDays.find((item) => item.id === wk.id) ?? st.scheduleDays[dayIdx];
                    return Boolean(d?.closed);
                  });

                return (
                  <div
                    key={wk.id}
                    className={`rounded-xl border p-3.5 space-y-3 ${
                      allStagesClosed
                        ? 'border-slate-300 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-900/70'
                        : isTodayActive
                          ? 'border-red-300 dark:border-red-900/70 bg-red-50/20 dark:bg-red-950/10'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {wk.dayName}
                        </span>
                        {wk.computedDate && (
                          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                            {wk.computedDate.hijri} ·{' '}
                            <span dir="ltr" className="font-mono text-[11px] text-slate-500">
                              {wk.computedDate.gregorian}
                            </span>
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {isTodayActive && !allStagesClosed && (
                          <span className="text-[11px] font-bold text-red-700 dark:text-red-400">
                            اليوم النشط
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={savingSchedule}
                          onClick={() => handleToggleDayClosedAllStages(wk.id, wk.dayName)}
                          title={
                            allStagesClosed
                              ? `فتح يوم ${wk.dayName} للاختبارات`
                              : `إغلاق يوم ${wk.dayName} (بدون اختبار)`
                          }
                          aria-label={
                            allStagesClosed
                              ? `فتح يوم ${wk.dayName} للاختبارات`
                              : `إغلاق يوم ${wk.dayName} (بدون اختبار)`
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                            allStagesClosed
                              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-red-300 hover:text-red-700'
                          }`}
                        >
                          {allStagesClosed ? (
                            <>
                              <LockOpen className="w-3.5 h-3.5" />
                              <span>فتح اليوم</span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-3.5 h-3.5" />
                              <span>إغلاق اليوم</span>
                            </>
                          )}
                        </button>
                        {wk.isExtra && weekDays.length > 1 && (
                          <button
                            type="button"
                            disabled={savingSchedule}
                            onClick={() => handleRemoveExamDay(wk.id, wk.dayName)}
                            title={`حذف يوم ${wk.dayName} الإضافي`}
                            aria-label={`حذف يوم ${wk.dayName} الإضافي`}
                            className="w-7 h-7 inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 hover:border-red-300 hover:text-red-700 cursor-pointer disabled:opacity-50"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {allStagesClosed ? (
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/60 py-4 px-3 text-center text-xs font-bold text-slate-600 dark:text-slate-300">
                        يوم {wk.dayName} مغلق — بدون اختبار
                      </div>
                    ) : (
                      stages.map((st, sIdx) => {
                        const day =
                          st.scheduleDays.find((d) => d.id === wk.id) ??
                          st.scheduleDays[dayIdx] ??
                          DEFAULT_EXAM_DAYS[dayIdx % DEFAULT_EXAM_DAYS.length];
                        const breakDur = getDurationMinutes(
                          day.breakStart || day.period1.endTime,
                          day.breakEnd || day.period2.startTime
                        );

                        return (
                          <div
                            key={`${st.id}-${day.id}-m`}
                            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                          >
                            <div
                              className={`px-3 py-2 text-xs font-bold flex items-center justify-between gap-2 border-b ${
                                STAGE_HEADER_STYLES[sIdx % STAGE_HEADER_STYLES.length]
                              }`}
                            >
                              <span>{st.name}</span>
                              {day.closed && stages.length > 1 && (
                                <button
                                  type="button"
                                  disabled={savingSchedule}
                                  onClick={() =>
                                    handleToggleStageDayClosed(st.id, day.id, st.name, day.dayName)
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/80 dark:bg-slate-950/70 text-[10px] font-bold border border-current/20 cursor-pointer"
                                >
                                  <LockOpen className="w-3 h-3" />
                                  فتح
                                </button>
                              )}
                            </div>

                            {day.closed ? (
                              <div className="p-3 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
                                بدون اختبار ({st.name})
                              </div>
                            ) : (
                            <div className="p-3 space-y-2.5">
                            {/* Period 1 */}
                            <div className="space-y-1.5">
                              {day.period2.enabled && (
                                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                                  الفترة الأولى
                                </div>
                              )}
                              <input
                                type="text"
                                value={day.period1.subject}
                                onChange={(e) =>
                                  handleStageDayPeriodChange(
                                    st.id,
                                    day.id,
                                    'period1',
                                    'subject',
                                    e.target.value
                                  )
                                }
                                className="w-full h-9 px-2.5 py-0 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                              />
                              <div className="grid grid-cols-2 gap-2">
                                <LatinTimeInput
                                  ariaLabel={`بداية الفترة الأولى — ${st.name} — ${day.dayName}`}
                                  value={day.period1.startTime}
                                  onChange={(val) =>
                                    handleStageDayPeriodChange(
                                      st.id,
                                      day.id,
                                      'period1',
                                      'startTime',
                                      val
                                    )
                                  }
                                  className="w-full h-9 px-2 py-0 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                />
                                <LatinTimeInput
                                  ariaLabel={`نهاية الفترة الأولى — ${st.name} — ${day.dayName}`}
                                  value={day.period1.endTime}
                                  onChange={(val) =>
                                    handleStageDayPeriodChange(
                                      st.id,
                                      day.id,
                                      'period1',
                                      'endTime',
                                      val
                                    )
                                  }
                                  className="w-full h-9 px-2 py-0 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                />
                              </div>
                            </div>

                            {/* Break (الفسحة) between Period 1 & Period 2 */}
                            {day.period2.enabled && (
                              <div className="rounded-lg bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/60 p-2.5 space-y-1.5">
                                <div className="flex items-center justify-between text-[11px] font-bold text-amber-900 dark:text-amber-300">
                                  <span className="inline-flex items-center gap-1">
                                    <Coffee className="w-3.5 h-3.5" />
                                    الفسحة بين الفترتين
                                  </span>
                                  <span className="tabular-nums">{breakDur} د</span>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                  <LatinTimeInput
                                    ariaLabel={`بداية الفسحة — ${st.name} — ${day.dayName}`}
                                    value={day.breakStart || day.period1.endTime}
                                    onChange={(val) =>
                                      handleStageDayBreakChange(
                                        st.id,
                                        day.id,
                                        'breakStart',
                                        val
                                      )
                                    }
                                    className="w-full h-9 px-2 py-0 text-xs font-mono tabular-nums rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-950"
                                  />
                                  <LatinTimeInput
                                    ariaLabel={`نهاية الفسحة — ${st.name} — ${day.dayName}`}
                                    value={day.breakEnd || day.period2.startTime}
                                    onChange={(val) =>
                                      handleStageDayBreakChange(
                                        st.id,
                                        day.id,
                                        'breakEnd',
                                        val
                                      )
                                    }
                                    className="w-full h-9 px-2 py-0 text-xs font-mono tabular-nums rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-950"
                                  />
                                </div>
                              </div>
                            )}

                            {/* Period 2 */}
                            {day.period2.enabled && (
                              <div className="space-y-1.5">
                                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                                  الفترة الثانية
                                </div>
                                <input
                                  type="text"
                                  value={day.period2.subject}
                                  onChange={(e) =>
                                    handleStageDayPeriodChange(
                                      st.id,
                                      day.id,
                                      'period2',
                                      'subject',
                                      e.target.value
                                    )
                                  }
                                  className="w-full h-9 px-2.5 py-0 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                />
                                <div className="grid grid-cols-2 gap-2">
                                  <LatinTimeInput
                                    ariaLabel={`بداية الفترة الثانية — ${st.name} — ${day.dayName}`}
                                    value={day.period2.startTime}
                                    onChange={(val) =>
                                      handleStageDayPeriodChange(
                                        st.id,
                                        day.id,
                                        'period2',
                                        'startTime',
                                        val
                                      )
                                    }
                                    className="w-full h-9 px-2 py-0 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                  />
                                  <LatinTimeInput
                                    ariaLabel={`نهاية الفترة الثانية — ${st.name} — ${day.dayName}`}
                                    value={day.period2.endTime}
                                    onChange={(val) =>
                                      handleStageDayPeriodChange(
                                        st.id,
                                        day.id,
                                        'period2',
                                        'endTime',
                                        val
                                      )
                                    }
                                    className="w-full h-9 px-2 py-0 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                );
              })}
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={savingSchedule}
                onClick={handleAddExamDay}
                className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4 text-red-700 dark:text-red-400" />
                <span>إضافة يوم</span>
              </button>

              <button
                type="button"
                disabled={savingSchedule}
                onClick={handleSaveSchedule}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {savingSchedule ? 'جاري الحفظ...' : 'حفظ جداول جميع المراحل والتوقيت'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: UNIFIED HALLS MANAGEMENT, AUTO DISTRIBUTION & EXCEL IMPORT */}
      {effectiveSubTab === 'committees_excel' && (
        <div className="space-y-6">
          <CommitteesManagerView
            session={session}
            committees={committees}
            stages={sessionStages}
            defaultStageId={defaultStageId}
            teachers={teachers}
            schedule={schedule}
            schedulesByStageId={schedulesByStageId}
            onUpdateSession={onUpdateSession}
            onCreate={onCreateCommittee}
            onUpdate={onUpdateCommittee}
            onDelete={onDeleteCommittee}
            onClearOperationalData={onClearOperationalData}
            onShowQr={onShowQr}
            onShowAllQr={onShowAllQr}
            onOpenProctorView={onOpenProctorView}
            setupToolsOpen={showHallSetupTools}
            onJumpToSetupTools={() => setShowHallSetupTools((prev) => !prev)}
            renderTopSlot={(actionsBelowGenerate) =>
              showHallSetupTools ? (
                <div ref={hallSetupToolsRef} className="space-y-4">
                  <AutoDistributeCommitteesCard
                    committees={committees}
                    stages={stages}
                    hidePreviewGrid
                    actionsBelowGenerate={actionsBelowGenerate}
                    uploadedRows={parsedStudentRows.length > 0 ? parsedStudentRows : undefined}
                    onAutoDistribute={onAutoDistributeCommittees}
                    onDownloadTemplate={downloadCommitteesExcelTemplate}
                    onDownloadCommitteesTemplate={() => downloadPreDistributedCommitteesTemplate(committees)}
                    onTriggerImportCommittees={() => preDistributedFileInputRef.current?.click()}
                    onTriggerUpload={() => committeeFileInputRef.current?.click()}
                    onClearUploaded={() => {
                      setParsedStudentRows([]);
                      setParsedSummary([]);
                      setParsedHasUnassigned(false);
                    }}
                    onSuccess={(msg) => {
                      if (parsedStudentRows.length > 0) {
                        setParsedStudentRows([]);
                        setParsedSummary([]);
                        setParsedHasUnassigned(false);
                      }
                      showToast(msg);
                    }}
                  />

                  <input
                    ref={preDistributedFileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handlePreDistributedFileSelected}
                    className="hidden"
                  />

                  <input
                    ref={committeeFileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleCommitteeFileSelected}
                    className="hidden"
                  />

                  {preDistributedRows.length > 0 && (
                    <div className="rounded-xl border border-[#0A2A66]/20 dark:border-[#2C5299]/60 bg-[#F0F4FA] dark:bg-[#0A2A66]/20 p-4 space-y-3.5">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-sm font-bold text-[#0A2A66] dark:text-slate-100">
                            <FileSpreadsheet className="w-4 h-4 text-[#0A2A66] dark:text-[#8FB0EC] shrink-0" />
                            <span>
                              معاينة استيراد اللجان:{' '}
                              <span className="font-mono">{preDistributedRows.length}</span> طالب
                              موزعين على{' '}
                              <span className="font-mono">{preDistributedSummary.length}</span> لجنة
                            </span>
                          </div>
                          <p className="text-[11px] text-[#0A2A66]/80 dark:text-slate-300">
                            التصنيف التلقائي:{' '}
                            <strong className="font-semibold text-[#0A2A66] dark:text-[#8FB0EC]">
                              المرحلة المتوسطة (
                              {preDistributedSummary.filter((c) => c.stageId === 'stage-middle').length}{' '}
                              لجنة — الأول، الثاني، الثالث)
                            </strong>
                            {' · '}
                            <strong className="font-semibold text-[#0A2A66] dark:text-slate-200">
                              المرحلة الابتدائية (
                              {preDistributedSummary.filter((c) => c.stageId !== 'stage-middle').length}{' '}
                              لجنة — الرابع، الخامس، السادس)
                            </strong>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="inline-flex rounded-lg border border-[#0A2A66]/25 dark:border-[#2C5299]/60 bg-white dark:bg-slate-900 p-0.5 text-[11px]">
                            <button
                              type="button"
                              disabled={preDistPhones.phones.size === 0}
                              onClick={() => setPreDistImportMode('phones')}
                              className={`px-2.5 py-1.5 rounded-md font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
                                preDistImportMode === 'phones'
                                  ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white'
                                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              إضافة أرقام الجوال فقط
                            </button>
                            <button
                              type="button"
                              onClick={() => setPreDistImportMode('replace')}
                              className={`px-2.5 py-1.5 rounded-md font-semibold transition-colors cursor-pointer ${
                                preDistImportMode === 'replace'
                                  ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white'
                                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              استبدال اللجان الحالية
                            </button>
                            <button
                              type="button"
                              onClick={() => setPreDistImportMode('merge')}
                              className={`px-2.5 py-1.5 rounded-md font-semibold transition-colors cursor-pointer ${
                                preDistImportMode === 'merge'
                                  ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white'
                                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              دمج مع اللجان الحالية
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setPreDistributedRows([]);
                              setPreDistributedSummary([]);
                            }}
                            className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                          >
                            إلغاء
                          </button>

                          <button
                            type="button"
                            disabled={importingPreDistributed}
                            onClick={handleConfirmPreDistributedImport}
                            className="inline-flex items-center gap-1.5 min-h-[36px] px-4 py-1.5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-60 rounded-lg cursor-pointer shadow-xs"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            {importingPreDistributed
                              ? 'جاري الاستيراد...'
                              : preDistImportMode === 'phones'
                                ? `إضافة ${preDistPhones.phones.size} رقم`
                                : 'اعتماد استيراد اللجان وحفظها'}
                          </button>
                        </div>
                      </div>

                      {preDistImportMode === 'phones' ? (
                        <div className="text-xs leading-relaxed text-slate-800 dark:text-slate-200 space-y-1">
                          <p>
                            <strong>{preDistPhones.phones.size}</strong> رقم جاهز للإضافة. لن تتغير اللجان
                            ولا أرقام الجلوس ولا الحضور.
                          </p>
                          {preDistPhones.unmatched.length > 0 && (
                            <p className="text-amber-800 dark:text-amber-300">
                              لم أجدهم بين الطلاب الحاليين ({preDistPhones.unmatched.length}):{' '}
                              {preDistPhones.unmatched.join('، ')}
                            </p>
                          )}
                          {preDistPhones.invalid.length > 0 && (
                            <p className="text-amber-800 dark:text-amber-300">
                              رقم الجوال غير صحيح ({preDistPhones.invalid.length}):{' '}
                              {preDistPhones.invalid.join('، ')}
                            </p>
                          )}
                        </div>
                      ) : (
                        preDistImportMode === 'replace' &&
                        committeesToRemove.length > 0 && (
                          <p role="alert" className="text-xs font-bold text-red-700 dark:text-red-400">
                            تنبيه: الاستبدال سيحذف اللجان غير الموجودة في الملف:{' '}
                            {committeesToRemove.map((c) => c.name).join('، ')}
                          </p>
                        )
                      )}

                      {/* Committees summary chips */}
                      <div className="flex flex-wrap gap-1.5">
                        {preDistributedSummary.map((item) => {
                          const isMiddle = item.stageId === 'stage-middle';
                          return (
                            <div
                              key={item.number}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border bg-white dark:bg-slate-900 text-[11px] text-slate-700 dark:text-slate-200 ${
                                isMiddle
                                  ? 'border-[#0A2A66]/30 dark:border-[#2C5299]/70'
                                  : 'border-[#0A2A66]/20 dark:border-[#2C5299]/50'
                              }`}
                            >
                              <span
                                className={`font-bold ${
                                  isMiddle
                                    ? 'text-[#0A2A66] dark:text-[#8FB0EC]'
                                    : 'text-[#0A2A66] dark:text-slate-200'
                                }`}
                              >
                                لجنة {item.number}
                              </span>
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                  isMiddle
                                    ? 'bg-[#E6ECF7] dark:bg-[#0A2A66]/50 text-[#0A2A66] dark:text-slate-100'
                                    : 'bg-[#EEF2F9] dark:bg-[#0A2A66]/35 text-[#0A2A66] dark:text-slate-200'
                                }`}
                              >
                                {isMiddle ? 'متوسط' : 'ابتدائي'}
                              </span>
                              <span className="text-slate-400">·</span>
                              <span className="font-mono font-semibold">{item.count}</span>
                              <span className="text-slate-500 dark:text-slate-400">طالب</span>
                              {item.firstSeat && (
                                <>
                                  <span className="text-slate-400">·</span>
                                  <span
                                    className="font-mono text-[10px] text-slate-500 dark:text-slate-400"
                                    dir="ltr"
                                  >
                                    {item.lastSeat && item.lastSeat !== item.firstSeat
                                      ? `${item.firstSeat}–${item.lastSeat}`
                                      : item.firstSeat}
                                  </span>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Sample rows preview table */}
                      <div className="overflow-x-auto rounded-lg border border-[#0A2A66]/20 dark:border-[#2C5299]/60 bg-white dark:bg-slate-900">
                        <table className="w-full text-right text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-800/70 text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                            <tr>
                              <th className="py-2 px-3 font-semibold">الصف</th>
                              <th className="py-2 px-3 font-semibold">الاسم</th>
                              <th className="py-2 px-3 font-semibold">الهوية</th>
                              <th className="py-2 px-3 font-semibold">رقم الجلوس</th>
                              <th className="py-2 px-3 font-semibold">اللجنة</th>
                              <th className="py-2 px-3 font-semibold">المرحلة</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-slate-800 dark:text-slate-200">
                            {preDistributedRows.slice(0, 5).map((row, idx) => {
                              const sum = preDistributedSummary.find(
                                (c) => c.number === row.committeeNumber
                              );
                              const stageText =
                                row.stage ||
                                (sum?.stageId === 'stage-middle'
                                  ? 'المرحلة المتوسطة'
                                  : 'المرحلة الابتدائية');
                              return (
                                <tr key={`${row.committeeNumber}-${row.seatNumber}-${idx}`}>
                                  <td className="py-1.5 px-3 whitespace-nowrap">
                                    {row.grade || '—'}
                                  </td>
                                  <td className="py-1.5 px-3 font-medium whitespace-nowrap">
                                    {row.name}
                                  </td>
                                  <td className="py-1.5 px-3 font-mono whitespace-nowrap" dir="ltr">
                                    {row.nationalId || '—'}
                                  </td>
                                  <td
                                    className="py-1.5 px-3 font-mono font-semibold text-[#0A2A66] dark:text-[#8FB0EC] whitespace-nowrap"
                                    dir="ltr"
                                  >
                                    {row.seatNumber || '—'}
                                  </td>
                                  <td className="py-1.5 px-3 font-semibold whitespace-nowrap">
                                    لجنة {row.committeeNumber}
                                  </td>
                                  <td className="py-1.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                    {stageText}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                        {preDistributedRows.length > 5 && (
                          <div className="px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40 border-t border-slate-100 dark:border-slate-800">
                            يتم عرض أول 5 سجلات من إجمالي{' '}
                            <span className="font-mono font-semibold">
                              {preDistributedRows.length}
                            </span>{' '}
                            طالب.
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {parsedStudentRows.length > 0 && !parsedHasUnassigned && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="text-xs text-slate-700 dark:text-slate-300">
                          معاينة البيانات قبل الاعتماد:{' '}
                          <strong className="font-mono text-slate-950 dark:text-white">
                            {parsedStudentRows.length}
                          </strong>{' '}
                          طالب في{' '}
                          <strong className="font-mono text-slate-950 dark:text-white">
                            {parsedSummary.length}
                          </strong>{' '}
                          لجنة
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setParsedStudentRows([]);
                              setParsedSummary([]);
                              setParsedHasUnassigned(false);
                            }}
                            className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
                          >
                            إلغاء
                          </button>
                          <button
                            type="button"
                            disabled={importingCommittees}
                            onClick={handleConfirmCommitteesImport}
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-60 rounded-lg cursor-pointer"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            {importingCommittees ? 'جاري التنفيذ...' : 'اعتماد الاستيراد وحفظ اللجان'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : null
            }
          />
        </div>
      )}

      {/* SUB-TAB 3: TEACHERS IMPORT & COMMITTEE ASSIGNMENT */}
      {effectiveSubTab === 'teachers' && (
        <div className="space-y-5">
          <TeachersManagementPanel
            teachers={teachers}
            paperClasses={paperClasses}
            onImportTeachers={onImportTeachers}
            onAddTeacher={onAddTeacher}
            onUpdateTeacher={onUpdateTeacher}
            onDeleteTeacher={onDeleteTeacher}
            onNotify={showToast}
            onError={(msg) => setErrorMsg(msg)}
          />

          {/* Weekly Proctor & Standby Schedule Matrix (Days x Stages x Period 1 / Break / Period 2) */}
          <ProctorScheduleMatrix
            stages={stages}
            committees={sortedCommittees}
            teachers={teachers}
            weekDays={weekDays}
            activeDayId={schedule.day.id}
            activeStageId={activeStageId}
            proctorSchedule={session.proctorSchedule}
            onSaveProctorSchedule={async (nextSchedule) => {
              await onUpdateSession({ proctorSchedule: nextSchedule });
            }}
            onAutoDistribute={async () => {
              const generated = buildAutoProctorSchedule(
                stages,
                sortedCommittees,
                teachers,
                activeStageId
              );
              await onUpdateSession({ proctorSchedule: generated });
              showToast(
                'تم التوزيع التلقائي للمراقبين والمنتظر الأول والمنتظر الثاني على جميع الأيام واللجان والفسحة.'
              );
            }}
          />
        </div>
      )}
      <CommitteeStickersModal
        open={stickersModalOpen}
        committees={committees}
        onClose={() => setStickersModalOpen(false)}
        onSuccess={(msg) => showToast(msg)}
      />
      <QuestionEnvelopeModal
        open={envelopeModalOpen}
        session={session}
        committees={committees}
        teachers={teachers}
        onClose={() => setEnvelopeModalOpen(false)}
        onSuccess={(msg) => showToast(msg)}
      />
      <EnvelopeStickersModal
        open={envelopeStickersModalOpen}
        session={session}
        committees={committees}
        teachers={teachers}
        onClose={() => setEnvelopeStickersModalOpen(false)}
        onSuccess={(msg) => showToast(msg)}
      />
      <QuestionsSubmissionModal
        open={questionsSubmissionModalOpen}
        session={session}
        stages={stages}
        committees={committees}
        teachers={teachers}
        onClose={() => setQuestionsSubmissionModalOpen(false)}
        onSuccess={(msg) => showToast(msg)}
      />
      <GradeAdjustmentModal
        open={gradeAdjustmentModalOpen}
        session={session}
        committees={committees}
        teachers={teachers}
        onClose={() => setGradeAdjustmentModalOpen(false)}
        onSuccess={(msg) => showToast(msg)}
      />
      <LateStudentReportModal
        open={lateStudentReportModalOpen}
        session={session}
        committees={committees}
        teachers={teachers}
        onClose={() => setLateStudentReportModalOpen(false)}
        onSuccess={(msg) => showToast(msg)}
      />
      <EnvelopeOpeningMinutesModal
        open={envelopeOpeningMinutesModalOpen}
        session={session}
        committees={committees}
        teachers={teachers}
        onClose={() => setEnvelopeOpeningMinutesModalOpen(false)}
        onSuccess={(msg) => showToast(msg)}
      />
      <CheatingReportModal
        open={cheatingReportModalOpen}
        session={session}
        committees={committees}
        teachers={teachers}
        onClose={() => setCheatingReportModalOpen(false)}
        onSuccess={(msg) => showToast(msg)}
      />
      <QuestionErrorReportModal
        open={questionErrorReportModalOpen}
        session={session}
        committees={committees}
        teachers={teachers}
        onClose={() => setQuestionErrorReportModalOpen(false)}
        onSuccess={(msg) => showToast(msg)}
      />
      <AnswerSheetsReceiptModal
        open={answerSheetsReceiptModalOpen}
        session={session}
        committees={committees}
        teachers={teachers}
        onClose={() => setAnswerSheetsReceiptModalOpen(false)}
        onSuccess={(msg) => showToast(msg)}
      />
      <DailyPapersFlowModal
        open={dailyPapersFlowModalOpen}
        session={session}
        committees={committees}
        teachers={teachers}
        onClose={() => setDailyPapersFlowModalOpen(false)}
        onSuccess={(msg) => showToast(msg)}
      />
      <AttendanceAbsenceReportModal
        open={attendanceAbsenceReportModalOpen}
        session={session}
        committees={committees}
        teachers={teachers}
        onClose={() => setAttendanceAbsenceReportModalOpen(false)}
        onSuccess={(msg) => showToast(msg)}
      />
      <AnswerSheetHandoverModal
        open={answerSheetHandoverModalOpen}
        session={session}
        committees={committees}
        teachers={teachers}
        onClose={() => setAnswerSheetHandoverModalOpen(false)}
        onSuccess={(msg) => showToast(msg)}
      />
      <BrandFontModal
        open={brandFontModalOpen}
        onClose={() => setBrandFontModalOpen(false)}
        onSuccess={(msg) => showToast(msg)}
      />
    </section>
  );
}
