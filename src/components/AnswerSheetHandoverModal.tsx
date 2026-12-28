import { PagePreviewButton } from './PagePreview';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  FileCheck2,
  Loader2,
  Printer,
  RotateCcw,
  Users,
  X,
} from 'lucide-react';
import { toLatinDigits } from '../utils/digits';
import { Committee, ExamSession, TeacherRecord } from '../types/control';
import {
  AnswerSheetHandoverData,
  AnswerSheetHandoverRow,
  buildCommitteeHandoverData,
  createBlankHandoverData,
  createEmptyHandoverRows,
  DEFAULT_HANDOVER_ROW_COUNT,
  exportAnswerSheetHandoverPdf,
  HANDOVER_A4_HEIGHT_MM,
  HANDOVER_A4_WIDTH_MM,
  renderAnswerSheetHandoverCanvas,
} from '../utils/answerSheetHandoverPdf';
import { loadRcjyLogoSourceImage } from '../utils/questionsSubmissionPdf';
import {
  computeDateFromSunday,
  getDefaultSundayISO,
  getSchoolDayOffset,
  getSessionStages,
} from '../utils/schedule';

const STORAGE_KEY = 'control_room_answer_sheet_handover_v1';

interface AnswerSheetHandoverModalProps {
  open: boolean;
  session: ExamSession;
  committees: Committee[];
  teachers: TeacherRecord[];
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

export function AnswerSheetHandoverModal({
  open,
  session,
  committees,
  teachers,
  onClose,
  onSuccess,
}: AnswerSheetHandoverModalProps) {
  const sortedCommittees = useMemo(
    () => [...committees].sort((a, b) => a.number - b.number),
    [committees]
  );

  const stages = useMemo(() => getSessionStages(session), [session]);

  // Day/period schedule options for batch committee generation
  const dayPeriodOptions = useMemo(() => {
    const sundayIso = session.weekStartDate || getDefaultSundayISO();
    const list: Array<{
      key: string;
      dayId: string;
      dayName: string;
      dateText: string;
      periodNumber: 1 | 2;
      periodLabel: string;
      summarySubjects: string;
    }> = [];

    const baseDays = stages[0]?.scheduleDays ?? [];
    baseDays.forEach((d, idx) => {
      const anyOpen = stages.some((st) => {
        const sd = st.scheduleDays.find((x) => x.id === d.id);
        return sd && !sd.closed;
      });
      if (!anyOpen) return;

      const offset = Number.isFinite(d.weekdayIndex) ? d.weekdayIndex : getSchoolDayOffset(idx);
      const computed = computeDateFromSunday(sundayIso, offset);
      const dateText = computed?.hijri || d.dateLabel;

      const p1Subjects = Array.from(
        new Set(
          stages
            .map((st) => st.scheduleDays.find((x) => x.id === d.id))
            .filter((sd) => sd && !sd.closed && sd.period1?.enabled && sd.period1.subject?.trim())
            .map((sd) => sd!.period1.subject.trim())
        )
      );
      if (p1Subjects.length > 0) {
        list.push({
          key: `${d.id}::1`,
          dayId: d.id,
          dayName: d.dayName,
          dateText,
          periodNumber: 1,
          periodLabel: 'الأولى',
          summarySubjects: p1Subjects.join(' / '),
        });
      }

      const p2Subjects = Array.from(
        new Set(
          stages
            .map((st) => st.scheduleDays.find((x) => x.id === d.id))
            .filter((sd) => sd && !sd.closed && sd.period2?.enabled && sd.period2.subject?.trim())
            .map((sd) => sd!.period2.subject.trim())
        )
      );
      if (p2Subjects.length > 0) {
        list.push({
          key: `${d.id}::2`,
          dayId: d.id,
          dayName: d.dayName,
          dateText,
          periodNumber: 2,
          periodLabel: 'الثانية',
          summarySubjects: p2Subjects.join(' / '),
        });
      }
    });
    return list;
  }, [stages, session.weekStartDate]);

  // Mode: 'batch' (auto-generated from committees + schedule) OR 'manual' (custom / blank 1..26)
  const [mode, setMode] = useState<'batch' | 'manual'>(() =>
    sortedCommittees.length > 0 ? 'batch' : 'manual'
  );
  const [selectedDayPeriodKey, setSelectedDayPeriodKey] = useState<string>(
    () => dayPeriodOptions[0]?.key || ''
  );
  const [selectedCommitteeFilter, setSelectedCommitteeFilter] = useState<string>('all');
  const [overrideSubject, setOverrideSubject] = useState<string>('');
  const [previewPageIdx, setPreviewPageIdx] = useState<number>(0);

  const [manualData, setManualData] = useState<AnswerSheetHandoverData>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AnswerSheetHandoverData>;
        return {
          ...createBlankHandoverData(),
          ...parsed,
          rows:
            Array.isArray(parsed.rows) && parsed.rows.length > 0
              ? (parsed.rows as AnswerSheetHandoverRow[])
              : createEmptyHandoverRows(DEFAULT_HANDOVER_ROW_COUNT),
        };
      }
    } catch {
      // ignore storage errors
    }
    return createBlankHandoverData();
  });

  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('preview');
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!selectedDayPeriodKey && dayPeriodOptions[0]?.key) {
      setSelectedDayPeriodKey(dayPeriodOptions[0].key);
    }
  }, [dayPeriodOptions, selectedDayPeriodKey]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(manualData));
    } catch {
      // ignore
    }
  }, [manualData]);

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

  const teacherNames = useMemo(() => {
    const set = new Set<string>();
    for (const t of teachers) {
      if (t.name?.trim()) set.add(t.name.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [teachers]);

  // Build active sheets array for preview, print, and PDF export
  const activeSheets = useMemo<AnswerSheetHandoverData[]>(() => {
    if (mode === 'manual') {
      return [manualData];
    }
    const targetCommittees =
      selectedCommitteeFilter === 'all'
        ? sortedCommittees
        : sortedCommittees.filter((c) => c.id === selectedCommitteeFilter);

    if (targetCommittees.length === 0) {
      return [createBlankHandoverData()];
    }

    const dp = dayPeriodOptions.find((o) => o.key === selectedDayPeriodKey);
    return targetCommittees.map((c) =>
      buildCommitteeHandoverData(c, session, {
        dayId: dp?.dayId,
        periodNumber: dp?.periodNumber,
        periodLabel: dp?.periodLabel,
        dateText: dp?.dateText,
        subject: overrideSubject.trim() || undefined,
      })
    );
  }, [
    mode,
    manualData,
    selectedCommitteeFilter,
    sortedCommittees,
    dayPeriodOptions,
    selectedDayPeriodKey,
    session,
    overrideSubject,
  ]);

  const safePageIdx = Math.min(previewPageIdx, Math.max(0, activeSheets.length - 1));
  const currentSheet = activeSheets[safePageIdx] ?? activeSheets[0];

  // Render live A4 preview
  useEffect(() => {
    if (!open || !currentSheet || !previewCanvasRef.current) return;
    if (mode === 'manual' && viewMode !== 'preview') return;
    let cancelled = false;
    void (async () => {
      if (!previewCanvasRef.current || cancelled) return;
      await renderAnswerSheetHandoverCanvas(previewCanvasRef.current, currentSheet, 1450);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, mode, viewMode, currentSheet]);

  if (!open) return null;

  const updateManual = (patch: Partial<AnswerSheetHandoverData>) => {
    setManualData((prev) => ({ ...prev, ...patch }));
  };

  const updateManualRow = (idx: number, patch: Partial<AnswerSheetHandoverRow>) => {
    setManualData((prev) => ({
      ...prev,
      rows: prev.rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)),
    }));
  };

  const handleLoadCurrentIntoManual = () => {
    if (currentSheet) {
      setManualData({
        ...currentSheet,
        rows: currentSheet.rows.map((r) => ({ ...r })),
      });
      setMode('manual');
      setViewMode('edit');
    }
  };

  const handleResetBlankManual = () => {
    setManualData(createBlankHandoverData());
    setMode('manual');
  };

  const handleExportPdf = async () => {
    if (exporting || printing || activeSheets.length === 0) return;
    setExporting(true);
    setLocalError(null);
    try {
      const dp = dayPeriodOptions.find((o) => o.key === selectedDayPeriodKey);
      const slug =
        mode === 'batch' && activeSheets.length > 1
          ? `كشوف_تسليم_أوراق_الإجابة_${dp?.dayName || 'جميع_اللجان'}.pdf`
          : currentSheet?.committeeLabel
            ? `كشف_تسليم_أوراق_الإجابة_${currentSheet.committeeLabel.replace(/\s+/g, '_')}.pdf`
            : 'كشف_تسليم_أوراق_الإجابة.pdf';
      await exportAnswerSheetHandoverPdf(activeSheets, slug);
      onSuccess?.(
        activeSheets.length > 1
          ? `تم تصدير ${activeSheets.length} كشوف تسليم أوراق إجابة في ملف PDF واحد بنجاح.`
          : 'تم تصدير كشف تسليم أوراق الإجابة بصيغة PDF بنجاح.'
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر تصدير ملف PDF');
    } finally {
      setExporting(false);
    }
  };

  const handleDirectPrint = async () => {
    if (exporting || printing || activeSheets.length === 0) return;
    setPrinting(true);
    setLocalError(null);
    try {
      const logoSource = await loadRcjyLogoSourceImage();
      const offscreen = document.createElement('canvas');
      const images: string[] = [];

      for (const sheet of activeSheets) {
        await renderAnswerSheetHandoverCanvas(offscreen, sheet, 1800, logoSource);
        images.push(offscreen.toDataURL('image/jpeg', 0.94));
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

      const pagesHtml = images
        .map(
          (url, idx) =>
            `<div class="sheet"><img src="${url}" alt="كشف تسليم أوراق الإجابة ${idx + 1}" /></div>`
        )
        .join('');

      doc.open();
      doc.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>كشف تسليم أوراق الإجابة</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: #fff; }
    .sheet { width: ${HANDOVER_A4_WIDTH_MM}mm; height: ${HANDOVER_A4_HEIGHT_MM}mm; overflow: hidden; page-break-after: always; }
    .sheet:last-child { page-break-after: auto; }
    .sheet img { width: 100%; height: 100%; display: block; object-fit: fill; }
  </style>
</head>
<body>${pagesHtml}</body>
</html>`);
      doc.close();

      await new Promise((r) => window.setTimeout(r, 300));
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 2500);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر بدء الطباعة المباشرة');
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="answer-sheet-handover-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting && !printing) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[1120px] max-h-[95vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <datalist id="handover-teachers-list">
          {teacherNames.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>

        {/* Top Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0A2A66] text-white flex items-center justify-center shrink-0">
              <FileCheck2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="answer-sheet-handover-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                كشف تسليم أوراق الإجابة
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                كشف توقيع الطلاب (1–26) داخل اللجان مع المادة والفترة والتاريخ واسم الملاحظ والتوقيع — جاهز للطباعة الجماعية لكل اللجان أو نسخة فارغة.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Mode Switcher: Auto Committees vs Manual/Blank */}
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#EEF2F9] dark:bg-slate-800 border border-[#0A2A66]/15 dark:border-slate-700">
              <button
                type="button"
                onClick={() => {
                  setMode('batch');
                  setPreviewPageIdx(0);
                }}
                className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                  mode === 'batch'
                    ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white shadow-2xs'
                    : 'text-[#0A2A66] dark:text-slate-200 hover:bg-[#DFE8F6] dark:hover:bg-[#16346B]/50'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                كشوف اللجان تلقائياً ({sortedCommittees.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('manual');
                  setPreviewPageIdx(0);
                }}
                className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                  mode === 'manual'
                    ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white shadow-2xs'
                    : 'text-[#0A2A66] dark:text-slate-200 hover:bg-[#DFE8F6] dark:hover:bg-[#16346B]/50'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                تحرير يدوي / نسخة فارغة
              </button>
            </div>

            <button
              type="button"
              disabled={exporting || printing}
              onClick={onClose}
              aria-label="إغلاق"
              className="p-2 rounded-lg text-[#0A2A66] dark:text-slate-200 bg-[#EEF2F9] dark:bg-[#16346B]/50 hover:bg-[#DFE8F6] dark:hover:bg-[#1D4285]/70 transition-colors cursor-pointer disabled:opacity-40"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Sub-Toolbar */}
        {mode === 'batch' ? (
          <div className="px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={selectedDayPeriodKey}
                onChange={(e) => {
                  setSelectedDayPeriodKey(e.target.value);
                  setPreviewPageIdx(0);
                }}
                aria-label="اختيار يوم وفترة الاختبار"
                className="h-8 px-2.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                <option value="">بدون ربط بيوم محدد</option>
                {dayPeriodOptions.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.dayName} ({opt.dateText}) — الفترة {opt.periodLabel} ({opt.summarySubjects})
                  </option>
                ))}
              </select>

              <select
                value={selectedCommitteeFilter}
                onChange={(e) => {
                  setSelectedCommitteeFilter(e.target.value);
                  setPreviewPageIdx(0);
                }}
                aria-label="اختيار اللجنة"
                className="h-8 px-2.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                <option value="all">جميع اللجان ({sortedCommittees.length} صفحة A4)</option>
                {sortedCommittees.map((c) => (
                  <option key={c.id} value={c.id}>
                    لجنة رقم {c.number} ({c.students?.length || c.studentCount || 0} طالب)
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={overrideSubject}
                onChange={(e) => setOverrideSubject(e.target.value)}
                placeholder="تخصيص اسم المادة (اختياري)..."
                className="h-8 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 w-48"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleLoadCurrentIntoManual}
                className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                تعديل هذه الصفحة يدوياً
              </button>
              <button
                type="button"
                onClick={handleResetBlankManual}
                className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                نسخة فارغة (1–26)
              </button>
            </div>
          </div>
        ) : (
          <div className="px-4 sm:px-6 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#EEF2F9] dark:bg-slate-800 border border-[#0A2A66]/15 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`inline-flex items-center gap-1.5 h-7 px-3 text-xs font-bold rounded-md cursor-pointer ${
                  viewMode === 'edit'
                    ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white shadow-2xs'
                    : 'text-[#0A2A66] dark:text-slate-200 hover:bg-[#DFE8F6] dark:hover:bg-[#16346B]/50'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                تعبئة الحقول
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`inline-flex items-center gap-1.5 h-7 px-3 text-xs font-bold rounded-md cursor-pointer ${
                  viewMode === 'preview'
                    ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white shadow-2xs'
                    : 'text-[#0A2A66] dark:text-slate-200 hover:bg-[#DFE8F6] dark:hover:bg-[#16346B]/50'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                معاينة A4
              </button>
            </div>

            <button
              type="button"
              onClick={handleResetBlankManual}
              className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              تفريغ (نسخة فارغة 1–26)
            </button>
          </div>
        )}

        {/* Main Content */}
        {mode === 'manual' && viewMode === 'edit' ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4">
            {localError && (
              <div className="px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-700 dark:text-red-300">
                {localError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  رقم اللجنة (اختياري)
                </label>
                <input
                  type="text"
                  value={manualData.committeeLabel}
                  onChange={(e) => updateManual({ committeeLabel: e.target.value })}
                  placeholder="مثال: لجنة رقم 1"
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  المادة
                </label>
                <input
                  type="text"
                  value={manualData.subject}
                  onChange={(e) => updateManual({ subject: e.target.value })}
                  placeholder="المادة"
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  الفترة
                </label>
                <input
                  type="text"
                  value={manualData.period}
                  onChange={(e) => updateManual({ period: e.target.value })}
                  placeholder="الأولى"
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  التاريخ
                </label>
                <input
                  type="text"
                  value={toLatinDigits(manualData.dateText)}
                  onChange={(e) => updateManual({ dateText: e.target.value })}
                  placeholder="25-11-1447هـ"
                  className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  اسم الملاحظ
                </label>
                <input
                  type="text"
                  list="handover-teachers-list"
                  value={manualData.proctorName}
                  onChange={(e) => updateManual({ proctorName: e.target.value })}
                  placeholder="اسم الملاحظ"
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-12 text-center">
                      م
                    </th>
                    <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-44">
                      الصف
                    </th>
                    <th className="p-2 font-bold border border-slate-200 dark:border-slate-700">
                      الاسم
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {manualData.rows.map((row, idx) => (
                    <tr key={row.id}>
                      <td className="p-1 text-center font-mono font-bold text-slate-500 border border-slate-200 dark:border-slate-700">
                        {idx + 1}.
                      </td>
                      <td className="p-1 border border-slate-200 dark:border-slate-700">
                        <input
                          type="text"
                          value={row.grade}
                          onChange={(e) => updateManualRow(idx, { grade: e.target.value })}
                          className="w-full h-8 px-2 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                      </td>
                      <td className="p-1 border border-slate-200 dark:border-slate-700">
                        <input
                          type="text"
                          value={row.studentName}
                          onChange={(e) => updateManualRow(idx, { studentName: e.target.value })}
                          className="w-full h-8 px-2 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-auto bg-slate-100/90 dark:bg-slate-950/90 p-4 sm:p-6 flex flex-col items-center gap-3">
            {localError && (
              <div className="w-full max-w-[680px] px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-700 dark:text-red-300">
                {localError}
              </div>
            )}

            {activeSheets.length > 1 && (
              <div className="flex items-center gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 shadow-xs">
                <button
                  type="button"
                  disabled={safePageIdx <= 0}
                  onClick={() => setPreviewPageIdx((p) => Math.max(0, p - 1))}
                  className="p-1.5 rounded-lg text-[#0A2A66] dark:text-slate-200 bg-[#EEF2F9] dark:bg-[#16346B]/50 hover:bg-[#DFE8F6] dark:hover:bg-[#1D4285]/70 disabled:opacity-30 cursor-pointer"
                  aria-label="الصفحة السابقة"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                  {currentSheet?.committeeLabel || `صفحة ${safePageIdx + 1}`} ({safePageIdx + 1} /{' '}
                  {activeSheets.length})
                </span>
                <button
                  type="button"
                  disabled={safePageIdx >= activeSheets.length - 1}
                  onClick={() =>
                    setPreviewPageIdx((p) => Math.min(activeSheets.length - 1, p + 1))
                  }
                  className="p-1.5 rounded-lg text-[#0A2A66] dark:text-slate-200 bg-[#EEF2F9] dark:bg-[#16346B]/50 hover:bg-[#DFE8F6] dark:hover:bg-[#1D4285]/70 disabled:opacity-30 cursor-pointer"
                  aria-label="الصفحة التالية"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="w-full max-w-[680px] h-fit bg-white rounded-xl shadow-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
              <canvas
                ref={previewCanvasRef}
                className="w-full h-auto block"
                aria-label="معاينة كشف تسليم أوراق الإجابة A4"
              />
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            مقاس الصفحة: <strong>A4 طولي (210 × 297 مم)</strong> — جاهز للطباعة (
            <strong>
              {activeSheets.length}{' '}
              {activeSheets.length === 1 ? 'صفحة' : activeSheets.length <= 10 ? 'صفحات' : 'صفحة'}
            </strong>
            ).
          </p>

          <div className="flex items-center gap-2">
            <PagePreviewButton
              title="كشف تسليم أوراق الإجابة"
              disabled={!currentSheet}
              render={(canvas) => renderAnswerSheetHandoverCanvas(canvas, currentSheet, 1600)}
            />

            <button
              type="button"
              disabled={exporting || printing}
              onClick={handleDirectPrint}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/70 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285] rounded-xl transition-colors cursor-pointer disabled:opacity-40"
            >
              {printing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Printer className="w-4 h-4" />
              )}
              {activeSheets.length > 1 ? `طباعة الكل (${activeSheets.length})` : 'طباعة مباشرة'}
            </button>

            <button
              type="button"
              disabled={exporting || printing}
              onClick={handleExportPdf}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-xl transition-colors cursor-pointer disabled:opacity-40"
            >
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {activeSheets.length > 1
                ? `تصدير PDF (${activeSheets.length} لجان)`
                : 'تصدير PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
