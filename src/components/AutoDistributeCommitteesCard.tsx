import { ReactNode, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Eye, EyeOff, FileSpreadsheet, Shuffle, Upload, X } from 'lucide-react';
import { Committee, StageSchedule } from '../types/control';
import {
  AutoDistributionResult,
  DistributableStudentInput,
  distributeStudentsAcrossStages,
} from '../utils/distribution';
import { exportDistributedCommitteesExcel, ImportedStudentRow } from '../utils/excel';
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
  const initialElemCount = useMemo(() => {
    const n = committees.filter((c) => c.stageId !== 'stage-middle').length;
    return n > 0 ? n : 5;
  }, [committees]);

  const initialMidCount = useMemo(() => {
    const n = committees.filter((c) => c.stageId === 'stage-middle').length;
    return n > 0 ? n : 5;
  }, [committees]);

  const [elementaryCount, setElementaryCount] = useState<number>(initialElemCount);
  const [middleCount, setMiddleCount] = useState<number>(initialMidCount);
  const [showPreview, setShowPreview] = useState<boolean>(!hidePreviewGrid);
  const [generating, setGenerating] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  // Keep committee counts aligned whenever halls are added or removed
  useEffect(() => {
    setElementaryCount(initialElemCount);
  }, [initialElemCount]);

  useEffect(() => {
    setMiddleCount(initialMidCount);
  }, [initialMidCount]);

  const usingUploadedFile = Boolean(uploadedRows && uploadedRows.length > 0);
  const hasPendingChange =
    usingUploadedFile ||
    elementaryCount !== initialElemCount ||
    middleCount !== initialMidCount;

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
      setShowPreview(true);
      onSuccess?.(msg);
    } catch (err) {
      setLocalError(formatActionError(err, 'تعذر تنفيذ التوليد التلقائي'));
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
      {/* Header & Grouped Excel Action Toolbar */}
      <div className="space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1.5">
          <div className="flex items-center gap-2">
            <Shuffle className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0" />
            <h2 className="text-base font-bold text-slate-950 dark:text-white leading-snug">
              توزيع اللجان تلقائياً (دمج الصفوف داخل كل لجنة)
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            الأول–الثالث: المرحلة المتوسطة · الرابع–السادس: المرحلة الابتدائية
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {onTriggerImportCommittees && (
            <button
              type="button"
              onClick={onTriggerImportCommittees}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 active:scale-[0.99] rounded-lg transition-colors cursor-pointer whitespace-nowrap shadow-2xs"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              استيراد اللجان
            </button>
          )}

          {onDownloadCommitteesTemplate && (
            <button
              type="button"
              onClick={onDownloadCommitteesTemplate}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50/70 dark:bg-blue-950/35 border border-blue-200/90 dark:border-blue-800/80 hover:bg-blue-100/70 dark:hover:bg-blue-950/60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              قالب اللجان
            </button>
          )}

          {(onTriggerImportCommittees || onDownloadCommitteesTemplate) &&
            (onTriggerUpload || onDownloadTemplate) && (
              <span
                aria-hidden="true"
                className="hidden sm:inline-block w-px h-5 bg-slate-200 dark:bg-slate-700 mx-1"
              />
            )}

          {onTriggerUpload && (
            <button
              type="button"
              onClick={onTriggerUpload}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-bold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              استيراد ملف الأسماء
            </button>
          )}

          {onDownloadTemplate && (
            <button
              type="button"
              onClick={onDownloadTemplate}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300/90 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              قالب الأسماء
            </button>
          )}

          {(!hidePreviewGrid || hasPendingChange) && (
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300/90 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {showPreview ? <EyeOff className="w-3.5 h-3.5 shrink-0" /> : <Eye className="w-3.5 h-3.5 shrink-0" />}
              {showPreview ? 'إخفاء المعاينة' : 'معاينة التوزيع الجديد'}
            </button>
          )}

          <button
            type="button"
            disabled={preview.buckets.length === 0 && committees.length === 0}
            onClick={() => {
              if (hasPendingChange) {
                exportDistributedCommitteesExcel(preview.buckets);
              } else {
                const liveBuckets = committees.map((c) => ({
                  number: c.number,
                  name: c.name,
                  stageId: c.stageId,
                  stageName:
                    stages.find((s) => s.id === c.stageId)?.name ||
                    (c.stageId === 'stage-middle' ? midStageName : elemStageName),
                  students: c.students,
                }));
                exportDistributedCommitteesExcel(
                  liveBuckets.length > 0 ? liveBuckets : preview.buckets
                );
              }
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300/90 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            تصدير التوزيع إكسل
          </button>
        </div>
      </div>

      {usingUploadedFile && uploadedRows && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-xl bg-sky-50 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200">
          <div className="font-semibold leading-relaxed">
            تم استيراد <strong className="font-mono tabular-nums">{uploadedRows.length}</strong> طالب من ملف الإكسل — اضغط{' '}
            <strong>«توليد تلقائي وتوزيع اللجان»</strong> لتوزيعهم وإصدار رقم اللجنة ورقم الجلوس تلقائياً.
          </div>
          {onClearUploaded && (
            <button
              type="button"
              onClick={onClearUploaded}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-sky-800 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 rounded-md cursor-pointer"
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
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor="auto-dist-elementary"
              className="block text-[13px] font-bold text-slate-900 dark:text-slate-100"
            >
              عدد اللجان للمرحلة الابتدائية
            </label>
            <span className="text-[11px] font-medium text-sky-700 dark:text-sky-400 whitespace-nowrap">
              الرابع – السادس
            </span>
          </div>
          <input
            id="auto-dist-elementary"
            type="text"
            inputMode="numeric"
            dir="ltr"
            lang="en"
            value={String(elementaryCount)}
            onChange={(e) => {
              const v = Math.max(0, Math.min(60, parseLatinInt(e.target.value, 0)));
              setElementaryCount(v);
            }}
            className="w-full h-11 px-3 py-0 leading-none text-lg font-mono tabular-nums font-bold text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-600/25 focus:border-red-600 transition-colors"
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
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor="auto-dist-middle"
              className="block text-[13px] font-bold text-slate-900 dark:text-slate-100"
            >
              عدد اللجان للمرحلة المتوسطة
            </label>
            <span className="text-[11px] font-medium text-indigo-700 dark:text-indigo-400 whitespace-nowrap">
              الأول – الثالث
            </span>
          </div>
          <input
            id="auto-dist-middle"
            type="text"
            inputMode="numeric"
            dir="ltr"
            lang="en"
            value={String(middleCount)}
            onChange={(e) => {
              const v = Math.max(0, Math.min(60, parseLatinInt(e.target.value, 0)));
              setMiddleCount(v);
            }}
            className="w-full h-11 px-3 py-0 leading-none text-lg font-mono tabular-nums font-bold text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-600/25 focus:border-red-600 transition-colors"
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
            className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 text-xs font-bold text-white bg-red-700 hover:bg-red-800 active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-all cursor-pointer whitespace-nowrap shadow-xs"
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
                        ? 'text-indigo-800 dark:text-indigo-300'
                        : 'text-sky-800 dark:text-sky-300'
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
