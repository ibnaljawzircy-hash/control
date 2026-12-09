import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { toLatinDigits } from '../utils/digits';

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

const ARABIC_WEEKDAYS_SHORT = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];

function parseIsoDate(iso: string): { year: number; month: number; day: number } | null {
  const clean = toLatinDigits(iso).trim();
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(year, month - 1, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function normalizeTimeString(raw: string): string | null {
  const clean = toLatinDigits(raw).trim();
  const colonMatch = clean.match(/^(\d{1,2})\s*:\s*(\d{1,2})$/);
  if (colonMatch) {
    const h = Number(colonMatch[1]);
    const m = Number(colonMatch[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
    return null;
  }
  const digits = clean.replace(/[^0-9]/g, '');
  if (digits.length === 3) {
    const h = Number(digits.slice(0, 1));
    const m = Number(digits.slice(1, 3));
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  } else if (digits.length === 4) {
    const h = Number(digits.slice(0, 2));
    const m = Number(digits.slice(2, 4));
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  return null;
}

function computePopoverCoords(
  anchor: HTMLElement | null,
  popoverWidth: number,
  popoverHeight: number
): { top: number; left: number } {
  if (!anchor) return { top: 0, left: 0 };
  const rect = anchor.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const gap = 6;

  let top = rect.bottom + gap;
  if (top + popoverHeight > vh - 12 && rect.top - popoverHeight - gap > 12) {
    top = rect.top - popoverHeight - gap;
  }

  let left = rect.right - popoverWidth;
  if (left < 12) left = Math.max(12, rect.left);
  if (left + popoverWidth > vw - 12) left = Math.max(12, vw - popoverWidth - 12);

  return { top, left };
}

// ==================== LATIN DATE INPUT (YYYY-MM-DD, STRICT 0-9 DIGITS) ====================

interface LatinDateInputProps {
  id?: string;
  value: string;
  onChange: (nextIso: string) => void;
  className?: string;
  ariaLabel?: string;
  highlightSunday?: boolean;
}

export const LatinDateInput: React.FC<LatinDateInputProps> = ({
  id,
  value,
  onChange,
  className = '',
  ariaLabel,
  highlightSunday = false,
}) => {
  const safeValue = toLatinDigits(value);
  const [draft, setDraft] = useState(safeValue);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0 });
  const anchorRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const parsed = useMemo(() => parseIsoDate(safeValue), [safeValue]);
  const [viewYear, setViewYear] = useState(() => parsed?.year ?? new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => parsed?.month ?? new Date().getMonth() + 1);

  useEffect(() => {
    setDraft(safeValue);
    const p = parseIsoDate(safeValue);
    if (p) {
      setViewYear(p.year);
      setViewMonth(p.month);
    }
  }, [safeValue]);

  useEffect(() => {
    if (!open) return;
    const updatePos = () => setCoords(computePopoverCoords(anchorRef.current, 260, 290));
    updatePos();
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        anchorRef.current &&
        !anchorRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [open]);

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth - 1, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();
    const cells: Array<{ day: number | null; iso?: string; isSunday?: boolean }> = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ day: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const weekday = new Date(viewYear, viewMonth - 1, d).getDay();
      cells.push({
        day: d,
        iso: formatIsoDate(viewYear, viewMonth, d),
        isSunday: weekday === 0,
      });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const commitDraft = (raw: string) => {
    const normalized = toLatinDigits(raw).trim().replace(/\//g, '-');
    const p = parseIsoDate(normalized);
    if (p) {
      const iso = formatIsoDate(p.year, p.month, p.day);
      setDraft(iso);
      onChange(iso);
    } else {
      setDraft(safeValue);
    }
  };

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth - 1 + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth() + 1);
  };

  return (
    <div ref={anchorRef} className="relative inline-flex items-center">
      <div className="relative flex items-center">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          dir="ltr"
          lang="en"
          aria-label={ariaLabel}
          value={draft}
          onChange={(e) => {
            const next = toLatinDigits(e.target.value).replace(/[^0-9-/]/g, '').slice(0, 10);
            setDraft(next);
            const p = parseIsoDate(next.replace(/\//g, '-'));
            if (p) {
              onChange(formatIsoDate(p.year, p.month, p.day));
            }
          }}
          onBlur={() => commitDraft(draft)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitDraft(draft);
              setOpen(false);
            }
          }}
          placeholder="YYYY-MM-DD"
          className={`w-[138px] pr-8 ${className}`}
        />
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-label="اختيار التاريخ"
          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-red-700 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer p-0.5"
        >
          <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            dir="rtl"
            style={{ top: coords.top, left: coords.left }}
            className="fixed z-[100] w-[260px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="الشهر السابق"
                className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {ARABIC_MONTHS[viewMonth - 1]}{' '}
                <span dir="ltr" lang="en" className="font-mono">
                  {viewYear}
                </span>
              </div>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="الشهر التالي"
                className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-0.5 text-center">
              {ARABIC_WEEKDAYS_SHORT.map((wd, idx) => (
                <div
                  key={wd}
                  className={`text-[10px] font-bold py-1 ${
                    highlightSunday && idx === 0
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {wd}
                </div>
              ))}

              {calendarCells.map((cell, idx) => {
                if (!cell.day || !cell.iso) {
                  return <div key={`empty-${idx}`} className="h-7" />;
                }
                const isSelected = cell.iso === safeValue;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    lang="en"
                    onClick={() => {
                      onChange(cell.iso!);
                      setDraft(cell.iso!);
                      setOpen(false);
                    }}
                    className={`h-7 rounded-md text-[11px] font-mono tabular-nums font-semibold transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-red-700 text-white font-bold'
                        : highlightSunday && cell.isSunday
                          ? 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  const iso = formatIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
                  onChange(iso);
                  setDraft(iso);
                  setOpen(false);
                }}
                className="text-[11px] font-bold text-red-700 dark:text-red-400 hover:underline cursor-pointer"
              >
                تاريخ اليوم
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

// ==================== LATIN TIME INPUT (HH:MM 24H, STRICT 0-9 DIGITS) ====================

const PICKER_HOURS = Array.from({ length: 14 }, (_, i) => String(i + 6).padStart(2, '0'));
const PICKER_MINUTES = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];

interface LatinTimeInputProps {
  value: string;
  onChange: (nextHHMM: string) => void;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

export const LatinTimeInput: React.FC<LatinTimeInputProps> = ({
  value,
  onChange,
  className = '',
  ariaLabel,
  disabled = false,
}) => {
  const safeValue = toLatinDigits(value || '09:30');
  const [draft, setDraft] = useState(safeValue);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0 });
  const anchorRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraft(safeValue);
  }, [safeValue]);

  useEffect(() => {
    if (!open) return;
    const updatePos = () => setCoords(computePopoverCoords(anchorRef.current, 176, 210));
    updatePos();
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        anchorRef.current &&
        !anchorRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [open]);

  const [curHour, curMin] = useMemo(() => {
    const norm = normalizeTimeString(safeValue) ?? '09:30';
    const [h, m] = norm.split(':');
    return [h, m];
  }, [safeValue]);

  const commitDraft = (raw: string) => {
    const normalized = normalizeTimeString(raw);
    if (normalized) {
      setDraft(normalized);
      if (normalized !== safeValue) {
        onChange(normalized);
      }
    } else {
      setDraft(safeValue);
    }
  };

  return (
    <div ref={anchorRef} className="relative w-full">
      <div className="relative flex items-center">
        <input
          type="text"
          inputMode="numeric"
          dir="ltr"
          lang="en"
          disabled={disabled}
          aria-label={ariaLabel}
          value={draft}
          onChange={(e) => {
            const next = toLatinDigits(e.target.value).replace(/[^0-9:]/g, '').slice(0, 5);
            setDraft(next);
            const normalized = normalizeTimeString(next);
            if (normalized && next.includes(':') && next.length === 5) {
              onChange(normalized);
            }
          }}
          onBlur={() => commitDraft(draft)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitDraft(draft);
              setOpen(false);
            }
          }}
          placeholder="09:30"
          className={`pr-6 text-center ${className}`}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((prev) => !prev)}
          aria-label="اختيار الوقت"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-red-700 dark:hover:text-red-400 disabled:opacity-40 cursor-pointer p-0.5"
        >
          <Clock className="w-3 h-3" aria-hidden="true" />
        </button>
      </div>

      {open &&
        !disabled &&
        createPortal(
          <div
            ref={popoverRef}
            dir="ltr"
            lang="en"
            style={{ top: coords.top, left: coords.left }}
            className="fixed z-[100] w-[176px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-2"
          >
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 text-center pb-1 border-b border-slate-100 dark:border-slate-800">
                  الساعة
                </div>
                <div className="max-h-40 overflow-y-auto pt-1 space-y-0.5">
                  {PICKER_HOURS.map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => {
                        const next = `${h}:${curMin}`;
                        setDraft(next);
                        onChange(next);
                      }}
                      className={`w-full py-1 rounded text-[11px] font-mono tabular-nums font-semibold cursor-pointer ${
                        curHour === h
                          ? 'bg-red-700 text-white'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 text-center pb-1 border-b border-slate-100 dark:border-slate-800">
                  الدقيقة
                </div>
                <div className="max-h-40 overflow-y-auto pt-1 space-y-0.5">
                  {PICKER_MINUTES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        const next = `${curHour}:${m}`;
                        setDraft(next);
                        onChange(next);
                        setOpen(false);
                      }}
                      className={`w-full py-1 rounded text-[11px] font-mono tabular-nums font-semibold cursor-pointer ${
                        curMin === m
                          ? 'bg-red-700 text-white'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
