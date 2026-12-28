import { PagePreviewButton } from './PagePreview';
import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, Download, ExternalLink, Loader2, Printer, RefreshCw, X } from 'lucide-react';
import { Committee } from '../types/control';
import {
  COMMITTEE_QR_TEMPLATE_URL,
  exportCommitteesQrPdf,
  printCommitteesQrSheets,
  renderCommitteeQrPosterCanvas,
} from '../utils/committeeQrPdf';
import { toLatinDigits } from '../utils/digits';
import { copyTextToClipboard } from '../utils/clipboard';
import { buildTeacherUrl, fetchCommitteeTokens, rotateCommitteeToken } from '../utils/accessLinks';
import { isSupabaseConfigured } from '../supabase';

interface QrCodeModalProps {
  committees: Committee[];
  mode: 'single' | 'all' | null;
  selectedCommittee?: Committee | null;
  onClose: () => void;
  onOpenTeacherScreen: (committeeId: string) => void;
}

export function QrCodeModal({
  committees,
  mode,
  selectedCommittee,
  onClose,
  onOpenTeacherScreen,
}: QrCodeModalProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const svgRefs = useRef<Record<string, SVGSVGElement | null>>({});

  const [tokens, setTokens] = useState<Record<string, string> | null>(null);
  const [confirmRotateId, setConfirmRotateId] = useState<string | null>(null);

  useEffect(() => {
    if (!mode) return;
    let cancelled = false;
    setTokens(null);
    setConfirmRotateId(null);
    fetchCommitteeTokens()
      .then((t) => {
        if (!cancelled) setTokens(t);
      })
      .catch(() => {
        if (!cancelled) setActionError('تعذر تحميل رموز الباركود. أغلق النافذة وحاول مرة أخرى.');
      });
    return () => {
      cancelled = true;
    };
  }, [mode]);

  const getUrl = (committeeId: string) => buildTeacherUrl(committeeId, tokens?.[committeeId]);
  const hasToken = (committeeId: string) =>
    !isSupabaseConfigured || Boolean(tokens?.[committeeId]);

  const handleRotate = async (committeeId: string) => {
    if (confirmRotateId !== committeeId) {
      setConfirmRotateId(committeeId);
      return;
    }
    setConfirmRotateId(null);
    try {
      const token = await rotateCommitteeToken(committeeId);
      setTokens((prev) => ({ ...(prev ?? {}), [committeeId]: token }));
      setActionError(null);
    } catch {
      setActionError('تعذر تجديد الباركود.');
    }
  };

  if (!mode) return null;
  const items =
    mode === 'single' ? (selectedCommittee ? [selectedCommittee] : []) : committees;

  if (items.length === 0) return null;

  const isBusy = exporting || printing;

  const collectPrintableItems = (targetList: Committee[]) => {
    const collected: Array<{ committee: Committee; svgEl: SVGSVGElement }> = [];
    for (const committee of targetList) {
      const svgEl = svgRefs.current[committee.id];
      if (svgEl) {
        collected.push({ committee, svgEl });
      }
    }
    return collected;
  };

  const handleCopy = async (committeeId: string) => {
    const ok = await copyTextToClipboard(getUrl(committeeId));
    if (ok) {
      setActionError(null);
      setCopiedId(committeeId);
      window.setTimeout(() => setCopiedId((prev) => (prev === committeeId ? null : prev)), 2000);
    } else {
      setActionError('تعذر نسخ الرابط تلقائياً، يمكنك فتح الشاشة مباشرة.');
    }
  };

  const handleExportPdf = async (singleCommittee?: Committee) => {
    if (isBusy) return;
    const targetList = singleCommittee ? [singleCommittee] : items;
    const printable = collectPrintableItems(targetList);
    if (printable.length === 0) return;

    setExporting(true);
    setActionError(null);
    setProgress({ current: 0, total: printable.length });
    try {
      const fileName =
        printable.length === 1
          ? `باركود_لجنة_${toLatinDigits(String(printable[0].committee.number))}.pdf`
          : `باركود_جميع_اللجان_${printable.length}.pdf`;
      await exportCommitteesQrPdf(printable, fileName, (current, total) =>
        setProgress({ current, total })
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر تصدير ملف PDF');
    } finally {
      setExporting(false);
      setProgress(null);
    }
  };

  const handlePrint = async (singleCommittee?: Committee) => {
    if (isBusy) return;
    const targetList = singleCommittee ? [singleCommittee] : items;
    const printable = collectPrintableItems(targetList);
    if (printable.length === 0) return;

    setPrinting(true);
    setActionError(null);
    setProgress({ current: 0, total: printable.length });
    try {
      await printCommitteesQrSheets(printable, (current, total) =>
        setProgress({ current, total })
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر تجهيز الصفحات للطباعة');
    } finally {
      setPrinting(false);
      setProgress(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/60 backdrop-blur-[2px] print:hidden"
      onClick={() => {
        if (!isBusy) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="باركود شاشة المعلم مشرف اللجنة"
    >
      <div
        className={`w-full ${
          mode === 'all' ? 'sm:max-w-5xl' : 'sm:max-w-lg'
        } max-h-[94vh] rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden pb-safe shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
        </div>

        {/* Header (no teacher name shown in QR print modal) */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
              {mode === 'all'
                ? `باركود جميع القاعات (${items.length})`
                : `باركود ${items[0].name}${(items[0].room ?? '').trim() ? ` — ${(items[0].room ?? '').trim()}` : ''}`}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              النموذج الرسمي لطباعة الباركود (بدون اسم المعلم) — جاهز للطباعة أو التصدير بصيغة PDF
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleExportPdf()}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
            >
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>
                {exporting && progress
                  ? `PDF (${progress.current}/${progress.total})`
                  : 'تصدير PDF'}
              </span>
            </button>
            <PagePreviewButton
              title="باركود قاعات اللجان"
              disabled={isBusy || !hasToken(items[0].id)}
              render={(canvas) => {
                const [first] = collectPrintableItems(items.slice(0, 1));
                if (!first) throw new Error('QR not ready');
                return renderCommitteeQrPosterCanvas(canvas, first.committee, first.svgEl);
              }}
            />

            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handlePrint()}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/70 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285] disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
            >
              {printing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Printer className="w-4 h-4" />
              )}
              <span>
                {printing && progress
                  ? `تجهيز (${progress.current}/${progress.total})`
                  : 'طباعة'}
              </span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={onClose}
              aria-label="إغلاق"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[#0A2A66] dark:text-slate-200 bg-[#EEF2F9] dark:bg-[#16346B]/50 hover:bg-[#DFE8F6] dark:hover:bg-[#1D4285]/70 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {actionError && (
          <div className="mx-5 sm:mx-6 mt-3 px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-800 dark:text-red-300">
            {actionError}
          </div>
        )}

        {/* Official RCJY QR Poster Preview Grid / Single */}
        <div className="p-4 sm:p-6 overflow-y-auto bg-slate-100/80 dark:bg-slate-950/70">
          <div
            className={
              mode === 'all'
                ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5'
                : 'flex flex-col items-center'
            }
          >
            {items.map((committee) => {
              const url = getUrl(committee.id);
              const numberText = toLatinDigits(String(committee.number));
              const locationLine = [(committee.room ?? '').trim(), (committee.floor ?? '').trim()]
                .filter(Boolean)
                .join(' · ');

              return (
                <div
                  key={committee.id}
                  className={`w-full ${
                    mode === 'single' ? 'max-w-[390px]' : ''
                  } flex flex-col gap-2.5`}
                >
                  {/* Official RCJY A4 Poster Card (exact replica of attached PDF with centered QR) */}
                  <div className="@container relative w-full aspect-[1684/2363] rounded-xl overflow-hidden bg-white border border-slate-200 dark:border-slate-800 shadow-sm select-none">
                    <img
                      src={COMMITTEE_QR_TEMPLATE_URL}
                      alt={`نموذج باركود لجنة ${numberText}`}
                      className="w-full h-full object-contain block pointer-events-none"
                      draggable={false}
                    />

                    {/* Committee Number Overlay inside "لجنة رقم ( X )" */}
                    <div
                      dir="ltr"
                      className="absolute left-[25%] w-[22.3%] top-[23.2%] h-[6.2%] bg-[#FAFBFC] flex items-center justify-end pr-[0.5%] pointer-events-none"
                    >
                      <span className="font-bold text-[#8042FF] leading-none tabular-nums whitespace-nowrap text-[5.1cqw]">
                        ( {numberText} )
                      </span>
                    </div>

                    {/* Scannable QR Code Centered Inside the White Rounded Square */}
                    <div className="absolute left-[49.56%] top-[50.45%] w-[43.5%] -translate-x-1/2 -translate-y-1/2 aspect-square flex items-center justify-center bg-white">
                      {hasToken(committee.id) && (
                      <QRCodeSVG
                        ref={(el) => {
                          svgRefs.current[committee.id] = el;
                        }}
                        value={url}
                        size={256}
                        level="M"
                        includeMargin={false}
                        bgColor="#ffffff"
                        fgColor="#0f172a"
                        className="w-full h-full block"
                      />
                      )}
                    </div>
                  </div>

                  {/* Subtle Hall Caption (Location Only — No Teacher Name) & Interactive Controls */}
                  <div className="space-y-2">
                    {locationLine && (
                      <p className="text-center text-[11px] font-medium text-slate-600 dark:text-slate-400 truncate">
                        {committee.name} · {locationLine}
                      </p>
                    )}

                    <button
                      type="button"
                      disabled={isBusy || !tokens}
                      onClick={() => void handleRotate(committee.id)}
                      className={`w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                        confirmRotateId === committee.id
                          ? 'text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3]'
                          : 'text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80'
                      }`}
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {confirmRotateId === committee.id
                        ? 'تأكيد: يتوقف الباركود المطبوع لهذه اللجنة'
                        : 'تجديد الباركود'}
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!hasToken(committee.id)}
                        onClick={() => handleCopy(committee.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2.5 py-1.5 text-xs font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg transition-colors cursor-pointer"
                      >
                        {copiedId === committee.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#0A2A66] dark:text-[#8FB0EC]" />
                            <span>تم النسخ</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>نسخ الرابط</span>
                          </>
                        )}
                      </button>
                      {mode === 'all' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleExportPdf(committee)}
                          title={`تصدير PDF للجنة ${numberText}`}
                          className="inline-flex items-center justify-center gap-1 min-h-[38px] px-2.5 py-1.5 text-xs font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>PDF</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenTeacherScreen(committee.id);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2.5 py-1.5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        فتح الشاشة
                      </button>
                    </div>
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
