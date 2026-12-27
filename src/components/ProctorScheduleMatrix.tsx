import { useEffect, useMemo, useState } from 'react';
import { Check, Coffee, Lock, Shuffle } from 'lucide-react';
import {
  Committee,
  CommitteeProctorDuty,
  ProctorScheduleTable,
  StageDayProctorSchedule,
  StageSchedule,
  TeacherRecord,
} from '../types/control';
import { formatActionError } from '../utils/errorFormat';
import { ComputedExamDate } from '../utils/schedule';

interface WeekDayItem {
  id: string;
  dayName: string;
  computedDate: ComputedExamDate | null;
}

interface ProctorScheduleMatrixProps {
  stages: StageSchedule[];
  committees: Committee[];
  teachers: TeacherRecord[];
  weekDays: WeekDayItem[];
  activeDayId: string;
  activeStageId: string;
  proctorSchedule?: ProctorScheduleTable;
  onSaveProctorSchedule: (next: ProctorScheduleTable) => Promise<void>;
  onAutoDistribute: () => Promise<void>;
}

const STAGE_HEADER_STYLES = [
  'bg-[#EEF2F9] dark:bg-[#0A2A66]/35 text-[#0A2A66] dark:text-slate-100 border-[#0A2A66]/20 dark:border-[#2C5299]/60',
  'bg-[#E6ECF7] dark:bg-[#0A2A66]/50 text-[#0A2A66] dark:text-slate-100 border-[#0A2A66]/25 dark:border-[#2C5299]/70',
  'bg-emerald-50/90 dark:bg-emerald-950/35 text-emerald-950 dark:text-emerald-100 border-emerald-200 dark:border-emerald-900/70',
  'bg-amber-50/90 dark:bg-amber-950/35 text-amber-950 dark:text-amber-100 border-amber-200 dark:border-amber-900/70',
];

const EMPTY_DUTY: CommitteeProctorDuty = {
  proctor: '',
  reserve1: '',
  reserve2: '',
};

const EMPTY_BREAK_SUPERVISORS: string[] = ['', '', '', '', ''];

const EMPTY_STAGE_DAY: StageDayProctorSchedule = {
  period1: {},
  breakSupervisors: EMPTY_BREAK_SUPERVISORS,
  period2: {},
};

const DUTY_ROWS: Array<{
  field: keyof CommitteeProctorDuty;
  label: string;
}> = [
  { field: 'proctor', label: 'المراقب' },
  { field: 'reserve1', label: 'منتظر أول' },
  { field: 'reserve2', label: 'منتظر ثاني' },
];

const BREAK_SLOT_LABELS = ['إشراف 1', 'إشراف 2', 'إشراف 3', 'إشراف 4', 'إشراف 5'];

function normalizeBreakSupervisors(stageDay?: StageDayProctorSchedule): string[] {
  if (!stageDay) return [...EMPTY_BREAK_SUPERVISORS];
  if (Array.isArray(stageDay.breakSupervisors)) {
    return Array.from({ length: 5 }, (_, idx) => (stageDay.breakSupervisors?.[idx] ?? '').trim());
  }
  if (stageDay.breakDuty) {
    return [
      stageDay.breakDuty.proctor?.trim() || '',
      stageDay.breakDuty.reserve1?.trim() || '',
      stageDay.breakDuty.reserve2?.trim() || '',
      '',
      '',
    ];
  }
  return [...EMPTY_BREAK_SUPERVISORS];
}

function DutySelectRows({
  duty,
  teacherNames,
  usedNamesInSlot,
  onChange,
}: {
  duty: CommitteeProctorDuty;
  teacherNames: string[];
  usedNamesInSlot: Set<string>;
  onChange: (field: keyof CommitteeProctorDuty, value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      {DUTY_ROWS.map(({ field, label }) => {
        const currentValue = (duty[field] || '').trim();
        const availableNames = teacherNames.filter(
          (name) => name === currentValue || !usedNamesInSlot.has(name)
        );
        const hasMissingOption = Boolean(currentValue && !availableNames.includes(currentValue));
        const isPrimary = field === 'proctor';

        return (
          <div key={field} className="flex items-center gap-1.5">
            <span
              className={`w-[58px] shrink-0 text-[10px] leading-none ${
                isPrimary
                  ? 'font-bold text-slate-800 dark:text-slate-200'
                  : 'font-medium text-slate-500 dark:text-slate-400'
              }`}
            >
              {label}
            </span>
            <select
              aria-label={label}
              value={currentValue}
              onChange={(e) => onChange(field, e.target.value)}
              className={`flex-1 min-w-0 h-7 px-1.5 py-0 text-[11px] rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 transition-colors ${
                currentValue
                  ? isPrimary
                    ? 'font-semibold text-slate-900 dark:text-slate-100'
                    : 'font-medium text-slate-700 dark:text-slate-300'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              <option value="">
                {!currentValue && availableNames.length === 0 ? '— الجميع مكلّف —' : '— اختر —'}
              </option>
              {hasMissingOption && <option value={currentValue}>{currentValue}</option>}
              {availableNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        );
      })}
    </div>
  );
}

function BreakSupervisorRows({
  supervisors,
  teacherNames,
  usedNamesInBreak,
  onChange,
}: {
  supervisors: string[];
  teacherNames: string[];
  usedNamesInBreak: Set<string>;
  onChange: (slotIndex: number, value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      {BREAK_SLOT_LABELS.map((label, slotIdx) => {
        const currentValue = (supervisors[slotIdx] || '').trim();
        const availableNames = teacherNames.filter(
          (name) => name === currentValue || !usedNamesInBreak.has(name)
        );
        const hasMissingOption = Boolean(currentValue && !availableNames.includes(currentValue));

        return (
          <div key={slotIdx} className="flex items-center gap-1.5">
            <span className="w-[46px] shrink-0 text-[10px] font-bold text-amber-900 dark:text-amber-200 leading-none">
              {label}
            </span>
            <select
              aria-label={label}
              value={currentValue}
              onChange={(e) => onChange(slotIdx, e.target.value)}
              className={`flex-1 min-w-0 h-7 px-1.5 py-0 text-[11px] rounded-md border border-amber-300/80 dark:border-amber-800/70 bg-white dark:bg-slate-950 transition-colors ${
                currentValue
                  ? 'font-semibold text-slate-900 dark:text-slate-100'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              <option value="">
                {!currentValue && availableNames.length === 0 ? '— الجميع مكلّف —' : '— اختر —'}
              </option>
              {hasMissingOption && <option value={currentValue}>{currentValue}</option>}
              {availableNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        );
      })}
    </div>
  );
}

export function ProctorScheduleMatrix({
  stages,
  committees,
  teachers,
  weekDays,
  activeDayId,
  activeStageId,
  proctorSchedule,
  onSaveProctorSchedule,
  onAutoDistribute,
}: ProctorScheduleMatrixProps) {
  const [draft, setDraft] = useState<ProctorScheduleTable>(() => proctorSchedule ?? {});
  const [stageView, setStageView] = useState<string>('all');
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [distributing, setDistributing] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(proctorSchedule ?? {});
  }, [proctorSchedule]);

  useEffect(() => {
    if (stageView !== 'all' && !stages.some((s) => s.id === stageView)) {
      setStageView('all');
    }
  }, [stageView, stages]);

  const teacherNames = useMemo(() => {
    const unique = new Set<string>();
    for (const t of teachers) {
      const cleaned = t.name.trim();
      if (cleaned) unique.add(cleaned);
    }
    return Array.from(unique);
  }, [teachers]);

  const visibleStages = useMemo(
    () => (stageView === 'all' ? stages : stages.filter((s) => s.id === stageView)),
    [stages, stageView]
  );

  const committeesByStage = useMemo(() => {
    const map = new Map<string, Committee[]>();
    const sorted = [...committees].sort((a, b) => a.number - b.number);
    for (const st of stages) {
      map.set(st.id, []);
    }
    for (const c of sorted) {
      const stId = c.stageId && map.has(c.stageId) ? c.stageId : activeStageId || stages[0]?.id;
      if (!stId) continue;
      const list = map.get(stId) ?? [];
      list.push(c);
      map.set(stId, list);
    }
    return map;
  }, [committees, stages, activeStageId]);

  const activeCommitteeIdsByStage = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const [stId, list] of committeesByStage.entries()) {
      map.set(stId, new Set(list.map((c) => c.id)));
    }
    return map;
  }, [committeesByStage]);

  // Compute sets of already-assigned teachers per (dayId, period1 / period2 / break) across ALL stages & committees
  const usedTeachersByDay = useMemo(() => {
    const result = new Map<
      string,
      { period1: Set<string>; period2: Set<string>; breakSet: Set<string> }
    >();

    for (const dayMeta of weekDays) {
      const p1Used = new Set<string>();
      const p2Used = new Set<string>();
      const breakUsed = new Set<string>();
      const dayStages = draft[dayMeta.id];

      if (dayStages) {
        for (const st of stages) {
          const stDaySched = st.scheduleDays.find((d) => d.id === dayMeta.id);
          if (stDaySched?.closed) continue;
          const stEntry = dayStages[st.id];
          if (!stEntry) continue;
          const validCommitteeIds = activeCommitteeIdsByStage.get(st.id) ?? new Set<string>();

          for (const [cid, duty] of Object.entries(stEntry.period1 ?? {})) {
            if (!validCommitteeIds.has(cid)) continue;
            if (duty.proctor?.trim()) p1Used.add(duty.proctor.trim());
            if (duty.reserve1?.trim()) p1Used.add(duty.reserve1.trim());
            if (duty.reserve2?.trim()) p1Used.add(duty.reserve2.trim());
          }

          for (const [cid, duty] of Object.entries(stEntry.period2 ?? {})) {
            if (!validCommitteeIds.has(cid)) continue;
            if (duty.proctor?.trim()) p2Used.add(duty.proctor.trim());
            if (duty.reserve1?.trim()) p2Used.add(duty.reserve1.trim());
            if (duty.reserve2?.trim()) p2Used.add(duty.reserve2.trim());
          }

          for (const sup of normalizeBreakSupervisors(stEntry)) {
            if (sup) breakUsed.add(sup);
          }
        }
      }

      result.set(dayMeta.id, { period1: p1Used, period2: p2Used, breakSet: breakUsed });
    }

    return result;
  }, [draft, weekDays, stages, activeCommitteeIdsByStage]);

  const persistNext = async (next: ProctorScheduleTable) => {
    const prevDraft = draft;
    setDraft(next);
    setSaving(true);
    setSaveError(null);
    try {
      await onSaveProctorSchedule(next);
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 1800);
    } catch (err) {
      setDraft(prevDraft);
      setSaveError(formatActionError(err, 'تعذر حفظ جدول توزيع المراقبين'));
    } finally {
      setSaving(false);
    }
  };

  const getStageDayEntry = (dayId: string, stageId: string): StageDayProctorSchedule => {
    return draft[dayId]?.[stageId] ?? EMPTY_STAGE_DAY;
  };

  const handleCommitteeDutyChange = (
    dayId: string,
    stageId: string,
    periodKey: 'period1' | 'period2',
    committeeId: string,
    field: keyof CommitteeProctorDuty,
    rawValue: string
  ) => {
    const value = rawValue.trim();
    const existingDay = draft[dayId] ?? {};
    const nextDay: Record<string, StageDayProctorSchedule> = {};

    // Clone all stages for this day and scrub `value` from any other slot in the same day + period
    for (const st of stages) {
      const stEntry = existingDay[st.id] ?? EMPTY_STAGE_DAY;
      const clonedPeriod: Record<string, CommitteeProctorDuty> = {};

      for (const [cid, duty] of Object.entries(stEntry[periodKey] ?? {})) {
        if (value) {
          clonedPeriod[cid] = {
            proctor: duty.proctor?.trim() === value ? '' : duty.proctor || '',
            reserve1: duty.reserve1?.trim() === value ? '' : duty.reserve1 || '',
            reserve2: duty.reserve2?.trim() === value ? '' : duty.reserve2 || '',
          };
        } else {
          clonedPeriod[cid] = { ...duty };
        }
      }

      nextDay[st.id] = {
        ...stEntry,
        breakSupervisors: normalizeBreakSupervisors(stEntry),
        [periodKey]: clonedPeriod,
      };
    }

    const targetStageEntry = nextDay[stageId] ?? {
      period1: {},
      breakSupervisors: [...EMPTY_BREAK_SUPERVISORS],
      period2: {},
    };
    const existingDuty = targetStageEntry[periodKey][committeeId] ?? EMPTY_DUTY;
    targetStageEntry[periodKey] = {
      ...targetStageEntry[periodKey],
      [committeeId]: {
        ...existingDuty,
        [field]: value,
      },
    };
    nextDay[stageId] = targetStageEntry;

    const nextTable: ProctorScheduleTable = {
      ...draft,
      [dayId]: nextDay,
    };
    void persistNext(nextTable);
  };

  const handleBreakSupervisorChange = (
    dayId: string,
    stageId: string,
    slotIndex: number,
    rawValue: string
  ) => {
    const value = rawValue.trim();
    const existingDay = draft[dayId] ?? {};
    const nextDay: Record<string, StageDayProctorSchedule> = {};

    for (const st of stages) {
      const stEntry = existingDay[st.id] ?? EMPTY_STAGE_DAY;
      const slots = normalizeBreakSupervisors(stEntry).map((name) =>
        value && name === value ? '' : name
      );
      nextDay[st.id] = {
        ...stEntry,
        breakSupervisors: slots,
      };
    }

    const targetStageEntry = nextDay[stageId] ?? {
      period1: {},
      breakSupervisors: [...EMPTY_BREAK_SUPERVISORS],
      period2: {},
    };
    const updatedSlots = [...normalizeBreakSupervisors(targetStageEntry)];
    updatedSlots[slotIndex] = value;
    targetStageEntry.breakSupervisors = updatedSlots;
    nextDay[stageId] = targetStageEntry;

    const nextTable: ProctorScheduleTable = {
      ...draft,
      [dayId]: nextDay,
    };
    void persistNext(nextTable);
  };

  const handleAutoDistributeClick = async () => {
    setDistributing(true);
    setSaveError(null);
    try {
      await onAutoDistribute();
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 2000);
    } catch (err) {
      setSaveError(formatActionError(err, 'تعذر التوزيع التلقائي للمراقبين'));
    } finally {
      setDistributing(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
      {saveError && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-800 dark:text-red-300"
        >
          {saveError}
        </div>
      )}
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            جدول توزيع المراقبين والمنتظرين الأسبوعي (الأحد إلى الخميس)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            تعيين المراقب والمنتظر الأول والمنتظر الثاني لكل لجنة مع 5 مشرفين للفسحة — يُمنع تكرار المعلم في نفس اليوم والفترة تلقائياً (يختفي اسمه من بقية اللجان والانتظار فور تعيينه).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {saving ? (
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 px-2">
              جاري الحفظ...
            </span>
          ) : justSaved ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 px-2">
              <Check className="w-3.5 h-3.5" />
              تم الحفظ تلقائياً
            </span>
          ) : null}

          {stages.length > 1 && (
            <select
              aria-label="تصفية عرض المراحل في جدول المراقبين"
              value={stageView}
              onChange={(e) => setStageView(e.target.value)}
              className="h-9 px-3 py-0 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
            >
              <option value="all">جميع المراحل جنباً إلى جنب ({stages.length})</option>
              {stages.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name} فقط
                </option>
              ))}
            </select>
          )}

          {teachers.length > 0 && (
            <button
              type="button"
              disabled={distributing}
              onClick={handleAutoDistributeClick}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 text-xs font-bold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer transition-colors disabled:opacity-60"
            >
              <Shuffle className="w-3.5 h-3.5" />
              {distributing ? 'جاري التوزيع...' : 'توزيع تلقائي على الجدول'}
            </button>
          )}
        </div>
      </div>

      {teachers.length === 0 && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/25 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
          أضف المعلمين أو استوردهم من ملف إكسل في الأعلى لتظهر أسماؤهم داخل قوائم اختيار المراقب والمنتظرين وإشراف الفسحة.
        </div>
      )}

      {/* Desktop Side-by-Side Weekly Matrix */}
      <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
        <table className="w-full border-collapse text-xs">
          <thead>
            {/* Row 1: Stage Group Headers */}
            <tr>
              <th
                rowSpan={2}
                className="sticky right-0 z-20 w-[112px] min-w-[112px] bg-slate-100 dark:bg-slate-900 border-b border-l border-slate-200 dark:border-slate-800 px-3 py-3 text-center font-bold text-slate-900 dark:text-slate-100"
              >
                أيام الأسبوع
              </th>
              {visibleStages.map((st) => {
                const origIdx = stages.findIndex((item) => item.id === st.id);
                const stageCommittees = committeesByStage.get(st.id) ?? [];
                return (
                  <th
                    key={st.id}
                    colSpan={3}
                    className={`border-b border-l border-slate-200 dark:border-slate-800 px-3 py-2.5 text-center font-bold ${
                      STAGE_HEADER_STYLES[(origIdx >= 0 ? origIdx : 0) % STAGE_HEADER_STYLES.length]
                    }`}
                  >
                    <div className="flex items-center justify-center gap-2">
                      <span>{st.name}</span>
                      <span className="text-[11px] font-medium opacity-75 tabular-nums">
                        ({stageCommittees.length} لجنة)
                      </span>
                    </div>
                  </th>
                );
              })}
            </tr>

            {/* Row 2: Period 1 | Break | Period 2 under every stage */}
            <tr className="bg-slate-50 dark:bg-slate-950/70 text-[11px] font-bold text-slate-700 dark:text-slate-300">
              {visibleStages.map((st) => (
                <FragmentStageHeaders key={st.id} />
              ))}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {weekDays.map((dayMeta, dayIdx) => {
              const isTodayActive = dayMeta.id === activeDayId;
              const dayUsed = usedTeachersByDay.get(dayMeta.id) ?? {
                period1: new Set<string>(),
                period2: new Set<string>(),
                breakSet: new Set<string>(),
              };
              const allVisibleStagesClosed =
                visibleStages.length > 0 &&
                visibleStages.every((st) => {
                  const stDay = st.scheduleDays.find((d) => d.id === dayMeta.id) ?? st.scheduleDays[dayIdx];
                  return Boolean(stDay?.closed);
                });

              return (
                <tr
                  key={dayMeta.id}
                  className={
                    allVisibleStagesClosed
                      ? 'bg-slate-100/75 dark:bg-slate-900/60 align-middle'
                      : 'bg-white dark:bg-slate-900 align-top'
                  }
                >
                  {/* Sticky Right Day Column */}
                  <td
                    className={`sticky right-0 z-10 border-l border-slate-200 dark:border-slate-800 px-2.5 py-3 text-center ${
                      allVisibleStagesClosed
                        ? 'bg-slate-100 dark:bg-slate-900'
                        : isTodayActive
                          ? 'bg-red-50 dark:bg-red-950/35'
                          : 'bg-slate-50 dark:bg-slate-950'
                    }`}
                  >
                    <div className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                      {dayMeta.dayName}
                    </div>
                    {dayMeta.computedDate && (
                      <div className="mt-1 space-y-0.5 tabular-nums">
                        <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          {dayMeta.computedDate.hijri}
                        </div>
                        <div
                          className="text-[10px] font-mono text-slate-400 dark:text-slate-500"
                          dir="ltr"
                        >
                          {dayMeta.computedDate.gregorian}
                        </div>
                      </div>
                    )}
                    {allVisibleStagesClosed ? (
                      <span className="inline-flex items-center gap-1 mt-1.5 text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        <Lock className="w-3 h-3" />
                        مغلق
                      </span>
                    ) : isTodayActive ? (
                      <span className="inline-block mt-1.5 text-[10px] font-bold text-red-700 dark:text-red-400">
                        اليوم النشط
                      </span>
                    ) : null}
                  </td>

                  {allVisibleStagesClosed ? (
                    <td
                      colSpan={visibleStages.length * 3}
                      className="py-5 px-4 text-center align-middle"
                    >
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300">
                        <Lock className="w-4 h-4 text-slate-400" />
                        يوم {dayMeta.dayName} مغلق — بدون اختبار (لا يلزم توزيع مراقبين أو إشراف)
                      </span>
                    </td>
                  ) : (
                    /* Stage Columns: Period 1 | Break (5 Supervisors) | Period 2 */
                    visibleStages.map((st) => {
                      const stageCommittees = committeesByStage.get(st.id) ?? [];
                      const stageDaySchedule =
                        st.scheduleDays.find((d) => d.id === dayMeta.id) ?? st.scheduleDays[dayIdx];

                      if (stageDaySchedule?.closed) {
                        return (
                          <td
                            key={`${dayMeta.id}-${st.id}`}
                            colSpan={3}
                            className="p-4 text-center align-middle border-l border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70"
                          >
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 dark:text-slate-400">
                              <Lock className="w-3.5 h-3.5" />
                              يوم مغلق — بدون اختبار ({st.name})
                            </span>
                          </td>
                        );
                      }

                      const stageDayDuty = getStageDayEntry(dayMeta.id, st.id);
                      const p2Enabled = stageDaySchedule ? stageDaySchedule.period2.enabled : true;

                      return (
                        <FragmentStageCells
                          key={`${dayMeta.id}-${st.id}`}
                          stageCommittees={stageCommittees}
                          stageDaySchedule={stageDaySchedule}
                          stageDayDuty={stageDayDuty}
                          p2Enabled={p2Enabled}
                          teacherNames={teacherNames}
                          usedInPeriod1={dayUsed.period1}
                          usedInPeriod2={dayUsed.period2}
                          usedInBreak={dayUsed.breakSet}
                          onCommitteeDutyChange={(periodKey, committeeId, field, value) =>
                            handleCommitteeDutyChange(
                              dayMeta.id,
                              st.id,
                              periodKey,
                              committeeId,
                              field,
                              value
                            )
                          }
                          onBreakSupervisorChange={(slotIdx, value) =>
                            handleBreakSupervisorChange(dayMeta.id, st.id, slotIdx, value)
                          }
                        />
                      );
                    })
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked View */}
      <div className="md:hidden space-y-4">
        {weekDays.map((dayMeta, dayIdx) => {
          const isTodayActive = dayMeta.id === activeDayId;
          const dayUsed = usedTeachersByDay.get(dayMeta.id) ?? {
            period1: new Set<string>(),
            period2: new Set<string>(),
            breakSet: new Set<string>(),
          };
          const allVisibleStagesClosed =
            visibleStages.length > 0 &&
            visibleStages.every((st) => {
              const stDay = st.scheduleDays.find((d) => d.id === dayMeta.id) ?? st.scheduleDays[dayIdx];
              return Boolean(stDay?.closed);
            });

          return (
            <div
              key={dayMeta.id}
              className={`rounded-xl border p-3.5 space-y-3 ${
                allVisibleStagesClosed
                  ? 'border-slate-300 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-900/70'
                  : isTodayActive
                    ? 'border-red-300 dark:border-red-900 bg-red-50/20 dark:bg-red-950/10'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30'
              }`}
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-slate-800">
                <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {dayMeta.dayName}
                  {dayMeta.computedDate ? ` — ${dayMeta.computedDate.hijri}` : ''}
                </span>
                {allVisibleStagesClosed ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500">
                    <Lock className="w-3.5 h-3.5" />
                    مغلق
                  </span>
                ) : isTodayActive ? (
                  <span className="text-[11px] font-bold text-red-700 dark:text-red-400">
                    اليوم النشط
                  </span>
                ) : null}
              </div>

              {allVisibleStagesClosed ? (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/60 py-3 px-3 text-center text-xs font-bold text-slate-600 dark:text-slate-300">
                  يوم {dayMeta.dayName} مغلق — بدون اختبار
                </div>
              ) : (
                visibleStages.map((st) => {
                  const stageCommittees = committeesByStage.get(st.id) ?? [];
                  const stageDaySchedule =
                    st.scheduleDays.find((d) => d.id === dayMeta.id) ?? st.scheduleDays[dayIdx];
                  if (stageDaySchedule?.closed) {
                    return (
                      <div
                        key={st.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-center text-xs font-semibold text-slate-500"
                      >
                        {st.name} — يوم مغلق (بدون اختبار)
                      </div>
                    );
                  }
                  const stageDayDuty = getStageDayEntry(dayMeta.id, st.id);
                  const p2Enabled = stageDaySchedule ? stageDaySchedule.period2.enabled : true;

                  return (
                    <div
                      key={st.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-3"
                    >
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {st.name} ({stageCommittees.length} لجنة)
                    </div>

                    {/* Period 1 */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-300">
                        <span>الفترة الأولى</span>
                        {stageDaySchedule && (
                          <span className="font-normal text-slate-500" dir="ltr">
                            {stageDaySchedule.period1.startTime} – {stageDaySchedule.period1.endTime}
                          </span>
                        )}
                      </div>
                      {stageCommittees.length === 0 ? (
                        <p className="text-[11px] text-slate-400">لا توجد لجان لهذه المرحلة</p>
                      ) : (
                        stageCommittees.map((c) => (
                          <div
                            key={c.id}
                            className="rounded-lg border border-slate-200 dark:border-slate-800 p-2 space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-bold text-slate-900 dark:text-slate-100">
                                {c.name}
                              </span>
                              <span className="text-slate-400">{c.room}</span>
                            </div>
                            <DutySelectRows
                              duty={stageDayDuty.period1[c.id] ?? EMPTY_DUTY}
                              teacherNames={teacherNames}
                              usedNamesInSlot={dayUsed.period1}
                              onChange={(field, value) =>
                                handleCommitteeDutyChange(
                                  dayMeta.id,
                                  st.id,
                                  'period1',
                                  c.id,
                                  field,
                                  value
                                )
                              }
                            />
                          </div>
                        ))
                      )}
                    </div>

                    {/* Break Supervision (5 Supervisors) */}
                    <div className="rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50/50 dark:bg-amber-950/20 p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-amber-900 dark:text-amber-200">
                        <span className="inline-flex items-center gap-1">
                          <Coffee className="w-3.5 h-3.5" />
                          إشراف
                        </span>
                        {stageDaySchedule && (
                          <span className="font-mono font-normal" dir="ltr">
                            {stageDaySchedule.breakStart} – {stageDaySchedule.breakEnd}
                          </span>
                        )}
                      </div>
                      <BreakSupervisorRows
                        supervisors={normalizeBreakSupervisors(stageDayDuty)}
                        teacherNames={teacherNames}
                        usedNamesInBreak={dayUsed.breakSet}
                        onChange={(slotIdx, value) =>
                          handleBreakSupervisorChange(dayMeta.id, st.id, slotIdx, value)
                        }
                      />
                    </div>

                    {/* Period 2 */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-300">
                        <span>الفترة الثانية</span>
                        {stageDaySchedule && p2Enabled && (
                          <span className="font-normal text-slate-500" dir="ltr">
                            {stageDaySchedule.period2.startTime} – {stageDaySchedule.period2.endTime}
                          </span>
                        )}
                      </div>
                      {!p2Enabled ? (
                        <p className="text-[11px] text-slate-400">لا توجد فترة ثانية</p>
                      ) : stageCommittees.length === 0 ? (
                        <p className="text-[11px] text-slate-400">لا توجد لجان لهذه المرحلة</p>
                      ) : (
                        stageCommittees.map((c) => (
                          <div
                            key={c.id}
                            className="rounded-lg border border-slate-200 dark:border-slate-800 p-2 space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-bold text-slate-900 dark:text-slate-100">
                                {c.name}
                              </span>
                              <span className="text-slate-400">{c.room}</span>
                            </div>
                            <DutySelectRows
                              duty={stageDayDuty.period2[c.id] ?? EMPTY_DUTY}
                              teacherNames={teacherNames}
                              usedNamesInSlot={dayUsed.period2}
                              onChange={(field, value) =>
                                handleCommitteeDutyChange(
                                  dayMeta.id,
                                  st.id,
                                  'period2',
                                  c.id,
                                  field,
                                  value
                                )
                              }
                            />
                          </div>
                        ))
                      )}
                    </div>
                    </div>
                  );
                })
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FragmentStageHeaders() {
  return (
    <>
      <th className="min-w-[235px] border-b border-l border-slate-200 dark:border-slate-800 px-2.5 py-2 text-center">
        الفترة الأولى
      </th>
      <th className="min-w-[215px] border-b border-l border-slate-200 dark:border-slate-800 bg-amber-50/70 dark:bg-amber-950/25 px-2.5 py-2 text-center text-amber-900 dark:text-amber-300">
        <span className="inline-flex items-center justify-center gap-1">
          <Coffee className="w-3.5 h-3.5" />
          الفسحة (إشراف)
        </span>
      </th>
      <th className="min-w-[235px] border-b border-l border-slate-200 dark:border-slate-800 px-2.5 py-2 text-center">
        الفترة الثانية
      </th>
    </>
  );
}

function FragmentStageCells({
  stageCommittees,
  stageDaySchedule,
  stageDayDuty,
  p2Enabled,
  teacherNames,
  usedInPeriod1,
  usedInPeriod2,
  usedInBreak,
  onCommitteeDutyChange,
  onBreakSupervisorChange,
}: {
  stageCommittees: Committee[];
  stageDaySchedule: StageSchedule['scheduleDays'][number] | undefined;
  stageDayDuty: StageDayProctorSchedule;
  p2Enabled: boolean;
  teacherNames: string[];
  usedInPeriod1: Set<string>;
  usedInPeriod2: Set<string>;
  usedInBreak: Set<string>;
  onCommitteeDutyChange: (
    periodKey: 'period1' | 'period2',
    committeeId: string,
    field: keyof CommitteeProctorDuty,
    value: string
  ) => void;
  onBreakSupervisorChange: (slotIdx: number, value: string) => void;
}) {
  return (
    <>
      {/* Period 1 Cell */}
      <td className="border-l border-slate-200 dark:border-slate-800 p-2 align-top">
        {stageDaySchedule && (
          <div className="flex items-center justify-between gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 mb-2 px-0.5">
            <span className="font-semibold text-slate-700 dark:text-slate-300 truncate">
              {stageDaySchedule.period1.subject}
            </span>
            <span className="font-mono tabular-nums shrink-0" dir="ltr">
              {stageDaySchedule.period1.startTime}–{stageDaySchedule.period1.endTime}
            </span>
          </div>
        )}

        {stageCommittees.length === 0 ? (
          <div className="py-4 text-center text-[11px] text-slate-400">
            لا توجد لجان لهذه المرحلة
          </div>
        ) : (
          <div className="space-y-2">
            {stageCommittees.map((c) => (
              <div
                key={c.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-2 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-1.5 pb-1 border-b border-slate-100 dark:border-slate-800/80">
                  <span className="text-[11px] font-bold text-slate-900 dark:text-slate-100 truncate">
                    {c.name}
                  </span>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                    {c.room}
                  </span>
                </div>
                <DutySelectRows
                  duty={stageDayDuty.period1[c.id] ?? EMPTY_DUTY}
                  teacherNames={teacherNames}
                  usedNamesInSlot={usedInPeriod1}
                  onChange={(field, value) =>
                    onCommitteeDutyChange('period1', c.id, field, value)
                  }
                />
              </div>
            ))}
          </div>
        )}
      </td>

      {/* Break Supervision Cell (5 Supervisors — إشراف فقط) */}
      <td className="border-l border-slate-200 dark:border-slate-800 bg-amber-50/40 dark:bg-amber-950/15 p-2 align-top">
        {stageDaySchedule && (
          <div
            className="text-[10px] font-mono tabular-nums text-amber-800 dark:text-amber-300 text-center mb-2"
            dir="ltr"
          >
            {stageDaySchedule.breakStart} – {stageDaySchedule.breakEnd}
          </div>
        )}
        <div className="rounded-lg border border-amber-200/90 dark:border-amber-900/70 bg-white/90 dark:bg-slate-900/90 p-2 space-y-1.5">
          <div className="flex items-center justify-center gap-1 pb-1 border-b border-amber-100 dark:border-amber-900/50 text-[11px] font-bold text-amber-900 dark:text-amber-200">
            <Coffee className="w-3 h-3" />
            <span>إشراف</span>
          </div>
          <BreakSupervisorRows
            supervisors={normalizeBreakSupervisors(stageDayDuty)}
            teacherNames={teacherNames}
            usedNamesInBreak={usedInBreak}
            onChange={onBreakSupervisorChange}
          />
        </div>
      </td>

      {/* Period 2 Cell */}
      <td className="border-l border-slate-200 dark:border-slate-800 p-2 align-top">
        {!p2Enabled ? (
          <div className="py-6 text-center text-[11px] text-slate-400">
            لا توجد فترة ثانية
          </div>
        ) : (
          <>
            {stageDaySchedule && (
              <div className="flex items-center justify-between gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 mb-2 px-0.5">
                <span className="font-semibold text-slate-700 dark:text-slate-300 truncate">
                  {stageDaySchedule.period2.subject}
                </span>
                <span className="font-mono tabular-nums shrink-0" dir="ltr">
                  {stageDaySchedule.period2.startTime}–{stageDaySchedule.period2.endTime}
                </span>
              </div>
            )}

            {stageCommittees.length === 0 ? (
              <div className="py-4 text-center text-[11px] text-slate-400">
                لا توجد لجان لهذه المرحلة
              </div>
            ) : (
              <div className="space-y-2">
                {stageCommittees.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-2 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-1.5 pb-1 border-b border-slate-100 dark:border-slate-800/80">
                      <span className="text-[11px] font-bold text-slate-900 dark:text-slate-100 truncate">
                        {c.name}
                      </span>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                        {c.room}
                      </span>
                    </div>
                    <DutySelectRows
                      duty={stageDayDuty.period2[c.id] ?? EMPTY_DUTY}
                      teacherNames={teacherNames}
                      usedNamesInSlot={usedInPeriod2}
                      onChange={(field, value) =>
                        onCommitteeDutyChange('period2', c.id, field, value)
                      }
                    />
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </td>
    </>
  );
}
