import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Download, Loader2, X } from 'lucide-react';
import { ExamSession, StageSchedule } from '../types/control';
import { buildStudentOptions, listGrades } from '../utils/formAutofill';
import { getExamDaysList } from '../utils/schedule';
import {
  buildStageReport,
  exportStageReportsPdf,
  getLateDayKey,
  renderStageReportCanvas,
  StageReportData,
  StageReportSource,
} from '../utils/stageReportPdf';

const FIELD =
  'w-full h-10 px-3 text-xs rounded-lg border border-[#0A2A66]/25 dark:border-[#3A60A8]/60 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 cursor-pointer disabled:opacity-50';
const LABEL = 'block text-xs font-bold text-[#0A2A66] dark:text-slate-200 mb-1';
const PRIMARY =
  'inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-40';
const CARD =
  'rounded-2xl border border-slate-200/85 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card p-4 sm:p-5';

interface ReportsViewProps extends StageReportSource {
  stages: StageSchedule[];
  liveDayId: string;
  onUpdateSession: (patch: Partial<ExamSession>) => Promise<unknown>;
}

function ReportPage({ report }: { report: StageReportData }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const signature = JSON.stringify(report);

  useEffect(() => {
    if (canvasRef.current) void renderStageReportCanvas(canvasRef.current, report);
    // Redraw only when the printed content changes
  }, [signature]);

  const { totals } = report;
  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={`تقرير ${report.stageName}: اللجان ${report.committees.length}، الحاضرون ${totals.present}، الغائبون ${totals.absent}، المتأخرون ${totals.late}، إنجاز التصحيح ${report.gradingPercent}%`}
      className="block w-full h-auto bg-white border border-slate-200 dark:border-slate-700 rounded-lg"
    />
  );
}

/** Daily report: one printable page for each stage, read live from the control room data. */
export function ReportsView({
  session,
  committees,
  paperClasses,
  paperTracking,
  dayArchives,
  stages,
  liveDayId,
  onUpdateSession,
}: ReportsViewProps) {
  const [pickedDay, setPickedDay] = useState('');
  const [grade, setGrade] = useState('');
  const [studentKey, setStudentKey] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const days = useMemo(() => getExamDaysList(session), [session]);
  const day = days.find((d) => d.id === (pickedDay || liveDayId)) ?? days[0];
  const dayId = day?.id ?? '';

  const reports = useMemo(() => {
    const source = { session, committees, paperClasses, paperTracking, dayArchives };
    return [...stages]
      .sort((a, b) => Number(b.id === 'stage-middle') - Number(a.id === 'stage-middle'))
      .map((stage) => ({ id: stage.id, data: buildStageReport(source, stage, dayId) }));
  }, [session, committees, paperClasses, paperTracking, dayArchives, stages, dayId]);

  const students = useMemo(() => buildStudentOptions(session, committees), [session, committees]);
  const lateKey = day ? getLateDayKey(day) : '';
  const lateKeys = session.lateStudents?.[lateKey] ?? [];
  const lateStudents = students.filter((s) => lateKeys.includes(s.key));

  const run = async (id: string, action: () => Promise<unknown>) => {
    setBusy(id);
    setMessage(null);
    try {
      await action();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'تعذر إكمال العملية، حاول مرة أخرى');
    } finally {
      setBusy(null);
    }
  };

  const saveLate = (keys: string[]) =>
    run('late', async () => {
      await onUpdateSession({ lateStudents: { ...session.lateStudents, [lateKey]: keys } });
      setStudentKey('');
    });

  const exportPdf = (id: string, list: StageReportData[], name: string) =>
    run(id, () =>
      exportStageReportsPdf(list, `${`تقرير ${name} ${lateKey}`.replace(/\s+/g, '_')}.pdf`)
    );

  return (
    <div className="space-y-4">
      <section className={`${CARD} flex flex-col sm:flex-row sm:items-end justify-between gap-4`}>
        <div>
          <h1 className="text-lg font-bold text-[#0A2A66] dark:text-white">التقارير</h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            صفحة لكل مرحلة، تتحدث تلقائياً من كشوف الحضور وسجل سير الأوراق.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <label className="sm:w-56">
            <span className={LABEL}>يوم الاختبار</span>
            <select value={dayId} onChange={(e) => setPickedDay(e.target.value)} className={FIELD}>
              {days.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.dayName} {d.dateText ? `(${d.dateText})` : ''}
                  {d.id === liveDayId ? ' — اليوم' : ''}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => exportPdf('all', reports.map((r) => r.data), 'المراحل')}
            className={PRIMARY}
          >
            {busy === 'all' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            تصدير كل المراحل PDF
          </button>
        </div>
      </section>

      {message && (
        <p role="alert" className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-800 dark:text-red-200">
          {message}
        </p>
      )}

      <section className={CARD} aria-labelledby="late-students-title">
        <h2 id="late-students-title" className="flex items-center gap-2 text-sm font-bold text-[#0A2A66] dark:text-white">
          <Clock className="w-4 h-4" />
          تسجيل المتأخرين ({lateStudents.length})
        </h2>
        <div className="mt-3 flex flex-col sm:flex-row sm:items-end gap-3">
          <label className="sm:w-52">
            <span className={LABEL}>الصف</span>
            <select
              value={grade}
              onChange={(e) => {
                setGrade(e.target.value);
                setStudentKey('');
              }}
              className={FIELD}
            >
              <option value="">اختر الصف</option>
              {listGrades(students).map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </label>
          <label className="flex-1 min-w-0">
            <span className={LABEL}>الطالب</span>
            <select
              value={studentKey}
              disabled={!grade}
              onChange={(e) => setStudentKey(e.target.value)}
              className={FIELD}
            >
              <option value="">{grade ? 'اختر الطالب' : 'حدد الصف أولاً'}</option>
              {students
                .filter((s) => s.gradeLabel === grade && !lateKeys.includes(s.key))
                .map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.name} — {s.committee.name}
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            disabled={!studentKey || busy !== null}
            onClick={() => saveLate([...lateKeys, studentKey])}
            className={PRIMARY}
          >
            {busy === 'late' && <Loader2 className="w-4 h-4 animate-spin" />}
            إضافة متأخر
          </button>
        </div>
        {lateStudents.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {lateStudents.map((s) => (
              <li
                key={s.key}
                className="inline-flex items-center gap-1.5 ps-3 pe-1 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs font-semibold text-amber-900 dark:text-amber-200"
              >
                {s.name} — {s.committee.name}
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => saveLate(lateKeys.filter((k) => k !== s.key))}
                  aria-label={`حذف ${s.name} من المتأخرين`}
                  className="p-1.5 rounded-md hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {reports.map(({ id, data }) => (
          <section key={id} className={`${CARD} space-y-3`} aria-label={`تقرير ${data.stageName}`}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-[#0A2A66] dark:text-white">{data.stageName}</h2>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => exportPdf(id, [data], data.stageName)}
                className={PRIMARY}
              >
                {busy === id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                تصدير PDF
              </button>
            </div>
            <ReportPage report={data} />
          </section>
        ))}
      </div>
    </div>
  );
}
