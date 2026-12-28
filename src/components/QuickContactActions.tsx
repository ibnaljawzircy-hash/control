import { MessageCircle, Phone } from 'lucide-react';
import { formatPhoneDisplay, getTelHref, getWhatsAppHref } from '../utils/phone';

interface QuickContactActionsProps {
  phone?: string;
  studentName?: string;
  committeeName?: string;
  room?: string;
  variant?: 'onRed' | 'default' | 'compact';
  /** False when the request is not about absence, so the WhatsApp text does not say he is absent. */
  absent?: boolean;
}

export function QuickContactActions({
  phone,
  studentName,
  committeeName,
  room,
  variant = 'default',
  absent = true,
}: QuickContactActionsProps) {
  const displayPhone = formatPhoneDisplay(phone);
  const telHref = getTelHref(phone);
  const waHref = getWhatsAppHref(phone, { studentName, committeeName, room, absent });

  if (!displayPhone || !telHref || !waHref) {
    return null;
  }

  if (variant === 'onRed') {
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="mt-2.5 p-2 rounded-lg bg-black/20 border border-white/15 flex flex-wrap items-center justify-between gap-2"
      >
        <div className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums font-bold text-white">
          <Phone className="w-3.5 h-3.5 text-red-100 shrink-0" aria-hidden="true" />
          <span dir="ltr">{displayPhone}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <a
            href={telHref}
            aria-label={`اتصال بولي أمر ${studentName || 'الطالب'}`}
            className="inline-flex items-center justify-center gap-1 min-h-[34px] px-2.5 py-1 rounded-md text-xs font-bold text-slate-900 bg-white hover:bg-slate-100 active:scale-[0.98] transition-all whitespace-nowrap"
          >
            <Phone className="w-3.5 h-3.5 text-slate-900" aria-hidden="true" />
            اتصال
          </a>
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`مراسلة واتساب لولي أمر ${studentName || 'الطالب'}`}
            className="inline-flex items-center justify-center gap-1 min-h-[34px] px-2.5 py-1 rounded-md text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] transition-all whitespace-nowrap"
          >
            <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
            واتساب
          </a>
        </div>
      </div>
    );
  }

  if (variant === 'compact') {
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="inline-flex flex-wrap items-center gap-1.5"
      >
        <span
          dir="ltr"
          className="font-mono tabular-nums text-xs font-semibold text-slate-700 dark:text-slate-300"
        >
          {displayPhone}
        </span>
        <a
          href={telHref}
          aria-label={`اتصال على ${displayPhone}`}
          className="inline-flex items-center gap-1 min-h-[30px] px-2 py-0.5 rounded-md text-[11px] font-bold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
        >
          <Phone className="w-3 h-3" aria-hidden="true" />
          اتصال
        </a>
        <a
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`مراسلة واتساب على ${displayPhone}`}
          className="inline-flex items-center gap-1 min-h-[30px] px-2 py-0.5 rounded-md text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors whitespace-nowrap"
        >
          <MessageCircle className="w-3 h-3" aria-hidden="true" />
          واتساب
        </a>
      </div>
    );
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
    >
      <div className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200">
        <Phone className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
        <span dir="ltr">{displayPhone}</span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <a
          href={telHref}
          aria-label={`اتصال بولي أمر ${studentName || 'الطالب'}`}
          className="inline-flex items-center justify-center gap-1 min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
        >
          <Phone className="w-3.5 h-3.5" aria-hidden="true" />
          اتصال
        </a>
        <a
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`مراسلة واتساب لولي أمر ${studentName || 'الطالب'}`}
          className="inline-flex items-center justify-center gap-1 min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors whitespace-nowrap"
        >
          <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
          واتساب
        </a>
      </div>
    </div>
  );
}
