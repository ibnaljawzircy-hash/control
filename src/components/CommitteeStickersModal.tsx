import { PagePreviewButton } from './PagePreview';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Grid2x2,
  ImagePlus,
  Loader2,
  Printer,
  RectangleHorizontal,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { Committee } from '../types/control';
import {
  buildStickerItemsFromCommittees,
  exportCommitteesStickersPdf,
  loadImageElement,
  renderA4StickerPageCanvas,
  renderSingleStickerCanvas,
  STICKERS_PER_PAGE,
  StickerRenderOptions,
} from '../utils/stickerPdf';
import { loadRcjyLogoImage, RCJY_LOGO_URL } from '../utils/rcjyBrand';

const LOGO_STORAGE_KEY = 'control_room_sticker_logo_v1';
const TITLE_STORAGE_KEY = 'control_room_sticker_title_v1';
const PREFS_STORAGE_KEY = 'control_room_sticker_prefs_v1';

async function normalizeLogoForStorage(rawDataUrl: string): Promise<string> {
  const img = await loadImageElement(rawDataUrl);
  if (!img || img.naturalWidth === 0 || img.naturalHeight === 0) {
    return rawDataUrl;
  }
  const maxDim = 720;
  if (img.naturalWidth <= maxDim && img.naturalHeight <= maxDim && rawDataUrl.length < 350_000) {
    return rawDataUrl;
  }
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawDataUrl;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

interface CommitteeStickersModalProps {
  open: boolean;
  committees: Committee[];
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

export function CommitteeStickersModal({
  open,
  committees,
  onClose,
  onSuccess,
}: CommitteeStickersModalProps) {
  const [previewMode, setPreviewMode] = useState<'card' | 'sheet'>('card');
  const [selectedCommitteeId, setSelectedCommitteeId] = useState<string>('all');
  const [cardIndex, setCardIndex] = useState<number>(0);
  const [sheetPageIndex, setSheetPageIndex] = useState<number>(0);

  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(LOGO_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [headerTitle, setHeaderTitle] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem(TITLE_STORAGE_KEY)?.trim() || '';
      return saved === 'بطاقة مقعد اختبار' ? '' : saved;
    } catch {
      return '';
    }
  });
  const [showInnerBorder, setShowInnerBorder] = useState<boolean>(() => {
    try {
      const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { showInnerBorder?: boolean };
        if (typeof parsed.showInnerBorder === 'boolean') return parsed.showInnerBorder;
      }
    } catch {
      // ignore
    }
    return true;
  });
  const [showCutGuides, setShowCutGuides] = useState<boolean>(() => {
    try {
      const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { showCutGuides?: boolean };
        if (typeof parsed.showCutGuides === 'boolean') return parsed.showCutGuides;
      }
    } catch {
      // ignore
    }
    return false;
  });

  const [exporting, setExporting] = useState<boolean>(false);
  const [printing, setPrinting] = useState<boolean>(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const singleCardCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const a4SheetCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const sortedCommittees = useMemo(
    () => [...committees].sort((a, b) => a.number - b.number),
    [committees]
  );

  const stickerItems = useMemo(
    () => buildStickerItemsFromCommittees(sortedCommittees, selectedCommitteeId),
    [sortedCommittees, selectedCommitteeId]
  );

  const totalPages = Math.max(1, Math.ceil(stickerItems.length / STICKERS_PER_PAGE));

  // Keep indices within bounds when filter changes
  useEffect(() => {
    setCardIndex((prev) => (stickerItems.length === 0 ? 0 : Math.min(prev, stickerItems.length - 1)));
    setSheetPageIndex((prev) => Math.min(prev, Math.max(0, totalPages - 1)));
  }, [stickerItems.length, totalPages]);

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

  const renderOptions: StickerRenderOptions = useMemo(
    () => ({
      logoDataUrl,
      headerTitle,
      showInnerBorder,
      showCutGuides,
    }),
    [logoDataUrl, headerTitle, showInnerBorder, showCutGuides]
  );

  const currentItem = stickerItems[cardIndex] ?? null;
  const currentPageItems = useMemo(() => {
    const start = sheetPageIndex * STICKERS_PER_PAGE;
    return stickerItems.slice(start, start + STICKERS_PER_PAGE);
  }, [stickerItems, sheetPageIndex]);

  // Render live single-card preview canvas
  useEffect(() => {
    if (!open || previewMode !== 'card' || !currentItem || !singleCardCanvasRef.current) return;
    let cancelled = false;
    void (async () => {
      if (!singleCardCanvasRef.current || cancelled) return;
      await renderSingleStickerCanvas(singleCardCanvasRef.current, currentItem, renderOptions, 220);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, previewMode, currentItem, renderOptions]);

  // Render live A4 sheet (8 stickers) preview canvas
  useEffect(() => {
    if (!open || previewMode !== 'sheet' || !a4SheetCanvasRef.current) return;
    let cancelled = false;
    void (async () => {
      if (!a4SheetCanvasRef.current || cancelled) return;
      await renderA4StickerPageCanvas(a4SheetCanvasRef.current, currentPageItems, renderOptions, 130);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, previewMode, currentPageItems, renderOptions]);

  if (!open) return null;

  const persistAllSettings = (
    nextLogo: string | null = logoDataUrl,
    nextTitle: string = headerTitle,
    nextInnerBorder: boolean = showInnerBorder,
    nextCutGuides: boolean = showCutGuides,
    showFeedback = false
  ) => {
    try {
      if (nextLogo) {
        window.localStorage.setItem(LOGO_STORAGE_KEY, nextLogo);
      } else {
        window.localStorage.removeItem(LOGO_STORAGE_KEY);
      }
      if (nextTitle.trim()) {
        window.localStorage.setItem(TITLE_STORAGE_KEY, nextTitle);
      } else {
        window.localStorage.removeItem(TITLE_STORAGE_KEY);
      }
      window.localStorage.setItem(
        PREFS_STORAGE_KEY,
        JSON.stringify({
          showInnerBorder: nextInnerBorder,
          showCutGuides: nextCutGuides,
        })
      );
      if (showFeedback) {
        setLocalError(null);
        setSavedNotice('تم حفظ الشعار وإعدادات الاستكر بنجاح.');
        onSuccess?.('تم حفظ الشعار وإعدادات استكر اللجنة بنجاح.');
        window.setTimeout(() => setSavedNotice(null), 3500);
      }
    } catch {
      setLocalError('تعذر حفظ الشعار بسبب امتلاء مساحة التخزين؛ جرّب صورة أصغر حجماً.');
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLocalError(null);
    setSavedNotice(null);
    if (!file.type.startsWith('image/')) {
      setLocalError('يرجى اختيار ملف صورة صالح (PNG أو JPG أو WebP).');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : null;
      if (!result) return;
      void (async () => {
        const optimized = await normalizeLogoForStorage(result);
        setLogoDataUrl(optimized);
        persistAllSettings(optimized, headerTitle, showInnerBorder, showCutGuides, false);
      })();
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleRemoveLogo = () => {
    setLogoDataUrl(null);
    setSavedNotice(null);
    persistAllSettings(null, headerTitle, showInnerBorder, showCutGuides, false);
  };

  const handleTitleChange = (val: string) => {
    setHeaderTitle(val);
    setSavedNotice(null);
    persistAllSettings(logoDataUrl, val, showInnerBorder, showCutGuides, false);
  };

  const handleExportPdf = async () => {
    if (stickerItems.length === 0 || exporting) return;
    setExporting(true);
    setLocalError(null);
    setProgress({ current: 0, total: totalPages });
    try {
      const selectedCommittee =
        selectedCommitteeId !== 'all'
          ? sortedCommittees.find((c) => c.id === selectedCommitteeId)
          : null;
      const fileName = selectedCommittee
        ? `استكرات_لجنة_${selectedCommittee.number}.pdf`
        : 'استكرات_كامل_اللجان.pdf';

      const exportedPages = await exportCommitteesStickersPdf(
        stickerItems,
        renderOptions,
        (current, total) => setProgress({ current, total }),
        fileName
      );
      onSuccess?.(
        `تم تصدير ملف PDF بنجاح (${stickerItems.length} استكر · ${exportedPages} صفحة A4).`
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر تصدير ملف PDF');
    } finally {
      setExporting(false);
      setProgress(null);
    }
  };

  const handleDirectPrint = async () => {
    if (stickerItems.length === 0 || printing) return;
    setPrinting(true);
    setLocalError(null);
    setProgress({ current: 0, total: totalPages });
    try {
      const logoImg = renderOptions.logoDataUrl
        ? await loadImageElement(renderOptions.logoDataUrl)
        : await loadRcjyLogoImage();
      const offscreen = document.createElement('canvas');
      const pageDataUrls: string[] = [];

      for (let p = 0; p < totalPages; p++) {
        const start = p * STICKERS_PER_PAGE;
        const pageItems = stickerItems.slice(start, start + STICKERS_PER_PAGE);
        await renderA4StickerPageCanvas(offscreen, pageItems, renderOptions, 200, logoImg);
        pageDataUrls.push(offscreen.toDataURL('image/jpeg', 0.94));
        setProgress({ current: p + 1, total: totalPages });
        if ((p + 1) % 3 === 0) {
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

      const doc = iframe.contentWindow?.document;
      if (!doc) {
        document.body.removeChild(iframe);
        throw new Error('تعذر تهيئة نافذة الطباعة.');
      }

      const pagesHtml = pageDataUrls
        .map(
          (src) =>
            `<div class="a4-page"><img src="${src}" alt="" /></div>`
        )
        .join('');

      doc.open();
      doc.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>طباعة استكرات اللجان</title>
<style>
  @page { size: A4 portrait; margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; }
  .a4-page {
    width: 210mm;
    height: 297mm;
    margin: 0;
    padding: 0;
    page-break-after: always;
    break-after: page;
    overflow: hidden;
  }
  .a4-page:last-child { page-break-after: auto; break-after: auto; }
  .a4-page img { width: 210mm; height: 297mm; display: block; object-fit: fill; }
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
      }, 60_000);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر بدء الطباعة المباشرة');
    } finally {
      setPrinting(false);
      setProgress(null);
    }
  };

  const activeCommitteesCount =
    selectedCommitteeId === 'all'
      ? sortedCommittees.filter((c) => c.students.length > 0).length
      : stickerItems.length > 0
        ? 1
        : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting && !printing) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="stickers-modal-title"
        className="w-full max-w-6xl max-h-[94vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#0A2A66] text-white flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="stickers-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                معاينة وتصدير استكرات اللجان (A4)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                <strong className="font-mono text-slate-800 dark:text-slate-200">
                  {stickerItems.length}
                </strong>{' '}
                طالب ·{' '}
                <strong className="font-mono text-slate-800 dark:text-slate-200">
                  {activeCommitteesCount}
                </strong>{' '}
                لجنة ·{' '}
                <strong className="font-mono text-slate-800 dark:text-slate-200">
                  {stickerItems.length > 0 ? totalPages : 0}
                </strong>{' '}
                صفحة A4 (8 استكرات لكل صفحة)
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={exporting || printing}
            onClick={onClose}
            aria-label="إغلاق"
            className="p-2 rounded-lg text-[#0A2A66] dark:text-slate-200 bg-[#EEF2F9] dark:bg-[#16346B]/50 hover:bg-[#DFE8F6] dark:hover:bg-[#1D4285]/70 disabled:opacity-40 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          {/* Right Sidebar: Logo, Title, Scope, Spec */}
          <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-l border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4 bg-white dark:bg-slate-900">
            {/* Logo Uploader */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                شعار المدرسة / الاختبارات (صورة)
              </label>

              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={handleLogoUpload}
                className="hidden"
              />

              {logoDataUrl ? (
                <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-12 h-12 rounded-lg bg-white border border-slate-200 flex items-center justify-center p-1 shrink-0 overflow-hidden">
                      <img
                        src={logoDataUrl}
                        alt="الشعار"
                        className="max-w-full max-h-full object-contain"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        تم إضافة الشعار
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        يظهر تلقائياً أعلى كل استكر
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="px-2.5 py-1.5 text-[11px] font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg cursor-pointer"
                    >
                      تغيير
                    </button>
                    <button
                      type="button"
                      onClick={handleRemoveLogo}
                      title="إزالة الشعار"
                      className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-[#0A2A66]/20 dark:border-[#2C5299]/50 bg-[#EEF2F9]/70 dark:bg-[#0A2A66]/25">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-14 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center p-1 shrink-0 overflow-hidden">
                      <img
                        src={RCJY_LOGO_URL}
                        alt="شعار الهيئة الملكية للجبيل وينبع"
                        className="max-w-full max-h-full object-contain"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0A2A66] dark:text-slate-100">
                        شعار الهيئة الملكية (الافتراضي)
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        مُفعّل تلقائياً أعلى كل استكر
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg cursor-pointer shrink-0"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    تخصيص
                  </button>
                </div>
              )}
            </div>

            {/* Optional Header Title */}
            <div className="space-y-1.5">
              <label
                htmlFor="sticker-header-title"
                className="block text-xs font-bold text-slate-800 dark:text-slate-200"
              >
                العنوان أعلى الاستكر (اختياري)
              </label>
              <input
                id="sticker-header-title"
                type="text"
                value={headerTitle}
                onChange={(e) => handleTitleChange(e.target.value)}
                placeholder="اتركه فارغاً أو اكتب اسم المدرسة (اختياري)"
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/25 focus:border-[#0A2A66]"
              />
            </div>

            {/* Scope Filter */}
            <div className="space-y-1.5">
              <label
                htmlFor="sticker-committee-scope"
                className="block text-xs font-bold text-slate-800 dark:text-slate-200"
              >
                نطاق التصدير
              </label>
              <select
                id="sticker-committee-scope"
                value={selectedCommitteeId}
                onChange={(e) => {
                  setSelectedCommitteeId(e.target.value);
                  setCardIndex(0);
                  setSheetPageIndex(0);
                }}
                className="w-full h-9 px-3 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/25 focus:border-[#0A2A66]"
              >
                <option value="all">
                  كامل اللجان ({sortedCommittees.length} لجنة —{' '}
                  {sortedCommittees.reduce((acc, c) => acc + c.students.length, 0)} طالب)
                </option>
                {sortedCommittees.map((c) => (
                  <option key={c.id} value={c.id}>
                    لجنة {c.number} ({c.students.length} طالب)
                  </option>
                ))}
              </select>
            </div>

            {/* Display Options */}
            <div className="space-y-2 pt-1">
              <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 cursor-pointer">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  إطار داخلي حول البيانات (داخل منطقة الأمان)
                </span>
                <input
                  type="checkbox"
                  checked={showInnerBorder}
                  onChange={(e) => {
                    setShowInnerBorder(e.target.checked);
                    persistAllSettings(logoDataUrl, headerTitle, e.target.checked, showCutGuides, false);
                  }}
                  className="w-4 h-4 accent-[#0A2A66] rounded cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 cursor-pointer">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  خطوط قص خارجية خفيفة (10.14 × 7.4 سم)
                </span>
                <input
                  type="checkbox"
                  checked={showCutGuides}
                  onChange={(e) => {
                    setShowCutGuides(e.target.checked);
                    persistAllSettings(logoDataUrl, headerTitle, showInnerBorder, e.target.checked, false);
                  }}
                  className="w-4 h-4 accent-[#0A2A66] rounded cursor-pointer"
                />
              </label>

              <button
                type="button"
                onClick={() =>
                  persistAllSettings(logoDataUrl, headerTitle, showInnerBorder, showCutGuides, true)
                }
                className="w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-2 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] active:scale-[0.99] rounded-lg transition-colors cursor-pointer"
              >
                {savedNotice ? (
                  <>
                    <Check className="w-4 h-4" />
                    تم حفظ الشعار والإعدادات
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    حفظ الشعار والإعدادات
                  </>
                )}
              </button>
            </div>

            {/* Exact Print Dimensions Spec */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-1.5 text-[11px] text-slate-600 dark:text-slate-400">
              <div className="font-bold text-slate-800 dark:text-slate-200">
                مواصفات الطباعة المضبوطة تلقائياً:
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1 tabular-nums">
                <span>• مقاس الورق: A4 طولي</span>
                <span>• الهوامش: 0 (بدون هوامش)</span>
                <span>• التقسيم: 8 مربعات (2×4)</span>
                <span>• مقاس المربع: 10.14×7.4 سم</span>
              </div>
              <div className="text-[10.5px] text-slate-500 dark:text-slate-400 pt-0.5">
                البيانات متمركزة داخل منتصف كل مربع بهامش أمان داخلي لحماية النصوص من هوامش الطابعة.
              </div>
            </div>

            {localError && (
              <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-700 dark:text-red-300">
                {localError}
              </div>
            )}
          </div>

          {/* Left/Main Preview Area */}
          <div className="lg:col-span-8 p-4 sm:p-5 bg-slate-100/90 dark:bg-slate-950/80 flex flex-col items-center justify-between gap-4">
            {/* Preview Mode Switcher + Navigator */}
            <div className="w-full flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-[#0A2A66]/15 dark:border-slate-800 bg-[#EEF2F9] dark:bg-slate-900 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setPreviewMode('card')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold transition-colors cursor-pointer ${
                    previewMode === 'card'
                      ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white'
                      : 'text-[#0A2A66] dark:text-slate-200 hover:bg-[#DFE8F6] dark:hover:bg-[#16346B]/50'
                  }`}
                >
                  <RectangleHorizontal className="w-3.5 h-3.5" />
                  معاينة الكرت (مكبر)
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('sheet')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold transition-colors cursor-pointer ${
                    previewMode === 'sheet'
                      ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white'
                      : 'text-[#0A2A66] dark:text-slate-200 hover:bg-[#DFE8F6] dark:hover:bg-[#16346B]/50'
                  }`}
                >
                  <Grid2x2 className="w-3.5 h-3.5" />
                  معاينة صفحة A4 (8 استكرات)
                </button>
              </div>

              {stickerItems.length > 0 && previewMode === 'card' && (
                <div className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-[#0A2A66]/15 dark:border-slate-800 rounded-lg px-2 py-1 text-xs">
                  <button
                    type="button"
                    disabled={cardIndex <= 0}
                    onClick={() => setCardIndex((i) => Math.max(0, i - 1))}
                    className="p-1 rounded text-[#0A2A66] dark:text-slate-200 bg-[#EEF2F9] dark:bg-[#16346B]/50 hover:bg-[#DFE8F6] dark:hover:bg-[#1D4285]/70 disabled:opacity-35 cursor-pointer"
                    title="الطالب السابق"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 px-1.5 tabular-nums">
                    طالب {cardIndex + 1} / {stickerItems.length}
                  </span>
                  <button
                    type="button"
                    disabled={cardIndex >= stickerItems.length - 1}
                    onClick={() => setCardIndex((i) => Math.min(stickerItems.length - 1, i + 1))}
                    className="p-1 rounded text-[#0A2A66] dark:text-slate-200 bg-[#EEF2F9] dark:bg-[#16346B]/50 hover:bg-[#DFE8F6] dark:hover:bg-[#1D4285]/70 disabled:opacity-35 cursor-pointer"
                    title="الطالب التالي"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              )}

              {stickerItems.length > 0 && previewMode === 'sheet' && (
                <div className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-[#0A2A66]/15 dark:border-slate-800 rounded-lg px-2 py-1 text-xs">
                  <button
                    type="button"
                    disabled={sheetPageIndex <= 0}
                    onClick={() => setSheetPageIndex((p) => Math.max(0, p - 1))}
                    className="p-1 rounded text-[#0A2A66] dark:text-slate-200 bg-[#EEF2F9] dark:bg-[#16346B]/50 hover:bg-[#DFE8F6] dark:hover:bg-[#1D4285]/70 disabled:opacity-35 cursor-pointer"
                    title="الصفحة السابقة"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 px-1.5 tabular-nums">
                    صفحة {sheetPageIndex + 1} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={sheetPageIndex >= totalPages - 1}
                    onClick={() => setSheetPageIndex((p) => Math.min(totalPages - 1, p + 1))}
                    className="p-1 rounded text-[#0A2A66] dark:text-slate-200 bg-[#EEF2F9] dark:bg-[#16346B]/50 hover:bg-[#DFE8F6] dark:hover:bg-[#1D4285]/70 disabled:opacity-35 cursor-pointer"
                    title="الصفحة التالية"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {/* Canvas Preview Stage */}
            <div className="flex-1 w-full flex flex-col items-center justify-center min-h-[340px]">
              {stickerItems.length === 0 ? (
                <div className="text-center p-8 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-500 dark:text-slate-400">
                  لا يوجد طلاب في اللجان المختارة حالياً. قم باستيراد اللجان أو توزيع الطلاب أولاً.
                </div>
              ) : previewMode === 'card' ? (
                <div className="flex flex-col items-center gap-2.5 w-full">
                  <div className="relative bg-white rounded-xl shadow-lg border border-slate-300/90 p-2 sm:p-3 max-w-[520px] w-full">
                    <div className="relative border border-dashed border-[#0A2A66]/35 rounded-md overflow-hidden">
                      <canvas
                        ref={singleCardCanvasRef}
                        className="w-full h-auto block"
                      />
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    مقاس الاستكر الفعلي: <strong className="font-mono text-slate-700 dark:text-slate-200">10.14 × 7.4 سم</strong> — الحد المتقطع الكحلي يوضح حدود القص الفعلية للاستكر فقط (لا يُطبع إلا عند تفعيل خطوط القص)
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2 w-full">
                  <div className="bg-white shadow-xl border border-slate-300 rounded-sm overflow-hidden max-w-[430px] w-full">
                    <canvas
                      ref={a4SheetCanvasRef}
                      className="w-full h-auto block"
                    />
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    معاينة صفحة A4 كاملة بدون هوامش (21 × 29.7 سم · عمودان × 4 صفوف = 8 استكرات)
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70">
          <div className="text-xs text-slate-600 dark:text-slate-400 min-h-[20px] flex items-center gap-2">
            {progress ? (
              <>
                <Loader2 className="w-4 h-4 text-[#0A2A66] dark:text-slate-200 animate-spin shrink-0" />
                <span className="font-semibold text-[#0A2A66] dark:text-slate-200 tabular-nums">
                  جاري تجهيز صفحة {progress.current} من {progress.total}...
                </span>
              </>
            ) : (
              <span>
                يُصدّر ملف PDF جاهز للطباعة مباشرة بمقاس A4 وبدون هوامش (اختر «الحجم الفعلي / Actual Size» في الطابعة).
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PagePreviewButton
              title="استكرات اللجان"
              disabled={currentPageItems.length === 0}
              render={(canvas) => renderA4StickerPageCanvas(canvas, currentPageItems, renderOptions, 170)}
            />

            <button
              type="button"
              disabled={stickerItems.length === 0 || exporting || printing}
              onClick={handleDirectPrint}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/70 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285] disabled:opacity-45 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              طباعة مباشرة
            </button>

            <button
              type="button"
              disabled={stickerItems.length === 0 || exporting || printing}
              onClick={handleExportPdf}
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] active:scale-[0.99] disabled:opacity-45 rounded-lg shadow-xs cursor-pointer whitespace-nowrap"
            >
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {selectedCommitteeId === 'all'
                ? 'تصدير PDF لكامل اللجان'
                : 'تصدير PDF للجنة المختارة'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
