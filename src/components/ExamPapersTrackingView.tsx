import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import * as XLSX from 'xlsx';
import {
  Archive,
  BookOpen,
  Check,
  CheckCheck,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  FileCheck2,
  FileSearch,
  FolderInput,
  Inbox,
  Lock,
  LockOpen,
  PenLine,
  Printer,
  RotateCcw,
  ScanLine,
  Undo2,
} from 'lucide-react';
import {
  Committee,
  DEFAULT_EXAM_DAYS,
  ExamSession,
  PaperClassSection,
  PaperTrackingMap,
  PaperTrackingRecord,
  StageSchedule,
  TeacherRecord,
} from '../types/control';
import { PaperTrackingPatchInput } from '../hooks/useControlRoom';
import {
  computeDateFromSunday,
  LiveScheduleState,
  resolveScheduledPeriodForDisplay,
} from '../utils/schedule';
import { detectPaperGradeBucket } from '../utils/paperGrades';
import { RCJY_LOGO_URL } from '../utils/rcjyBrand';
import { formatTimeShort } from '../utils/time';
import { toLatinDigits } from '../utils/digits';
import { PapersProgressChart } from './PapersProgressChart';

const CONTROL_HEAD_PIN = '320';

type WorkflowField =
  | 'questionsCopiedAt'
  | 'receivedFromProctorsAt'
  | 'essayGradedAt'
  | 'autoGradedAt'
  | 'recordedAt'
  | 'auditedAt'
  | 'printedAt'
  | 'matchedAt'
  | 'answerSheetsReceivedAt'
  | 'archivedAt';

type StepTone =
  | 'red'
  | 'slate'
  | 'amber'
  | 'orange'
  | 'blue'
  | 'indigo'
  | 'sky'
  | 'violet'
  | 'teal'
  | 'emerald';

type PipelineStatus =
  | 'all'
  | 'not_started'
  | 'questions_copied'
  | 'received_from_proctors'
  | 'essay_graded'
  | 'auto_graded'
  | 'recorded'
  | 'audited'
  | 'printed'
  | 'matched'
  | 'answer_sheets_received'
  | 'archived';

interface WorkflowStepDef {
  field: WorkflowField;
  statusKey: Exclude<PipelineStatus, 'all' | 'not_started'>;
  num: number;
  label: string;
  shortLabel: string;
  tone: StepTone;
  summaryTextClass: string;
}

const STEP_COPY_QUESTIONS: WorkflowStepDef = {
  field: 'questionsCopiedAt',
  statusKey: 'questions_copied',
  num: 1,
  label: 'تصوير الأسئلة',
  shortLabel: 'تصوير الأسئلة',
  tone: 'red',
  summaryTextClass: 'text-red-700 dark:text-red-400',
};

const MERGED_WORKFLOW_STEPS: WorkflowStepDef[] = [
  {
    field: 'receivedFromProctorsAt',
    statusKey: 'received_from_proctors',
    num: 2,
    label: 'الاستلام من الملاحظين',
    shortLabel: 'استلام الملاحظين',
    tone: 'slate',
    summaryTextClass: 'text-slate-900 dark:text-slate-100',
  },
  {
    field: 'essayGradedAt',
    statusKey: 'essay_graded',
    num: 3,
    label: 'تصحيح مقالي',
    shortLabel: 'تصحيح مقالي',
    tone: 'amber',
    summaryTextClass: 'text-amber-700 dark:text-amber-400',
  },
  {
    field: 'autoGradedAt',
    statusKey: 'auto_graded',
    num: 4,
    label: 'التصحيح الآلي',
    shortLabel: 'تصحيح آلي',
    tone: 'orange',
    summaryTextClass: 'text-orange-700 dark:text-orange-400',
  },
  {
    field: 'recordedAt',
    statusKey: 'recorded',
    num: 5,
    label: 'الرصد',
    shortLabel: 'الرصد',
    tone: 'blue',
    summaryTextClass: 'text-[#0A2A66] dark:text-[#8FB0EC]',
  },
  {
    field: 'auditedAt',
    statusKey: 'audited',
    num: 6,
    label: 'التدقيق',
    shortLabel: 'التدقيق',
    tone: 'indigo',
    summaryTextClass: 'text-[#0A2A66] dark:text-[#8FB0EC]',
  },
  {
    field: 'printedAt',
    statusKey: 'printed',
    num: 7,
    label: 'الطباعة',
    shortLabel: 'الطباعة',
    tone: 'sky',
    summaryTextClass: 'text-[#0A2A66] dark:text-[#8FB0EC]',
  },
  {
    field: 'matchedAt',
    statusKey: 'matched',
    num: 8,
    label: 'المطابقة',
    shortLabel: 'المطابقة',
    tone: 'violet',
    summaryTextClass: 'text-violet-700 dark:text-violet-400',
  },
  {
    field: 'answerSheetsReceivedAt',
    statusKey: 'answer_sheets_received',
    num: 9,
    label: 'استلام أوراق الإجابة',
    shortLabel: 'أوراق الإجابة',
    tone: 'teal',
    summaryTextClass: 'text-teal-700 dark:text-teal-400',
  },
  {
    field: 'archivedAt',
    statusKey: 'archived',
    num: 10,
    label: 'الحفظ',
    shortLabel: 'الحفظ',
    tone: 'emerald',
    summaryTextClass: 'text-emerald-700 dark:text-emerald-400',
  },
];

const WORKFLOW_STEPS: WorkflowStepDef[] = [STEP_COPY_QUESTIONS, ...MERGED_WORKFLOW_STEPS];

const PIPELINE_LABEL: Record<Exclude<PipelineStatus, 'all'>, string> = {
  not_started: 'لم يبدأ',
  questions_copied: 'تصوير الأسئلة',
  received_from_proctors: 'الاستلام من الملاحظين',
  essay_graded: 'تصحيح مقالي',
  auto_graded: 'التصحيح الآلي',
  recorded: 'الرصد',
  audited: 'التدقيق',
  printed: 'الطباعة',
  matched: 'المطابقة',
  answer_sheets_received: 'استلام أوراق الإجابة',
  archived: 'تم الحفظ',
};

interface ExamPapersTrackingViewProps {
  session: ExamSession;
  committees: Committee[];
  stages: StageSchedule[];
  teachers: TeacherRecord[];
  paperClasses: Record<string, PaperClassSection[]>;
  paperTracking: PaperTrackingMap;
  schedule: LiveScheduleState;
  onUpdatePaperClasses: (
    stageId: string,
    classes: PaperClassSection[]
  ) => Promise<Record<string, PaperClassSection[]>>;
  onUpdatePaperTracking: (records: PaperTrackingPatchInput[]) => Promise<PaperTrackingMap>;
}

interface ResolvedClassRow {
  classSection: PaperClassSection;
  stage: StageSchedule;
  key: string;
  record: PaperTrackingRecord | undefined;
  subject: string;
  timeRange: string;
  isClosedOrDisabled: boolean;
  closedReason: string | null;
  teacherName: string;
  completedCount: number;
}

interface GradeCohortGroup {
  gradeKey: string;
  gradeLabel: string;
  gradeOrder: number;
  stage: StageSchedule;
  subject: string;
  isClosedOrDisabled: boolean;
  rows: ResolvedClassRow[];
  // Resolved shared timestamps for steps 2..10 (read from first row that has it)
  mergedStamps: Record<WorkflowField, string | null>;
  mergedNotes: string;
  copiedSectionsCount: number;
  allQuestionsCopied: boolean;
  completedSteps: number; // total completed class-steps across all rows
  totalSteps: number; // rows.length * 10
  completionPercent: number;
  completedTasksSummary: number; // 0..10 logical tasks completed for display
  pipelineStage: Exclude<PipelineStatus, 'all'>;
}

interface StageSubjectGroup {
  stage: StageSchedule;
  subject: string;
  timeRange: string;
  isClosedOrDisabled: boolean;
  closedReason: string | null;
  gradeGroups: GradeCohortGroup[];
  allClassCount: number;
  stageCompletionPercent: number;
}

function getCompletedCount(record?: PaperTrackingRecord): number {
  if (!record) return 0;
  let count = 0;
  for (const step of WORKFLOW_STEPS) {
    if (record[step.field]) count++;
  }
  return count;
}

function buildTrackingKey(
  dayId: string,
  periodNumber: 1 | 2,
  stageId: string,
  classId: string
): string {
  return `${dayId}::p${periodNumber}::${stageId}::${classId}`;
}

function formatStampTime(iso?: string | null): string {
  if (!iso) return '';
  if (/^\d{2}:\d{2}$/.test(iso)) return iso;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return formatTimeShort(iso);
}

function normalizeMatchText(value: string): string {
  return value
    .replace(/[\u0640\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\s+(\d+)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function specialtiesMatchSubject(specialty: string, subject: string): boolean {
  const sp = normalizeMatchText(specialty);
  const sb = normalizeMatchText(subject);
  if (!sp || !sb) return false;
  if (sp === sb || sb.includes(sp) || sp.includes(sb)) return true;
  if (sp.includes('رياضيات') && sb.includes('رياضيات')) return true;
  if (sp.includes('علوم') && sb.includes('علوم')) return true;
  if (sp.includes('انجليز') && sb.includes('انجليز')) return true;
  if ((sp.includes('عربي') || sp.includes('لغتي')) && (sb.includes('عربي') || sb.includes('لغتي')))
    return true;
  if (sp.includes('اسلام') && sb.includes('اسلام')) return true;
  if (sp.includes('اجتماع') && sb.includes('اجتماع')) return true;
  if (sp.includes('رقمي') && sb.includes('رقمي')) return true;
  if (sp.includes('فني') && sb.includes('فني')) return true;
  if (sp.includes('ناقد') && sb.includes('ناقد')) return true;
  return false;
}

function findSubjectTeacherForClass(
  teachers: TeacherRecord[],
  subject: string,
  className: string
): string {
  const targetClass = normalizeMatchText(className);
  if (!targetClass || !subject) return '';

  for (const t of teachers) {
    if (!t.specialty || !t.teachingClasses) continue;
    if (!specialtiesMatchSubject(t.specialty, subject)) continue;
    const classesList = t.teachingClasses
      .split(/[،,/\n-]+/)
      .map((item) => normalizeMatchText(item))
      .filter(Boolean);
    if (classesList.some((c) => c === targetClass)) {
      return t.name;
    }
  }
  return '';
}

function getProgressStrokeClass(percent: number): string {
  if (percent >= 100) return 'stroke-emerald-600 dark:stroke-emerald-500';
  if (percent >= 70) return 'stroke-[#0A2A66] dark:stroke-[#5B80C4]';
  if (percent >= 40) return 'stroke-amber-500 dark:stroke-amber-400';
  if (percent > 0) return 'stroke-red-600 dark:stroke-red-500';
  return 'stroke-slate-300 dark:stroke-slate-700';
}

function getProgressTextClass(percent: number): string {
  if (percent >= 100) return 'text-emerald-700 dark:text-emerald-400';
  if (percent >= 70) return 'text-[#0A2A66] dark:text-[#8FB0EC]';
  if (percent >= 40) return 'text-amber-700 dark:text-amber-400';
  if (percent > 0) return 'text-red-700 dark:text-red-400';
  return 'text-slate-500 dark:text-slate-400';
}

export function ExamPapersTrackingView({
  session,
  stages,
  teachers,
  paperClasses,
  paperTracking,
  schedule,
  onUpdatePaperTracking,
}: ExamPapersTrackingViewProps) {
  const initialDisplayPeriod = useMemo(
    () => resolveScheduledPeriodForDisplay(schedule).periodNumber ?? 1,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [selectedDayId, setSelectedDayId] = useState<string>(() => schedule.day.id || 'day-sun');
  const [selectedPeriod, setSelectedPeriod] = useState<1 | 2>(initialDisplayPeriod);
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isLogUnlocked, setIsLogUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  const handleUnlockLog = (e: FormEvent) => {
    e.preventDefault();
    const normalized = toLatinDigits(pinInput).trim();
    if (normalized === CONTROL_HEAD_PIN) {
      setIsLogUnlocked(true);
      setPinInput('');
      setPinError(null);
      return;
    }
    setPinError('الرقم السري غير صحيح. يرجى إدخال الرقم السري الخاص برئيس الكنترول.');
  };

  const handleLockLog = () => {
    setIsLogUnlocked(false);
    setPinInput('');
    setPinError(null);
  };

  const daysStripRef = useRef<HTMLDivElement | null>(null);
  const dayButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hasCenteredDayStripRef = useRef(false);

  // Keep the selected day button 100% fully visible (centered) in the horizontal days strip
  useEffect(() => {
    const centerSelectedDay = (behavior: ScrollBehavior) => {
      const container = daysStripRef.current;
      const btn = dayButtonRefs.current[selectedDayId];
      if (!container || !btn) return;
      const containerRect = container.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      if (containerRect.width === 0 || btnRect.width === 0) return;

      const delta =
        btnRect.left + btnRect.width / 2 - (containerRect.left + containerRect.width / 2);
      if (Math.abs(delta) < 1) return;
      container.scrollBy({ left: delta, behavior });
    };

    const behavior: ScrollBehavior = hasCenteredDayStripRef.current ? 'smooth' : 'auto';
    const rafId = window.requestAnimationFrame(() => {
      centerSelectedDay(behavior);
      hasCenteredDayStripRef.current = true;
    });

    const container = daysStripRef.current;
    let ro: ResizeObserver | undefined;
    if (container && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        centerSelectedDay('auto');
      });
      ro.observe(container);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [selectedDayId, isLogUnlocked]);

  const baseDays = useMemo(() => {
    const firstStageDays = stages[0]?.scheduleDays;
    if (Array.isArray(firstStageDays) && firstStageDays.length > 0) return firstStageDays;
    if (Array.isArray(session.scheduleDays) && session.scheduleDays.length > 0) {
      return session.scheduleDays;
    }
    return DEFAULT_EXAM_DAYS;
  }, [stages, session.scheduleDays]);

  const selectedDayInfo = useMemo(() => {
    const idx = Math.max(
      0,
      baseDays.findIndex((d) => d.id === selectedDayId)
    );
    const day = baseDays[idx] ?? baseDays[0];
    const offset = Number.isFinite(day?.weekdayIndex) ? day.weekdayIndex : idx;
    const computed = computeDateFromSunday(session.weekStartDate, offset);
    return {
      day,
      idx,
      hijri: computed?.hijri ?? '',
      gregorian: computed?.gregorian ?? '',
    };
  }, [baseDays, selectedDayId, session.weekStartDate]);

  const visibleStages = useMemo(() => {
    if (stageFilter === 'all') return stages;
    return stages.filter((s) => s.id === stageFilter);
  }, [stages, stageFilter]);

  // Build subject groups -> grade cohorts -> individual class rows
  const allGroups = useMemo<StageSubjectGroup[]>(() => {
    return visibleStages.map((stage) => {
      const stageDays = stage.scheduleDays ?? baseDays;
      const stageDay =
        stageDays.find((d) => d.id === selectedDayId) ??
        stageDays[selectedDayInfo.idx] ??
        stageDays[0];

      const periodSlot = selectedPeriod === 1 ? stageDay?.period1 : stageDay?.period2;
      const dayClosed = Boolean(stageDay?.closed);
      const periodDisabled = !periodSlot?.enabled;
      const isClosedOrDisabled = dayClosed || periodDisabled;
      const closedReason = dayClosed
        ? 'يوم مغلق (بدون اختبار)'
        : periodDisabled
          ? 'الفترة مغلقة'
          : null;

      const subject = isClosedOrDisabled
        ? closedReason || 'بدون اختبار'
        : periodSlot?.subject || 'اختبار الفترة';
      const timeRange =
        !isClosedOrDisabled && periodSlot?.startTime && periodSlot?.endTime
          ? `${periodSlot.startTime} – ${periodSlot.endTime}`
          : '';

      const classes = paperClasses[stage.id] ?? [];

      // Group class sections into grade cohorts (رابع، خامس، سادس / أول، ثاني، ثالث متوسط)
      const cohortMap = new Map<
        string,
        {
          gradeKey: string;
          gradeLabel: string;
          gradeOrder: number;
          rows: ResolvedClassRow[];
        }
      >();

      for (const cls of classes) {
        const bucket = detectPaperGradeBucket(stage, cls.name);
        const key = buildTrackingKey(selectedDayId, selectedPeriod, stage.id, cls.id);
        const record = paperTracking[key];
        const matchedTeacher = !isClosedOrDisabled
          ? findSubjectTeacherForClass(teachers, subject, cls.name)
          : '';
        const teacherName =
          record?.teacherName !== undefined && record.teacherName !== ''
            ? record.teacherName
            : matchedTeacher || cls.teacherName || '';

        const resolvedRow: ResolvedClassRow = {
          classSection: cls,
          stage,
          key,
          record,
          subject,
          timeRange,
          isClosedOrDisabled,
          closedReason,
          teacherName,
          completedCount: getCompletedCount(record),
        };

        const existing = cohortMap.get(bucket.key);
        if (existing) {
          existing.rows.push(resolvedRow);
        } else {
          cohortMap.set(bucket.key, {
            gradeKey: bucket.key,
            gradeLabel: bucket.label,
            gradeOrder: bucket.order,
            rows: [resolvedRow],
          });
        }
      }

      const gradeGroups: GradeCohortGroup[] = Array.from(cohortMap.values())
        .sort((a, b) => a.gradeOrder - b.gradeOrder)
        .map((grp) => {
          const copiedSectionsCount = grp.rows.filter((r) =>
            Boolean(r.record?.questionsCopiedAt)
          ).length;
          const allQuestionsCopied =
            grp.rows.length > 0 && copiedSectionsCount === grp.rows.length;

          const mergedStamps = {} as Record<WorkflowField, string | null>;
          for (const step of WORKFLOW_STEPS) {
            const firstWithStamp = grp.rows.find((r) => Boolean(r.record?.[step.field]));
            if (step.field === 'questionsCopiedAt') {
              mergedStamps[step.field] = allQuestionsCopied
                ? (firstWithStamp?.record?.questionsCopiedAt ?? null)
                : null;
            } else {
              mergedStamps[step.field] = firstWithStamp?.record?.[step.field] ?? null;
            }
          }

          const completedSteps = grp.rows.reduce((acc, r) => acc + r.completedCount, 0);
          const totalSteps = grp.rows.length * WORKFLOW_STEPS.length;
          const completionPercent =
            totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0;

          // Logical pipeline stage for the grade cohort
          let pipelineStage: Exclude<PipelineStatus, 'all'> = 'not_started';
          for (let i = MERGED_WORKFLOW_STEPS.length - 1; i >= 0; i--) {
            const st = MERGED_WORKFLOW_STEPS[i];
            if (mergedStamps[st.field]) {
              pipelineStage = st.statusKey;
              break;
            }
          }
          if (pipelineStage === 'not_started' && copiedSectionsCount > 0) {
            pipelineStage = 'questions_copied';
          }

          const mergedStepsDone = MERGED_WORKFLOW_STEPS.filter((st) =>
            Boolean(mergedStamps[st.field])
          ).length;
          const completedTasksSummary = mergedStepsDone + (allQuestionsCopied ? 1 : 0);

          const mergedNotes =
            grp.rows.find((r) => Boolean(r.record?.notes?.trim()))?.record?.notes ?? '';

          return {
            gradeKey: `${stage.id}::${grp.gradeKey}`,
            gradeLabel: grp.gradeLabel,
            gradeOrder: grp.gradeOrder,
            stage,
            subject,
            isClosedOrDisabled,
            rows: grp.rows,
            mergedStamps,
            mergedNotes,
            copiedSectionsCount,
            allQuestionsCopied,
            completedSteps,
            totalSteps,
            completionPercent,
            completedTasksSummary,
            pipelineStage,
          };
        });

      const stageDone = gradeGroups.reduce((acc, g) => acc + g.completedSteps, 0);
      const stageTotal = gradeGroups.reduce((acc, g) => acc + g.totalSteps, 0);
      const stageCompletionPercent =
        stageTotal > 0 ? Math.round((stageDone / stageTotal) * 100) : 0;

      return {
        stage,
        subject,
        timeRange,
        isClosedOrDisabled,
        closedReason,
        gradeGroups,
        allClassCount: classes.length,
        stageCompletionPercent,
      };
    });
  }, [
    visibleStages,
    baseDays,
    selectedDayId,
    selectedDayInfo.idx,
    selectedPeriod,
    paperClasses,
    paperTracking,
    teachers,
  ]);

  const allGradeGroups = useMemo(
    () => allGroups.flatMap((g) => g.gradeGroups),
    [allGroups]
  );
  const allRows = useMemo(
    () => allGradeGroups.flatMap((g) => g.rows),
    [allGradeGroups]
  );

  const filteredGroups = allGroups;

  const uncopiedOpenGrades = useMemo(
    () =>
      allGradeGroups.filter(
        (grp) => !grp.isClosedOrDisabled && !grp.allQuestionsCopied
      ),
    [allGradeGroups]
  );

  const uncopiedOpenRows = useMemo(
    () =>
      allRows.filter(
        (row) => !row.isClosedOrDisabled && !row.record?.questionsCopiedAt
      ),
    [allRows]
  );

  const period2EnabledAnywhere = useMemo(() => {
    return stages.some((st) => {
      const d =
        st.scheduleDays.find((x) => x.id === selectedDayId) ??
        st.scheduleDays[selectedDayInfo.idx];
      return Boolean(d && !d.closed && d.period2?.enabled);
    });
  }, [stages, selectedDayId, selectedDayInfo.idx]);

  const showToast = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  // Patch all sections of a grade cohort together (unified per grade across steps 1..10)
  const patchGradeGroup = async (
    gradeGroup: GradeCohortGroup,
    patch: Omit<PaperTrackingPatchInput, 'dayId' | 'periodNumber' | 'stageId' | 'classId'>
  ) => {
    setSavingKey(gradeGroup.gradeKey);
    try {
      await onUpdatePaperTracking(
        gradeGroup.rows.map((row) => ({
          dayId: selectedDayId,
          periodNumber: selectedPeriod,
          stageId: row.stage.id,
          classId: row.classSection.id,
          ...patch,
        }))
      );
    } catch {
      showToast('تعذر حفظ التحديث، حاول مرة أخرى');
    } finally {
      setSavingKey(null);
    }
  };

  const handleCompleteMergedStep = async (gradeGroup: GradeCohortGroup, field: WorkflowField) => {
    await patchGradeGroup(gradeGroup, { [field]: new Date().toISOString() });
  };

  const handleUndoMergedStep = async (gradeGroup: GradeCohortGroup, field: WorkflowField) => {
    await patchGradeGroup(gradeGroup, { [field]: null });
  };

  const handleResetGradeGroup = async (gradeGroup: GradeCohortGroup) => {
    await patchGradeGroup(gradeGroup, {
      questionsCopiedAt: null,
      receivedFromProctorsAt: null,
      essayGradedAt: null,
      autoGradedAt: null,
      recordedAt: null,
      auditedAt: null,
      printedAt: null,
      matchedAt: null,
      answerSheetsReceivedAt: null,
      archivedAt: null,
      notes: '',
    });
    showToast(`تم تصفير سجل ${gradeGroup.gradeLabel}`);
  };

  const handleCopyAllQuestions = async () => {
    if (uncopiedOpenRows.length === 0) return;
    setBulkSaving(true);
    try {
      const nowIso = new Date().toISOString();
      await onUpdatePaperTracking(
        uncopiedOpenRows.map((row) => ({
          dayId: selectedDayId,
          periodNumber: selectedPeriod,
          stageId: row.stage.id,
          classId: row.classSection.id,
          questionsCopiedAt: nowIso,
        }))
      );
      showToast(`تم تأكيد تصوير الأسئلة لجميع الصفوف (${uncopiedOpenGrades.length})`);
    } catch {
      showToast('تعذر حفظ التحديث الجماعي');
    } finally {
      setBulkSaving(false);
    }
  };

  const handleExportExcel = () => {
    const periodLabel = selectedPeriod === 1 ? 'الفترة الأولى' : 'الفترة الثانية';
    const exportRows = filteredGroups.flatMap((g) =>
      g.gradeGroups.flatMap((gg) =>
        gg.rows.map((row) => ({
          المرحلة: row.stage.name,
          المادة: row.subject,
          الصف: gg.gradeLabel,
          الفصل: row.classSection.name,
          الأستاذ: row.teacherName || '—',
          '1. تصوير الأسئلة': formatStampTime(row.record?.questionsCopiedAt) || '—',
          '2. الاستلام من الملاحظين': formatStampTime(gg.mergedStamps.receivedFromProctorsAt) || '—',
          '3. تصحيح مقالي': formatStampTime(gg.mergedStamps.essayGradedAt) || '—',
          '4. التصحيح الآلي': formatStampTime(gg.mergedStamps.autoGradedAt) || '—',
          '5. الرصد': formatStampTime(gg.mergedStamps.recordedAt) || '—',
          '6. التدقيق': formatStampTime(gg.mergedStamps.auditedAt) || '—',
          '7. الطباعة': formatStampTime(gg.mergedStamps.printedAt) || '—',
          '8. المطابقة': formatStampTime(gg.mergedStamps.matchedAt) || '—',
          '9. استلام أوراق الإجابة': formatStampTime(gg.mergedStamps.answerSheetsReceivedAt) || '—',
          '10. الحفظ': formatStampTime(gg.mergedStamps.archivedAt) || '—',
          'نسبة الإنجاز': `${gg.completionPercent}%`,
          'الحالة الحالية': PIPELINE_LABEL[gg.pipelineStage],
          ملاحظات: gg.mergedNotes || '',
        }))
      )
    );

    const ws = XLSX.utils.json_to_sheet(exportRows);
    ws['!cols'] = [
      { wch: 16 },
      { wch: 16 },
      { wch: 14 },
      { wch: 14 },
      { wch: 20 },
      { wch: 15 },
      { wch: 18 },
      { wch: 14 },
      { wch: 14 },
      { wch: 12 },
      { wch: 12 },
      { wch: 12 },
      { wch: 12 },
      { wch: 18 },
      { wch: 12 },
      { wch: 13 },
      { wch: 18 },
      { wch: 22 },
    ];
    const wb = XLSX.utils.book_new();
    if (!wb.Workbook) wb.Workbook = {};
    wb.Workbook.Views = [{ RTL: true }];
    XLSX.utils.book_append_sheet(wb, ws, 'سجل سير الأوراق');
    const dateSlug = selectedDayInfo.gregorian.replace(/\//g, '-') || selectedDayId;
    XLSX.writeFile(
      wb,
      `سجل-سير-أوراق-الاختبارات-${selectedDayInfo.day?.dayName || ''}-${periodLabel}-${dateSlug}.xlsx`
    );
  };

  return (
    <div className="space-y-4">
      {/* Official Print-Only Header */}
      <div className="hidden print:block border-b-2 border-[#0A2A66] pb-3 mb-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src={RCJY_LOGO_URL}
              alt="الهيئة الملكية للجبيل وينبع"
              className="h-11 w-auto object-contain shrink-0"
            />
            <div className="border-r border-slate-300 pr-3">
              <h1 className="text-lg font-bold text-[#0A2A66]">
                كشف متابعة وسير أوراق الاختبارات — {session.title || 'كنترول الاختبارات'}
              </h1>
              <p className="text-xs text-slate-700 mt-1">
                اليوم: {selectedDayInfo.day?.dayName}
                {selectedDayInfo.hijri ? ` (${selectedDayInfo.hijri})` : ''}
                {selectedDayInfo.gregorian ? ` · ${selectedDayInfo.gregorian}` : ''} ·{' '}
                {selectedPeriod === 1 ? 'الفترة الأولى' : 'الفترة الثانية'}
              </p>
            </div>
          </div>
          <div className="text-left text-[11px] text-slate-600 font-mono tabular-nums" dir="ltr">
            {new Date().toISOString().slice(0, 10)} {formatTimeShort(new Date().toISOString())}
          </div>
        </div>
      </div>

      {/* Live All-Subjects & Per-Grade Completion Chart at Top of Page (Visible to Everyone) */}
      <PapersProgressChart
        session={session}
        stages={stages}
        paperClasses={paperClasses}
        paperTracking={paperTracking}
        selectedDayId={selectedDayId}
        selectedPeriod={selectedPeriod}
        todayDayId={schedule.day.id}
        onSelectSubjectSlot={(dayId, periodNumber, stageId) => {
          setSelectedDayId(dayId);
          setSelectedPeriod(periodNumber);
          if (stageId) setStageFilter(stageId);
          if (!isLogUnlocked) {
            pinInputRef.current?.focus();
          }
        }}
      />

      {!isLogUnlocked ? (
        <section className="rounded-2xl border border-[#0A2A66]/10 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card p-6 sm:p-7 print:hidden">
          <div className="max-w-md mx-auto text-center space-y-4">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#EEF2F9] dark:bg-[#0A2A66]/40 border border-[#0A2A66]/15 dark:border-[#2C5299]/60 text-[#0A2A66] dark:text-slate-200">
              <Lock className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-sm sm:text-base font-bold text-[#0A2A66] dark:text-white">
                سجل سير أوراق الاختبارات — خاص برئيس الكنترول
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                شاشة نسبة الإنجاز أعلاه ظاهرة للجميع. لإظهار سجل سير أوراق الاختبارات وإدارته، يرجى إدخال الرقم السري الخاص برئيس الكنترول.
              </p>
            </div>

            <form
              onSubmit={handleUnlockLog}
              className="flex items-center gap-2 max-w-xs mx-auto"
            >
              <input
                ref={pinInputRef}
                type="password"
                inputMode="numeric"
                autoComplete="off"
                dir={pinInput ? 'ltr' : 'rtl'}
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value);
                  if (pinError) setPinError(null);
                }}
                placeholder="الرقم السري"
                aria-label="الرقم السري الخاص برئيس الكنترول"
                className={`flex-1 min-w-0 h-10 px-3 text-center text-sm rounded-xl border border-slate-300/90 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/25 focus:border-[#0A2A66] ${
                  pinInput ? 'font-mono tracking-[0.25em]' : 'font-sans'
                }`}
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-xl shadow-xs transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LockOpen className="w-3.5 h-3.5" />
                إظهار السجل
              </button>
            </form>

            {pinError && (
              <p className="text-xs font-semibold text-red-700 dark:text-red-400">{pinError}</p>
            )}
          </div>
        </section>
      ) : (
        <>
          {/* Compact Controls Card: Title + Lock Button + Synchronized Days Strip */}
          <section className="rounded-2xl border border-[#0A2A66]/10 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card p-4 sm:p-5 space-y-3 print:hidden">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#EEF2F9] dark:bg-[#0A2A66]/40 border border-[#0A2A66]/15 dark:border-[#2C5299]/60 text-[#0A2A66] dark:text-slate-200 flex items-center justify-center shrink-0">
                  <FileCheck2 className="w-4 h-4" />
                </div>
                <h1 className="font-display text-sm sm:text-base font-bold text-[#0A2A66] dark:text-white truncate">
                  سجل سير أوراق الاختبارات
                </h1>
              </div>

              <button
                type="button"
                onClick={handleLockLog}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100/90 dark:bg-slate-800 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40 dark:hover:text-red-300 border border-slate-200/90 dark:border-slate-700 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                إخفاء وقفل السجل
              </button>
            </div>

        {/* Synchronized Horizontal Days Strip (Guaranteed Full Button Visibility) */}
        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800">
          <div
            ref={daysStripRef}
            className="flex items-center gap-1.5 overflow-x-auto snap-x snap-proximity no-scrollbar px-1 py-0.5"
          >
            {baseDays.map((day, idx) => {
              const offset = Number.isFinite(day.weekdayIndex) ? day.weekdayIndex : idx;
              const dateInfo = computeDateFromSunday(session.weekStartDate, offset);
              const isSelected = day.id === selectedDayId;
              const isTodayActive = day.id === schedule.day.id;
              return (
                <button
                  key={day.id}
                  ref={(el) => {
                    dayButtonRefs.current[day.id] = el;
                  }}
                  type="button"
                  onClick={() => setSelectedDayId(day.id)}
                  className={`snap-center flex flex-col items-start px-3 py-1.5 rounded-lg border text-right transition-colors shrink-0 cursor-pointer ${
                    isSelected
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100 shadow-2xs'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold whitespace-nowrap">
                    <span>{day.dayName}</span>
                    {day.closed && (
                      <span
                        className={`text-[10px] font-semibold ${
                          isSelected
                            ? 'text-amber-300 dark:text-amber-700'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        (مغلق)
                      </span>
                    )}
                    {isTodayActive && !day.closed && (
                      <span
                        className={`text-[10px] font-semibold ${
                          isSelected
                            ? 'text-red-300 dark:text-red-700'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        · اليوم
                      </span>
                    )}
                  </div>
                  {dateInfo && (
                    <span
                      dir="ltr"
                      className={`text-[10px] font-mono tabular-nums ${
                        isSelected
                          ? 'text-slate-300 dark:text-slate-600'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {dateInfo.hijri}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {feedback && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}
      </section>

      {/* Subject -> Circular Grade Dials Grid (Screen) + Official Audit Table (Print) */}
      <div className="space-y-4">
        {filteredGroups.map((group) => {
          return (
            <section
              key={group.stage.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden print:rounded-none print:border-slate-400 print:break-inside-avoid-page"
            >
              {/* Subject & Stage Compact Single-Line Header */}
              <div className="px-3.5 sm:px-5 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-red-700 text-white text-xs font-bold shrink-0">
                    {group.isClosedOrDisabled ? (
                      <Lock className="w-3.5 h-3.5" />
                    ) : (
                      <BookOpen className="w-3.5 h-3.5" />
                    )}
                    {group.subject}
                  </span>

                  <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {group.stage.name}
                  </span>
                </div>

                <CircularProgressRing percent={group.stageCompletionPercent} size={32} />
              </div>

              {/* Screen View: 3-Column Circular Grade Dials (Single Row even on Mobile) */}
              <div className="p-2.5 sm:p-5 lg:p-6 print:hidden">
                {group.gradeGroups.length === 0 ? (
                  <div className="py-10 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
                    لا توجد صفوف مطابقة للتصفية الحالية في {group.stage.name}
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2 sm:gap-4 lg:gap-6">
                    {group.gradeGroups.map((gradeGroup) => {
                      const isGradeSaving = savingKey === gradeGroup.gradeKey;
                      return (
                        <GradeCircularDial
                          key={gradeGroup.gradeKey}
                          gradeGroup={gradeGroup}
                          disabled={gradeGroup.isClosedOrDisabled || isGradeSaving}
                          onCompleteStep={(field) =>
                            handleCompleteMergedStep(gradeGroup, field)
                          }
                          onUndoStep={(field) =>
                            handleUndoMergedStep(gradeGroup, field)
                          }
                          onReset={() => handleResetGradeGroup(gradeGroup)}
                        />
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Print-Only Official Audit Table */}
              <div className="hidden print:block overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-300 text-[11px] font-bold text-slate-700">
                      <th className="py-2 px-4 whitespace-nowrap w-[22%]">الصف</th>
                      <th className="py-2 px-4 whitespace-nowrap">سجل العمليات (1 — 10)</th>
                      <th className="py-2 px-4 whitespace-nowrap text-center w-24">نسبة الإنجاز</th>
                    </tr>
                  </thead>
                  <tbody className="text-xs divide-y divide-slate-200">
                    {group.gradeGroups.map((gradeGroup) => (
                      <tr key={gradeGroup.gradeKey}>
                        <td className="py-2.5 px-4 font-bold text-slate-900 whitespace-nowrap">
                          {gradeGroup.gradeLabel}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-800">
                            {WORKFLOW_STEPS.map((step) => {
                              const ts = formatStampTime(gradeGroup.mergedStamps[step.field]);
                              return (
                                <span key={step.field}>
                                  {step.num}. {step.shortLabel}:{' '}
                                  <strong className="font-mono">{ts || '—'}</strong>
                                </span>
                              );
                            })}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-center font-mono font-bold text-slate-900 whitespace-nowrap">
                          {gradeGroup.completionPercent}% ({gradeGroup.completedTasksSummary}/10)
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </div>

      {/* Official Print-Only Signatures Footer */}
      <div className="hidden print:grid grid-cols-3 gap-8 pt-10 text-center text-xs text-slate-800">
        <div>
          <p className="font-bold">مسؤول الكنترول</p>
          <p className="mt-8 border-t border-slate-400 pt-1">الاسم / التوقيع</p>
        </div>
        <div>
          <p className="font-bold">وكيل الشؤون التعليمية</p>
          <p className="mt-8 border-t border-slate-400 pt-1">الاسم / التوقيع</p>
        </div>
        <div>
          <p className="font-bold">مدير المدرسة</p>
          <p className="mt-8 border-t border-slate-400 pt-1">الاسم / التوقيع</p>
        </div>
      </div>
      {/* Official Print-Only RCJY Footer */}
      <div className="hidden print:flex items-center justify-between pt-4 mt-6 border-t border-slate-200 text-xs font-bold text-[#7B3FF2]">
        <span>صناعة وحياة</span>
        <span dir="ltr" className="font-semibold">RCJY.gov.sa</span>
      </div>
        </>
      )}
    </div>
  );
}

function CircularProgressRing({ percent, size = 46 }: { percent: number; size?: number }) {
  const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
  const strokeWidth = size <= 38 ? 3.5 : 4;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (safePercent / 100) * circumference;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      aria-label={`نسبة الإنجاز ${safePercent}%`}
    >
      <svg className="-rotate-90" width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className="stroke-slate-200 dark:stroke-slate-800"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className={`transition-all duration-300 ${getProgressStrokeClass(safePercent)}`}
        />
      </svg>
      <span
        className={`absolute text-[10px] font-mono tabular-nums font-bold ${getProgressTextClass(
          safePercent
        )}`}
      >
        {safePercent}%
      </span>
    </div>
  );
}

const STEP_TONE_ICON_BG: Record<StepTone, string> = {
  red: 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-200/80 dark:border-red-900/60',
  slate:
    'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700',
  amber:
    'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-900/60',
  orange:
    'bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 border-orange-200/80 dark:border-orange-900/60',
  blue: 'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/20 dark:border-[#2C5299]/60',
  indigo:
    'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/20 dark:border-[#2C5299]/60',
  sky: 'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/20 dark:border-[#2C5299]/60',
  violet:
    'bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border-violet-200/80 dark:border-violet-900/60',
  teal: 'bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border-teal-200/80 dark:border-teal-900/60',
  emerald:
    'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-900/60',
};

const STEP_TONE_SEGMENT_STROKE: Record<StepTone, string> = {
  red: 'stroke-red-600 dark:stroke-red-400',
  slate: 'stroke-slate-700 dark:stroke-slate-300',
  amber: 'stroke-amber-500 dark:stroke-amber-400',
  orange: 'stroke-orange-500 dark:stroke-orange-400',
  blue: 'stroke-[#0A2A66] dark:stroke-[#5B80C4]',
  indigo: 'stroke-[#0A2A66] dark:stroke-[#5B80C4]',
  sky: 'stroke-[#0A2A66] dark:stroke-[#5B80C4]',
  violet: 'stroke-violet-600 dark:stroke-violet-400',
  teal: 'stroke-teal-600 dark:stroke-teal-400',
  emerald: 'stroke-emerald-600 dark:stroke-emerald-400',
};

function getOuterGradientStops(percent: number): [string, string] {
  if (percent >= 100) return ['#059669', '#059669'];
  if (percent >= 70) return ['#0A2A66', '#0A2A66'];
  if (percent >= 40) return ['#d97706', '#d97706'];
  return ['#dc2626', '#dc2626'];
}

function getOuterBadgeToneClass(percent: number): string {
  if (percent >= 100) {
    return 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/90 text-emerald-800 dark:text-emerald-300';
  }
  if (percent >= 70) {
    return 'border-[#0A2A66]/25 dark:border-[#2C5299] bg-white dark:bg-slate-900 text-[#0A2A66] dark:text-[#8FB0EC]';
  }
  if (percent >= 40) {
    return 'border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400';
  }
  if (percent > 0) {
    return 'border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 text-red-700 dark:text-red-400';
  }
  return 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300';
}

function describeArcSegment(
  cx: number,
  cy: number,
  radius: number,
  startDeg: number,
  endDeg: number
): string {
  const startRad = (startDeg * Math.PI) / 180;
  const endRad = (endDeg * Math.PI) / 180;
  const x1 = cx + radius * Math.cos(startRad);
  const y1 = cy + radius * Math.sin(startRad);
  const x2 = cx + radius * Math.cos(endRad);
  const y2 = cy + radius * Math.sin(endRad);
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

function renderStepIcon(field: WorkflowField) {
  const cls = 'w-3.5 h-3.5 sm:w-4 sm:h-4 lg:w-5 lg:h-5';
  switch (field) {
    case 'questionsCopiedAt':
      return <Copy className={cls} />;
    case 'receivedFromProctorsAt':
      return <Inbox className={cls} />;
    case 'essayGradedAt':
      return <PenLine className={cls} />;
    case 'autoGradedAt':
      return <ScanLine className={cls} />;
    case 'recordedAt':
      return <ClipboardList className={cls} />;
    case 'auditedAt':
      return <FileSearch className={cls} />;
    case 'printedAt':
      return <Printer className={cls} />;
    case 'matchedAt':
      return <CheckCheck className={cls} />;
    case 'answerSheetsReceivedAt':
      return <FolderInput className={cls} />;
    case 'archivedAt':
      return <Archive className={cls} />;
    default:
      return <Check className={cls} />;
  }
}

interface GradeCircularDialProps {
  gradeGroup: GradeCohortGroup;
  disabled?: boolean;
  onCompleteStep: (field: WorkflowField) => Promise<void>;
  onUndoStep: (field: WorkflowField) => Promise<void>;
  onReset: () => Promise<void>;
}

function GradeCircularDial({
  gradeGroup,
  disabled,
  onCompleteStep,
  onUndoStep,
  onReset,
}: GradeCircularDialProps) {
  const [exitingField, setExitingField] = useState<WorkflowField | null>(null);

  const pendingSteps = WORKFLOW_STEPS.filter(
    (step) => !gradeGroup.mergedStamps[step.field]
  );
  const completedSteps = WORKFLOW_STEPS.filter((step) =>
    Boolean(gradeGroup.mergedStamps[step.field])
  );
  const currentStep = pendingSteps[0] ?? null;
  const nextStep = pendingSteps[1] ?? null;
  const lastCompletedStep =
    completedSteps.length > 0 ? completedSteps[completedSteps.length - 1] : null;
  const archivedTime = formatStampTime(gradeGroup.mergedStamps.archivedAt);

  const safePercent = Math.max(0, Math.min(100, Math.round(gradeGroup.completionPercent)));
  const isComplete = safePercent >= 100;

  // Concentric Dual-Ring SVG Geometry (260x260 viewBox)
  const size = 260;
  const cx = size / 2;
  const cy = size / 2;
  const outerRadius = 110;
  const outerStroke = 8;
  const outerCircumference = 2 * Math.PI * outerRadius;
  const outerDashOffset = outerCircumference - (safePercent / 100) * outerCircumference;

  const innerRadius = 94;
  const innerStroke = 5.5;
  const [gradStart, gradEnd] = getOuterGradientStops(safePercent);
  const gradId = `grade-ring-grad-${gradeGroup.gradeKey.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  // Tip dot coordinates for outer graduated progress arc
  const tipAngleRad = ((-90 + (safePercent / 100) * 360) * Math.PI) / 180;
  const tipX = cx + outerRadius * Math.cos(tipAngleRad);
  const tipY = cy + outerRadius * Math.sin(tipAngleRad);

  const handleTriggerCurrent = async () => {
    if (!currentStep || disabled || exitingField) return;
    const targetField = currentStep.field;
    setExitingField(targetField);
    await new Promise((resolve) => window.setTimeout(resolve, 165));
    try {
      await onCompleteStep(targetField);
    } finally {
      setExitingField(null);
    }
  };

  return (
    <div
      className={`flex flex-col items-center rounded-xl border px-1.5 pt-3.5 pb-2.5 sm:p-4 sm:pt-5 lg:p-5 lg:pt-6 transition-colors min-w-0 ${
        gradeGroup.isClosedOrDisabled
          ? 'border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50'
          : isComplete
            ? 'border-emerald-200/90 dark:border-emerald-900/70 bg-emerald-50/20 dark:bg-emerald-950/10'
            : 'border-slate-200/90 dark:border-slate-800 bg-slate-50/35 dark:bg-slate-950/30 hover:border-slate-300 dark:hover:border-slate-700'
      }`}
    >
      {/* Concentric Circular Dial + External Total Counter Badge */}
      <div className="relative w-[92px] h-[92px] sm:w-[184px] sm:h-[184px] lg:w-[228px] lg:h-[228px] flex items-center justify-center shrink-0">
        {/* External Overall Percentage Counter on the Outer Rim */}
        <div
          className={`absolute -top-2 sm:-top-2.5 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1 sm:gap-1.5 px-1.5 py-0 sm:px-2.5 sm:py-0.5 rounded-md border shadow-2xs text-[9px] sm:text-[11px] font-bold whitespace-nowrap transition-colors ${getOuterBadgeToneClass(
            safePercent
          )}`}
          title={`الإنجاز الإجمالي لـ ${gradeGroup.gradeLabel}: ${safePercent}%`}
        >
          <span className="hidden sm:inline text-[10px] font-semibold opacity-75">الإجمالي</span>
          <span className="font-mono tabular-nums text-[9.5px] sm:text-xs">{safePercent}%</span>
        </div>

        {/* Dual-Ring SVG: Outer Continuous Graduated Progress + Inner 10-Segment Step Counter */}
        <svg
          className="w-full h-full select-none"
          viewBox={`0 0 ${size} ${size}`}
          aria-label={`مؤشر إنجاز ${gradeGroup.gradeLabel}: ${safePercent}%`}
        >
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={gradStart} />
              <stop offset="100%" stopColor={gradEnd} />
            </linearGradient>
          </defs>

          {/* Outer Frame Base Track */}
          <circle
            cx={cx}
            cy={cy}
            r={outerRadius}
            fill="none"
            strokeWidth={outerStroke}
            className="stroke-slate-200/90 dark:stroke-slate-800"
          />

          {/* Outer Graduated Progress Arc */}
          <circle
            cx={cx}
            cy={cy}
            r={outerRadius}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth={outerStroke}
            strokeLinecap="round"
            strokeDasharray={outerCircumference}
            strokeDashoffset={outerDashOffset}
            transform={`rotate(-90 ${cx} ${cy})`}
            className="transition-[stroke-dashoffset] duration-500 ease-out"
          />

          {/* Active Progress Tip Indicator on Outer Ring */}
          {safePercent > 0 && safePercent < 100 && (
            <circle
              cx={tipX}
              cy={tipY}
              r={4.5}
              fill={gradEnd}
              className="stroke-white dark:stroke-slate-900"
              strokeWidth={2}
            />
          )}

          {/* Inner 10-Segment Counter Ring (عداد داخلي للعمليات العشر) */}
          {WORKFLOW_STEPS.map((step, index) => {
            const doneTime = formatStampTime(gradeGroup.mergedStamps[step.field]);
            const isCurrent = currentStep?.field === step.field;
            const startDeg = -90 + index * 36 + 3.5;
            const endDeg = -90 + (index + 1) * 36 - 3.5;
            const d = describeArcSegment(cx, cy, innerRadius, startDeg, endDeg);

            const segmentStrokeClass = doneTime
              ? 'stroke-emerald-500 dark:stroke-emerald-400'
              : isCurrent
                ? STEP_TONE_SEGMENT_STROKE[step.tone]
                : 'stroke-slate-200 dark:stroke-slate-800';

            return (
              <path
                key={step.field}
                d={d}
                fill="none"
                strokeWidth={isCurrent && !doneTime ? innerStroke + 1 : innerStroke}
                strokeLinecap="round"
                className={`transition-all duration-300 ${segmentStrokeClass}`}
              >
                <title>
                  {doneTime
                    ? `${step.num}. ${step.label} — تم (${doneTime})`
                    : isCurrent
                      ? `${step.num}. ${step.label} — الإجراء الحالي`
                      : `${step.num}. ${step.label}`}
                </title>
              </path>
            );
          })}
        </svg>

        {/* Center Interactive Operation Trigger (الإجراء في المنتصف) */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          {gradeGroup.isClosedOrDisabled ? (
            <div className="pointer-events-auto w-[58px] h-[58px] sm:w-[116px] sm:h-[116px] lg:w-[142px] lg:h-[142px] rounded-full border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/80 flex flex-col items-center justify-center gap-0.5 sm:gap-1.5 px-1 sm:px-3 text-center">
              <Lock className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-slate-400 dark:text-slate-500" />
              <span className="text-[8.5px] sm:text-xs font-bold text-slate-500 dark:text-slate-400 leading-tight line-clamp-2">
                {gradeGroup.subject}
              </span>
            </div>
          ) : currentStep ? (
            <button
              key={currentStep.field}
              type="button"
              disabled={disabled || Boolean(exitingField)}
              onClick={handleTriggerCurrent}
              title={`انقر لتنفيذ «${currentStep.label}» والانتقال للإجراء التالي`}
              className={`pointer-events-auto group w-[58px] h-[58px] sm:w-[116px] sm:h-[116px] lg:w-[142px] lg:h-[142px] rounded-full border border-slate-200/95 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-red-300 dark:hover:border-red-700 hover:shadow-md flex flex-col items-center justify-center gap-0.5 sm:gap-1 lg:gap-1.5 px-1 sm:px-2.5 text-center transition-[transform,opacity,border-color,box-shadow] duration-200 ease-out cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600/40 ${
                exitingField === currentStep.field
                  ? 'opacity-0 scale-90 -translate-y-1.5'
                  : 'opacity-100 scale-100 translate-y-0 active:scale-[0.96]'
              }`}
            >
              {/* Inner Counter (عداد داخلي) */}
              <span className="text-[7.5px] sm:text-[10px] font-mono tabular-nums font-bold text-slate-400 dark:text-slate-500 leading-none">
                {gradeGroup.completedTasksSummary}/10
              </span>

              {/* Active Step Icon */}
              <span
                className={`w-5 h-5 sm:w-8 sm:h-8 lg:w-9 lg:h-9 rounded-md sm:rounded-xl border inline-flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                  STEP_TONE_ICON_BG[currentStep.tone]
                }`}
              >
                {renderStepIcon(currentStep.field)}
              </span>

              {/* Active Step Name */}
              <span className="sm:hidden text-[8px] font-bold text-slate-900 dark:text-slate-100 leading-[1.1] line-clamp-2">
                {currentStep.shortLabel}
              </span>
              <span className="hidden sm:block text-[11px] lg:text-[13px] font-bold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2">
                {currentStep.label}
              </span>

              {/* Subtle Click Cue (sm+) */}
              <span className="hidden sm:inline-flex items-center gap-1 text-[9.5px] lg:text-[10px] font-semibold text-slate-400 dark:text-slate-500 group-hover:text-red-700 dark:group-hover:text-red-400 transition-colors">
                <Check className="w-3 h-3" />
                اضغط للتأكيد
              </span>
            </button>
          ) : (
            <div className="pointer-events-auto w-[58px] h-[58px] sm:w-[116px] sm:h-[116px] lg:w-[142px] lg:h-[142px] rounded-full border border-emerald-200 dark:border-emerald-900/80 bg-emerald-50/85 dark:bg-emerald-950/35 flex flex-col items-center justify-center gap-0.5 sm:gap-1.5 px-1 sm:px-3 text-center">
              <span className="text-[7.5px] sm:text-[10px] font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 leading-none">
                10/10
              </span>
              <span className="w-5 h-5 sm:w-8 sm:h-8 lg:w-9 lg:h-9 rounded-md sm:rounded-xl bg-emerald-600 text-white inline-flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 lg:w-5 lg:h-5" />
              </span>
              <span className="text-[8.5px] sm:text-xs lg:text-[13px] font-bold text-emerald-950 dark:text-emerald-100 leading-tight">
                تم الحفظ
              </span>
              {archivedTime && (
                <span
                  dir="ltr"
                  className="hidden sm:inline text-[10px] font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400"
                >
                  {archivedTime}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Grade Name Plate Directly Beneath the Circle */}
      <div className="mt-2 sm:mt-4 w-full border-t border-slate-200/80 dark:border-slate-800 pt-2 sm:pt-3 flex flex-col items-center gap-1 sm:gap-1.5 text-center">
        <h3 className="text-[11px] sm:text-sm lg:text-[15px] font-bold text-slate-900 dark:text-slate-100 leading-tight truncate max-w-full">
          {gradeGroup.gradeLabel}
        </h3>

        <p className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-full">
          {gradeGroup.isClosedOrDisabled
            ? 'لا يوجد اختبار في هذه الفترة'
            : nextStep
              ? `التالي: ${nextStep.label}`
              : currentStep
                ? 'آخر إجراء قبل الاكتمال'
                : 'اكتملت جميع الإجراءات بنجاح'}
        </p>

        {/* Quiet Undo & Reset Controls (only when progress > 0) */}
        {lastCompletedStep && !gradeGroup.isClosedOrDisabled && (
          <div className="mt-0.5 sm:mt-1 flex items-center justify-center gap-1.5 sm:gap-3 text-[9.5px] sm:text-[11px]">
            <button
              type="button"
              disabled={disabled || Boolean(exitingField)}
              onClick={() => onUndoStep(lastCompletedStep.field)}
              title={`تراجع عن «${lastCompletedStep.label}»`}
              className="inline-flex items-center gap-0.5 sm:gap-1 font-semibold text-slate-500 hover:text-red-700 dark:text-slate-400 dark:hover:text-red-400 transition-colors cursor-pointer disabled:opacity-40"
            >
              <Undo2 className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
              <span className="sm:hidden">تراجع</span>
              <span className="hidden sm:inline">تراجع ({lastCompletedStep.shortLabel})</span>
            </button>

            <span className="text-slate-300 dark:text-slate-700">·</span>

            <button
              type="button"
              disabled={disabled || Boolean(exitingField)}
              onClick={onReset}
              title={`تصفير سجل ${gradeGroup.gradeLabel}`}
              className="inline-flex items-center gap-0.5 sm:gap-1 font-semibold text-slate-400 hover:text-amber-700 dark:text-slate-500 dark:hover:text-amber-400 transition-colors cursor-pointer disabled:opacity-40"
            >
              <RotateCcw className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
              تصفير
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
