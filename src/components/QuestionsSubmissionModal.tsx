import { PagePreviewButton } from './PagePreview';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import * as XLSX from 'xlsx';
import {
  Check,
  CheckCheck,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { toLatinDigits } from '../utils/digits';
import { Committee, ExamSession, StageSchedule, TeacherRecord } from '../types/control';
import {
  buildDefaultSubmissionRows,
  exportQuestionsSubmissionPdf,
  getRowCompletedChecks,
  getTodayHijriShort,
  isRowFullyDelivered,
  loadRcjyLogoSourceImage,
  QuestionsSubmissionPdfOptions,
  QuestionsSubmissionRow,
  renderSubmissionPageCanvas,
  SUBMISSION_A4_HEIGHT_MM,
  SUBMISSION_A4_WIDTH_MM,
  SUBMISSION_ROWS_PER_PAGE,
} from '../utils/questionsSubmissionPdf';
import { resolveControlProfile } from '../utils/controlProfile';

const STORAGE_ROWS_KEY = 'control_room_questions_submission_rows_v1';
const STORAGE_META_KEY = 'control_room_questions_submission_meta_v1';

const DEFAULT_TITLE = 'نموذج متابعة تسليم أسئلة الاختبارات';
const DEFAULT_TERM = 'الفصل الدراسي الثاني 1447هـ';
const DEFAULT_ASSIGNED_DATE = '19-11-1447هـ';

const GRADE_SUGGESTIONS = [
  'الرابع الابتدائي',
  'الخامس الابتدائي',
  'السادس الابتدائي',
  'الأول المتوسط',
  'الثاني المتوسط',
  'الثالث المتوسط',
];

interface StoredMeta {
  title: string;
  termSubtitle: string;
  defaultAssignedDate: string;
}

interface QuestionsSubmissionModalProps {
  open: boolean;
  session: ExamSession;
  stages: StageSchedule[];
  committees: Committee[];
  teachers: TeacherRecord[];
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

type CheckField =
  | 'examQuestions'
  | 'answerKey'
  | 'bubbleSheet'
  | 'altQuestions'
  | 'altAnswerKey';

const CHECK_COLUMNS: Array<{ field: CheckField; label: string; short: string }> = [
  { field: 'examQuestions', label: 'أسئلة الاختبار', short: 'أسئلة الاختبار' },
  { field: 'answerKey', label: 'نموذج الإجابة', short: 'نموذج الإجابة' },
  { field: 'bubbleSheet', label: 'كرت الإجابة', short: 'كرت الإجابة' },
  { field: 'altQuestions', label: 'الأسئلة البديلة', short: 'الأسئلة البديلة' },
  { field: 'altAnswerKey', label: 'نموذج إجابة البديل', short: 'نموذج إجابة البديل' },
];

export function QuestionsSubmissionModal({
  open,
  session,
  stages,
  committees,
  teachers,
  onClose,
  onSuccess,
}: QuestionsSubmissionModalProps) {
  const [meta, setMeta] = useState<StoredMeta>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_META_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredMeta>;
        return {
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : DEFAULT_TITLE,
          termSubtitle:
            typeof parsed.termSubtitle === 'string' && parsed.termSubtitle.trim()
              ? parsed.termSubtitle
              : DEFAULT_TERM,
          defaultAssignedDate:
            typeof parsed.defaultAssignedDate === 'string'
              ? parsed.defaultAssignedDate
              : DEFAULT_ASSIGNED_DATE,
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      title: DEFAULT_TITLE,
      termSubtitle: DEFAULT_TERM,
      defaultAssignedDate: DEFAULT_ASSIGNED_DATE,
    };
  });

  const defaultRows = useMemo(
    () => buildDefaultSubmissionRows(session, committees, teachers, meta.defaultAssignedDate),
    [session, committees, teachers, meta.defaultAssignedDate]
  );

  const [rows, setRows] = useState<QuestionsSubmissionRow[]>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_ROWS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed as QuestionsSubmissionRow[];
        }
      }
    } catch {
      // ignore storage errors
    }
    return defaultRows;
  });

  const hasSeededRef = useRef(rows.length > 0);
  useEffect(() => {
    if (!hasSeededRef.current && defaultRows.length > 0) {
      hasSeededRef.current = true;
      setRows(defaultRows);
    }
  }, [defaultRows]);

  useEffect(() => {
    if (!session.controlProfile) return;
    const profile = resolveControlProfile(session);
    if (profile.semester || profile.academicYear) {
      const nextTerm = `الفصل الدراسي ${profile.semester || ''} ${profile.academicYear || ''}`.trim();
      if (nextTerm) {
        setMeta((prev) => ({ ...prev, termSubtitle: nextTerm }));
      }
    }
  }, [session.controlProfile]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_META_KEY, JSON.stringify(meta));
    } catch {
      // ignore
    }
  }, [meta]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_ROWS_KEY, JSON.stringify(rows));
    } catch {
      // ignore
    }
  }, [rows]);

  const [stageFilter, setStageFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddRow, setShowAddRow] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const [newGrade, setNewGrade] = useState('');
  const [newTeacher, setNewTeacher] = useState('');
  const [newAssignedDate, setNewAssignedDate] = useState(meta.defaultAssignedDate);

  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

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
    const unique = new Set<string>();
    for (const t of teachers) {
      if (t.name?.trim()) unique.add(t.name.trim());
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [teachers]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (stageFilter !== 'all' && r.stageId && r.stageId !== stageFilter) return false;
      if (stageFilter !== 'all' && !r.stageId) return false;
      if (!q) return true;
      return (
        r.subject.toLowerCase().includes(q) ||
        r.gradeLabel.toLowerCase().includes(q) ||
        r.teacherName.toLowerCase().includes(q)
      );
    });
  }, [rows, stageFilter, searchQuery]);

  const stats = useMemo(() => {
    const total = filteredRows.length;
    const fullyDone = filteredRows.filter(isRowFullyDelivered).length;
    const doneChecks = filteredRows.reduce((acc, r) => acc + getRowCompletedChecks(r), 0);
    const totalChecks = total * 5;
    const pct = totalChecks > 0 ? Math.round((doneChecks / totalChecks) * 100) : 0;
    return { total, fullyDone, remaining: Math.max(0, total - fullyDone), pct };
  }, [filteredRows]);

  if (!open) return null;

  const flashNotice = (msg: string) => {
    setInlineNotice(msg);
    window.setTimeout(() => {
      setInlineNotice((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  const updateRow = (id: string, patch: Partial<QuestionsSubmissionRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const toggleCheck = (row: QuestionsSubmissionRow, field: CheckField) => {
    const nextVal = !row[field];
    const nextRow: QuestionsSubmissionRow = { ...row, [field]: nextVal };
    // Auto-fill today's Hijri date when all 5 deliverables become checked and deliveryDate is blank
    const shouldAutoDate =
      nextVal && !row.deliveryDate.trim() && isRowFullyDelivered(nextRow);
    updateRow(row.id, {
      [field]: nextVal,
      ...(shouldAutoDate ? { deliveryDate: getTodayHijriShort() } : {}),
    });
  };

  const toggleAllRowChecks = (row: QuestionsSubmissionRow) => {
    const markAllDone = !isRowFullyDelivered(row);
    updateRow(row.id, {
      examQuestions: markAllDone,
      answerKey: markAllDone,
      bubbleSheet: markAllDone,
      altQuestions: markAllDone,
      altAnswerKey: markAllDone,
      deliveryDate: markAllDone
        ? row.deliveryDate.trim() || getTodayHijriShort()
        : '',
    });
  };

  const deleteRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const handleApplyAssignedDateToAll = () => {
    const target = meta.defaultAssignedDate.trim();
    setRows((prev) => prev.map((r) => ({ ...r, assignedDate: target })));
    flashNotice(`تم تطبيق تاريخ التكليف (${target || 'فارغ'}) على جميع الصفوف.`);
  };

  const handleResyncFromSchedule = () => {
    setRows((prev) => {
      const existingById = new Map(prev.map((r) => [r.id, r]));
      const customRows = prev.filter((r) => r.isCustom);
      const refreshed = defaultRows.map((def) => {
        const old = existingById.get(def.id);
        if (!old) return def;
        return {
          ...def,
          teacherName: old.teacherName.trim() ? old.teacherName : def.teacherName,
          assignedDate: old.assignedDate || def.assignedDate,
          deliveryDate: old.deliveryDate,
          examQuestions: old.examQuestions,
          answerKey: old.answerKey,
          bubbleSheet: old.bubbleSheet,
          altQuestions: old.altQuestions,
          altAnswerKey: old.altAnswerKey,
        };
      });
      return [...refreshed, ...customRows];
    });
    flashNotice('تمت مزامنة الجدول ومعلمي المواد مع الاحتفاظ بحالة التسليم والتعديلات.');
  };

  const handleAddRow = (e: FormEvent) => {
    e.preventDefault();
    if (!newSubject.trim() && !newTeacher.trim()) {
      setLocalError('يرجى إدخال اسم المادة أو اسم المعلم المكلف على الأقل.');
      return;
    }
    setLocalError(null);
    const created: QuestionsSubmissionRow = {
      id: `sub-custom::${Date.now()}::${Math.random().toString(36).slice(2, 6)}`,
      subject: newSubject.trim(),
      gradeLabel: newGrade.trim(),
      teacherName: newTeacher.trim(),
      assignedDate: newAssignedDate.trim() || meta.defaultAssignedDate,
      deliveryDate: '',
      examQuestions: false,
      answerKey: false,
      bubbleSheet: false,
      altQuestions: false,
      altAnswerKey: false,
      stageId: stageFilter !== 'all' ? stageFilter : undefined,
      isCustom: true,
    };
    setRows((prev) => [...prev, created]);
    setNewSubject('');
    setNewGrade('');
    setNewTeacher('');
    setShowAddRow(false);
    flashNotice('تمت إضافة السجل الجديد إلى جدول متابعة التسليم.');
  };

  const activeStageLabel =
    stageFilter === 'all'
      ? 'جميع المراحل'
      : stages.find((s) => s.id === stageFilter)?.name || '';

  const pdfOptions: QuestionsSubmissionPdfOptions = {
    title: meta.title,
    termSubtitle: meta.termSubtitle,
    stageLabel: activeStageLabel,
  };

  const handleExportPdf = async () => {
    if (filteredRows.length === 0 || exporting || printing) return;
    setExporting(true);
    setLocalError(null);
    const totalPages = Math.max(1, Math.ceil(filteredRows.length / SUBMISSION_ROWS_PER_PAGE));
    setProgress({ current: 0, total: totalPages });
    try {
      const safeFile = `متابعة_تسليم_أسئلة_الاختبارات_${meta.termSubtitle.replace(/\s+/g, '_')}.pdf`;
      const pages = await exportQuestionsSubmissionPdf(
        filteredRows,
        pdfOptions,
        (current, total) => setProgress({ current, total }),
        safeFile
      );
      onSuccess?.(`تم تصدير نموذج متابعة تسليم الأسئلة بصيغة PDF بنجاح (${pages} صفحة A4).`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر تصدير ملف PDF');
    } finally {
      setExporting(false);
      setProgress(null);
    }
  };

  const handleDirectPrint = async () => {
    if (filteredRows.length === 0 || exporting || printing) return;
    setPrinting(true);
    setLocalError(null);
    const totalPages = Math.max(1, Math.ceil(filteredRows.length / SUBMISSION_ROWS_PER_PAGE));
    setProgress({ current: 0, total: totalPages });
    try {
      const logoSource = await loadRcjyLogoSourceImage();
      const offscreen = document.createElement('canvas');
      const pageUrls: string[] = [];

      for (let p = 0; p < totalPages; p++) {
        const slice = filteredRows.slice(
          p * SUBMISSION_ROWS_PER_PAGE,
          p * SUBMISSION_ROWS_PER_PAGE + SUBMISSION_ROWS_PER_PAGE
        );
        await renderSubmissionPageCanvas(
          offscreen,
          slice,
          filteredRows,
          p,
          totalPages,
          pdfOptions,
          2200,
          logoSource
        );
        pageUrls.push(offscreen.toDataURL('image/jpeg', 0.94));
        setProgress({ current: p + 1, total: totalPages });
        if ((p + 1) % 2 === 0) {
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

      const pagesHtml = pageUrls
        .map((url) => `<div class="sheet"><img src="${url}" alt="متابعة تسليم الأسئلة" /></div>`)
        .join('');

      doc.open();
      doc.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${meta.title}</title>
  <style>
    @page { size: A4 landscape; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: #fff; }
    .sheet {
      width: ${SUBMISSION_A4_WIDTH_MM}mm;
      height: ${SUBMISSION_A4_HEIGHT_MM}mm;
      page-break-after: always;
      break-after: page;
      overflow: hidden;
    }
    .sheet:last-child { page-break-after: auto; break-after: auto; }
    .sheet img { width: 100%; height: 100%; display: block; object-fit: fill; }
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

  const handleExportExcel = () => {
    if (filteredRows.length === 0) return;
    const sheetData = filteredRows.map((r, idx) => ({
      م: idx + 1,
      المادة: r.subject,
      الصف: r.gradeLabel,
      'اسم المعلم المكلف': r.teacherName,
      'تاريخ التكليف': toLatinDigits(r.assignedDate),
      'تاريخ التسليم': toLatinDigits(r.deliveryDate),
      'أسئلة الاختبار': r.examQuestions ? 1 : 0,
      'نموذج الإجابة': r.answerKey ? 1 : 0,
      'كرت الإجابة': r.bubbleSheet ? 1 : 0,
      'الأسئلة البديلة': r.altQuestions ? 1 : 0,
      'نموذج إجابة البديل': r.altAnswerKey ? 1 : 0,
    }));
    const ws = XLSX.utils.json_to_sheet(sheetData);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 18 },
      { wch: 18 },
      { wch: 24 },
      { wch: 15 },
      { wch: 15 },
      { wch: 14 },
      { wch: 14 },
      { wch: 13 },
      { wch: 14 },
      { wch: 17 },
    ];
    const wb = XLSX.utils.book_new();
    if (!wb.Workbook) wb.Workbook = {};
    wb.Workbook.Views = [{ RTL: true }];
    XLSX.utils.book_append_sheet(wb, ws, 'متابعة تسليم الأسئلة');
    XLSX.writeFile(wb, `متابعة_تسليم_أسئلة_الاختبارات.xlsx`);
    onSuccess?.('تم تصدير جدول متابعة تسليم الأسئلة إلى ملف Excel بنجاح.');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="questions-submission-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting && !printing) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[1360px] max-h-[95vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Autocomplete Datalists */}
        <datalist id="submission-teachers-list">
          {teacherNames.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <datalist id="submission-grades-list">
          {GRADE_SUGGESTIONS.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>

        {/* Top Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0A2A66] text-white flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="questions-submission-modal-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                {meta.title} — {meta.termSubtitle}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                <span>
                  إجمالي السجلات:{' '}
                  <strong className="font-mono text-slate-800 dark:text-slate-200">
                    {stats.total}
                  </strong>
                </span>
                <span>·</span>
                <span className="text-[#0A2A66] dark:text-[#8FB0EC] font-semibold">
                  مكتمل بالكامل: {stats.fullyDone}
                </span>
                <span>·</span>
                <span>
                  نسبة الإنجاز:{' '}
                  <strong className="font-mono text-slate-800 dark:text-slate-200">
                    {stats.pct}%
                  </strong>
                </span>
              </p>
            </div>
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

        {/* Controls Bar */}
        <div className="px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-3 shrink-0">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
            <div className="md:col-span-4">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                عنوان النموذج
              </label>
              <input
                type="text"
                value={meta.title}
                onChange={(e) => setMeta((m) => ({ ...m, title: e.target.value }))}
                className="w-full h-9 px-2.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="md:col-span-4">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                الفصل والعام الدراسي
              </label>
              <input
                type="text"
                value={meta.termSubtitle}
                onChange={(e) => setMeta((m) => ({ ...m, termSubtitle: e.target.value }))}
                placeholder="الفصل الدراسي الثاني 1447هـ"
                className="w-full h-9 px-2.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="md:col-span-4">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                تاريخ التكليف الافتراضي
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={toLatinDigits(meta.defaultAssignedDate)}
                  onChange={(e) =>
                    setMeta((m) => ({ ...m, defaultAssignedDate: e.target.value }))
                  }
                  placeholder="19-11-1447هـ"
                  className="flex-1 min-w-0 h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleApplyAssignedDateToAll}
                  className="h-9 px-2.5 text-[11px] font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  تطبيق للكل
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Stage Filter + Search */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#EEF2F9] dark:bg-slate-800 border border-[#0A2A66]/15 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setStageFilter('all')}
                  className={`h-7 px-2.5 text-[11px] font-bold rounded-md transition-colors cursor-pointer ${
                    stageFilter === 'all'
                      ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white shadow-2xs'
                      : 'text-[#0A2A66] dark:text-slate-200 hover:bg-[#DFE8F6] dark:hover:bg-[#16346B]/50'
                  }`}
                >
                  الكل ({rows.length})
                </button>
                {stages.map((st) => {
                  const cnt = rows.filter((r) => r.stageId === st.id).length;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStageFilter(st.id)}
                      className={`h-7 px-2.5 text-[11px] font-bold rounded-md transition-colors cursor-pointer ${
                        stageFilter === st.id
                          ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white shadow-2xs'
                          : 'text-[#0A2A66] dark:text-slate-200 hover:bg-[#DFE8F6] dark:hover:bg-[#16346B]/50'
                      }`}
                    >
                      {st.name} ({cnt})
                    </button>
                  );
                })}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث بالمادة أو المعلم أو الصف..."
                  className="h-8 pr-8 pl-3 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 w-52 sm:w-60"
                />
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResyncFromSchedule}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                مزامنة من الجدول والمعلمين
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewAssignedDate(meta.defaultAssignedDate);
                  setShowAddRow((v) => !v);
                }}
                className="inline-flex items-center gap-1 h-8 px-3 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                إضافة مادة / معلم
              </button>
            </div>
          </div>

          {/* Inline Add Row Form */}
          {showAddRow && (
            <form
              onSubmit={handleAddRow}
              className="p-3 rounded-xl border border-[#0A2A66]/20 dark:border-[#3A60A8]/40 bg-[#EEF2F9]/80 dark:bg-[#16346B]/30 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
            >
              <input
                type="text"
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)}
                placeholder="المادة (مثال: اللغة العربية)"
                className="sm:col-span-3 h-8 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <input
                type="text"
                list="submission-grades-list"
                value={newGrade}
                onChange={(e) => setNewGrade(e.target.value)}
                placeholder="الصف (مثال: الرابع الابتدائي)"
                className="sm:col-span-2 h-8 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <input
                type="text"
                list="submission-teachers-list"
                value={newTeacher}
                onChange={(e) => setNewTeacher(e.target.value)}
                placeholder="اسم المعلم المكلف"
                className="sm:col-span-3 h-8 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <input
                type="text"
                value={toLatinDigits(newAssignedDate)}
                onChange={(e) => setNewAssignedDate(e.target.value)}
                placeholder="تاريخ التكليف"
                className="sm:col-span-2 h-8 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <div className="sm:col-span-2 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowAddRow(false)}
                  className="h-8 px-2.5 text-xs font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg transition-colors cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 h-8 px-3 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg transition-colors cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  إضافة
                </button>
              </div>
            </form>
          )}

          {inlineNotice && (
            <div className="px-3 py-1.5 rounded-lg bg-[#EEF2F9] dark:bg-[#16346B]/40 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 text-xs font-semibold text-[#0A2A66] dark:text-slate-100">
              {inlineNotice}
            </div>
          )}
          {localError && (
            <div className="px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-700 dark:text-red-300">
              {localError}
            </div>
          )}
        </div>

        {/* Main Editable Tracking Table */}
        <div className="flex-1 min-h-0 overflow-auto">
          {filteredRows.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
              لا توجد سجلات مطابقة. يمكنك الضغط على «مزامنة من الجدول والمعلمين» أو «إضافة مادة / معلم».
            </div>
          ) : (
            <table className="w-full text-right border-collapse min-w-[1040px]">
              <thead className="sticky top-0 z-10 bg-[#0A2A66] text-white text-[11px] font-bold">
                <tr>
                  <th className="py-2.5 px-2.5 text-center w-10">م</th>
                  <th className="py-2.5 px-2.5 w-36">المادة</th>
                  <th className="py-2.5 px-2.5 w-36">الصف</th>
                  <th className="py-2.5 px-2.5 w-48">اسم المعلم المكلف</th>
                  <th className="py-2.5 px-2 text-center w-28">تاريخ التكليف</th>
                  <th className="py-2.5 px-2 text-center w-28">تاريخ التسليم</th>
                  {CHECK_COLUMNS.map((c) => (
                    <th key={c.field} className="py-2.5 px-1.5 text-center w-[76px] leading-tight">
                      {c.short}
                    </th>
                  ))}
                  <th className="py-2.5 px-2 text-center w-20">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {filteredRows.map((row, idx) => {
                  const fullyDone = isRowFullyDelivered(row);
                  return (
                    <tr
                      key={row.id}
                      className={`transition-colors ${
                        fullyDone
                          ? 'bg-[#EEF2F9]/75 dark:bg-[#16346B]/25'
                          : idx % 2 === 1
                            ? 'bg-slate-50/60 dark:bg-slate-950/30'
                            : 'bg-white dark:bg-slate-900'
                      }`}
                    >
                      <td className="py-2 px-2.5 text-center font-mono text-slate-500 font-bold">
                        {idx + 1}
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.subject}
                          onChange={(e) => updateRow(row.id, { subject: e.target.value })}
                          className="w-full h-8 px-2 text-xs font-bold rounded-md border border-transparent hover:border-slate-200 focus:border-[#0A2A66] focus:bg-white dark:focus:bg-slate-950 bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          list="submission-grades-list"
                          value={row.gradeLabel}
                          onChange={(e) => updateRow(row.id, { gradeLabel: e.target.value })}
                          className="w-full h-8 px-2 text-xs rounded-md border border-transparent hover:border-slate-200 focus:border-[#0A2A66] focus:bg-white dark:focus:bg-slate-950 bg-transparent text-slate-800 dark:text-slate-200 focus:outline-none"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          list="submission-teachers-list"
                          value={row.teacherName}
                          onChange={(e) => updateRow(row.id, { teacherName: e.target.value })}
                          placeholder="اختر أو اكتب اسم المعلم"
                          className="w-full h-8 px-2 text-xs rounded-md border border-slate-200/70 dark:border-slate-800 hover:border-slate-300 focus:border-[#0A2A66] bg-white/80 dark:bg-slate-950/70 text-slate-900 dark:text-slate-100 focus:outline-none"
                        />
                      </td>
                      <td className="py-1.5 px-1.5">
                        <input
                          type="text"
                          value={toLatinDigits(row.assignedDate)}
                          onChange={(e) => updateRow(row.id, { assignedDate: e.target.value })}
                          placeholder="19-11-1447هـ"
                          className="w-full h-8 px-1.5 text-center text-[11px] font-mono rounded-md border border-slate-200/70 dark:border-slate-800 bg-white/80 dark:bg-slate-950/70 text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#0A2A66]"
                        />
                      </td>
                      <td className="py-1.5 px-1.5">
                        <input
                          type="text"
                          value={toLatinDigits(row.deliveryDate)}
                          onChange={(e) => updateRow(row.id, { deliveryDate: e.target.value })}
                          placeholder="—"
                          className="w-full h-8 px-1.5 text-center text-[11px] font-mono rounded-md border border-slate-200/70 dark:border-slate-800 bg-white/80 dark:bg-slate-950/70 text-emerald-700 dark:text-emerald-300 font-semibold focus:outline-none focus:border-[#0A2A66]"
                        />
                      </td>

                      {CHECK_COLUMNS.map((col) => {
                        const checked = row[col.field];
                        return (
                          <td key={col.field} className="py-1.5 px-1 text-center">
                            <button
                              type="button"
                              onClick={() => toggleCheck(row, col.field)}
                              aria-pressed={checked}
                              title={`${col.label}: ${checked ? 'تم التسليم' : 'لم يُسلّم بعد'}`}
                              className={`w-7 h-7 mx-auto rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                                checked
                                  ? 'bg-[#0A2A66] dark:bg-[#1B428A] border-[#0A2A66] dark:border-[#1B428A] text-white shadow-2xs'
                                  : 'bg-[#F5F8FD] dark:bg-slate-950 border-[#0A2A66]/20 dark:border-slate-700 text-[#0A2A66]/55 hover:border-[#0A2A66] hover:bg-[#E8EEF8]'
                              }`}
                            >
                              {checked ? (
                                <Check className="w-4 h-4 stroke-[2.6]" />
                              ) : (
                                <span className="text-[11px] font-mono">0</span>
                              )}
                            </button>
                          </td>
                        );
                      })}

                      <td className="py-1.5 px-2 text-center">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => toggleAllRowChecks(row)}
                            title={fullyDone ? 'إلغاء تحديد الكل' : 'تأكيد تسليم الكل'}
                            className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                              fullyDone
                                ? 'bg-[#0A2A66] dark:bg-[#1B428A] border-[#0A2A66] dark:border-[#1B428A] text-white'
                                : 'bg-[#E8EEF8] dark:bg-[#16346B]/60 border-[#0A2A66]/20 dark:border-[#3A60A8]/50 text-[#0A2A66] dark:text-slate-100 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80'
                            }`}
                          >
                            <CheckCheck className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteRow(row.id)}
                            title="حذف الصف"
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            يُصدَّر النموذج بمقاس <strong>A4 أفقي</strong> جاهز للاعتماد والتوقيع، ويتم حفظ جميع التعديلات تلقائياً.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            {progress && (
              <span className="text-xs font-semibold text-[#0A2A66] dark:text-[#8FB0EC] font-mono tabular-nums">
                جاري التجهيز ({progress.current} / {progress.total})...
              </span>
            )}

            <button
              type="button"
              disabled={filteredRows.length === 0 || exporting || printing}
              onClick={handleExportExcel}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 text-xs font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/70 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285] rounded-xl transition-colors cursor-pointer disabled:opacity-40"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#0A2A66] dark:text-[#8FB0EC]" />
              تصدير إكسل
            </button>

            <PagePreviewButton
              title="متابعة تسليم أسئلة الاختبارات"
              disabled={filteredRows.length === 0}
              render={(canvas) => renderSubmissionPageCanvas(canvas, filteredRows.slice(0, SUBMISSION_ROWS_PER_PAGE), filteredRows, 0, Math.max(1, Math.ceil(filteredRows.length / SUBMISSION_ROWS_PER_PAGE)), pdfOptions, 2000)}
            />

            <button
              type="button"
              disabled={filteredRows.length === 0 || exporting || printing}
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
              disabled={filteredRows.length === 0 || exporting || printing}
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
