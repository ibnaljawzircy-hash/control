import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  RotateCcw,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import { toLatinDigits } from '../utils/digits';
import {
  BrandFontStatus,
  getBrandFontStatus,
  removeBrandFont,
  saveBrandFontFile,
  saveBrandFontFilesAuto,
  subscribeBrandFontChange,
} from '../utils/brandFont';
import { formatActionError } from '../utils/errorFormat';

interface BrandFontModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function BrandFontModal({ open, onClose, onSuccess }: BrandFontModalProps) {
  const [status, setStatus] = useState<BrandFontStatus>(() => getBrandFontStatus());
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);

  const regularInputRef = useRef<HTMLInputElement | null>(null);
  const boldInputRef = useRef<HTMLInputElement | null>(null);
  const quickMultiInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setStatus(getBrandFontStatus());
    return subscribeBrandFontChange(() => {
      setStatus(getBrandFontStatus());
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setLocalSuccess(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const handleUploadSlot = async (
    slot: 'regular' | 'bold',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setErrorMsg(null);
    setLocalSuccess(null);
    try {
      const next = await saveBrandFontFile(slot, file);
      setStatus(next);
      const msg =
        slot === 'regular'
          ? `تم حفظ واعتماد خط الهوية العادي (${file.name}) على جميع الأجهزة والنماذج.`
          : `تم حفظ واعتماد خط الهوية العريض (${file.name}) على جميع الأجهزة والنماذج.`;
      setLocalSuccess(msg);
      onSuccess?.(msg);
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر تحميل وحفظ ملف الخط.'));
    } finally {
      setBusy(false);
    }
  };

  const handleQuickMultiUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const picked = Array.from(files);
    e.target.value = '';
    setBusy(true);
    setErrorMsg(null);
    setLocalSuccess(null);
    try {
      const next = await saveBrandFontFilesAuto(picked);
      setStatus(next);
      const msg =
        picked.length > 1
          ? 'تم حفظ واعتماد خط الهوية (العادي والعريض) على جميع الأجهزة والنماذج المصدّرة.'
          : `تم حفظ واعتماد خط الهوية (${picked[0].name}) على جميع الأجهزة والنماذج المصدّرة.`;
      setLocalSuccess(msg);
      onSuccess?.(msg);
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر تحميل وحفظ ملف الخط.'));
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (slot: 'regular' | 'bold' | 'all') => {
    setBusy(true);
    setErrorMsg(null);
    setLocalSuccess(null);
    try {
      const next = await removeBrandFont(slot);
      setStatus(next);
      const msg =
        slot === 'all'
          ? 'تمت استعادة الخط الافتراضي للمنصة على جميع الأجهزة.'
          : slot === 'regular'
            ? 'تمت إزالة ملف الخط العادي من جميع الأجهزة.'
            : 'تمت إزالة ملف الخط العريض من جميع الأجهزة.';
      setLocalSuccess(msg);
      onSuccess?.(msg);
    } catch (err) {
      setErrorMsg(formatActionError(err, 'تعذر إزالة الخط.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="brand-font-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="brand-font-modal-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2"
            >
              <Type className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0" />
              خط الهوية الرسمية للموقع والنماذج
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              يدعم ملفات OpenType (.otf) وTrueType (.ttf) وWOFF2 — يُحفظ سحابياً ويُطبّق تلقائياً على جميع الأجهزة والنماذج المصدّرة.
            </p>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="إغلاق"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Quick Upload CTA */}
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-950/50 p-4 text-center space-y-2.5">
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              اختر ملف خط الهوية (<span className="font-mono">.otf</span> أو{' '}
              <span className="font-mono">.ttf</span>) — يمكنك اختيار ملف واحد أو ملفين معاً (العادي والعريض).
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => quickMultiInputRef.current?.click()}
                className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                رفع ملف خط الهوية (.otf / .ttf)
              </button>
              {status.active && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRemove('all')}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  استعادة الخط الافتراضي
                </button>
              )}
            </div>
            <input
              ref={quickMultiInputRef}
              type="file"
              accept=".otf,.ttf,.woff,.woff2,font/otf,font/ttf,font/woff,font/woff2"
              multiple
              onChange={handleQuickMultiUpload}
              className="hidden"
            />
          </div>

          {/* Individual Weight Slots (Regular & Optional Bold) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Regular Slot */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  الخط الأساسي (Regular)
                </span>
                {status.regular && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRemove('regular')}
                    aria-label="حذف الخط الأساسي"
                    className="p-1 rounded text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {status.regular ? (
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400 space-y-0.5">
                  <p className="font-semibold truncate" dir="ltr" title={status.regular.fileName}>
                    {status.regular.fileName}
                  </p>
                  <p className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {formatBytes(status.regular.size)}
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  لم يُرفع بعد — يُستخدم للنصوص والعناوين
                </p>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => regularInputRef.current?.click()}
                className="w-full min-h-[34px] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {status.regular ? 'تغيير ملف Regular' : 'اختيار ملف Regular'}
              </button>
              <input
                ref={regularInputRef}
                type="file"
                accept=".otf,.ttf,.woff,.woff2,font/otf,font/ttf,font/woff,font/woff2"
                onChange={(e) => handleUploadSlot('regular', e)}
                className="hidden"
              />
            </div>

            {/* Bold Slot */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  الخط العريض (Bold · اختياري)
                </span>
                {status.bold && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRemove('bold')}
                    aria-label="حذف الخط العريض"
                    className="p-1 rounded text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {status.bold ? (
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400 space-y-0.5">
                  <p className="font-semibold truncate" dir="ltr" title={status.bold.fileName}>
                    {status.bold.fileName}
                  </p>
                  <p className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {formatBytes(status.bold.size)}
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  اختياري — يعطي دقة أعلى للعناوين والنماذج
                </p>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => boldInputRef.current?.click()}
                className="w-full min-h-[34px] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {status.bold ? 'تغيير ملف Bold' : 'اختيار ملف Bold'}
              </button>
              <input
                ref={boldInputRef}
                type="file"
                accept=".otf,.ttf,.woff,.woff2,font/otf,font/ttf,font/woff,font/woff2"
                onChange={(e) => handleUploadSlot('bold', e)}
                className="hidden"
              />
            </div>
          </div>

          {/* Feedback */}
          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs font-semibold text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}
          {localSuccess && (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{localSuccess}</span>
            </div>
          )}

          {/* Live Typography Preview */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>معاينة حية للخط الحالي</span>
              <span>{status.active ? 'خط الهوية المخصص مُفعّل' : 'الخط الافتراضي'}</span>
            </div>
            <p className="text-lg font-bold text-slate-900 dark:text-white">
              مدرسة ابن الجوزي للموهوبين — كنترول الاختبارات
            </p>
            <p className="text-sm font-normal text-slate-700 dark:text-slate-300">
              المادة: الرياضيات · الصف الرابع · الأحد · الفترة الأولى ({toLatinDigits('27/7/1448 هـ')})
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            يُحفظ الخط في السحابة تلقائياً ويُطبّق على جميع الأجهزة (الكمبيوتر والجوال وشاشات اللجان).
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[38px] px-4 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}
