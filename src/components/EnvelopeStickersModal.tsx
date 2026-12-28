import { PagePreviewButton } from './PagePreview';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { Committee, ExamSession, TeacherRecord } from '../types/control';
import {
  buildDefaultEnvelopeStickerItems,
  DEFAULT_STICKER_SUBTITLE,
  EnvelopeStickerItem,
  EnvelopeStickerRenderOptions,
  exportEnvelopeStickersPdf,
  getStickerGradeLabel,
  inferDefaultAcademicYear,
  loadEnvelopeStickerTemplates,
  renderEnvelopeStickerA4PageCanvas,
  STICKER_SHEET_HEIGHT_MM,
  STICKER_SHEET_WIDTH_MM,
  SUBJECTS_PER_A4_PAGE,
} from '../utils/envelopeStickerPdf';
import { resolveControlProfile } from '../utils/controlProfile';

const STORAGE_ITEMS_KEY = 'control_room_envelope_stickers_items_v3';
const STORAGE_SOURCE_KEY = 'control_room_envelope_stickers_source_v1';
const PREVIOUS_ITEMS_KEY = 'control_room_envelope_stickers_items_v2';
const STORAGE_PREFS_KEY = 'control_room_envelope_stickers_prefs_v1';

const COMMON_GRADE_SUGGESTIONS = [
  'الصف الرابع',
  'الصف الخامس',
  'الصف السادس',
  'أول متوسط',
  'ثاني متوسط',
  'ثالث متوسط',
];

interface StoredPrefs {
  semester: string;
  academicYear: string;
  subtitleText: string;
  showCutGuides: boolean;
}

/** Current schedule stickers with the saved edits, followed by the stickers added by hand. */
function mergeWithSchedule(
  saved: EnvelopeStickerItem[],
  fromSchedule: EnvelopeStickerItem[]
): EnvelopeStickerItem[] {
  const existingById = new Map(saved.map((it) => [it.id, it]));
  const refreshed = fromSchedule.map((def) => {
    const old = existingById.get(def.id);
    return {
      ...def,
      teacherName: old?.teacherName?.trim() ? old.teacherName : def.teacherName,
      included: old ? old.included : true,
    };
  });
  return [...refreshed, ...saved.filter((it) => it.isCustom)];
}

interface EnvelopeStickersModalProps {
  open: boolean;
  session: ExamSession;
  committees: Committee[];
  teachers: TeacherRecord[];
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

export function EnvelopeStickersModal({
  open,
  session,
  committees,
  teachers,
  onClose,
  onSuccess,
}: EnvelopeStickersModalProps) {
  const defaultItems = useMemo(
    () => buildDefaultEnvelopeStickerItems(session, committees, teachers),
    [session, committees, teachers]
  );

  const defaultYear = useMemo(() => inferDefaultAcademicYear(session), [session]);

  const [prefs, setPrefs] = useState<StoredPrefs>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
        return {
          semester: typeof parsed.semester === 'string' ? parsed.semester : 'الثاني',
          academicYear:
            typeof parsed.academicYear === 'string' && parsed.academicYear.trim()
              ? parsed.academicYear
              : defaultYear,
          subtitleText:
            typeof parsed.subtitleText === 'string' && parsed.subtitleText.trim()
              ? parsed.subtitleText
              : DEFAULT_STICKER_SUBTITLE,
          showCutGuides:
            typeof parsed.showCutGuides === 'boolean' ? parsed.showCutGuides : true,
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      semester: 'الثاني',
      academicYear: defaultYear,
      subtitleText: DEFAULT_STICKER_SUBTITLE,
      showCutGuides: true,
    };
  });

  const [items, setItems] = useState<EnvelopeStickerItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_ITEMS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed as EnvelopeStickerItem[];
        }
      }
      // Rebuild the list with the current grade names, keeping stickers added by hand
      const previous = JSON.parse(window.localStorage.getItem(PREVIOUS_ITEMS_KEY) || '[]');
      if (Array.isArray(previous)) {
        const custom = (previous as EnvelopeStickerItem[]).filter((it) => it.isCustom);
        return [
          ...defaultItems,
          ...custom.map((it) => ({ ...it, gradeLabel: getStickerGradeLabel(it.gradeLabel) })),
        ];
      }
    } catch {
      // ignore storage errors
    }
    return defaultItems;
  });

  // If items list was empty initially and defaultItems load later, seed once
  const hasSeededRef = useRef(items.length > 0);
  useEffect(() => {
    if (!hasSeededRef.current && defaultItems.length > 0) {
      hasSeededRef.current = true;
      setItems(defaultItems);
    }
  }, [defaultItems]);

  // Follow the schedule and teachers tables automatically whenever they change
  const sourceKey = teachers.length > 0 ? defaultItems.map((it) => it.id).join('|') : '';
  useEffect(() => {
    if (!sourceKey) return;
    try {
      if (window.localStorage.getItem(STORAGE_SOURCE_KEY) === sourceKey) return;
      window.localStorage.setItem(STORAGE_SOURCE_KEY, sourceKey);
    } catch {
      // ignore storage errors
    }
    setItems((prev) => mergeWithSchedule(prev, defaultItems));
  }, [sourceKey]);

  // Sync academic year and semester from controlProfile
  useEffect(() => {
    const profile = resolveControlProfile(session);
    setPrefs((prev) => ({
      ...prev,
      semester: profile.semester || prev.semester,
      academicYear: profile.academicYear || prev.academicYear,
    }));
  }, [JSON.stringify(resolveControlProfile(session))]);

  // Persist prefs and items locally
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }, [prefs]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_ITEMS_KEY, JSON.stringify(items));
    } catch {
      // ignore
    }
  }, [items]);

  // Add new sticker form state
  const [newSubject, setNewSubject] = useState('');
  const [newGrade, setNewGrade] = useState('');
  const [newTeacher, setNewTeacher] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  const [pageIndex, setPageIndex] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const teacherNames = useMemo(() => {
    const unique = new Set<string>();
    for (const t of teachers) {
      if (t.name?.trim()) unique.add(t.name.trim());
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [teachers]);

  const includedItems = useMemo(() => items.filter((it) => it.included), [items]);
  const totalPages = Math.max(1, Math.ceil(includedItems.length / SUBJECTS_PER_A4_PAGE));

  useEffect(() => {
    setPageIndex((prev) => Math.min(prev, Math.max(0, totalPages - 1)));
  }, [totalPages]);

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

  const renderOptions: EnvelopeStickerRenderOptions = useMemo(
    () => ({
      semester: prefs.semester,
      academicYear: prefs.academicYear,
      subtitleText: prefs.subtitleText,
      showCutGuides: prefs.showCutGuides,
    }),
    [prefs]
  );

  const currentPageSubjects = useMemo(() => {
    const start = pageIndex * SUBJECTS_PER_A4_PAGE;
    return includedItems.slice(start, start + SUBJECTS_PER_A4_PAGE);
  }, [includedItems, pageIndex]);

  // Live render of A4 landscape sheet preview
  useEffect(() => {
    if (!open || !previewCanvasRef.current) return;
    let cancelled = false;
    void (async () => {
      if (!previewCanvasRef.current || cancelled) return;
      await renderEnvelopeStickerA4PageCanvas(
        previewCanvasRef.current,
        currentPageSubjects,
        renderOptions,
        1500
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [open, currentPageSubjects, renderOptions]);

  if (!open) return null;

  const flashNotice = (msg: string) => {
    setInlineNotice(msg);
    window.setTimeout(() => {
      setInlineNotice((prev) => (prev === msg ? null : prev));
    }, 2800);
  };

  const handleUpdateItem = (id: string, patch: Partial<EnvelopeStickerItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const handleDeleteItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  const handleAddNewSticker = (e: FormEvent) => {
    e.preventDefault();
    const subj = newSubject.trim();
    const grd = newGrade.trim();
    const tch = newTeacher.trim();
    if (!subj && !tch) {
      setLocalError('يرجى إدخال اسم المادة أو اسم المعلم على الأقل.');
      return;
    }
    setLocalError(null);
    const created: EnvelopeStickerItem = {
      id: `custom::${Date.now()}::${Math.random().toString(36).slice(2, 7)}`,
      subject: subj,
      gradeLabel: grd,
      teacherName: tch,
      included: true,
      isCustom: true,
    };
    setItems((prev) => {
      const next = [...prev, created];
      const nextIncludedCount = next.filter((x) => x.included).length;
      setPageIndex(Math.max(0, Math.ceil(nextIncludedCount / SUBJECTS_PER_A4_PAGE) - 1));
      return next;
    });
    setNewSubject('');
    setNewGrade('');
    setNewTeacher('');
    setShowAddForm(false);
    flashNotice('تمت إضافة الملصق الجديد (أصل + بديل) بنجاح.');
  };

  const handleResyncFromSchedule = () => {
    setItems((prev) => mergeWithSchedule(prev, defaultItems));
    flashNotice('تم تحديث القائمة من الجدول والمعلمين مع الاحتفاظ بالتعديلات والملصقات المضافة.');
  };

  const handleToggleAllIncluded = (val: boolean) => {
    setItems((prev) => prev.map((it) => ({ ...it, included: val })));
  };

  const jumpToItemPage = (itemId: string) => {
    const idx = includedItems.findIndex((x) => x.id === itemId);
    if (idx >= 0) {
      setPageIndex(Math.floor(idx / SUBJECTS_PER_A4_PAGE));
    }
  };

  const handleExportPdf = async () => {
    if (includedItems.length === 0 || exporting || printing) return;
    setExporting(true);
    setLocalError(null);
    setProgress({ current: 0, total: totalPages });
    try {
      const result = await exportEnvelopeStickersPdf(
        includedItems,
        renderOptions,
        (current, total) => setProgress({ current, total })
      );
      onSuccess?.(
        `تم تصدير ملف PDF بمقاس A4 بنجاح (${result.subjectsCount} مادة — ${result.pagesCount} صفحة).`
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر تصدير ملف PDF');
    } finally {
      setExporting(false);
      setProgress(null);
    }
  };

  const handleDirectPrint = async () => {
    if (includedItems.length === 0 || exporting || printing) return;
    setPrinting(true);
    setLocalError(null);
    setProgress({ current: 0, total: totalPages });
    try {
      const templates = await loadEnvelopeStickerTemplates();
      const offscreen = document.createElement('canvas');
      const pageDataUrls: string[] = [];

      for (let p = 0; p < totalPages; p++) {
        const slice = includedItems.slice(
          p * SUBJECTS_PER_A4_PAGE,
          p * SUBJECTS_PER_A4_PAGE + SUBJECTS_PER_A4_PAGE
        );
        await renderEnvelopeStickerA4PageCanvas(offscreen, slice, renderOptions, 2200, templates);
        pageDataUrls.push(offscreen.toDataURL('image/jpeg', 0.94));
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

      const pagesHtml = pageDataUrls
        .map(
          (url) =>
            `<div class="sheet"><img src="${url}" alt="ملصق مظروف الأسئلة" /></div>`
        )
        .join('');

      doc.open();
      doc.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>ملصقات مظاريف الأسئلة (أصل وبديل)</title>
  <style>
    @page { size: A4 landscape; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: #fff; }
    .sheet {
      width: ${STICKER_SHEET_WIDTH_MM}mm;
      height: ${STICKER_SHEET_HEIGHT_MM}mm;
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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="envelope-stickers-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting && !printing) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[1320px] max-h-[95vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Datalists for quick autocomplete */}
        <datalist id="envelope-sticker-teachers-list">
          {teacherNames.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <datalist id="envelope-sticker-grades-list">
          {COMMON_GRADE_SUGGESTIONS.map((grade) => (
            <option key={grade} value={grade} />
          ))}
        </datalist>

        {/* Top Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0A2A66] text-white flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="envelope-stickers-modal-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                ملصق مظروف الأسئلة (أصل وبديل — A4)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                <span>
                  <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                    {includedItems.length}
                  </strong>{' '}
                  مادة محددة ({includedItems.length * 2} ملصق: أصل + بديل)
                </span>
                <span>·</span>
                <span>
                  <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                    {totalPages}
                  </strong>{' '}
                  صفحة A4 أفقي (مادتان في كل صفحة)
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

        {/* Body: Right Controls & Editable List + Left Live A4 Preview */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Right Panel: General Settings + Add Form + Editable Items List */}
          <div className="w-full lg:w-[440px] shrink-0 border-b lg:border-b-0 lg:border-l border-slate-200 dark:border-slate-800 flex flex-col min-h-0 max-h-[45vh] lg:max-h-none">
            {/* Fixed Top Settings */}
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-slate-950/50 shrink-0">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    الفصل الدراسي
                  </label>
                  <input
                    type="text"
                    value={prefs.semester}
                    onChange={(e) => setPrefs((p) => ({ ...p, semester: e.target.value }))}
                    placeholder="مثال: الثاني"
                      className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/25 focus:border-[#0A2A66]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    العام الدراسي
                  </label>
                  <input
                    type="text"
                    value={prefs.academicYear}
                    onChange={(e) => setPrefs((p) => ({ ...p, academicYear: e.target.value }))}
                    placeholder="مثال: 1448 هـ"
                    className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/25 focus:border-[#0A2A66]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={prefs.showCutGuides}
                    onChange={(e) =>
                      setPrefs((p) => ({ ...p, showCutGuides: e.target.checked }))
                    }
                    className="w-4 h-4 rounded border-slate-300 accent-[#0A2A66] cursor-pointer"
                  />
                  خطوط القص بين الملصقات
                </label>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleResyncFromSchedule}
                    title="تحديث القائمة من الجدول والمعلمين"
                    className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    مزامنة الجدول
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddForm((v) => !v)}
                    className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    إضافة ملصق جديد
                  </button>
                </div>
              </div>

              {/* Add New Sticker Form */}
              {showAddForm && (
                <form
                  onSubmit={handleAddNewSticker}
                  className="p-3 rounded-xl border border-[#0A2A66]/20 dark:border-[#3A60A8]/40 bg-[#EEF2F9]/80 dark:bg-[#16346B]/30 space-y-2.5"
                >
                  <p className="text-xs font-bold text-[#0A2A66] dark:text-slate-100">
                    إضافة ملصق جديد (أصل يمين + بديل يسار)
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={newSubject}
                      onChange={(e) => setNewSubject(e.target.value)}
                      placeholder="اسم المادة (مثال: الرياضيات)"
                      className="h-8 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="text"
                      list="envelope-sticker-grades-list"
                      value={newGrade}
                      onChange={(e) => setNewGrade(e.target.value)}
                      placeholder="الصف (مثال: الصف الرابع)"
                      className="h-8 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <input
                    type="text"
                    list="envelope-sticker-teachers-list"
                    value={newTeacher}
                    onChange={(e) => setNewTeacher(e.target.value)}
                    placeholder="اسم المعلم (اختر من القائمة أو اكتب الاسم)"
                    className="w-full h-8 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddForm(false)}
                      className="h-8 px-3 text-xs font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg transition-colors cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 h-8 px-3 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg transition-colors cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      إضافة للقائمة
                    </button>
                  </div>
                </form>
              )}

              {inlineNotice && (
                <div className="px-2.5 py-1.5 rounded-lg bg-[#EEF2F9] dark:bg-[#16346B]/40 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 text-[11px] font-semibold text-[#0A2A66] dark:text-slate-100">
                  {inlineNotice}
                </div>
              )}

              {localError && (
                <div className="px-2.5 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-[11px] font-semibold text-red-700 dark:text-red-300">
                  {localError}
                </div>
              )}
            </div>

            {/* Selection Summary Bar */}
            <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
              <span>
                المواد والملصقات ({items.length}) — اضغط على أي مادة لتعديل اسم المعلم
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleAllIncluded(true)}
                  className="font-semibold text-[#0A2A66] dark:text-[#8FB0EC] hover:underline cursor-pointer"
                >
                  تحديد الكل
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => handleToggleAllIncluded(false)}
                  className="font-semibold text-slate-500 hover:underline cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </div>

            {/* Scrollable Editable Items List */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              {items.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
                  <p>لا توجد ملصقات حالياً.</p>
                  <button
                    type="button"
                    onClick={() => setShowAddForm(true)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    إضافة ملصق جديد
                  </button>
                </div>
              ) : (
                items.map((item, idx) => {
                  const incPos = includedItems.findIndex((x) => x.id === item.id);
                  const assignedPage =
                    incPos >= 0 ? Math.floor(incPos / SUBJECTS_PER_A4_PAGE) + 1 : null;
                  const isOnCurrentPage = assignedPage === pageIndex + 1;

                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        if (item.included) jumpToItemPage(item.id);
                      }}
                      className={`p-2.5 rounded-xl border transition-colors space-y-2 ${
                        !item.included
                          ? 'border-slate-200/70 dark:border-slate-800/70 bg-slate-50/60 dark:bg-slate-950/30 opacity-60'
                          : isOnCurrentPage
                            ? 'border-[#0A2A66]/45 dark:border-[#3A60A8] bg-[#EEF2F9]/75 dark:bg-[#16346B]/30'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={item.included}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              handleUpdateItem(item.id, { included: e.target.checked })
                            }
                            aria-label={`تضمين ${item.subject}`}
                            className="w-4 h-4 rounded accent-[#0A2A66] cursor-pointer shrink-0"
                          />
                          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 font-mono">
                            #{idx + 1}
                          </span>
                          {assignedPage && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                              صفحة {assignedPage}
                            </span>
                          )}
                          {item.isCustom && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#E8EEF8] dark:bg-[#16346B]/60 text-[#0A2A66] dark:text-slate-200">
                              مضاف يدوياً
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteItem(item.id);
                          }}
                          title="حذف الملصق"
                          className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={item.subject}
                          onChange={(e) =>
                            handleUpdateItem(item.id, { subject: e.target.value })
                          }
                          placeholder="المادة"
                          aria-label="المادة"
                          className="h-8 px-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0A2A66]"
                        />
                        <input
                          type="text"
                          list="envelope-sticker-grades-list"
                          value={item.gradeLabel}
                          onChange={(e) =>
                            handleUpdateItem(item.id, { gradeLabel: e.target.value })
                          }
                          placeholder="الصف"
                          aria-label="الصف"
                          className="h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0A2A66]"
                        />
                      </div>

                      <input
                        type="text"
                        list="envelope-sticker-teachers-list"
                        value={item.teacherName}
                        onChange={(e) =>
                          handleUpdateItem(item.id, { teacherName: e.target.value })
                        }
                        placeholder="اسم المعلم (اختياري — اتركه فارغاً أو عدّله)"
                        aria-label="اسم المعلم"
                        className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0A2A66]"
                      />
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Left Main Stage: Live A4 Landscape Sheet Preview */}
          <div className="flex-1 min-w-0 bg-slate-100/90 dark:bg-slate-950/90 flex flex-col overflow-hidden">
            {/* Preview Toolbar */}
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  معاينة صفحة A4 أفقي
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  (يمين: الأصل · يسار: بديل)
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={pageIndex <= 0}
                  onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
                  aria-label="الصفحة السابقة"
                  className="p-1.5 rounded-lg border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 bg-[#E8EEF8] dark:bg-[#16346B]/60 text-[#0A2A66] dark:text-slate-100 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <span className="text-xs font-mono tabular-nums font-bold text-slate-700 dark:text-slate-200 px-2">
                  صفحة {includedItems.length === 0 ? 0 : pageIndex + 1} /{' '}
                  {includedItems.length === 0 ? 0 : totalPages}
                </span>
                <button
                  type="button"
                  disabled={pageIndex >= totalPages - 1}
                  onClick={() => setPageIndex((p) => Math.min(totalPages - 1, p + 1))}
                  aria-label="الصفحة التالية"
                  className="p-1.5 rounded-lg border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 bg-[#E8EEF8] dark:bg-[#16346B]/60 text-[#0A2A66] dark:text-slate-100 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Canvas Container */}
            <div className="flex-1 overflow-auto p-4 sm:p-6 flex items-center justify-center">
              {includedItems.length === 0 ? (
                <div className="text-center text-sm text-slate-500 dark:text-slate-400">
                  قم بتحديد مادة واحدة على الأقل أو إضافة ملصق جديد لعرض المعاينة.
                </div>
              ) : (
                <div className="w-full max-w-[820px] bg-white rounded-xl shadow-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                  <canvas
                    ref={previewCanvasRef}
                    className="w-full h-auto block"
                    aria-label="معاينة صفحة ملصقات مظاريف الأسئلة A4"
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            مقاس الصفحة: <strong>A4 أفقي (297 × 210 مم)</strong> — كل صفحة تحتوي على مادتين (4 ملصقات: يمين الأصل ويسار البديل).
          </p>

          <div className="flex items-center gap-2">
            {progress && (
              <span className="text-xs font-semibold text-[#0A2A66] dark:text-[#8FB0EC] font-mono tabular-nums">
                جاري التجهيز ({progress.current} / {progress.total})...
              </span>
            )}

            <PagePreviewButton
              title="ملصق مظروف الأسئلة"
              disabled={includedItems.length === 0}
              render={(canvas) => renderEnvelopeStickerA4PageCanvas(canvas, currentPageSubjects, renderOptions, 2000)}
            />

            <button
              type="button"
              disabled={includedItems.length === 0 || exporting || printing}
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
              disabled={includedItems.length === 0 || exporting || printing}
              onClick={handleExportPdf}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-xl transition-colors cursor-pointer disabled:opacity-40"
            >
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              تصدير PDF ({totalPages} صفحة A4)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
