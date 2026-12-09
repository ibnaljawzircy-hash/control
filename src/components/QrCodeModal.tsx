import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, ExternalLink, Printer, X } from 'lucide-react';
import { Committee } from '../types/control';

interface QrCodeModalProps {
  committees: Committee[];
  mode: 'single' | 'all' | null;
  selectedCommittee?: Committee | null;
  onClose: () => void;
  onOpenTeacherScreen: (committeeId: string) => void;
}

export function getTeacherScreenUrl(committeeId: string): string {
  if (typeof window === 'undefined') return `/?teacher=${encodeURIComponent(committeeId)}`;
  return `${window.location.origin}/?teacher=${encodeURIComponent(committeeId)}`;
}

export function QrCodeModal({
  committees,
  mode,
  selectedCommittee,
  onClose,
  onOpenTeacherScreen,
}: QrCodeModalProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!mode) return null;
  const items =
    mode === 'single' ? (selectedCommittee ? [selectedCommittee] : []) : committees;

  if (items.length === 0) return null;

  const handleCopy = async (committeeId: string) => {
    try {
      await navigator.clipboard.writeText(getTeacherScreenUrl(committeeId));
      setCopiedId(committeeId);
      window.setTimeout(() => setCopiedId((prev) => (prev === committeeId ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/60 backdrop-blur-[2px] print:static print:bg-white print:p-0 print:block"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="باركود شاشة المعلم مشرف اللجنة"
    >
      <div
        className={`w-full ${
          mode === 'all' ? 'sm:max-w-5xl' : 'sm:max-w-md'
        } max-h-[92vh] rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden pb-safe print:max-w-none print:max-h-none print:border-0 print:rounded-none print:shadow-none print:bg-white`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0 print:hidden">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
        </div>

        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 print:hidden">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
              {mode === 'all'
                ? `باركود جميع القاعات (${items.length})`
                : `باركود ${items[0].name}${(items[0].room ?? '').trim() ? ` — ${(items[0].room ?? '').trim()}` : ''}`}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              امسح الباركود بكاميرا الجوال لفتح شاشة المعلم مشرف اللجنة مباشرة
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 text-xs font-bold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              طباعة
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable QR Content */}
        <div className="p-5 sm:p-6 overflow-y-auto print:overflow-visible print:p-4">
          <div
            className={
              mode === 'all'
                ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 print:grid-cols-2 print:gap-6'
                : 'flex flex-col items-center'
            }
          >
            {items.map((committee) => {
              const url = getTeacherScreenUrl(committee.id);
              return (
                <div
                  key={committee.id}
                  className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-5 flex flex-col items-center text-center break-inside-avoid print:bg-white print:border-slate-400 print:text-black"
                >
                  <p className="text-xs font-semibold text-red-700 dark:text-red-400 print:text-red-700">
                    شاشة المعلم مشرف اللجنة
                  </p>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1 print:text-black">
                    {committee.name}
                    {(committee.room ?? '').trim() ? ` · ${(committee.room ?? '').trim()}` : ''}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 print:text-slate-700">
                    {[(committee.floor ?? '').trim(), committee.proctorName, committee.subject]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>

                  {/* Scannable White QR Frame */}
                  <div className="my-4 p-3.5 bg-white rounded-xl border border-slate-200 shadow-xs">
                    <QRCodeSVG
                      value={url}
                      size={mode === 'all' ? 168 : 210}
                      level="M"
                      includeMargin={false}
                      bgColor="#ffffff"
                      fgColor="#0f172a"
                    />
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed max-w-[260px] print:text-slate-700">
                    امسح الباركود بالجوال للوصول الفوري إلى تحضير الطلاب، الخروج الاضطراري، والنداء العاجل للكنترول
                  </p>

                  {/* Interactive Actions (Hidden in Print) */}
                  <div className="mt-4 w-full flex items-center gap-2 print:hidden">
                    <button
                      type="button"
                      onClick={() => handleCopy(committee.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      {copiedId === committee.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>نسخ الرابط</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenTeacherScreen(committee.id);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 py-2 text-xs font-bold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      فتح الشاشة
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
