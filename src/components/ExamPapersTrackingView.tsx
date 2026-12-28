import { useMemo, useState } from 'react';
import { Check, CheckCircle2, ChevronDown, Minus } from 'lucide-react';
import type {
  ExamSession,
  PaperClassSection,
  PaperTrackingMap,
  PaperTrackingRecord,
  StageSchedule,
} from '../types/control';
import type { PaperTrackingPatchInput } from '../hooks/useControlRoom';
import { detectPaperGradeBucket } from '../utils/paperGrades';
import { RCJY_LOGO_URL } from '../utils/rcjyBrand';
import { getExamDaysList, LiveScheduleState } from '../utils/schedule';
import { formatTimeShort } from '../utils/time';

/** The nine steps of the follow-up chart, in working order. */
const STEPS = [
  // Stored in the first-step column, which older versions called "تصوير الأسئلة"
  { field: 'questionsCopiedAt', label: 'فتح المظاريف' },
  { field: 'receivedFromProctorsAt', label: 'الاستلام من الملاحظين' },
  { field: 'essayGradedAt', label: 'تصحيح مقالي' },
  { field: 'autoGradedAt', label: 'التصحيح الآلي' },
  { field: 'recordedAt', label: 'رصد الدرجات' },
  { field: 'auditedAt', label: 'التدقيق' },
  { field: 'printedAt', label: 'الطباعة' },
  { field: 'matchedAt', label: 'المطابقة' },
  { field: 'archivedAt', label: 'الحفظ' },
] as const satisfies ReadonlyArray<{ field: keyof PaperTrackingRecord; label: string }>;

type StepField = (typeof STEPS)[number]['field'];

interface GradeRow {
  key: string;
  label: string;
  /** Shown only when the stages sit different subjects in the same period */
  subject: string;
  stageId: string;
  order: number;
  classIds: string[];
  records: Array<PaperTrackingRecord | undefined>;
  done: number;
}

interface SubjectCard {
  key: string;
  dayId: string;
  period: 1 | 2;
  title: string;
  when: string;
  isToday: boolean;
  grades: GradeRow[];
  percent: number;
  done: number;
  total: number;
}

interface ExamPapersTrackingViewProps {
  session: ExamSession;
  stages: StageSchedule[];
  paperClasses: Record<string, PaperClassSection[]>;
  paperTracking: PaperTrackingMap;
  schedule: LiveScheduleState;
  onUpdatePaperTracking: (records: PaperTrackingPatchInput[]) => Promise<PaperTrackingMap>;
}

/** Rounds down, so 100% always means that nothing is left */
const toPercent = (done: number, total: number) =>
  total > 0 ? Math.floor((done / total) * 100) : 0;

function gradeTitle(stageId: string, label: string): string {
  if (stageId === 'stage-elementary' && label.startsWith('الصف ')) return `${label} الابتدائي`;
  return /^الصف|^فصل/.test(label) ? label : `الصف ${label}`;
}

const stampText = (value?: string | null) =>
  !value ? '' : /^\d{2}:\d{2}$/.test(value) ? value : formatTimeShort(value);

/** Every subject of the exam week, every grade, and its nine steps as check boxes. */
export function ExamPapersTrackingView({
  session,
  stages,
  paperClasses,
  paperTracking,
  schedule,
  onUpdatePaperTracking,
}: ExamPapersTrackingViewProps) {
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [confirmUndo, setConfirmUndo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isWide] = useState(() => window.matchMedia('(min-width: 1024px)').matches);

  const cards = useMemo<SubjectCard[]>(() => {
    const result: SubjectCard[] = [];
    for (const day of getExamDaysList(session)) {
      for (const period of [1, 2] as const) {
        const subjects: string[] = [];
        const grades = new Map<string, GradeRow>();
        stages.forEach((stage, stageIndex) => {
          const stageDay = stage.scheduleDays.find((d) => d.id === day.id);
          const slot = period === 1 ? stageDay?.period1 : stageDay?.period2;
          if (!stageDay || stageDay.closed || !slot?.enabled) return;
          const subject = slot.subject?.trim() || 'اختبار الفترة';
          if (!subjects.includes(subject)) subjects.push(subject);
          for (const cls of paperClasses[stage.id] ?? []) {
            const bucket = detectPaperGradeBucket(stage, cls.name);
            const key = `${day.id}::p${period}::${stage.id}::${bucket.key}`;
            const row = grades.get(key) ?? {
              key,
              label: gradeTitle(stage.id, bucket.label),
              subject,
              stageId: stage.id,
              order: stageIndex * 1000 + bucket.order,
              classIds: [],
              records: [],
              done: 0,
            };
            const record = paperTracking[`${day.id}::p${period}::${stage.id}::${cls.id}`];
            row.classIds.push(cls.id);
            row.records.push(record);
            row.done += STEPS.filter((s) => record?.[s.field]).length;
            grades.set(key, row);
          }
        });
        if (subjects.length === 0) continue;
        const rows = [...grades.values()].sort((a, b) => a.order - b.order);
        const done = rows.reduce((sum, g) => sum + g.done, 0);
        const total = rows.reduce((sum, g) => sum + g.classIds.length * STEPS.length, 0);
        result.push({
          key: `${day.id}::p${period}`,
          dayId: day.id,
          period,
          title: subjects.join(' / '),
          when: [day.dayName, day.dateText, period === 2 ? 'الفترة الثانية' : '']
            .filter(Boolean)
            .join(' · '),
          isToday: day.id === schedule.day.id,
          grades: subjects.length > 1 ? rows : rows.map((g) => ({ ...g, subject: '' })),
          percent: toPercent(done, total),
          done,
          total,
        });
      }
    }
    return result;
  }, [session, stages, paperClasses, paperTracking, schedule.day.id]);

  const overall = toPercent(
    cards.reduce((sum, c) => sum + c.done, 0),
    cards.reduce((sum, c) => sum + c.total, 0)
  );
  const completeSubjects = cards.filter((c) => c.total > 0 && c.done === c.total).length;
  // On phones only today's subject starts open, to keep the page short
  const firstOpenKey = (cards.find((c) => c.isToday) ?? cards[0])?.key;
  const isOpen = (key: string) => toggled[key] ?? (isWide || key === firstOpenKey);

  const handleStep = async (card: SubjectCard, grade: GradeRow, field: StepField, done: boolean) => {
    const id = `${grade.key}::${field}`;
    if (done && confirmUndo !== id) {
      setConfirmUndo(id);
      window.setTimeout(() => setConfirmUndo((prev) => (prev === id ? null : prev)), 3000);
      return;
    }
    setConfirmUndo(null);
    setError(null);
    const stamp = done ? null : new Date().toISOString();
    try {
      await onUpdatePaperTracking(
        grade.classIds
          // Keeps the original time of a section that is already marked
          .filter((_, i) => done || !grade.records[i]?.[field])
          .map((classId) => ({
            dayId: card.dayId,
            periodNumber: card.period,
            stageId: grade.stageId,
            classId,
            [field]: stamp,
          }))
      );
    } catch {
      setError('تعذر حفظ التأشير. تحقق من الاتصال ثم أعد المحاولة.');
    }
  };

  /** Marks every step of a grade; when all are marked, a confirmed second tap clears them */
  const handleAll = async (card: SubjectCard, grade: GradeRow, allDone: boolean) => {
    const id = `${grade.key}::all`;
    if (allDone && confirmUndo !== id) {
      setConfirmUndo(id);
      window.setTimeout(() => setConfirmUndo((prev) => (prev === id ? null : prev)), 3000);
      return;
    }
    setConfirmUndo(null);
    setError(null);
    const now = new Date().toISOString();
    try {
      await onUpdatePaperTracking(
        grade.classIds.map((classId, i) => ({
          dayId: card.dayId,
          periodNumber: card.period,
          stageId: grade.stageId,
          classId,
          // Steps marked earlier keep their own time
          ...Object.fromEntries(
            STEPS.map(({ field }) => [field, allDone ? null : grade.records[i]?.[field] || now])
          ),
        }))
      );
    } catch {
      setError('تعذر حفظ التأشير. تحقق من الاتصال ثم أعد المحاولة.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Print identity: the logo stands alone above the line */}
      <div className="hidden print:block border-b-2 border-[#0A2A66] pb-3">
        <img src={RCJY_LOGO_URL} alt="الهيئة الملكية للجبيل وينبع" className="h-11 w-auto object-contain" />
      </div>

      <h1 className="text-center text-lg sm:text-2xl font-bold text-[#0A2A66] dark:text-white">
        مخطط متابعة إنجاز أعمال الاختبارات
      </h1>

      <section className="rounded-2xl border border-[#0A2A66]/15 dark:border-slate-800 bg-white dark:bg-slate-900 surface-card overflow-hidden">
        <h2 className="px-4 py-2.5 text-center text-base font-bold text-[#0A2A66] dark:text-white bg-[#EEF2F9] dark:bg-[#0A2A66]/40 border-b border-[#0A2A66]/15 dark:border-slate-800">
          جميع المواد
        </h2>
        <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3">
          <p className="text-sm font-bold text-slate-900 dark:text-slate-100 shrink-0">
            نسبة إنجاز أعمال الاختبارات:{' '}
            <span dir="ltr" className="inline-block text-lg text-[#0A2A66] dark:text-[#8FB0EC] tabular-nums">{overall}%</span>
          </p>
          <div
            role="progressbar"
            aria-valuenow={overall}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="نسبة إنجاز أعمال الاختبارات"
            className="relative w-full sm:w-auto sm:flex-1 h-8 shrink-0 sm:shrink rounded-full border-2 border-[#0A2A66]/15 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5"
          >
            <div className="relative h-full rounded-full overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-l from-[#0A2A66] to-[#7C9BD1] transition-[width] duration-500"
                style={{ width: `${overall}%` }}
              />
              {/* Ten marks, one for each 10% */}
              <div className="absolute inset-0 flex" aria-hidden="true">
                {Array.from({ length: 10 }, (_, i) => (
                  <span key={i} className="flex-1 border-e-2 border-white dark:border-slate-900 last:border-e-0" />
                ))}
              </div>
            </div>
          </div>
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 shrink-0">
            المواد المكتملة: {completeSubjects} من {cards.length}
          </p>
        </div>
      </section>

      {error && (
        <p role="alert" className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-800 dark:text-red-200">
          {error}
        </p>
      )}

      {cards.length === 0 && (
        <p className="py-10 text-center text-sm text-slate-600 dark:text-slate-400">
          لا توجد مواد في جدول الاختبارات.
        </p>
      )}

      {cards.map((card) => {
        const open = isOpen(card.key);
        return (
          <section
            key={card.key}
            className="rounded-2xl border-2 border-[#0A2A66] dark:border-[#2C5299] bg-white dark:bg-slate-900 surface-card overflow-hidden print:rounded-none"
          >
            <h2>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setToggled((prev) => ({ ...prev, [card.key]: !open }))}
                className="w-full px-4 sm:px-5 py-3 flex items-center gap-3 text-right text-white bg-[#0A2A66] cursor-pointer"
              >
                <span className="flex-1 min-w-0">
                  <span className="block text-base sm:text-lg font-bold leading-snug">
                    مادة: {card.title}
                  </span>
                  <span className="block text-xs text-[#B9CCEE]">
                    {card.when}
                    {card.isToday ? ' · اليوم' : ''}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-sm font-bold whitespace-nowrap tabular-nums">
                  {card.percent === 100 && <CheckCircle2 className="w-5 h-5" aria-hidden="true" />}
                  <span className="hidden sm:inline">نسبة الإنجاز:</span> {card.percent}%
                </span>
                <ChevronDown
                  className={`w-5 h-5 shrink-0 transition-transform print:hidden ${open ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </h2>

            <div
              className={`${open ? 'grid' : 'hidden print:grid'} grid-cols-1 md:grid-cols-2 xl:grid-cols-3 print:grid-cols-2 gap-3 p-3 sm:p-4`}
            >
              {card.grades.length === 0 && (
                <p className="py-6 text-center text-xs text-slate-600 dark:text-slate-400 col-span-full">
                  لا توجد فصول مسجلة لهذه المادة.
                </p>
              )}
              {card.grades.map((grade) => {
                const total = grade.classIds.length * STEPS.length;
                const percent = toPercent(grade.done, total);
                const allDone = grade.done === total;
                const askingAll = confirmUndo === `${grade.key}::all`;
                return (
                  <div
                    key={grade.key}
                    className="rounded-xl border border-[#0A2A66]/20 dark:border-slate-700 overflow-hidden print:break-inside-avoid"
                  >
                    <div className="pe-3 flex items-center gap-1 text-sm font-bold text-[#0A2A66] dark:text-white bg-[#EEF2F9] dark:bg-[#0A2A66]/40">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={allDone ? true : grade.done > 0 ? 'mixed' : false}
                        aria-label={`تأشير كل المراحل — ${grade.label}`}
                        onClick={() => void handleAll(card, grade, allDone)}
                        className="inline-flex items-center gap-1.5 min-h-[44px] ps-3 pe-2 text-xs cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#0A2A66]"
                      >
                        <span
                          className={`w-5 h-5 rounded-[5px] border-2 border-[#0A2A66] dark:border-[#8FB0EC] inline-flex items-center justify-center text-white ${
                            allDone ? 'bg-[#0A2A66] dark:bg-[#3A60A8]' : 'bg-white dark:bg-slate-950'
                          }`}
                          aria-hidden="true"
                        >
                          {allDone && <Check className="w-3.5 h-3.5" strokeWidth={3.5} />}
                        </span>
                        {askingAll ? 'إلغاء الكل؟' : 'الكل'}
                      </button>
                      <h3 className="flex-1 min-w-0 ps-2 border-s border-[#0A2A66]/20 dark:border-slate-600">
                        {grade.label}
                        {grade.subject && (
                          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                            {' '}
                            — {grade.subject}
                          </span>
                        )}
                      </h3>
                      <span className="text-xs tabular-nums shrink-0">{percent}%</span>
                    </div>
                    <div className="grid grid-cols-3 gap-x-1 p-1.5">
                      {STEPS.map((step) => {
                        const marked = grade.records.filter((r) => r?.[step.field]).length;
                        const done = marked === grade.classIds.length;
                        const partial = marked > 0 && !done;
                        const time = stampText(
                          grade.records.find((r) => r?.[step.field])?.[step.field]
                        );
                        const asking = confirmUndo === `${grade.key}::${step.field}`;
                        return (
                          <button
                            key={step.field}
                            type="button"
                            role="checkbox"
                            aria-checked={partial ? 'mixed' : done}
                            aria-label={`${step.label} — ${grade.label}`}
                            title={time ? `${step.label} · ${time}` : step.label}
                            onClick={() => void handleStep(card, grade, step.field, done)}
                            className="flex items-center gap-1.5 min-h-[44px] px-1.5 rounded-lg text-right cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-[#0A2A66]"
                          >
                            <span
                              className={`w-5 h-5 rounded-[5px] border-2 inline-flex items-center justify-center shrink-0 text-white ${
                                done
                                  ? 'bg-[#0A2A66] border-[#0A2A66] dark:bg-[#3A60A8] dark:border-[#3A60A8]'
                                  : partial
                                    ? 'bg-[#7C9BD1] border-[#7C9BD1]'
                                    : 'bg-white dark:bg-slate-950 border-slate-400 dark:border-slate-600'
                              }`}
                              aria-hidden="true"
                            >
                              {done && <Check className="w-3.5 h-3.5" strokeWidth={3.5} />}
                              {partial && <Minus className="w-3.5 h-3.5" strokeWidth={3.5} />}
                            </span>
                            <span
                              className={`min-w-0 text-xs leading-tight font-semibold ${
                                done
                                  ? 'text-[#0A2A66] dark:text-[#8FB0EC]'
                                  : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {asking ? 'اضغط للإلغاء' : step.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      <div className="hidden print:flex items-center justify-between pt-3 border-t border-slate-200 text-xs font-bold text-[#7B3FF2]">
        <span>صناعة وحياة</span>
        <span dir="ltr">RCJY.gov.sa</span>
      </div>
    </div>
  );
}
