import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, Loader2, X } from 'lucide-react';

let previewRequestedAt = 0;

/** Ask the next form that opens to show its page preview immediately. */
export function requestPagePreview() {
  previewRequestedAt = Date.now();
}

interface PagePreviewButtonProps {
  title: string;
  disabled?: boolean;
  /** Draws exactly one printed page on the given canvas. */
  render: (canvas: HTMLCanvasElement) => void | Promise<void>;
}

/** Button that shows one full printed page, fitted to the screen, above the open form. */
export function PagePreviewButton({ title, disabled = false, render }: PagePreviewButtonProps) {
  const [open, setOpen] = useState(() => Date.now() - previewRequestedAt < 1500);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const visible = open && !disabled;

  useEffect(() => {
    previewRequestedAt = 0;
  }, []);

  // Redraw shortly after the form data settles
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (!canvasRef.current) return;
      try {
        await render(canvasRef.current);
        if (!cancelled) setState('ready');
      } catch {
        if (!cancelled) setState('error');
      }
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [visible, render]);

  // Escape closes the preview only, not the form behind it
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [visible]);

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setState('loading');
          setOpen(true);
        }}
        className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-bold text-[#0A2A66] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#0A2A66]/30 dark:border-[#3A60A8]/60 hover:bg-[#EEF2F9] dark:hover:bg-[#16346B]/60 rounded-xl transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40"
      >
        <Eye className="w-4 h-4" />
        معاينة الصفحة
      </button>

      {visible &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`معاينة ${title}`}
            dir="rtl"
            className="fixed inset-0 z-[90] flex flex-col bg-slate-950/90"
          >
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-white shrink-0">
              <span className="text-sm font-bold truncate">معاينة: {title}</span>
              <button
                type="button"
                autoFocus
                onClick={() => setOpen(false)}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-bold bg-white/15 hover:bg-white/25 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
                إغلاق المعاينة
              </button>
            </div>
            <div
              className="relative flex-1 min-h-0 flex items-center justify-center px-4 pb-4"
              onClick={(e) => {
                if (e.target === e.currentTarget) setOpen(false);
              }}
            >
              <canvas
                ref={canvasRef}
                aria-label={`صفحة ${title}`}
                style={{ maxWidth: '100%', maxHeight: 'calc(100dvh - 76px)' }}
                className={`block bg-white shadow-2xl ${state === 'ready' ? '' : 'invisible'}`}
              />
              {state !== 'ready' && (
                <div className="absolute inset-0 flex items-center justify-center text-sm font-bold text-white pointer-events-none">
                  {state === 'loading' ? (
                    <Loader2 className="w-7 h-7 animate-spin" aria-label="جاري التحميل" />
                  ) : (
                    'تعذر عرض المعاينة. أغلقها وحاول مرة أخرى.'
                  )}
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
