import { PagePreviewButton } from './PagePreview';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  List,
  Loader2,
  Printer,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { toLatinDigits } from '../utils/digits';
import { Committee, ExamSession, TeacherRecord } from '../types/control';
import {
  createDefaultDailyPapersFlowData,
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
import { defaultExamDayId, getTeachersForItem, isExamFinished } from '../utils/formAutofill';

const STORAGE_KEY = 'control_room_daily_papers_flow_v3';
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
  allowCustom?: boolean;
  disabled?: boolean;
}

/**
 * Dropdown backed by live app options (subjects, grades, or teachers).
 * When allowCustom is false, strictly restricts choices to the provided options.
 */
function SelectOrCustom({
  value,
  options,
  placeholder,
  onChange,
  className = '',
  allowCustom = true,
  disabled = false,
}: SelectOrCustomProps) {
  const [manualMode, setManualMode] = useState(false);

  const optionValues = useMemo(() => new Set(options.map((o) => o.value)), [options]);
  const isUnknownCustom = allowCustom && Boolean(value.trim()) && !optionValues.has(value);
  const showInput = allowCustom && (manualMode || isUnknownCustom);

  if (showInput) {
    return (
      <div className="flex items-center gap-1 w-full">
        <input
          type="text"
          value={value}
          disabled={disabled}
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
      value={optionValues.has(value) ? value : ''}
      disabled={disabled}
      onChange={(e) => {
        if (allowCustom && e.target.value === CUSTOM_SENTINEL) {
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
      {allowCustom && <option value={CUSTOM_SENTINEL}>+ كتابة يدوية...</option>}
    </select>
  );
}

function makeRowLookupKey(subject: string, grade: string): string {
  return `${subject.trim()}::${grade.trim()}`;
}

export function DailyPapersFlowModal({
  open,
  session,
  committees,
  teachers,
  onClose,
  onSuccess,
}: DailyPapersFlowModalProps) {
  const stages = useMemo(() => getSessionStages(session), [session]);

  // Strictly active & enabled scheduled items on open exam days ONLY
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

  // Group strictly scheduled items by exam day (open days + enabled periods only)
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

  const defaultDayId = useMemo(() => {
    if (dayGroups.length === 0) return '';
    return defaultExamDayId(
      session,
      dayGroups.map((g) => ({ id: g.dayId, dayName: g.dayName, dateText: g.dateText }))
    );
  }, [dayGroups, session]);

  const [selectedDayId, setSelectedDayId] = useState<string>(defaultDayId);
  const [selectedStageId, setSelectedStageId] = useState<string>('all');

  const getDefaultPapersCountForGrade = useCallback(
    (gradeLabel: string): string => {
      const cnt = studentCountMap.get(gradeLabel.trim());
      return typeof cnt === 'number' && cnt > 0 ? String(cnt) : '';
    },
    [studentCountMap]
  );

  const buildScheduledRows = useCallback(
    (
      dayId: string,
      stageId: string,
      existingRows: DailyPapersFlowRow[] = []
    ): { dayName: string; dateText: string; headerGrade: string; rows: DailyPapersFlowRow[] } => {
      const grp = dayGroups.find((g) => g.dayId === dayId) ?? dayGroups[0];
      if (!grp) {
        return { dayName: '', dateText: '', headerGrade: '', rows: [] };
      }

      const filteredItems =
        stageId === 'all'
          ? grp.items
          : grp.items.filter((it) => it.stageId === stageId);

      const prevByKey = new Map<string, DailyPapersFlowRow>();
      for (const r of existingRows) {
        const key = makeRowLookupKey(r.subject, r.grade);
        if (r.subject.trim() && !prevByKey.has(key)) {
          prevByKey.set(key, r);
        }
      }

      const rows: DailyPapersFlowRow[] = filteredItems.map((it, idx) => {
        const prev = prevByKey.get(makeRowLookupKey(it.subject, it.gradeLabel));
        const countVal =
          prev?.papersCount?.trim() || getDefaultPapersCountForGrade(it.gradeLabel);
        const controlHead = resolveControlProfile(session).controlHead;

        return {
          id: `flow-sched-${it.id}-${idx}`,
          subject: it.subject,
          grade: it.gradeLabel,
          papersCount: countVal,
          afterCommitteeName: prev?.afterCommitteeName || controlHead,
          gradingName: prev?.gradingName || getTeachersForItem(teachers, it).join(' / '),
          auditingName: prev?.auditingName || '',
          recordingName: prev?.recordingName || '',
          archivingName: prev?.archivingName || controlHead,
          notes: prev?.notes || '',
        };
      });

      const stageObj = stageId !== 'all' ? stages.find((s) => s.id === stageId) : null;
      return {
        dayName: grp.dayName,
        dateText: grp.dateText,
        headerGrade: stageObj ? stageObj.name : '',
        rows,
      };
    },
    [dayGroups, getDefaultPapersCountForGrade, stages, teachers, session.controlProfile]
  );

  // A subject's track opens after its exam ends, or earlier when opened by hand
  const [openedRows, setOpenedRows] = useState<Record<string, boolean>>({});
  const isRowActive = (row: DailyPapersFlowRow) => {
    const item = envelopeItems.find((it) => row.id.startsWith(`flow-sched-${it.id}-`));
    return !item || Boolean(openedRows[row.id]) || isExamFinished(session, item);
  };

  const [data, setData] = useState<DailyPapersFlowData>(() => {
    const profile = resolveControlProfile(session);
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<DailyPapersFlowData>;
        return createDefaultDailyPapersFlowData({
          ...parsed,
          controlHeadName: profile.examCommitteeChair,
          principalName: profile.schoolPrincipal || parsed.principalName,
          rows: Array.isArray(parsed.rows) ? (parsed.rows as DailyPapersFlowRow[]) : [],
        });
      }
    } catch {
      // ignore storage errors
    }
    return createDefaultDailyPapersFlowData({
      controlHeadName: profile.examCommitteeChair,
      principalName: profile.schoolPrincipal,
      rows: [],
    });
  });

  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit');
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Keep selectedDayId valid whenever dayGroups change
  useEffect(() => {
    if (dayGroups.length === 0) {
      if (selectedDayId !== '') setSelectedDayId('');
      return;
    }
    if (!selectedDayId || !dayGroups.some((g) => g.dayId === selectedDayId)) {
      setSelectedDayId(defaultDayId);
    }
  }, [dayGroups, defaultDayId, selectedDayId]);

  // Automatically keep rows strictly synchronized with the scheduled subjects of the selected day & stage
  useEffect(() => {
    if (!open) return;
    const effectiveDayId =
      selectedDayId && dayGroups.some((g) => g.dayId === selectedDayId)
        ? selectedDayId
        : defaultDayId;

    setData((prev) => {
      const built = buildScheduledRows(effectiveDayId, selectedStageId, prev.rows);
      return {
        ...prev,
        dayName: built.dayName,
        dateText: built.dateText,
        headerGrade: selectedStageId !== 'all' ? built.headerGrade : prev.headerGrade,
        rows: built.rows,
      };
    });
  }, [open, selectedDayId, selectedStageId, dayGroups, defaultDayId, buildScheduledRows]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // ignore
    }
  }, [data]);

  useEffect(() => {
    const profile = resolveControlProfile(session);
    const syncedExamType =
      profile.semester && profile.academicYear
        ? `نهاية الفصل ${profile.semester} ${profile.academicYear}`
        : '';
    setData((prev) => ({
      ...prev,
      examType: syncedExamType || prev.examType,
      controlHeadName: profile.examCommitteeChair,
      principalName: profile.schoolPrincipal || prev.principalName,
    }));
  }, [JSON.stringify(resolveControlProfile(session))]);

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

  // Strictly ONLY enabled subjects present in the active exam schedule for the selected day (or all open days)
  const subjectSelectOptions = useMemo(() => {
    const activeGroup = dayGroups.find((g) => g.dayId === selectedDayId);
    const sourceItems = activeGroup
      ? selectedStageId === 'all'
        ? activeGroup.items
        : activeGroup.items.filter((it) => it.stageId === selectedStageId)
      : envelopeItems;

    const set = new Set<string>();
    for (const item of sourceItems) {
      if (item.subject?.trim()) set.add(item.subject.trim());
    }
    return Array.from(set)
      .sort((a, b) => a.localeCompare(b, 'ar'))
      .map((s) => ({ value: s, label: s }));
  }, [dayGroups, selectedDayId, selectedStageId, envelopeItems]);

  // All teachers + control members sorted alphabetically in Arabic
  const teacherSelectOptions = useMemo(() => {
    const set = new Set<string>();
    for (const t of teachers) {
      if (t.name?.trim()) set.add(t.name.trim());
    }
    const profile = resolveControlProfile(session);
    if (profile.controlHead?.trim()) set.add(profile.controlHead.trim());
    for (const m of profile.controlMembers) {
      if (m.name?.trim()) set.add(m.name.trim());
    }
    return Array.from(set)
      .sort((a, b) => a.localeCompare(b, 'ar'))
      .map((name) => ({ value: name, label: name }));
  }, [teachers, session]);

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

  const handleSelectDay = (dayId: string) => {
    setSelectedDayId(dayId);
    const built = buildScheduledRows(dayId, selectedStageId, data.rows);
    update({
      dayName: built.dayName,
      dateText: built.dateText,
      rows: built.rows,
    });
  };

  const handleSelectStage = (stageId: string) => {
    setSelectedStageId(stageId);
    const built = buildScheduledRows(selectedDayId || defaultDayId, stageId, data.rows);
    update({
      dayName: built.dayName,
      dateText: built.dateText,
      headerGrade: stageId !== 'all' ? built.headerGrade : '',
      rows: built.rows,
    });
  };

  const handleSyncFromSchedule = () => {
    const built = buildScheduledRows(selectedDayId || defaultDayId, selectedStageId, data.rows);
    update({
      dayName: built.dayName,
      dateText: built.dateText,
      rows: built.rows,
    });
  };

  const handleClearReceivers = () => {
    setData((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => ({
        ...r,
        afterCommitteeName: '',
        gradingName: '',
        auditingName: '',
        recordingName: '',
        archivingName: '',
        notes: '',
      })),
    }));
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

  const removeRow = (idx: number) => {
    if (data.rows.length <= 1) return;
    setData((prev) => ({
      ...prev,
      rows: prev.rows.filter((_, i) => i !== idx),
    }));
  };

  const handleExportPdf = async () => {
    if (exporting || printing) return;
    if (data.rows.length === 0) {
      setLocalError('لا توجد مواد مجدولة لهذا اليوم في جدول الاختبارات.');
      return;
    }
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
    if (data.rows.length === 0) {
      setLocalError('لا توجد مواد مجدولة لهذا اليوم في جدول الاختبارات.');
      return;
    }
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
            <div className="w-9 h-9 rounded-xl bg-[#0A2A66] text-white flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="daily-papers-flow-title"
                className="text-base font-bold text-[#0A2A66] dark:text-slate-100 truncate"
              >
                حركة سير أوراق إجابات الطلاب اليومية أثناء الاختبارات
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                يُعرض في النموذج المواد المفعّلة في جدول الاختبارات فقط لهذا اليوم، مع احتساب عدد أوراق كل صف تلقائياً.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#EEF2F9] dark:bg-slate-800 border border-[#0A2A66]/15 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                  viewMode === 'edit'
                    ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white shadow-2xs'
                    : 'text-[#0A2A66] dark:text-slate-200 hover:bg-[#DFE8F6] dark:hover:bg-[#16346B]/50'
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
                    ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white shadow-2xs'
                    : 'text-[#0A2A66] dark:text-slate-200 hover:bg-[#DFE8F6] dark:hover:bg-[#16346B]/50'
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
              className="p-2 rounded-lg text-[#0A2A66] dark:text-slate-200 bg-[#EEF2F9] dark:bg-[#16346B]/50 hover:bg-[#DFE8F6] dark:hover:bg-[#1D4285]/70 transition-colors cursor-pointer disabled:opacity-40"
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

            {/* Section 1: Schedule Day & Stage Filter + Official Header Metadata */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-[#0A2A66] dark:text-slate-100 inline-flex items-center gap-1.5">
                  <CalendarDays className="w-4 h-4 text-[#0A2A66] dark:text-[#8FB0EC]" />
                  اختيار اليوم من جدول الاختبارات وترويسة النموذج
                </h3>

                <div className="flex flex-wrap items-center gap-2">
                  {dayGroups.length > 0 && (
                    <select
                      aria-label="اختر يوم الاختبار من الجدول"
                      value={selectedDayId}
                      onChange={(e) => handleSelectDay(e.target.value)}
                      className="h-8 px-2.5 text-xs font-bold rounded-lg border border-[#0A2A66]/25 dark:border-[#2C5299]/60 bg-[#EEF2F9] dark:bg-[#0A2A66]/35 text-[#0A2A66] dark:text-slate-100 cursor-pointer"
                    >
                      {dayGroups.map((dg) => (
                        <option key={dg.dayId} value={dg.dayId}>
                          يوم {dg.dayName} ({dg.dateText}) — {dg.items.length} مواد/صفوف
                        </option>
                      ))}
                    </select>
                  )}

                  {stages.length > 1 && (
                    <select
                      aria-label="تصفية حسب المرحلة"
                      value={selectedStageId}
                      onChange={(e) => handleSelectStage(e.target.value)}
                      className="h-8 px-2.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <option value="all">جميع المراحل</option>
                      {stages.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={handleClearReceivers}
                    className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    مسح أسماء المستلمين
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
                    value={toLatinDigits(data.dateText)}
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

            {/* Section 2: Scheduled Subjects Flow Table */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-[#0A2A66] dark:text-slate-100">
                  جدول حركة سير أوراق الإجابة — المواد المجدولة فقط ({data.rows.length} صفوف)
                </h3>
                <button
                  type="button"
                  onClick={handleSyncFromSchedule}
                  className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  مزامنة مع جدول اليوم
                </button>
              </div>

              {data.rows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  لا توجد مواد مفعّلة في جدول الاختبارات لهذا اليوم/المرحلة. تأكد من تفعيل المواد في تبويب «الجدول والتوقيت».
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse text-xs min-w-[1360px]">
                    <thead>
                      <tr className="bg-[#F4F7FC] dark:bg-slate-800 text-[#0A2A66] dark:text-slate-200">
                        <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[130px]">
                          المادة (من الجدول)
                        </th>
                        <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[155px]">
                          الصف
                        </th>
                        <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-24 text-center">
                          عدد الأوراق
                        </th>
                        <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[190px]">
                          المستلم بعد اللجنة
                        </th>
                        <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[190px]">
                          المستلم للتصحيح
                        </th>
                        <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[190px]">
                          المستلم للتدقيق
                        </th>
                        <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[190px]">
                          المستلم للرصد
                        </th>
                        <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[190px]">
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
                              allowCustom={false}
                              onChange={(next) => updateRow(idx, { subject: next })}
                            />
                            {isRowActive(row) ? (
                              <span className="block mt-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                                انتهى الاختبار — بدأ المسار
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setOpenedRows((p) => ({ ...p, [row.id]: true }))}
                                className="block mt-1 text-[10px] font-bold text-amber-700 dark:text-amber-400 underline cursor-pointer"
                              >
                                بانتظار نهاية الاختبار — تفعيل الآن
                              </button>
                            )}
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
                              disabled={!isRowActive(row)}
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
                              disabled={!isRowActive(row)}
                              placeholder="اختر المعلم"
                              onChange={(next) => updateRow(idx, { gradingName: next })}
                            />
                          </td>
                          <td className="p-1 border border-slate-200 dark:border-slate-700">
                            <SelectOrCustom
                              value={row.auditingName}
                              options={teacherSelectOptions}
                              disabled={!isRowActive(row)}
                              placeholder="اختر المعلم"
                              onChange={(next) => updateRow(idx, { auditingName: next })}
                            />
                          </td>
                          <td className="p-1 border border-slate-200 dark:border-slate-700">
                            <SelectOrCustom
                              value={row.recordingName}
                              options={teacherSelectOptions}
                              disabled={!isRowActive(row)}
                              placeholder="اختر المعلم"
                              onChange={(next) => updateRow(idx, { recordingName: next })}
                            />
                          </td>
                          <td className="p-1 border border-slate-200 dark:border-slate-700">
                            <SelectOrCustom
                              value={row.archivingName}
                              options={teacherSelectOptions}
                              disabled={!isRowActive(row)}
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
              )}
            </div>

            {/* Section 3: Approvals */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  رئيس لجنة الاختبارات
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
            مقاس الصفحة: <strong>A4 أفقي (297 × 210 مم)</strong> — ترويسة الهيئة الملكية بينبع (RC.S.0.P00.F00) للمواد المجدولة فقط.
          </p>

          <div className="flex items-center gap-2">
            <PagePreviewButton
              title="حركة سير أوراق إجابات الطلاب"
              render={(canvas) => renderDailyPapersFlowCanvas(canvas, data, 2000)}
            />

            <button
              type="button"
              disabled={exporting || printing || data.rows.length === 0}
              onClick={handleDirectPrint}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/70 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285] rounded-xl transition-colors cursor-pointer disabled:opacity-40"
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
              disabled={exporting || printing || data.rows.length === 0}
              onClick={handleExportPdf}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-xl transition-colors cursor-pointer disabled:opacity-40"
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
