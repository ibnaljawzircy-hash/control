import { ReactNode, useMemo, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, FileSpreadsheet, Shuffle, Upload, X } from 'lucide-react';
import { Committee, StageSchedule } from '../types/control';
import {
  AutoDistributionResult,
  DistributableStudentInput,
  distributeStudentsAcrossStages,
} from '../utils/distribution';
import { ImportedStudentRow } from '../utils/excel';
import { parseLatinInt } from '../utils/digits';
import { formatActionError } from '../utils/errorFormat';

interface AutoDistributeCommitteesCardProps {
  committees: Committee[];
  stages: StageSchedule[];
  uploadedRows?: ImportedStudentRow[];
  onAutoDistribute: (input: {
    elementaryCount: number;
    middleCount: number;
    rows?: DistributableStudentInput[];
  }) => Promise<{ committees: Committee[]; distribution: AutoDistributionResult }>;
  onDownloadTemplate?: () => void;
  onDownloadCommitteesTemplate?: () => void;
  onTriggerUpload?: () => void;
  onTriggerImportCommittees?: () => void;
  onClearUploaded?: () => void;
  onSuccess?: (message: string) => void;
  hidePreviewGrid?: boolean;
  actionsBelowGenerate?: ReactNode;
}

/** Faded while the count is 0, fully active once a number is entered. */
function countInputClass(count: number): string {
  const state =
    count > 0
      ? 'border-[#0A2A66]/50 dark:border-[#3A60A8] bg-white dark:bg-slate-900 text-[#0A2A66] dark:text-white'
      : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 opacity-60 focus:opacity-100';
  return `w-full h-11 px-3 py-0 text-lg font-display tabular-nums font-bold text-center leading-none rounded-xl border focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/25 focus:border-[#0A2A66] transition-all ${state}`;
}

export function AutoDistributeCommitteesCard({
  committees,
  stages,
  uploadedRows,
  onAutoDistribute,
  onDownloadTemplate,
  onDownloadCommitteesTemplate,
  onTriggerUpload,
  onTriggerImportCommittees,
  onClearUploaded,
  onSuccess,
  hidePreviewGrid = false,
  actionsBelowGenerate,
}: AutoDistributeCommitteesCardProps) {
  const [elementaryCount, setElementaryCount] = useState<number>(0);
  const [middleCount, setMiddleCount] = useState<number>(0);
  const [showPreview, setShowPreview] = useState<boolean>(!hidePreviewGrid);
  const [generating, setGenerating] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  const usingUploadedFile = Boolean(uploadedRows && uploadedRows.length > 0);
  const hasPendingChange = usingUploadedFile || elementaryCount > 0 || middleCount > 0;

  const sourcePool = useMemo<DistributableStudentInput[]>(() => {
    if (uploadedRows && uploadedRows.length > 0) {
      return uploadedRows.map((r) => ({
        name: r.name,
        seatNumber: r.seatNumber,
        nationalId: r.nationalId,
        grade: r.grade,
        section: r.section,
        guardianPhone: r.guardianPhone,
      }));
    }
    const list: DistributableStudentInput[] = [];
    for (const c of committees) {
      for (const s of c.students) {
        list.push({
          id: s.id,
          name: s.name,
          seatNumber: s.seatNumber,
          nationalId: s.nationalId,
          grade: s.grade,
          section: s.section,
          guardianPhone: s.guardianPhone,
          sourceStageId: c.stageId,
        });
      }
    }
    return list;
  }, [uploadedRows, committees]);

  const elemStageName =
    stages.find((s) => s.id === 'stage-elementary')?.name || 'المرحلة الابتدائية';
  const midStageName =
    stages.find((s) => s.id === 'stage-middle')?.name || 'المرحلة المتوسطة';

  // Live instant preview computed with the exact same algorithm as the server
  const preview = useMemo(
    () =>
      distributeStudentsAcrossStages(sourcePool, elementaryCount, middleCount, {
        elementary: elemStageName,
        middle: midStageName,
      }),
    [sourcePool, elementaryCount, middleCount, elemStageName, midStageName]
  );

  const elemSummary = preview.stages.find((s) => s.stageId === 'stage-elementary');
  const midSummary = preview.stages.find((s) => s.stageId === 'stage-middle');

  const handleGenerate = async () => {
    if (elementaryCount <= 0 && middleCount <= 0) {
      setLocalError('يرجى إدخال عدد اللجان للمرحلة الابتدائية أو المتوسطة.');
      return;
    }
    if (sourcePool.length === 0) {
      setLocalError('لا يوجد طلاب متاحون للتوزيع. ارفع ملف الطلاب أو أضف طلاباً أولاً.');
      return;
    }
    // Generating replaces every committee, so a stage left at 0 would lose its students
    const skipped = preview.stages.find((s) => s.committeeCount === 0 && s.studentCount > 0);
    if (skipped) {
      setLocalNotice(null);
      setLocalError(
        `أدخل عدد لجان ${skipped.stageName} أيضاً: فيها ${skipped.studentCount} طالب، وتركها 0 يحذفهم من اللجان.`
      );
      return;
    }
    setGenerating(true);
    setLocalError(null);
    setLocalNotice(null);
    try {
      const res = await onAutoDistribute({
        elementaryCount,
        middleCount,
        rows: usingUploadedFile ? sourcePool : undefined,
      });
      const msg = `تم توليد وتوزيع ${res.distribution.totalCommittees} لجنة تلقائياً (${elementaryCount} ابتدائي · ${middleCount} متوسط) وتوزيع ${res.distribution.totalStudents} طالب بنجاح.`;
      setLocalNotice(msg);
      setElementaryCount(0);
      setMiddleCount(0);
      onSuccess?.(msg);
    } catch (err) {
      setLocalError(formatActionError(err, 'تعذر تنفيذ التوليد التلقائي'));
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200/85 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card p-5 sm:p-6 space-y-5">
      {/* Header & Committees Import Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#EEF2F9] dark:bg-[#0A2A66]/40 border border-[#0A2A66]/15 dark:border-[#2C5299]/60 text-[#0A2A66] dark:text-slate-200 flex items-center justify-center shrink-0">
            <Shuffle className="w-4 h-4" />
          </div>
          <h2 className="font-display text-base font-bold text-[#0A2A66] dark:text-white leading-snug">
            توزيع اللجان تلقائياً (دمج الصفوف داخل كل لجنة)
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onTriggerImportCommittees && (
            <button
              type="button"
              onClick={onTriggerImportCommittees}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] active:scale-[0.99] rounded-xl transition-colors cursor-pointer whitespace-nowrap shadow-xs"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              استيراد اللجان
            </button>
          )}

          {onDownloadCommitteesTemplate && (
            <button
              type="button"
              onClick={onDownloadCommitteesTemplate}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-[#0A2A66] dark:text-slate-200 bg-[#F0F4FA] dark:bg-[#0A2A66]/35 border border-[#0A2A66]/20 dark:border-[#2C5299]/70 hover:bg-[#E4ECF7] dark:hover:bg-[#0A2A66]/55 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              قالب اللجان
            </button>
          )}

          {(!hidePreviewGrid || hasPendingChange) && (
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300/90 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              {showPreview ? <EyeOff className="w-3.5 h-3.5 shrink-0" /> : <Eye className="w-3.5 h-3.5 shrink-0" />}
              {showPreview ? 'إخفاء المعاينة' : 'معاينة التوزيع الجديد'}
            </button>
          )}
        </div>
      </div>

      {usingUploadedFile && uploadedRows && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-xl bg-[#F0F4FA] dark:bg-[#0A2A66]/35 border border-[#0A2A66]/20 dark:border-[#2C5299]/60 text-xs text-[#0A2A66] dark:text-slate-200">
          <div className="font-semibold leading-relaxed">
            تم استيراد <strong className="font-mono tabular-nums">{uploadedRows.length}</strong> طالب من ملف الإكسل — اضغط{' '}
            <strong>«توليد تلقائي وتوزيع اللجان»</strong> لتوزيعهم وإصدار رقم اللجنة ورقم الجلوس تلقائياً.
          </div>
          {onClearUploaded && (
            <button
              type="button"
              onClick={onClearUploaded}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#0A2A66] dark:text-slate-200 hover:bg-[#E4ECF7] dark:hover:bg-[#0A2A66]/55 rounded-md cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              إلغاء الملف
            </button>
          )}
        </div>
      )}

      {/* Inputs Row: Elementary Count + Middle Count + Primary Generate CTA & Secondary Actions */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 p-4 sm:p-5 rounded-xl bg-slate-50/80 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 items-start">
        <div className="md:col-span-4 space-y-2">
          <label
            htmlFor="auto-dist-elementary"
            className="block text-[13px] font-bold text-slate-900 dark:text-slate-100"
          >
            عدد اللجان للمرحلة الابتدائية
          </label>
          <input
            id="auto-dist-elementary"
            type="text"
            inputMode="numeric"
            dir="ltr"
            lang="en"
            value={String(elementaryCount)}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              const v = Math.max(0, Math.min(60, parseLatinInt(e.target.value, 0)));
              setElementaryCount(v);
              setLocalError(null);
            }}
            className={countInputClass(elementaryCount)}
          />
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums leading-relaxed">
            {elemSummary && elemSummary.studentCount > 0 ? (
              <>
                الطلاب:{' '}
                <strong className="font-mono font-bold text-slate-800 dark:text-slate-200">
                  {elemSummary.studentCount}
                </strong>
                {elemSummary.gradeTotals.length > 0 && (
                  <>
                    {' · '}
                    {elemSummary.gradeTotals.map((g) => `${g.grade}: ${g.count}`).join(' · ')}
                  </>
                )}
              </>
            ) : (
              'لا يوجد طلاب ابتدائي حالياً'
            )}
          </p>
        </div>

        <div className="md:col-span-4 space-y-2">
          <label
            htmlFor="auto-dist-middle"
            className="block text-[13px] font-bold text-slate-900 dark:text-slate-100"
          >
            عدد اللجان للمرحلة المتوسطة
          </label>
          <input
            id="auto-dist-middle"
            type="text"
            inputMode="numeric"
            dir="ltr"
            lang="en"
            value={String(middleCount)}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              const v = Math.max(0, Math.min(60, parseLatinInt(e.target.value, 0)));
              setMiddleCount(v);
              setLocalError(null);
            }}
            className={countInputClass(middleCount)}
          />
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums leading-relaxed">
            {midSummary && midSummary.studentCount > 0 ? (
              <>
                الطلاب:{' '}
                <strong className="font-mono font-bold text-slate-800 dark:text-slate-200">
                  {midSummary.studentCount}
                </strong>
                {midSummary.gradeTotals.length > 0 && (
                  <>
                    {' · '}
                    {midSummary.gradeTotals.map((g) => `${g.grade}: ${g.count}`).join(' · ')}
                  </>
                )}
              </>
            ) : (
              'لا يوجد طلاب متوسط حالياً'
            )}
          </p>
        </div>

        <div className="md:col-span-4 space-y-2.5 md:pt-7">
          <button
            type="button"
            disabled={generating || (elementaryCount <= 0 && middleCount <= 0) || sourcePool.length === 0}
            onClick={handleGenerate}
            className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed rounded-xl transition-all cursor-pointer whitespace-nowrap shadow-xs"
          >
            <Shuffle className="w-4 h-4 shrink-0" />
            {generating ? 'جاري التوليد والتوزيع...' : 'توليد تلقائي وتوزيع اللجان'}
          </button>
          {actionsBelowGenerate}
        </div>
      </div>

      {localNotice && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{localNotice}</span>
        </div>
      )}
      {localError && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-800 dark:text-red-300">
          {localError}
        </div>
      )}

      {/* Live Mixed-Grade Committee Preview Grid */}
      {showPreview && (!hidePreviewGrid || hasPendingChange) && preview.buckets.length > 0 && (
        <div className="space-y-3 pt-1">
          {(['stage-elementary', 'stage-middle'] as const).map((stId) => {
            const stBuckets = preview.buckets.filter((b) => b.stageId === stId);
            if (stBuckets.length === 0) return null;
            const isMiddle = stId === 'stage-middle';
            return (
              <div key={stId} className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span
                    className={`font-bold ${
                      isMiddle
                        ? 'text-[#0A2A66] dark:text-[#9BB7EB]'
                        : 'text-[#1E448A] dark:text-slate-300'
                    }`}
                  >
                    {isMiddle ? midStageName : elemStageName} ({stBuckets.length} لجنة)
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    إجمالي الطلاب:{' '}
                    <strong className="font-mono text-slate-800 dark:text-slate-200">
                      {stBuckets.reduce((acc, b) => acc + b.students.length, 0)}
                    </strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2">
                  {stBuckets.map((bucket) => (
                    <div
                      key={bucket.number}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          {bucket.name}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums font-bold text-red-700 dark:text-red-400">
                          {bucket.students.length} طالب
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {bucket.gradeBreakdown.map((g) => {
                          const gradeStudents = bucket.students.filter((s) => s.grade === g.grade);
                          const firstName = gradeStudents[0]?.name || '';
                          const lastName = gradeStudents[gradeStudents.length - 1]?.name || '';
                          const firstChar = firstName.trim().charAt(0);
                          const lastChar = lastName.trim().charAt(0);
                          const rangeText =
                            firstChar && lastChar
                              ? firstChar === lastChar
                                ? firstChar
                                : `${firstChar}–${lastChar}`
                              : '';
                          return (
                            <span
                              key={g.grade}
                              title={
                                firstName && lastName
                                  ? `${g.grade}: من «${firstName}» إلى «${lastName}»`
                                  : g.grade
                              }
                              className="text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 tabular-nums"
                            >
                              {g.grade}: <strong className="font-mono">{g.count}</strong>
                              {rangeText && (
                                <span className="text-[9px] text-slate-400 dark:text-slate-500 mr-1">
                                  ({rangeText})
                                </span>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
