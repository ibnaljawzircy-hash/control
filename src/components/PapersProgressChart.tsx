import { useEffect, useMemo, useRef } from 'react';
import { BarChart3, CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  DEFAULT_EXAM_DAYS,
  ExamSession,
  PaperClassSection,
  PaperTrackingMap,
  PaperTrackingRecord,
  StageSchedule,
} from '../types/control';
import { detectPaperGradeBucket } from '../utils/paperGrades';

interface PapersProgressChartProps {
  session: ExamSession;
  stages: StageSchedule[];
  paperClasses: Record<string, PaperClassSection[]>;
  paperTracking: PaperTrackingMap;
  selectedDayId: string;
  selectedPeriod: 1 | 2;
  todayDayId?: string;
  onSelectSubjectSlot: (dayId: string, periodNumber: 1 | 2, stageId?: string) => void;
}

interface GradeProgressItem {
  key: string;
  label: string;
  order: number;
  completedSteps: number;
  totalSteps: number;
  percent: number;
  approvedClasses: number;
  totalClasses: number;
}

interface StageProgressBlock {
  stageId: string;
  stageShortLabel: string;
  dayId: string;
  dayName: string;
  periodNumber: 1 | 2;
  grades: GradeProgressItem[];
  completedSteps: number;
  totalSteps: number;
  percent: number;
}

interface SubjectProgressCard {
  id: string;
  subject: string;
  shortSubject: string;
  primaryDayId: string;
  primaryDayName: string;
  primaryPeriod: 1 | 2;
  stages: StageProgressBlock[];
  completedSteps: number;
  totalSteps: number;
  percent: number;
  approvedClasses: number;
  totalClasses: number;
}

const TOTAL_MILESTONES_PER_CLASS = 10;

function countCompletedMilestones(record?: PaperTrackingRecord): number {
  if (!record) return 0;
  let done = 0;
  if (record.questionsCopiedAt) done++;
  if (record.receivedFromProctorsAt) done++;
  if (record.essayGradedAt) done++;
  if (record.autoGradedAt) done++;
  if (record.recordedAt) done++;
  if (record.auditedAt) done++;
  if (record.printedAt) done++;
  if (record.matchedAt) done++;
  if (record.answerSheetsReceivedAt) done++;
  if (record.archivedAt) done++;
  return done;
}

function normalizeSubjectKey(subject: string): string {
  const s = subject.trim().replace(/\s+/g, ' ');
  if (/رياضيات/.test(s)) return 'الرياضيات';
  if (/علوم/.test(s)) return 'العلوم';
  if (/انجليز|إنجليز|english/i.test(s)) return 'اللغة الإنجليزية';
  if (/عربي|لغتي/.test(s)) return 'اللغة العربية';
  return s;
}

function getShortSubjectName(subject: string): string {
  const s = subject.trim();
  if (/رياضيات/.test(s)) return 'رياضيات';
  if (/علوم/.test(s)) return 'علوم';
  if (/انجليز|إنجليز|english/i.test(s)) return 'إنجليزي';
  if (/عربي|لغتي/.test(s)) return 'لغتي';
  return s;
}

function getStageShortLabel(stage: StageSchedule): string {
  if (stage.id === 'stage-elementary' || /ابتدائ/.test(stage.name)) return 'ابتدائي';
  if (stage.id === 'stage-middle' || /متوسط/.test(stage.name)) return 'متوسط';
  if (/ثانوي/.test(stage.name)) return 'ثانوي';
  return stage.name;
}

function getProgressBarFillClass(percent: number): string {
  if (percent >= 100) return 'bg-emerald-600 dark:bg-emerald-500';
  if (percent >= 70) return 'bg-blue-600 dark:bg-blue-500';
  if (percent >= 35) return 'bg-amber-500 dark:bg-amber-400';
  if (percent > 0) return 'bg-red-600 dark:bg-red-500';
  return 'bg-slate-300 dark:bg-slate-700';
}

function getRingStrokeClass(percent: number): string {
  if (percent >= 100) return 'stroke-emerald-600 dark:stroke-emerald-500';
  if (percent >= 70) return 'stroke-blue-600 dark:stroke-blue-500';
  if (percent >= 35) return 'stroke-amber-500 dark:stroke-amber-400';
  if (percent > 0) return 'stroke-red-600 dark:stroke-red-500';
  return 'stroke-slate-300 dark:stroke-slate-700';
}

function getPercentTextClass(percent: number): string {
  if (percent >= 100) return 'text-emerald-700 dark:text-emerald-400';
  if (percent >= 70) return 'text-blue-700 dark:text-blue-400';
  if (percent >= 35) return 'text-amber-700 dark:text-amber-400';
  if (percent > 0) return 'text-red-700 dark:text-red-400';
  return 'text-slate-500 dark:text-slate-400';
}

export function PapersProgressChart({
  session,
  stages,
  paperClasses,
  paperTracking,
  selectedDayId,
  selectedPeriod,
  todayDayId,
  onSelectSubjectSlot,
}: PapersProgressChartProps) {
  const { subjectCards, overallPercent, overallApproved, overallClasses } = useMemo(() => {
    const baseDays =
      stages[0]?.scheduleDays && stages[0].scheduleDays.length > 0
        ? stages[0].scheduleDays
        : session.scheduleDays && session.scheduleDays.length > 0
          ? session.scheduleDays
          : DEFAULT_EXAM_DAYS;

    // Preserve natural schedule order: collect subject slots across all open days & enabled periods
    const subjectMap = new Map<
      string,
      {
        subject: string;
        shortSubject: string;
        primaryDayId: string;
        primaryDayName: string;
        primaryPeriod: 1 | 2;
        stageEntries: Array<{
          stage: StageSchedule;
          dayId: string;
          dayName: string;
          periodNumber: 1 | 2;
        }>;
      }
    >();

    // Walk day-by-day, period-by-period so subjects stay in weekly schedule order
    for (let dayIdx = 0; dayIdx < baseDays.length; dayIdx++) {
      const refDay = baseDays[dayIdx];
      for (const periodNumber of [1, 2] as const) {
        for (const stage of stages) {
          const stDays = stage.scheduleDays ?? baseDays;
          const stDay =
            stDays.find((d) => d.id === refDay.id) ?? stDays[dayIdx];
          if (!stDay || stDay.closed) continue;
          const slot = periodNumber === 1 ? stDay.period1 : stDay.period2;
          if (!slot?.enabled || !slot.subject?.trim()) continue;

          const normKey = normalizeSubjectKey(slot.subject);
          let entry = subjectMap.get(normKey);
          if (!entry) {
            entry = {
              subject: slot.subject.trim(),
              shortSubject: getShortSubjectName(slot.subject),
              primaryDayId: stDay.id,
              primaryDayName: stDay.dayName,
              primaryPeriod: periodNumber,
              stageEntries: [],
            };
            subjectMap.set(normKey, entry);
          }

          // Avoid duplicating the same stage+day+period inside the same subject card
          const alreadyHasStage = entry.stageEntries.some(
            (e) =>
              e.stage.id === stage.id &&
              e.dayId === stDay.id &&
              e.periodNumber === periodNumber
          );
          if (!alreadyHasStage) {
            entry.stageEntries.push({
              stage,
              dayId: stDay.id,
              dayName: stDay.dayName,
              periodNumber,
            });
          }
        }
      }
    }

    const cards: SubjectProgressCard[] = [];
    let grandCompleted = 0;
    let grandTotal = 0;
    let grandApproved = 0;
    let grandClasses = 0;

    for (const [normKey, entry] of subjectMap.entries()) {
      // Order stages: elementary first, then middle, then others
      const sortedStageEntries = [...entry.stageEntries].sort((a, b) => {
        const rank = (s: StageSchedule) =>
          s.id === 'stage-elementary' || /ابتدائ/.test(s.name)
            ? 0
            : s.id === 'stage-middle' || /متوسط/.test(s.name)
              ? 1
              : 2;
        return rank(a.stage) - rank(b.stage);
      });

      const stageBlocks: StageProgressBlock[] = [];
      let subjCompleted = 0;
      let subjTotal = 0;
      let subjApproved = 0;
      let subjClasses = 0;

      for (const se of sortedStageEntries) {
        const classes = paperClasses[se.stage.id] ?? [];
        const gradeBuckets = new Map<
          string,
          {
            key: string;
            label: string;
            order: number;
            completedSteps: number;
            totalSteps: number;
            approvedClasses: number;
            totalClasses: number;
          }
        >();

        for (const cls of classes) {
          const bucketInfo = detectPaperGradeBucket(se.stage, cls.name);
          const trackingKey = `${se.dayId}::p${se.periodNumber}::${se.stage.id}::${cls.id}`;
          const rec = paperTracking[trackingKey];
          const done = countCompletedMilestones(rec);
          const isApproved = done === TOTAL_MILESTONES_PER_CLASS || Boolean(rec?.archivedAt);

          let b = gradeBuckets.get(bucketInfo.key);
          if (!b) {
            b = {
              key: bucketInfo.key,
              label: bucketInfo.shortLabel,
              order: bucketInfo.order,
              completedSteps: 0,
              totalSteps: 0,
              approvedClasses: 0,
              totalClasses: 0,
            };
            gradeBuckets.set(bucketInfo.key, b);
          }

          b.completedSteps += done;
          b.totalSteps += TOTAL_MILESTONES_PER_CLASS;
          b.totalClasses += 1;
          if (isApproved) b.approvedClasses += 1;
        }

        const grades: GradeProgressItem[] = Array.from(gradeBuckets.values())
          .sort((a, b) => a.order - b.order)
          .map((g) => ({
            ...g,
            percent:
              g.totalSteps > 0 ? Math.round((g.completedSteps / g.totalSteps) * 100) : 0,
          }));

        const stCompleted = grades.reduce((acc, g) => acc + g.completedSteps, 0);
        const stTotal = grades.reduce((acc, g) => acc + g.totalSteps, 0);
        const stApproved = grades.reduce((acc, g) => acc + g.approvedClasses, 0);
        const stClasses = grades.reduce((acc, g) => acc + g.totalClasses, 0);

        subjCompleted += stCompleted;
        subjTotal += stTotal;
        subjApproved += stApproved;
        subjClasses += stClasses;

        stageBlocks.push({
          stageId: se.stage.id,
          stageShortLabel: getStageShortLabel(se.stage),
          dayId: se.dayId,
          dayName: se.dayName,
          periodNumber: se.periodNumber,
          grades,
          completedSteps: stCompleted,
          totalSteps: stTotal,
          percent: stTotal > 0 ? Math.round((stCompleted / stTotal) * 100) : 0,
        });
      }

      grandCompleted += subjCompleted;
      grandTotal += subjTotal;
      grandApproved += subjApproved;
      grandClasses += subjClasses;

      cards.push({
        id: normKey,
        subject: entry.subject,
        shortSubject: entry.shortSubject,
        primaryDayId: entry.primaryDayId,
        primaryDayName: entry.primaryDayName,
        primaryPeriod: entry.primaryPeriod,
        stages: stageBlocks,
        completedSteps: subjCompleted,
        totalSteps: subjTotal,
        percent: subjTotal > 0 ? Math.round((subjCompleted / subjTotal) * 100) : 0,
        approvedClasses: subjApproved,
        totalClasses: subjClasses,
      });
    }

    return {
      subjectCards: cards,
      overallPercent: grandTotal > 0 ? Math.round((grandCompleted / grandTotal) * 100) : 0,
      overallApproved: grandApproved,
      overallClasses: grandClasses,
    };
  }, [stages, session.scheduleDays, paperClasses, paperTracking]);

  const mobileStripRef = useRef<HTMLDivElement | null>(null);
  const mobileCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const hasInitialCenteredRef = useRef(false);
  const isProgrammaticScrollRef = useRef(false);
  const programmaticTimerRef = useRef<number | null>(null);
  const swipeSettleTimerRef = useRef<number | null>(null);

  const activeCardIndex = useMemo(() => {
    const selectedIdx = subjectCards.findIndex((card) =>
      card.stages.some((st) => st.dayId === selectedDayId && st.periodNumber === selectedPeriod)
    );
    if (selectedIdx >= 0) return selectedIdx;
    const selectedDayAnyPeriod = subjectCards.findIndex((card) =>
      card.stages.some((st) => st.dayId === selectedDayId)
    );
    if (selectedDayAnyPeriod >= 0) return selectedDayAnyPeriod;
    if (todayDayId) {
      const todayIdx = subjectCards.findIndex((card) =>
        card.stages.some((st) => st.dayId === todayDayId)
      );
      if (todayIdx >= 0) return todayIdx;
    }
    return 0;
  }, [subjectCards, selectedDayId, selectedPeriod, todayDayId]);

  const activeCardId = subjectCards[activeCardIndex]?.id ?? '';

  const centerCardById = (cardId: string, behavior: ScrollBehavior) => {
    const container = mobileStripRef.current;
    const itemEl = mobileCardRefs.current[cardId];
    if (!container || !itemEl) return;
    const containerRect = container.getBoundingClientRect();
    const itemRect = itemEl.getBoundingClientRect();
    if (containerRect.width === 0 || itemRect.width === 0) return;

    const delta =
      itemRect.left + itemRect.width / 2 - (containerRect.left + containerRect.width / 2);
    if (Math.abs(delta) < 1) return;

    isProgrammaticScrollRef.current = true;
    container.scrollBy({ left: delta, behavior });
    if (programmaticTimerRef.current) window.clearTimeout(programmaticTimerRef.current);
    programmaticTimerRef.current = window.setTimeout(
      () => {
        isProgrammaticScrollRef.current = false;
      },
      behavior === 'smooth' ? 420 : 80
    );
  };

  // Center the active (initially today's) subject card horizontally on mobile without vertical scroll jump
  useEffect(() => {
    if (!activeCardId) return;
    const behavior: ScrollBehavior = hasInitialCenteredRef.current ? 'smooth' : 'auto';
    const rafId = window.requestAnimationFrame(() => {
      centerCardById(activeCardId, behavior);
      if (mobileStripRef.current && mobileStripRef.current.getBoundingClientRect().width > 0) {
        hasInitialCenteredRef.current = true;
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [activeCardId, subjectCards]);

  // Re-center immediately if viewport switches from desktop to mobile or resizes
  useEffect(() => {
    const container = mobileStripRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (activeCardId && container.getBoundingClientRect().width > 0) {
        centerCardById(activeCardId, 'auto');
        hasInitialCenteredRef.current = true;
      }
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, [activeCardId]);

  useEffect(() => {
    return () => {
      if (programmaticTimerRef.current) window.clearTimeout(programmaticTimerRef.current);
      if (swipeSettleTimerRef.current) window.clearTimeout(swipeSettleTimerRef.current);
    };
  }, []);

  if (subjectCards.length === 0) return null;

  const ringRadius = 15;
  const ringCircumference = 2 * Math.PI * ringRadius;

  const handleStepMobileSubject = (delta: -1 | 1) => {
    const nextIdx = activeCardIndex + delta;
    if (nextIdx < 0 || nextIdx >= subjectCards.length) return;
    const target = subjectCards[nextIdx];
    onSelectSubjectSlot(target.primaryDayId, target.primaryPeriod);
  };

  // When user swipes the top counter strip left/right, sync selectedDayId below automatically
  const handleMobileStripScroll = () => {
    if (isProgrammaticScrollRef.current) return;
    if (swipeSettleTimerRef.current) window.clearTimeout(swipeSettleTimerRef.current);
    swipeSettleTimerRef.current = window.setTimeout(() => {
      const container = mobileStripRef.current;
      if (!container) return;
      const containerRect = container.getBoundingClientRect();
      if (containerRect.width === 0) return;
      const containerCenter = containerRect.left + containerRect.width / 2;

      let closestCard: SubjectProgressCard | null = null;
      let minDist = Infinity;

      for (const card of subjectCards) {
        const el = mobileCardRefs.current[card.id];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const dist = Math.abs(rect.left + rect.width / 2 - containerCenter);
        if (dist < minDist) {
          minDist = dist;
          closestCard = card;
        }
      }

      if (
        closestCard &&
        (closestCard.primaryDayId !== selectedDayId ||
          closestCard.primaryPeriod !== selectedPeriod)
      ) {
        onSelectSubjectSlot(closestCard.primaryDayId, closestCard.primaryPeriod);
      }
    }, 130);
  };

  return (
    <section
      aria-label="نسبة الإنجاز والتمثيل البياني لجميع المواد"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 sm:p-4 space-y-2 sm:space-y-3.5 print:border-slate-400"
    >
      {/* Top Overview Header: Compact Meta + Nav on Mobile, Full Title + Stats on Desktop */}
      <div className="flex items-center justify-between gap-2 pb-2 sm:pb-3 border-b border-slate-100 dark:border-slate-800">
        {/* Desktop Title (hidden on mobile per user edit) */}
        <div className="hidden sm:flex items-center gap-2 min-w-0">
          <BarChart3 className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
            نسبة الإنجاز لجميع المواد (تمثيل بياني مباشر)
          </h2>
          <span className="hidden md:inline text-[11px] text-slate-500 dark:text-slate-400">
            — تتحدث تلقائياً عند تغيير حالة أي فصل
          </span>
        </div>

        {/* Sleek Horizontal Linear Overall Progress Gauge */}
        <div
          className="flex-1 sm:flex-none sm:w-[250px] md:w-[280px] min-w-0 space-y-1"
          aria-label={`الإنجاز العام ${overallPercent}% (${overallApproved} من ${overallClasses})`}
        >
          <div className="flex items-baseline justify-between gap-2 leading-none">
            <div className="flex items-center gap-1.5 min-w-0 text-[10.5px] sm:text-[11px] text-slate-600 dark:text-slate-300">
              <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                الإنجاز العام
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                مكتمل{' '}
                <strong className="font-mono text-slate-800 dark:text-slate-200">
                  {overallApproved}/{overallClasses}
                </strong>
              </span>
            </div>
            <span
              className={`font-mono tabular-nums text-[11px] sm:text-xs font-bold shrink-0 ${getPercentTextClass(
                overallPercent
              )}`}
            >
              {overallPercent}%
            </span>
          </div>

          <div className="relative w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800/90 border border-slate-200/75 dark:border-slate-700/70 overflow-hidden">
            {/* Subtle Quarter-Scale Hairlines */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-slate-200/80 dark:bg-slate-700/70"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-slate-200/80 dark:bg-slate-700/70"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-slate-200/80 dark:bg-slate-700/70"
            />

            {/* Smooth Graduated Fill */}
            <div
              className={`relative z-10 h-full rounded-full transition-all duration-500 ease-out ${
                overallPercent >= 100
                  ? 'bg-gradient-to-l from-emerald-500 to-emerald-600'
                  : overallPercent >= 70
                    ? 'bg-gradient-to-l from-sky-500 to-blue-600'
                    : overallPercent >= 35
                      ? 'bg-gradient-to-l from-amber-400 to-orange-500'
                      : overallPercent > 0
                        ? 'bg-gradient-to-l from-orange-500 to-red-600'
                        : 'bg-transparent'
              }`}
              style={{ width: `${Math.max(0, Math.min(100, overallPercent))}%` }}
            />
          </div>
        </div>

        {/* Mobile Left/Right Quick Slide Controls (< sm) */}
        {subjectCards.length > 1 && (
          <div className="flex sm:hidden items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={activeCardIndex <= 0}
              onClick={() => handleStepMobileSubject(-1)}
              aria-label="المادة السابقة"
              className="w-7 h-7 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center disabled:opacity-35 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={activeCardIndex >= subjectCards.length - 1}
              onClick={() => handleStepMobileSubject(1)}
              aria-label="المادة التالية"
              className="w-7 h-7 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center disabled:opacity-35 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Mobile Swipeable Horizontal Strip Auto-Centered & Synced with Days (< sm) */}
      <div className="sm:hidden space-y-2 print:hidden">
        <div
          ref={mobileStripRef}
          onScroll={handleMobileStripScroll}
          className="flex items-stretch gap-2 overflow-x-auto snap-x snap-mandatory no-scrollbar py-0.5"
        >
          {/* Start Spacer so First Card Centers in Full View */}
          <div className="w-[4%] shrink-0" aria-hidden="true" />

          {subjectCards.map((card) => {
            const isCurrentlySelected = card.stages.some(
              (st) => st.dayId === selectedDayId && st.periodNumber === selectedPeriod
            );
            const isTodayCard = Boolean(
              todayDayId && card.stages.some((st) => st.dayId === todayDayId)
            );
            const dashOffset =
              ringCircumference - (card.percent / 100) * ringCircumference;

            return (
              <div
                key={card.id}
                ref={(el) => {
                  mobileCardRefs.current[card.id] = el;
                }}
                onClick={() => onSelectSubjectSlot(card.primaryDayId, card.primaryPeriod)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectSubjectSlot(card.primaryDayId, card.primaryPeriod);
                  }
                }}
                className={`w-[92%] shrink-0 snap-center flex items-center gap-2 px-2.5 py-2 rounded-lg border transition-colors cursor-pointer text-right ${
                  isCurrentlySelected
                    ? 'border-red-600/80 dark:border-red-500/80 bg-red-50/35 dark:bg-red-950/20 ring-1 ring-red-600/15'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 active:bg-slate-100 dark:active:bg-slate-900'
                }`}
              >
                {/* Right: Subject Title & Day */}
                <div className="w-[66px] shrink-0 min-w-0">
                  <div className="flex items-center gap-1">
                    {isCurrentlySelected && (
                      <span className="w-1.5 h-1.5 rounded-full bg-red-600 shrink-0" />
                    )}
                    <h3 className="text-[11px] font-bold text-slate-900 dark:text-slate-100 truncate">
                      {card.shortSubject}
                    </h3>
                  </div>
                  <p className="text-[9.5px] text-slate-500 dark:text-slate-400 tabular-nums truncate mt-0.5">
                    {card.primaryDayName}
                    {isTodayCard ? ' · اليوم' : ` · ${card.approvedClasses}/${card.totalClasses}`}
                  </p>
                </div>

                {/* Center: Ultra-Compact Per-Stage & Per-Grade Bars */}
                <div className="flex-1 min-w-0 space-y-1">
                  {card.stages.map((st) => (
                    <div
                      key={`${st.stageId}-${st.dayId}-${st.periodNumber}`}
                      className="flex items-center gap-1.5"
                    >
                      <span
                        className={`w-7 shrink-0 text-[8.5px] font-bold truncate ${
                          st.stageId === 'stage-middle'
                            ? 'text-indigo-700 dark:text-indigo-400'
                            : 'text-sky-700 dark:text-sky-400'
                        }`}
                      >
                        {st.stageShortLabel}
                      </span>
                      <div className="flex-1 grid grid-cols-3 gap-1.5">
                        {st.grades.map((g) => {
                          const shortDigit = g.label.replace(/[^\d]/g, '') || g.label;
                          return (
                            <div key={g.key} className="min-w-0 space-y-0.5">
                              <div className="flex items-center justify-between text-[8px] font-mono tabular-nums leading-none">
                                <span className="text-slate-500 dark:text-slate-400">
                                  ص{shortDigit}
                                </span>
                                <span className={`font-bold ${getPercentTextClass(g.percent)}`}>
                                  {g.percent}%
                                </span>
                              </div>
                              <div className="w-full h-1 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${getProgressBarFillClass(
                                    g.percent
                                  )}`}
                                  style={{ width: `${g.percent}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Left: Mini Subject Percentage Ring */}
                <div className="relative w-8 h-8 shrink-0 flex items-center justify-center">
                  <svg className="w-8 h-8 -rotate-90" viewBox="0 0 38 38" aria-hidden="true">
                    <circle
                      cx="19"
                      cy="19"
                      r={ringRadius}
                      fill="none"
                      strokeWidth="3.5"
                      className="stroke-slate-200 dark:stroke-slate-800"
                    />
                    <circle
                      cx="19"
                      cy="19"
                      r={ringRadius}
                      fill="none"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={dashOffset}
                      className={`transition-all duration-300 ${getRingStrokeClass(card.percent)}`}
                    />
                  </svg>
                  <span
                    className={`absolute text-[8.5px] font-mono tabular-nums font-bold ${getPercentTextClass(
                      card.percent
                    )}`}
                  >
                    {card.percent}%
                  </span>
                </div>
              </div>
            );
          })}

          {/* End Spacer so Last Card Centers in Full View */}
          <div className="w-[4%] shrink-0" aria-hidden="true" />
        </div>

        {/* Subtle Slide Position Dots */}
        {subjectCards.length > 1 && (
          <div className="flex items-center justify-center gap-1.5">
            {subjectCards.map((card, idx) => {
              const isActive = idx === activeCardIndex;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onSelectSubjectSlot(card.primaryDayId, card.primaryPeriod)}
                  aria-label={`عرض ${card.shortSubject} (${card.primaryDayName})`}
                  className={`h-1.5 rounded-full transition-all cursor-pointer ${
                    isActive
                      ? 'w-5 bg-red-600 dark:bg-red-500'
                      : 'w-1.5 bg-slate-300 dark:bg-slate-700'
                  }`}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Tablet & Desktop Subject Progress Cards Grid (sm+) */}
      <div
        className={`hidden sm:grid sm:grid-cols-2 ${
          subjectCards.length >= 4
            ? 'xl:grid-cols-4'
            : subjectCards.length === 3
              ? 'xl:grid-cols-3'
              : 'xl:grid-cols-2'
        } gap-3 print:grid print:grid-cols-2`}
      >
        {subjectCards.map((card) => {
          const isCurrentlySelected = card.stages.some(
            (st) => st.dayId === selectedDayId && st.periodNumber === selectedPeriod
          );
          const dashOffset =
            ringCircumference - (card.percent / 100) * ringCircumference;

          return (
            <div
              key={card.id}
              onClick={() => onSelectSubjectSlot(card.primaryDayId, card.primaryPeriod)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectSubjectSlot(card.primaryDayId, card.primaryPeriod);
                }
              }}
              className={`rounded-xl border p-3.5 transition-all cursor-pointer text-right space-y-3 ${
                isCurrentlySelected
                  ? 'border-red-600/80 dark:border-red-500/80 bg-red-50/25 dark:bg-red-950/15 ring-1 ring-red-600/20'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-white dark:hover:bg-slate-900'
              }`}
            >
              {/* Subject Card Header + Circular Completion Ring */}
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70 dark:border-slate-800">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {card.shortSubject === 'لغتي'
                        ? 'لغتي (اللغة العربية)'
                        : card.subject}
                    </h3>
                    {isCurrentlySelected && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-700 text-white leading-none">
                        الحالية
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {card.primaryDayName} · مكتمل{' '}
                    <strong className="font-mono text-slate-700 dark:text-slate-300">
                      {card.approvedClasses}/{card.totalClasses}
                    </strong>
                  </p>
                </div>

                {/* Mini Circular Progress Donut */}
                <div className="relative w-10 h-10 shrink-0 flex items-center justify-center">
                  <svg className="w-10 h-10 -rotate-90" viewBox="0 0 38 38" aria-hidden="true">
                    <circle
                      cx="19"
                      cy="19"
                      r={ringRadius}
                      fill="none"
                      strokeWidth="3.5"
                      className="stroke-slate-200 dark:stroke-slate-800"
                    />
                    <circle
                      cx="19"
                      cy="19"
                      r={ringRadius}
                      fill="none"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={dashOffset}
                      className={`transition-all duration-300 ${getRingStrokeClass(card.percent)}`}
                    />
                  </svg>
                  <span
                    className={`absolute text-[10px] font-mono tabular-nums font-bold ${getPercentTextClass(
                      card.percent
                    )}`}
                  >
                    {card.percent}%
                  </span>
                </div>
              </div>

              {/* Per-Stage & Per-Grade Progress Bars (ابتدائي: الصف 4/5/6 · متوسط: الصف 1/2/3) */}
              <div className="space-y-2.5">
                {card.stages.map((st) => (
                  <div key={`${st.stageId}-${st.dayId}-${st.periodNumber}`} className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span
                        className={`font-bold ${
                          st.stageId === 'stage-middle'
                            ? 'text-indigo-700 dark:text-indigo-400'
                            : 'text-sky-700 dark:text-sky-400'
                        }`}
                      >
                        {st.stageShortLabel}
                      </span>
                      <span
                        className={`font-mono tabular-nums font-bold text-[10px] ${getPercentTextClass(
                          st.percent
                        )}`}
                      >
                        {st.percent}%
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {st.grades.map((g) => (
                        <div
                          key={g.key}
                          title={`${g.label} ${card.shortSubject}: ${g.percent}% (${g.completedSteps} من ${g.totalSteps} مهمة · مكتمل ${g.approvedClasses}/${g.totalClasses})`}
                          className="space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-slate-700 dark:text-slate-300 font-medium truncate flex items-center gap-1">
                              {g.percent >= 100 && (
                                <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              )}
                              <span>
                                {g.label} {card.shortSubject}
                              </span>
                            </span>
                            <span
                              className={`font-mono tabular-nums text-[10px] font-bold shrink-0 ${getPercentTextClass(
                                g.percent
                              )}`}
                            >
                              {g.percent}%
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${getProgressBarFillClass(
                                g.percent
                              )}`}
                              style={{ width: `${g.percent}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
