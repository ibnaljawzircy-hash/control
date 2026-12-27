import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  List,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { Committee, ExamSession, TeacherRecord } from '../types/control';
import {
  createBlankDailyPapersFlowData,
  createDefaultDailyPapersFlowData,
  createEmptyFlowRows,
  DAILY_FLOW_A4_HEIGHT_MM,
  DAILY_FLOW_A4_WIDTH_MM,
  DailyPapersFlowData,
  DailyPapersFlowRow,
  exportDailyPapersFlowPdf,
  renderDailyPapersFlowCanvas,
} from '../utils/dailyPapersFlowPdf';
import {
  buildQuestionEnvelopeItems,
  computeStudentCountsByUnifiedGrade,
} from '../utils/questionEnvelopePdf';
import { loadRcjyLogoSourceImage } from '../utils/questionsSubmissionPdf';
import { getSessionStages } from '../utils/schedule';
import { resolveControlProfile } from '../utils/controlProfile';

const STORAGE_KEY = 'control_room_daily_papers_flow_v1';
const CUSTOM_SENTINEL = '__CUSTOM_MANUAL_ENTRY__';

interface DailyPapersFlowModalProps {
  open: boolean;
  session: ExamSession;
  committees: Committee[];
  teachers: TeacherRecord[];
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

interface SelectOrCustomProps {
  value: string;
  options: Array<{ value: string; label: string }>;
  placeholder: string;
  onChange: (next: string) => void;
  className?: string;
}

/**
 * Dropdown backed by live app options (subjects, grades, or teachers)
 * with a clean "كتابة يدوية..." option for custom entries when needed.
 */
function SelectOrCustom({
  value,
  options,
  placeholder,
  onChange,
  className = '',
}: SelectOrCustomProps) {
  const [manualMode, setManualMode] = useState(false);

  const optionValues = useMemo(() => new Set(options.map((o) => o.value)), [options]);
  const isUnknownCustom = Boolean(value.trim()) && !optionValues.has(value);
  const showInput = manualMode || isUnknownCustom;

  if (showInput) {
    return (
      <div className="flex items-center gap-1 w-full">
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={`flex-1 min-w-0 h-8 px-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 ${className}`}
        />
        <button
          type="button"
          title="العودة للقائمة"
          aria-label="العودة للقائمة"
          onClick={() => {
            setManualMode(false);
            if (!optionValues.has(value)) onChange('');
          }}
          className="h-8 w-7 inline-flex items-center justify-center rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 shrink-0 cursor-pointer"
        >
          <List className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <select
      value={value}
      onChange={(e) => {
        if (e.target.value === CUSTOM_SENTINEL) {
          setManualMode(true);
          onChange('');
        } else {
          onChange(e.target.value);
        }
      }}
      className={`w-full h-8 px-2 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 cursor-pointer ${className}`}
    >
      <option value="">{placeholder}</option>
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
      <option value={CUSTOM_SENTINEL}>+ كتابة يدوية...</option>
    </select>
  );
}

export function DailyPapersFlowModal({
  open,
  session,
  committees,
  teachers,
  onClose,
  onSuccess,
}: DailyPapersFlowModalProps) {
  const [data, setData] = useState<DailyPapersFlowData>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<DailyPapersFlowData>;
        return createDefaultDailyPapersFlowData({
          ...parsed,
          rows:
            Array.isArray(parsed.rows) && parsed.rows.length > 0
              ? (parsed.rows as DailyPapersFlowRow[])
              : createEmptyFlowRows(6),
        });
      }
    } catch {
      // ignore storage errors
    }
    return createDefaultDailyPapersFlowData();
  });

  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit');
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // ignore
    }
  }, [data]);

  useEffect(() => {
    if (!session.controlProfile) return;
    const profile = resolveControlProfile(session);
    setData((prev) => ({
      ...prev,
      controlHeadName: profile.controlHead || prev.controlHeadName,
      principalName: profile.schoolPrincipal || prev.principalName,
    }));
  }, [session.controlProfile]);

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

  const stages = useMemo(() => getSessionStages(session), [session]);

  const envelopeItems = useMemo(
    () => buildQuestionEnvelopeItems(session, committees),
    [session, committees]
  );

  // Unified grades with live student counts computed directly from committees
  const gradeOptionsList = useMemo(
    () => computeStudentCountsByUnifiedGrade(session, committees),
    [session, committees]
  );

  const studentCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of gradeOptionsList) {
      map.set(item.label, item.count);
    }
    return map;
  }, [gradeOptionsList]);

  const gradeSelectOptions = useMemo(
    () =>
      gradeOptionsList.map((g) => ({
        value: g.label,
        label: g.count > 0 ? `${g.label} (${g.count} طالب)` : g.label,
      })),
    [gradeOptionsList]
  );

  const headerGradeSelectOptions = useMemo(() => {
    const stageItems = stages.map((st) => ({
      value: st.name,
      label: st.name,
    }));
    return [...stageItems, ...gradeSelectOptions];
  }, [stages, gradeSelectOptions]);

  // All scheduled subjects across stages
  const subjectSelectOptions = useMemo(() => {
    const set = new Set<string>();
    for (const st of stages) {
      for (const d of st.scheduleDays) {
        if (d.period1?.subject?.trim()) set.add(d.period1.subject.trim());
        if (d.period2?.subject?.trim()) set.add(d.period2.subject.trim());
      }
    }
    for (const item of envelopeItems) {
      if (item.subject?.trim()) set.add(item.subject.trim());
    }
    return Array.from(set)
      .sort((a, b) => a.localeCompare(b, 'ar'))
      .map((s) => ({ value: s, label: s }));
  }, [stages, envelopeItems]);

  // All teachers sorted alphabetically in Arabic
  const teacherSelectOptions = useMemo(() => {
    const set = new Set<string>();
    for (const t of teachers) {
      if (t.name?.trim()) set.add(t.name.trim());
    }
    return Array.from(set)
      .sort((a, b) => a.localeCompare(b, 'ar'))
      .map((name) => ({ value: name, label: name }));
  }, [teachers]);

  // Group schedule items by day for 1-click daily autofill
  const dayGroups = useMemo(() => {
    const map = new Map<
      string,
      { dayId: string; dayName: string; dateText: string; items: typeof envelopeItems }
    >();
    for (const item of envelopeItems) {
      const existing = map.get(item.dayId);
      if (existing) {
        existing.items.push(item);
      } else {
        map.set(item.dayId, {
          dayId: item.dayId,
          dayName: item.dayName,
          dateText: item.dateText,
          items: [item],
        });
      }
    }
    return Array.from(map.values());
  }, [envelopeItems]);

  // Live A4 Landscape preview
  useEffect(() => {
    if (!open || viewMode !== 'preview' || !previewCanvasRef.current) return;
    let cancelled = false;
    void (async () => {
      if (!previewCanvasRef.current || cancelled) return;
      await renderDailyPapersFlowCanvas(previewCanvasRef.current, data, 1800);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, viewMode, data]);

  if (!open) return null;

  const update = (patch: Partial<DailyPapersFlowData>) => {
    setData((prev) => ({ ...prev, ...patch }));
  };

  const getDefaultPapersCountForGrade = (gradeLabel: string): string => {
    const cnt = studentCountMap.get(gradeLabel.trim());
    return typeof cnt === 'number' && cnt > 0 ? String(cnt) : '';
  };

  const handleApplyDayPreset = (dayId: string) => {
    if (!dayId) return;
    const grp = dayGroups.find((g) => g.dayId === dayId);
    if (!grp) return;

    const generatedRows: DailyPapersFlowRow[] = grp.items.map((it, idx) => {
      const countVal = getDefaultPapersCountForGrade(it.gradeLabel);
      const subj = it.subject.trim();
      const matchedTeacher = teachers.find((t) => {
        const spec = (t.specialty || '').trim();
        return spec && (spec.includes(subj) || subj.includes(spec));
      });

      return {
        id: `flow-auto-${it.id}-${idx}`,
        subject: it.subject,
        grade: it.gradeLabel,
        papersCount: countVal,
        afterCommitteeName: '',
        gradingName: matchedTeacher?.name || '',
        auditingName: '',
        recordingName: '',
        archivingName: '',
        notes: '',
      };
    });

    while (generatedRows.length < 6) {
      generatedRows.push({
        id: `flow-pad-${generatedRows.length + 1}`,
        subject: '',
        grade: '',
        papersCount: '',
        afterCommitteeName: '',
        gradingName: '',
        auditingName: '',
        recordingName: '',
        archivingName: '',
        notes: '',
      });
    }

    update({
      dayName: grp.dayName,
      dateText: grp.dateText,
      rows: generatedRows.slice(0, 14),
    });
  };

  const updateRow = (idx: number, patch: Partial<DailyPapersFlowRow>) => {
    setData((prev) => ({
      ...prev,
      rows: prev.rows.map((row, i) => (i === idx ? { ...row, ...patch } : row)),
    }));
  };

  // When a grade is selected in a row, automatically default papersCount to the exact student count of that grade
  const handleRowGradeChange = (idx: number, nextGrade: string) => {
    const autoCount = getDefaultPapersCountForGrade(nextGrade);
    updateRow(idx, {
      grade: nextGrade,
      ...(autoCount ? { papersCount: autoCount } : nextGrade === '' ? { papersCount: '' } : {}),
    });
  };

  const addRow = () => {
    if (data.rows.length >= 14) return;
    setData((prev) => ({
      ...prev,
      rows: [
        ...prev.rows,
        {
          id: `flow-row-${Date.now()}`,
          subject: '',
          grade: '',
          papersCount: '',
          afterCommitteeName: '',
          gradingName: '',
          auditingName: '',
          recordingName: '',
          archivingName: '',
          notes: '',
        },
      ],
    }));
  };

  const removeRow = (idx: number) => {
    if (data.rows.length <= 1) return;
    setData((prev) => ({
      ...prev,
      rows: prev.rows.filter((_, i) => i !== idx),
    }));
  };

  const handleResetBlank = () => {
    setData((prev) =>
      createBlankDailyPapersFlowData(
        prev.formCode,
        prev.departmentName,
        prev.controlHeadName,
        prev.principalName
      )
    );
  };

  const handleExportPdf = async () => {
    if (exporting || printing) return;
    setExporting(true);
    setLocalError(null);
    try {
      const slug = data.dayName.trim()
        ? `حركة_سير_الأوراق_${data.dayName.trim().replace(/\s+/g, '_')}.pdf`
        : 'حركة_سير_أوراق_إجابات_الطلاب_اليومية.pdf';
      await exportDailyPapersFlowPdf(data, slug);
      onSuccess?.('تم تصدير نموذج حركة سير أوراق الإجابات اليومية بصيغة PDF بنجاح.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر تصدير ملف PDF');
    } finally {
      setExporting(false);
    }
  };

  const handleDirectPrint = async () => {
    if (exporting || printing) return;
    setPrinting(true);
    setLocalError(null);
    try {
      const logoSource = await loadRcjyLogoSourceImage();
      const offscreen = document.createElement('canvas');
      await renderDailyPapersFlowCanvas(offscreen, data, 2200, logoSource);
      const url = offscreen.toDataURL('image/jpeg', 0.95);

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

      doc.open();
      doc.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>حركة سير أوراق إجابات الطلاب اليومية أثناء الاختبارات</title>
  <style>
    @page { size: A4 landscape; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: #fff; }
    .sheet { width: ${DAILY_FLOW_A4_WIDTH_MM}mm; height: ${DAILY_FLOW_A4_HEIGHT_MM}mm; overflow: hidden; }
    .sheet img { width: 100%; height: 100%; display: block; object-fit: fill; }
  </style>
</head>
<body><div class="sheet"><img src="${url}" alt="حركة سير أوراق إجابات الطلاب اليومية" /></div></body>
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
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="daily-papers-flow-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting && !printing) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[1260px] max-h-[95vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Top Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-700 text-white flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="daily-papers-flow-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                حركة سير أوراق إجابات الطلاب اليومية أثناء الاختبارات
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                اختر المادة والصف ليُحتسب عدد أوراق الإجابة تلقائياً حسب عدد طلاب الصف (قابل للتعديل)، مع قوائم اختيار لأسماء المعلمين.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                  viewMode === 'edit'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                تعبئة النموذج
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                  viewMode === 'preview'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                معاينة A4 أفقي
              </button>
            </div>

            <button
              type="button"
              disabled={exporting || printing}
              onClick={onClose}
              aria-label="إغلاق"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        {viewMode === 'preview' ? (
          <div className="flex-1 min-h-0 overflow-auto bg-slate-100/90 dark:bg-slate-950/90 p-4 sm:p-6 flex justify-center">
            <div className="w-full max-w-[960px] h-fit bg-white rounded-xl shadow-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
              <canvas
                ref={previewCanvasRef}
                className="w-full h-auto block"
                aria-label="معاينة حركة سير أوراق إجابات الطلاب اليومية A4 أفقي"
              />
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-5">
            {localError && (
              <div className="px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-700 dark:text-red-300">
                {localError}
              </div>
            )}

            {/* Section 1: Header Metadata & Day Autofill */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  ترويسة النموذج الرسمية (الهيئة الملكية بينبع — إدارة التعليم العام)
                </h3>

                <div className="flex flex-wrap items-center gap-2">
                  {dayGroups.length > 0 && (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        handleApplyDayPreset(e.target.value);
                        e.target.value = '';
                      }}
                      className="h-7 px-2.5 text-[11px] font-semibold rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-200 cursor-pointer"
                    >
                      <option value="">تعبئة تلقائية لمواد يوم من الجدول...</option>
                      {dayGroups.map((dg) => (
                        <option key={dg.dayId} value={dg.dayId}>
                          يوم {dg.dayName} ({dg.dateText}) — {dg.items.length} صفوف
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={handleResetBlank}
                    className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    تفريغ (نسخة فارغة)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <div className="lg:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    نوع الاختبار
                  </label>
                  <input
                    type="text"
                    value={data.examType}
                    onChange={(e) => update({ examType: e.target.value })}
                    placeholder="نهاية الفصل الثاني 1447هـ"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    اليوم
                  </label>
                  <input
                    type="text"
                    value={data.dayName}
                    onChange={(e) => update({ dayName: e.target.value })}
                    placeholder="الأحد"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    التاريخ
                  </label>
                  <input
                    type="text"
                    value={data.dateText}
                    onChange={(e) => update({ dateText: e.target.value })}
                    placeholder="25-11-1447هـ"
                    className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    رمز النموذج
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={data.formCode}
                    onChange={(e) => update({ formCode: e.target.value })}
                    className="w-full h-9 px-3 text-xs font-mono text-left rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    القسم
                  </label>
                  <input
                    type="text"
                    value={data.departmentName}
                    onChange={(e) => update({ departmentName: e.target.value })}
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    الصف (أعلى الجدول — اختياري أو يُترك منقّطاً للكتابة اليدوية)
                  </label>
                  <SelectOrCustom
                    value={data.headerGrade}
                    options={headerGradeSelectOptions}
                    placeholder="— فارغ (منقّط للكتابة اليدوية) —"
                    onChange={(next) => update({ headerGrade: next })}
                    className="h-9"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: 8-Column Selectable Flow Table */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  جدول حركة سير أوراق الإجابة ({data.rows.length} صفوف — يُطبع الاسم وتحته خانة التوقيع في كل عمود لمساحة كتابة أوسع)
                </h3>
                <button
                  type="button"
                  disabled={data.rows.length >= 14}
                  onClick={addRow}
                  className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-bold text-sky-800 dark:text-sky-200 bg-sky-50 dark:bg-sky-950/40 border border-sky-300 dark:border-sky-800 hover:bg-sky-100 rounded-lg cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إضافة صف
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs min-w-[1060px]">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[130px]">
                        المادة
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[155px]">
                        الصف
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-24 text-center">
                        عدد الأوراق
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[140px]">
                        المستلم بعد اللجنة
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[140px]">
                        المستلم للتصحيح
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[140px]">
                        المستلم للتدقيق
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[140px]">
                        المستلم للرصد
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[140px]">
                        المستلم للحفظ
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row, idx) => (
                      <tr key={row.id}>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <SelectOrCustom
                            value={row.subject}
                            options={subjectSelectOptions}
                            placeholder="اختر المادة"
                            onChange={(next) => updateRow(idx, { subject: next })}
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <SelectOrCustom
                            value={row.grade}
                            options={gradeSelectOptions}
                            placeholder="اختر الصف"
                            onChange={(next) => handleRowGradeChange(idx, next)}
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={row.papersCount}
                            onChange={(e) => updateRow(idx, { papersCount: e.target.value })}
                            placeholder="العدد"
                            className="w-full h-8 px-1.5 text-xs text-center font-mono font-bold rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <SelectOrCustom
                            value={row.afterCommitteeName}
                            options={teacherSelectOptions}
                            placeholder="اختر المعلم"
                            onChange={(next) =>
                              updateRow(idx, { afterCommitteeName: next })
                            }
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <SelectOrCustom
                            value={row.gradingName}
                            options={teacherSelectOptions}
                            placeholder="اختر المعلم"
                            onChange={(next) => updateRow(idx, { gradingName: next })}
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <SelectOrCustom
                            value={row.auditingName}
                            options={teacherSelectOptions}
                            placeholder="اختر المعلم"
                            onChange={(next) => updateRow(idx, { auditingName: next })}
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <SelectOrCustom
                            value={row.recordingName}
                            options={teacherSelectOptions}
                            placeholder="اختر المعلم"
                            onChange={(next) => updateRow(idx, { recordingName: next })}
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <SelectOrCustom
                            value={row.archivingName}
                            options={teacherSelectOptions}
                            placeholder="اختر المعلم"
                            onChange={(next) => updateRow(idx, { archivingName: next })}
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700 text-center">
                          <button
                            type="button"
                            disabled={data.rows.length <= 1}
                            onClick={() => removeRow(idx)}
                            aria-label="حذف الصف"
                            className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Section 3: Approvals */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  رئيس لجنة النظام والمراقبة
                </label>
                <SelectOrCustom
                  value={data.controlHeadName}
                  options={teacherSelectOptions}
                  placeholder="اختر المعلم"
                  onChange={(next) => update({ controlHeadName: next })}
                  className="h-9"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  يعتمد مدير المدرسة
                </label>
                <input
                  type="text"
                  value={data.principalName}
                  onChange={(e) => update({ principalName: e.target.value })}
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            مقاس الصفحة: <strong>A4 أفقي (297 × 210 مم)</strong> — ترويسة الهيئة الملكية بينبع (RC.S.0.P00.F00) مع جدول المراحل الخمس (الاسم وتحته التوقيع).
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exporting || printing}
              onClick={handleDirectPrint}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-bold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-xl transition-colors cursor-pointer disabled:opacity-40"
            >
              {printing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Printer className="w-4 h-4" />
              )}
              طباعة مباشرة
            </button>

            <button
              type="button"
              disabled={exporting || printing}
              onClick={handleExportPdf}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-5 text-xs font-bold text-white bg-sky-700 hover:bg-sky-800 rounded-xl transition-colors cursor-pointer disabled:opacity-40"
            >
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              تصدير PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
