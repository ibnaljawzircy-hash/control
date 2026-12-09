import { BellRing, CheckCircle2, Clock, Lock } from 'lucide-react';
import { CountdownStage } from '../types/control';
import { formatCompactRemaining, LiveScheduleState } from '../utils/schedule';

interface CircularCountdownProps {
  schedule: LiveScheduleState;
  size?: 'sm' | 'md' | 'lg';
  onAlertCard?: boolean;
}

export function CircularCountdown({
  schedule,
  size = 'sm',
  onAlertCard = false,
}: CircularCountdownProps) {
  const { stage, remainingSeconds, remainingRatio, periodLabel, statusLabel } = schedule;

  const isClosedDay = Boolean(schedule.day.closed);
  const isIdle = stage === CountdownStage.IDLE;
  const isFinished = stage === CountdownStage.FINISHED;
  const isMidpoint = stage === CountdownStage.MIDPOINT;
  const isBreakOrMorning =
    stage === CountdownStage.BREAK ||
    stage === CountdownStage.MORNING ||
    stage === CountdownStage.WAITING;

  const dimensions =
    size === 'lg'
      ? { box: 'w-[78px] h-[78px]', stroke: 5, timeText: 'text-xs', labelText: 'text-xs' }
      : size === 'md'
        ? { box: 'w-[68px] h-[68px]', stroke: 4.5, timeText: 'text-[11px]', labelText: 'text-[11px]' }
        : { box: 'w-[58px] h-[58px]', stroke: 4.5, timeText: 'text-[10px]', labelText: 'text-[10px]' };

  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const clampedRatio = isIdle ? 0 : isFinished ? 1 : Math.min(1, Math.max(0, remainingRatio));
  const dashOffset = circumference * (1 - clampedRatio);

  // Determine high-contrast ring & label colors based on stage and card background
  let ringStroke = 'stroke-emerald-600 dark:stroke-emerald-400';
  let trackStroke = 'stroke-slate-200 dark:stroke-slate-800';
  let centerTextClass = 'text-slate-900 dark:text-slate-100';
  let periodTextClass = 'text-slate-700 dark:text-slate-300';
  let subTextClass = 'text-slate-500 dark:text-slate-400';

  if (onAlertCard) {
    trackStroke = 'stroke-white/25';
    centerTextClass = 'text-white';
    periodTextClass = 'text-white';
    subTextClass = 'text-red-100';

    if (isIdle) {
      ringStroke = 'stroke-white/30';
      centerTextClass = 'text-white/75';
      periodTextClass = 'text-red-100/80';
    } else if (isFinished) {
      ringStroke = 'stroke-amber-200';
      subTextClass = 'text-amber-200 font-bold';
    } else if (isMidpoint) {
      ringStroke = 'stroke-amber-300';
      centerTextClass = 'text-amber-100';
      subTextClass = 'text-amber-200 font-bold';
    } else if (isBreakOrMorning) {
      ringStroke = 'stroke-sky-200';
    } else {
      ringStroke = 'stroke-emerald-300';
    }
  } else {
    if (isIdle) {
      ringStroke = 'stroke-slate-300 dark:stroke-slate-700';
      trackStroke = 'stroke-slate-200/80 dark:stroke-slate-800/80';
      centerTextClass = 'text-slate-400 dark:text-slate-500';
      periodTextClass = 'text-slate-400 dark:text-slate-500';
    } else if (isFinished) {
      ringStroke = 'stroke-rose-600 dark:stroke-rose-400';
      trackStroke = 'stroke-rose-100 dark:stroke-rose-950/70';
      centerTextClass = 'text-rose-700 dark:text-rose-300';
      periodTextClass = 'text-rose-700 dark:text-rose-300';
      subTextClass = 'text-rose-600 dark:text-rose-400 font-bold';
    } else if (isMidpoint) {
      ringStroke = 'stroke-amber-500 dark:stroke-amber-400';
      trackStroke = 'stroke-amber-100 dark:stroke-amber-950/60';
      centerTextClass = 'text-amber-700 dark:text-amber-300';
      periodTextClass = 'text-amber-800 dark:text-amber-300';
      subTextClass = 'text-amber-600 dark:text-amber-400 font-bold';
    } else if (isBreakOrMorning) {
      ringStroke = 'stroke-sky-600 dark:stroke-sky-400';
      trackStroke = 'stroke-slate-200 dark:stroke-slate-800';
      centerTextClass = 'text-slate-800 dark:text-slate-200';
    }
  }

  const formattedRemaining = formatCompactRemaining(remainingSeconds);

  return (
    <div
      className="flex flex-col items-center shrink-0 select-none"
      title={`${periodLabel} — ${statusLabel}`}
    >
      <div className={`relative ${dimensions.box} flex items-center justify-center`}>
        {isFinished && (
          <span
            aria-hidden="true"
            className={`absolute inset-0 rounded-full animate-ping opacity-25 ${
              onAlertCard ? 'bg-amber-200' : 'bg-rose-500'
            }`}
          />
        )}

        <svg
          viewBox="0 0 64 64"
          className="w-full h-full -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="32"
            cy="32"
            r={radius}
            fill="none"
            strokeWidth={dimensions.stroke}
            className={trackStroke}
          />
          {!isIdle && (
            <circle
              cx="32"
              cy="32"
              r={radius}
              fill="none"
              strokeWidth={dimensions.stroke}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className={`${ringStroke} transition-[stroke-dashoffset,stroke] duration-500 ease-out`}
            />
          )}
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          {isIdle ? (
            <div className={`flex flex-col items-center gap-0.5 ${centerTextClass}`}>
              {isClosedDay ? (
                <>
                  <Lock className="w-3.5 h-3.5 opacity-75" aria-hidden="true" />
                  <span className="text-[9px] font-semibold">مغلق</span>
                </>
              ) : (
                <>
                  <Clock className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
                  <span className="text-[9px] font-medium">خاملة</span>
                </>
              )}
            </div>
          ) : isFinished ? (
            <div className={`flex flex-col items-center gap-0.5 ${centerTextClass}`}>
              {onAlertCard ? (
                <BellRing className="w-3.5 h-3.5 animate-bounce" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span className="text-[10px] font-bold">انتهى</span>
            </div>
          ) : (
            <span
              dir="ltr"
              className={`font-mono tabular-nums font-bold tracking-tight ${dimensions.timeText} ${centerTextClass}`}
            >
              {formattedRemaining}
            </span>
          )}
        </div>
      </div>

      {/* Period Label directly underneath the circular countdown */}
      <span
        className={`mt-1 leading-tight text-center whitespace-nowrap max-w-[82px] truncate ${
          isIdle ? 'font-medium' : 'font-bold'
        } ${dimensions.labelText} ${periodTextClass}`}
      >
        {periodLabel}
      </span>

      {(isMidpoint || isFinished) && (
        <span
          className={`text-[9px] leading-tight text-center whitespace-nowrap ${subTextClass}`}
        >
          {isFinished ? 'انتهى الوقت' : 'منتصف الوقت'}
        </span>
      )}
    </div>
  );
}
