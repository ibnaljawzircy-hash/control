import { PagePreviewButton } from './PagePreview';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  Printer,
  RotateCcw,
  X,
} from 'lucide-react';
import { Committee, ExamSession, TeacherRecord } from '../types/control';
import { resolveControlProfile } from '../utils/controlProfile';
import { expandItemsByTeacher } from '../utils/formAutofill';
import { getSessionStages } from '../utils/schedule';
import {
  buildQuestionEnvelopeItems,
  ENVELOPE_HEIGHT_MM,
  ENVELOPE_WIDTH_MM,
  exportQuestionEnvelopesPdf,
  loadEnvelopeTemplateImage,
  QuestionEnvelopeRenderOptions,
  renderQuestionEnvelopeCanvas,
} from '../utils/questionEnvelopePdf';

const SUBTITLE_STORAGE_KEY = 'control_room_envelope_subtitle_v1';

interface QuestionEnvelopeModalProps {
  open: boolean;
  session: ExamSession;
  committees: Committee[];
  teachers: TeacherRecord[];
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

export function QuestionEnvelopeModal({
  open,
  session,
  committees,
  teachers,
  onClose,
  onSuccess,
}: QuestionEnvelopeModalProps) {
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [dayFilter, setDayFilter] = useState<string>('all');
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | '1' | '2'>('all');
  const [currentIndex, setCurrentIndex] = useState<number>(0);

  const [customSubtitle, setCustomSubtitle] = useState<string>(() => {
    try {
      return window.localStorage.getItem(SUBTITLE_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const stages = useMemo(() => getSessionStages(session), [session]);

  const allItems = useMemo(
    () => expandItemsByTeacher(buildQuestionEnvelopeItems(session, committees), teachers),
    [session, committees, teachers]
  );

  // Semester and year default to the control profile and stay editable for this print run
  const profile = resolveControlProfile(session);
  const [semesterEdit, setSemesterEdit] = useState<string | null>(null);
  const [yearEdit, setYearEdit] = useState<string | null>(null);
  const semester = semesterEdit ?? (profile.semester || '');
  const academicYear = yearEdit ?? (profile.academicYear || '');

  // Unique filter option lists derived from built envelopes
  const availableDays = useMemo(() => {
    const seen = new Map<string, { id: string; label: string; order: number }>();
    for (const it of allItems) {
      if (!seen.has(it.dayId)) {
        seen.set(it.dayId, {
          id: it.dayId,
          label: it.dateText ? `${it.dayName} (${it.dateText})` : it.dayName,
          order: it.dayOrder,
        });
      }
    }
    return Array.from(seen.values()).sort((a, b) => a.order - b.order);
  }, [allItems]);

  const availableGrades = useMemo(() => {
    const seen = new Map<string, { label: string; rank: number }>();
    for (const it of allItems) {
      if (stageFilter !== 'all' && it.stageId !== stageFilter) continue;
      if (!seen.has(it.gradeLabel)) {
        seen.set(it.gradeLabel, { label: it.gradeLabel, rank: it.gradeRank });
      }
    }
    return Array.from(seen.values()).sort((a, b) => a.rank - b.rank);
  }, [allItems, stageFilter]);

  const hasSecondPeriod = useMemo(
    () => allItems.some((it) => it.periodNumber === 2),
    [allItems]
  );

  const filteredItems = useMemo(() => {
    return allItems.filter((it) => {
      if (stageFilter !== 'all' && it.stageId !== stageFilter) return false;
      if (dayFilter !== 'all' && it.dayId !== dayFilter) return false;
      if (gradeFilter !== 'all' && it.gradeLabel !== gradeFilter) return false;
      if (periodFilter !== 'all' && String(it.periodNumber) !== periodFilter) return false;
      return true;
    });
  }, [allItems, stageFilter, dayFilter, gradeFilter, periodFilter]);

  // Keep gradeFilter valid when stage changes
  useEffect(() => {
    if (gradeFilter !== 'all' && !availableGrades.some((g) => g.label === gradeFilter)) {
      setGradeFilter('all');
    }
  }, [gradeFilter, availableGrades]);

  // Keep preview index within bounds
  useEffect(() => {
    setCurrentIndex((prev) =>
      filteredItems.length === 0 ? 0 : Math.min(prev, filteredItems.length - 1)
    );
  }, [filteredItems.length]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting && !printing) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, exporting, printing, onClose]);

  const renderOptions: QuestionEnvelopeRenderOptions = useMemo(
    () => ({
      customSubtitle:
        customSubtitle.trim() ||
        `أسئلة الاختبارات النهائية الفصل الدراسي ${semester} للعام ${academicYear}`,
    }),
    [customSubtitle, semester, academicYear]
  );

  const currentItem = filteredItems[currentIndex] ?? null;

  // Render live canvas preview of currently selected envelope
  useEffect(() => {
    if (!open || !currentItem || !previewCanvasRef.current) return;
    let cancelled = false;
    void (async () => {
      if (!previewCanvasRef.current || cancelled) return;
      await renderQuestionEnvelopeCanvas(
        previewCanvasRef.current,
        currentItem,
        renderOptions,
        1400
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [open, currentItem, renderOptions]);

  if (!open) return null;

  const handleSubtitleChange = (val: string) => {
    setCustomSubtitle(val);
    try {
      if (val.trim()) {
        window.localStorage.setItem(SUBTITLE_STORAGE_KEY, val);
      } else {
        window.localStorage.removeItem(SUBTITLE_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  };

  const handleExportPdf = async (singleOnly = false) => {
    const targetItems = singleOnly && currentItem ? [currentItem] : filteredItems;
    if (targetItems.length === 0 || exporting || printing) return;
    setExporting(true);
    setLocalError(null);
    setProgress({ current: 0, total: targetItems.length });
    try {
      const safeName =
        singleOnly && currentItem
          ? `مظروف_${currentItem.gradeLabel}_${currentItem.subject}_${currentItem.teacherName || currentItem.dayName}.pdf`.replace(
              /\s+/g,
              '_'
            )
          : dayFilter !== 'all' && availableDays.find((d) => d.id === dayFilter)
            ? `مظاريف_فتح_الأسئلة_${availableDays.find((d) => d.id === dayFilter)!.label.split(' ')[0]}.pdf`
            : 'مظاريف_فتح_أسئلة_الاختبار.pdf';

      const count = await exportQuestionEnvelopesPdf(
        targetItems,
        renderOptions,
        (current, total) => setProgress({ current, total }),
        safeName
      );
      onSuccess?.(`تم تصدير ملف PDF بنجاح (${count} مظروف فتح أسئلة).`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر تصدير ملف PDF');
    } finally {
      setExporting(false);
      setProgress(null);
    }
  };

  const handleDirectPrint = async () => {
    if (filteredItems.length === 0 || exporting || printing) return;
    setPrinting(true);
    setLocalError(null);
    setProgress({ current: 0, total: filteredItems.length });
    try {
      const templateImg = await loadEnvelopeTemplateImage();
      const offscreen = document.createElement('canvas');
      const pageDataUrls: string[] = [];

      for (let i = 0; i < filteredItems.length; i++) {
        await renderQuestionEnvelopeCanvas(
          offscreen,
          filteredItems[i],
          renderOptions,
          1900,
          templateImg
        );
        pageDataUrls.push(offscreen.toDataURL('image/jpeg', 0.94));
        setProgress({ current: i + 1, total: filteredItems.length });
        if ((i + 1) % 3 === 0) {
          await new Promise((r) => window.setTimeout(r, 0));
        }
      }

      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);

      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (!doc) {
        document.body.removeChild(iframe);
        throw new Error('تعذر فتح إطار الطباعة في المتصفح.');
      }

      const pagesHtml = pageDataUrls
        .map(
          (url) =>
            `<div class="sheet"><img src="${url}" alt="مظروف فتح أسئلة الاختبار" /></div>`
        )
        .join('');

      doc.open();
      doc.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>مظاريف فتح أسئلة الاختبار</title>
  <style>
    @page { size: ${ENVELOPE_WIDTH_MM.toFixed(2)}mm ${ENVELOPE_HEIGHT_MM.toFixed(2)}mm; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: #fff; }
    .sheet {
      width: ${ENVELOPE_WIDTH_MM.toFixed(2)}mm;
      height: ${ENVELOPE_HEIGHT_MM.toFixed(2)}mm;
      page-break-after: always;
      break-after: page;
      overflow: hidden;
    }
    .sheet:last-child { page-break-after: auto; break-after: auto; }
    .sheet img { width: 100%; height: 100%; display: block; object-fit: contain; }
  </style>
</head>
<body>${pagesHtml}</body>
</html>`);
      doc.close();

      await new Promise((r) => window.setTimeout(r, 250));
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 2000);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر بدء الطباعة المباشرة');
    } finally {
      setPrinting(false);
      setProgress(null);
    }
  };

  const resetFilters = () => {
    setStageFilter('all');
    setDayFilter('all');
    setGradeFilter('all');
    setPeriodFilter('all');
  };

  const hasActiveFilter =
    stageFilter !== 'all' ||
    dayFilter !== 'all' ||
    gradeFilter !== 'all' ||
    periodFilter !== 'all';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="question-envelope-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting && !printing) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[1260px] max-h-[94vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2
              id="question-envelope-modal-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
            >
              معاينة وتصدير مظروف فتح أسئلة الاختبار
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
              <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                {filteredItems.length} مظروف
              </span>
              <span aria-hidden="true">·</span>
              <span>مظروف مستقل لكل معلم</span>
              <span aria-hidden="true">·</span>
              <span>النموذج الرسمي (أفقي)</span>
            </p>
          </div>

          <button
            type="button"
            disabled={exporting || printing}
            onClick={onClose}
            aria-label="إغلاق نافذة المعاينة"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 bg-[#EEF2F9] dark:bg-[#16346B]/50 text-[#0A2A66] dark:text-slate-200 hover:bg-[#DFE8F6] dark:hover:bg-[#1D4285]/70 disabled:opacity-45 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body Split: Controls Sidebar (Start) + Live Envelope Preview (End) */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[320px_1fr] overflow-y-auto lg:overflow-hidden">
          {/* Controls & Envelope List Sidebar */}
          <aside className="p-4 sm:p-5 border-b lg:border-b-0 lg:border-l border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-col gap-4 lg:overflow-y-auto">
            {/* Filters */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  تصفية المظاريف
                </h3>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    إظهار الكل
                  </button>
                )}
              </div>

              {stages.length > 1 && (
                <div>
                  <label
                    htmlFor="env-stage-filter"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                  >
                    المرحلة الدراسية
                  </label>
                  <select
                    id="env-stage-filter"
                    value={stageFilter}
                    onChange={(e) => setStageFilter(e.target.value)}
                    className="w-full h-9 px-2.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 cursor-pointer"
                  >
                    <option value="all">جميع المراحل ({stages.length})</option>
                    {stages.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="env-day-filter"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                  >
                    يوم الاختبار
                  </label>
                  <select
                    id="env-day-filter"
                    value={dayFilter}
                    onChange={(e) => setDayFilter(e.target.value)}
                    className="w-full h-9 px-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 cursor-pointer"
                  >
                    <option value="all">جميع الأيام</option>
                    {availableDays.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="env-grade-filter"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                  >
                    الصف (موحد)
                  </label>
                  <select
                    id="env-grade-filter"
                    value={gradeFilter}
                    onChange={(e) => setGradeFilter(e.target.value)}
                    className="w-full h-9 px-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 cursor-pointer"
                  >
                    <option value="all">جميع الصفوف</option>
                    {availableGrades.map((g) => (
                      <option key={g.label} value={g.label}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {hasSecondPeriod && (
                <div>
                  <label
                    htmlFor="env-period-filter"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                  >
                    الفترة
                  </label>
                  <select
                    id="env-period-filter"
                    value={periodFilter}
                    onChange={(e) => setPeriodFilter(e.target.value as 'all' | '1' | '2')}
                    className="w-full h-9 px-2.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 cursor-pointer"
                  >
                    <option value="all">الفترة الأولى والثانية</option>
                    <option value="1">الفترة الأولى فقط</option>
                    <option value="2">الفترة الثانية فقط</option>
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['الفصل الدراسي', semester, setSemesterEdit],
                    ['العام الدراسي', academicYear, setYearEdit],
                  ] as const
                ).map(([label, value, setValue]) => (
                  <label key={label} className="block">
                    <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {label}
                    </span>
                    <input
                      type="text"
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                      className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                  </label>
                ))}
              </div>

              {/* Optional Subtitle Override */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="env-custom-subtitle"
                    className="text-[11px] font-semibold text-slate-600 dark:text-slate-400"
                  >
                    كتابة السطر كاملاً يدوياً (اختياري)
                  </label>
                  {customSubtitle.trim() && (
                    <button
                      type="button"
                      onClick={() => handleSubtitleChange('')}
                      className="text-[11px] font-semibold text-[#0A2A66] dark:text-[#8FB0EC] hover:underline cursor-pointer"
                    >
                      استعادة الأصلي
                    </button>
                  )}
                </div>
                <input
                  id="env-custom-subtitle"
                  type="text"
                  value={customSubtitle}
                  onChange={(e) => handleSubtitleChange(e.target.value)}
                  placeholder="اتركه فارغاً لاستخدام الفصل والعام أعلاه"
                  className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                />
              </div>
            </div>

            {/* Field Filling Summary */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              <p>
                <strong className="text-slate-800 dark:text-slate-200">تُعبّأ تلقائياً:</strong>{' '}
                المادة، الصف، اليوم، التاريخ، الفترة، ومعلم المادة.
              </p>
              <p>
                <strong className="text-slate-800 dark:text-slate-200">تُترك فارغة:</strong>{' '}
                الساعة والتوقيع، ومعلم المادة (2).
              </p>
            </div>

            {/* Scrollable Envelope Queue */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex-1 min-h-[160px] flex flex-col">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  قائمة المظاريف الجاهزة
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {filteredItems.length}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto space-y-1 max-h-[260px] lg:max-h-none pl-1">
                {filteredItems.map((item, idx) => {
                  const active = idx === currentIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setCurrentIndex(idx)}
                      className={`w-full text-right px-2.5 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#E8EEF8] dark:bg-[#0A2A66]/45 border-[#0A2A66]/35 dark:border-[#3A60A8]/70 text-[#0A2A66] dark:text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-[#F0F4FA] dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold truncate">
                          {item.gradeLabel} — {item.subject}
                        </span>
                        <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                          {idx + 1}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {item.teacherName ? `${item.teacherName} · ` : ''}
                        {item.dayName}
                        {item.dateText ? ` · ${item.dateText}` : ''} · الفترة {item.periodLabel}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>

          {/* Main Live Preview Canvas Area */}
          <div className="p-4 sm:p-6 flex flex-col justify-between gap-4 bg-slate-100/80 dark:bg-slate-950/70 min-h-0 overflow-y-auto">
            {filteredItems.length === 0 || !currentItem ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-14 px-6 space-y-2">
                <FileText className="w-8 h-8 text-slate-400" />
                <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  لا توجد مظاريف مطابقة للتصفية الحالية
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  تأكد من وجود أيام اختبار مفتوحة وبها مواد مسجلة في «الجدول والتوقيت».
                </p>
              </div>
            ) : (
              <>
                {/* Preview Navigation Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <strong className="text-slate-900 dark:text-white font-bold">
                      {currentItem.gradeLabel}
                    </strong>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#0A2A66] dark:text-[#8FB0EC]">
                      {currentItem.subject}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {currentItem.dayName}
                      {currentItem.dateText ? ` (${currentItem.dateText})` : ''}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>الفترة {currentItem.periodLabel}</span>
                  </div>

                  <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={currentIndex <= 0}
                      onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                      aria-label="المظروف السابق"
                      className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#0A2A66] dark:text-slate-200 bg-[#EEF2F9] dark:bg-[#16346B]/50 hover:bg-[#DFE8F6] dark:hover:bg-[#1D4285]/70 disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <span className="px-2 text-xs font-mono tabular-nums font-bold text-slate-800 dark:text-slate-100">
                      {currentIndex + 1} / {filteredItems.length}
                    </span>
                    <button
                      type="button"
                      disabled={currentIndex >= filteredItems.length - 1}
                      onClick={() =>
                        setCurrentIndex((i) => Math.min(filteredItems.length - 1, i + 1))
                      }
                      aria-label="المظروف التالي"
                      className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#0A2A66] dark:text-slate-200 bg-[#EEF2F9] dark:bg-[#16346B]/50 hover:bg-[#DFE8F6] dark:hover:bg-[#1D4285]/70 disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Live Envelope Sheet Container */}
                <div className="flex-1 flex items-center justify-center min-h-[260px]">
                  <div className="w-full max-w-[820px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white shadow-md overflow-hidden">
                    <canvas
                      ref={previewCanvasRef}
                      aria-label={`معاينة مظروف ${currentItem.gradeLabel} - ${currentItem.subject}`}
                      className="w-full h-auto block"
                    />
                  </div>
                </div>
              </>
            )}

            {/* Error or Progress Feedback */}
            {localError && (
              <div className="px-3.5 py-2.5 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-xs font-semibold text-red-700 dark:text-red-300">
                {localError}
              </div>
            )}

            {progress && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <span>
                    {printing ? 'جاري تجهيز صفحات الطباعة...' : 'جاري إنشاء ملف PDF...'}
                  </span>
                  <span className="font-mono tabular-nums">
                    {progress.current} / {progress.total}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-[#0A2A66] dark:bg-[#3A60A8] transition-all duration-150"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((progress.current / Math.max(1, progress.total)) * 100)
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions Bar */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={filteredItems.length === 0 || exporting || printing}
              onClick={() => handleExportPdf(false)}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              تصدير PDF ({filteredItems.length} مظروف)
            </button>

            {filteredItems.length > 1 && currentItem && (
              <button
                type="button"
                disabled={exporting || printing}
                onClick={() => handleExportPdf(true)}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/70 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285] disabled:opacity-45 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" />
                تصدير هذا المظروف فقط
              </button>
            )}

            <PagePreviewButton
              title="مظروف فتح الأسئلة"
              disabled={!currentItem}
              render={(canvas) => renderQuestionEnvelopeCanvas(canvas, currentItem!, renderOptions, 2000)}
            />

            <button
              type="button"
              disabled={filteredItems.length === 0 || exporting || printing}
              onClick={handleDirectPrint}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-bold text-[#0A2A66] dark:text-slate-100 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 bg-[#E8EEF8] dark:bg-[#16346B]/70 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285] disabled:opacity-45 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {printing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Printer className="w-3.5 h-3.5" />
              )}
              طباعة مباشرة
            </button>
          </div>

          <button
            type="button"
            disabled={exporting || printing}
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 text-xs font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg transition-colors cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}
