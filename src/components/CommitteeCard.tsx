import { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  FileCheck2,
  FileInput,
  Plus,
} from 'lucide-react';
import {
  AttendanceStatus,
  Committee,
  CommitteeRequest,
  REQUEST_STATUS_META,
  REQUEST_TYPE_META,
  RequestStatus,
  RequestType,
} from '../types/control';
import {
  LiveScheduleState,
  ResolvedProctorDuty,
  resolveScheduledPeriodForDisplay,
} from '../utils/schedule';
import { resolveRequestPhone } from '../utils/phone';
import { formatElapsed, formatTimeShort } from '../utils/time';
import { CircularCountdown } from './CircularCountdown';
import { QuickContactActions } from './QuickContactActions';
import { RequestIcon } from './RequestIcon';

interface CommitteeCardProps {
  committee: Committee;
  activeRequests: CommitteeRequest[];
  dayRequestsCount?: number;
  dayViewMode?: 'live' | 'past' | 'upcoming';
  completedAt?: string | null;
  schedule: LiveScheduleState;
  proctorDuty?: ResolvedProctorDuty;
  paperHighlight?: 'received' | 'returned' | null;
  showStageLabel?: boolean;
  nowMs: number;
  wallboardMode: boolean;
  onSelect: (committee: Committee) => void;
  onQuickRequest: (committee: Committee) => void;
  onAcknowledge: (requestId: string) => Promise<unknown> | void;
  onResolveAll: (committeeId: string) => Promise<unknown> | void;
}

export function CommitteeCard({
  committee,
  activeRequests,
  dayRequestsCount = 0,
  dayViewMode = 'live',
  completedAt = null,
  schedule,
  proctorDuty,
  paperHighlight = null,
  showStageLabel = false,
  nowMs,
  wallboardMode,
  onSelect,
  onQuickRequest,
  onAcknowledge,
  onResolveAll,
}: CommitteeCardProps) {
  const [busyAction, setBusyAction] = useState<'ack' | 'resolve' | null>(null);
  const isLive = dayViewMode === 'live';
  const isPast = dayViewMode === 'past';
  const isUpcoming = dayViewMode === 'upcoming';
  const hasAlert = isLive && activeRequests.length > 0;
  const primaryRequest = activeRequests[0];
  const hasPending = activeRequests.some((r) => r.status === RequestStatus.PENDING);

  const handleAckClick = async () => {
    if (!primaryRequest || busyAction) return;
    setBusyAction('ack');
    try {
      await onAcknowledge(primaryRequest.id);
    } finally {
      setBusyAction(null);
    }
  };

  const handleResolveClick = async () => {
    if (busyAction) return;
    setBusyAction('resolve');
    try {
      await onResolveAll(committee.id);
    } finally {
      setBusyAction(null);
    }
  };

  const students = committee.students ?? [];
  const presentCount = students.filter((s) => s.status === AttendanceStatus.PRESENT).length;
  const absentCount = students.filter((s) => s.status === AttendanceStatus.ABSENT).length;
  const attendanceStarted = presentCount > 0 || absentCount > 0;

  const displayProctor = proctorDuty?.proctorName || committee.proctorName;
  const resolvedPeriod = resolveScheduledPeriodForDisplay(schedule);
  const effectiveSubject = resolvedPeriod.subject || committee.subject;

  const getDetailSummary = (req: CommitteeRequest): string => {
    const parts: string[] = [];
    if (req.studentName) {
      parts.push(req.seatNumber ? `${req.studentName} (مقعد ${req.seatNumber})` : req.studentName);
    } else if (req.seatNumber) {
      parts.push(`مقعد ${req.seatNumber}`);
    }
    if (req.items && req.items.length > 0) {
      parts.push(req.items.join('، '));
    }
    if (parts.length === 0 && req.notes) {
      parts.push(req.notes);
    }
    return parts.join(' · ') || 'بانتظار متابعة الكنترول';
  };

  if (hasAlert && primaryRequest) {
    return (
      <article
        onClick={() => onSelect(committee)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(committee);
          }
        }}
        className={`group relative flex flex-col justify-between rounded-2xl border transition-all duration-200 cursor-pointer hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-red-600 dark:focus-visible:ring-offset-slate-950 ${
          hasPending
            ? 'bg-gradient-to-br from-red-700 to-rose-800 border-red-800/90 text-white shadow-[0_8px_20px_-8px_rgba(185,28,28,0.45)] hover:shadow-[0_12px_26px_-8px_rgba(185,28,28,0.55)]'
            : 'bg-gradient-to-br from-red-800 to-rose-900 border-red-900/90 text-white shadow-[0_6px_18px_-8px_rgba(136,19,55,0.42)] hover:shadow-[0_10px_24px_-8px_rgba(136,19,55,0.52)]'
        } ${wallboardMode ? 'p-5 min-h-[228px]' : 'p-4.5 min-h-[210px]'}`}
      >
        {/* Top Row: Committee ID + Alert Timer on start, Circular Exam Countdown in top-left corner */}
        <div>
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2 flex-wrap">
                <h3 className={`font-display font-bold text-white tabular-nums ${wallboardMode ? 'text-xl' : 'text-[17px]'}`}>
                  {committee.name}
                </h3>
                {(committee.room ?? '').trim() && (
                  <span className="text-xs text-red-100/90 truncate">{committee.room}</span>
                )}
              </div>
              <p className="text-xs text-red-100/90 mt-0.5 truncate">
                {displayProctor} <span aria-hidden="true">·</span> {effectiveSubject}
                {showStageLabel && (
                  <>
                    {' '}
                    <span aria-hidden="true">·</span> {schedule.stageName}
                  </>
                )}
              </p>

              {/* Alert Elapsed Timer + Papers Handover Status */}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <div className="inline-flex items-center gap-1.5 font-mono tabular-nums text-xs font-semibold text-white bg-black/25 rounded-md px-2 py-0.5">
                  <AlertTriangle
                    className={`w-3.5 h-3.5 shrink-0 ${hasPending ? 'animate-alert-beacon' : ''}`}
                    aria-hidden="true"
                  />
                  <span dir="ltr">{formatElapsed(primaryRequest.createdAt, nowMs)}</span>
                </div>
                {committee.papersReturnedAt ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-100 bg-emerald-900/60 border border-emerald-400/40 rounded-md px-2 py-0.5 tabular-nums">
                    <FileCheck2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>تم التسليم</span>
                    <span dir="ltr" className="font-mono">
                      {formatTimeShort(committee.papersReturnedAt)}
                    </span>
                  </span>
                ) : committee.papersReceivedAt ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-100 bg-blue-900/60 border border-blue-400/40 rounded-md px-2 py-0.5 tabular-nums">
                    <FileInput className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>تم الاستلام</span>
                    <span dir="ltr" className="font-mono">
                      {formatTimeShort(committee.papersReceivedAt)}
                    </span>
                  </span>
                ) : null}
              </div>
            </div>

            {/* Circular Countdown Timer in Top-Left Corner */}
            <CircularCountdown schedule={schedule} size="sm" onAlertCard={true} />
          </div>

          {/* Primary Active Request Block */}
          <div className="mt-3 pt-3 border-t border-white/20">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <RequestIcon type={primaryRequest.type} className="w-4 h-4 shrink-0 text-white" />
                <span className={`font-bold text-white truncate ${wallboardMode ? 'text-base' : 'text-sm'}`}>
                  {REQUEST_TYPE_META[primaryRequest.type].label}
                </span>
              </div>
              <span className="text-xs font-medium text-red-100 shrink-0 whitespace-nowrap">
                {REQUEST_STATUS_META[primaryRequest.status].label}
              </span>
            </div>

            <p className="mt-1.5 text-xs text-red-50 line-clamp-2 leading-relaxed">
              {getDetailSummary(primaryRequest)}
            </p>

            {/* Immediate Phone + Call / WhatsApp Actions on Student Absence (or student-linked alert) */}
            {(primaryRequest.type === RequestType.ABSENCE || primaryRequest.guardianPhone) && (
              <QuickContactActions
                phone={resolveRequestPhone(primaryRequest, committee)}
                studentName={primaryRequest.studentName}
                committeeName={committee.name}
                room={committee.room}
                variant="onRed"
              />
            )}

            {activeRequests.length > 1 && (
              <p className="mt-1.5 text-xs font-semibold text-white">
                + {activeRequests.length - 1} طلب إضافي في نفس اللجنة
              </p>
            )}
          </div>
        </div>

        {/* Direct Action Bar */}
        <div
          className="mt-4 pt-3 border-t border-white/20 flex items-center gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          {primaryRequest.status === RequestStatus.PENDING && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleAckClick}
              className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-semibold text-white bg-white/15 hover:bg-white/25 active:scale-[0.98] disabled:opacity-60 rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              {busyAction === 'ack' ? 'جاري التوجيه...' : 'تم التوجيه'}
            </button>
          )}
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleResolveClick}
            className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-bold text-red-800 bg-white hover:bg-red-50 active:scale-[0.98] disabled:opacity-60 rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            {busyAction === 'resolve' ? 'جاري الإنهاء...' : 'إنهاء الطلب'}
          </button>
        </div>
      </article>
    );
  }

  // Calm Normal Committee State with Circular Countdown in Top-Left Corner
  return (
    <article
      onClick={() => onSelect(committee)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(committee);
        }
      }}
      className={`group flex flex-col justify-between rounded-2xl border bg-white dark:bg-slate-900 surface-card-interactive cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/35 dark:focus-visible:ring-sky-400 ${
        paperHighlight === 'returned'
          ? 'border-emerald-500 ring-2 ring-emerald-500/35'
          : paperHighlight === 'received'
            ? 'border-blue-500 ring-2 ring-blue-500/35'
            : 'border-slate-200/85 dark:border-slate-800/85 hover:border-[#1D4ED8]/35 dark:hover:border-slate-700'
      } ${wallboardMode ? 'p-5 min-h-[228px]' : 'p-4.5 min-h-[202px]'}`}
    >
      <div>
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h3 className={`font-display font-bold text-[#0A2A66] dark:text-white tabular-nums ${wallboardMode ? 'text-xl' : 'text-[17px]'}`}>
                {committee.name}
              </h3>
              {(committee.room ?? '').trim() && (
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {committee.room}
                </span>
              )}
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              {isUpcoming ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 dark:text-sky-400 whitespace-nowrap">
                  <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>مجدولة ليوم قادم</span>
                </span>
              ) : isPast ? (
                completedAt ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-900 whitespace-nowrap">
                    <Archive className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>مكتملة ومحفوظة</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>سجل يوم سابق</span>
                  </span>
                )
              ) : (
                <>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>مستقرة</span>
                  </span>
                  {completedAt && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-900 whitespace-nowrap">
                      <Archive className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>محفوظة</span>
                    </span>
                  )}
                </>
              )}

              {!isUpcoming && committee.papersReturnedAt ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 whitespace-nowrap tabular-nums">
                  <FileCheck2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>تم تسليم الأوراق</span>
                  <span dir="ltr" className="font-mono text-[10px]">
                    {formatTimeShort(committee.papersReturnedAt)}
                  </span>
                </span>
              ) : !isUpcoming && committee.papersReceivedAt ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900 whitespace-nowrap tabular-nums">
                  <FileInput className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>تم استلام الأسئلة</span>
                  <span dir="ltr" className="font-mono text-[10px]">
                    {formatTimeShort(committee.papersReceivedAt)}
                  </span>
                </span>
              ) : null}
            </div>

            <div className="mt-2.5 space-y-1 text-xs text-slate-600 dark:text-slate-400">
              <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                {displayProctor}
              </p>
              <p className="flex items-center gap-1.5 flex-wrap text-slate-500 dark:text-slate-400">
                <span>{effectiveSubject}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{committee.studentCount} طالب</span>
                {(showStageLabel ? schedule.stageName : (committee.floor ?? '').trim()) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{showStageLabel ? schedule.stageName : committee.floor}</span>
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Right/End Visual Indicator: Live Countdown on current day, Day Archive/Upcoming Badge otherwise */}
          {isLive ? (
            <CircularCountdown schedule={schedule} size="sm" onAlertCard={false} />
          ) : isPast ? (
            <div className="flex flex-col items-center justify-center w-[62px] h-[62px] rounded-full border-2 border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/70 dark:bg-indigo-950/35 text-center shrink-0 px-1">
              <span className="font-mono tabular-nums text-sm font-bold text-indigo-800 dark:text-indigo-200 leading-none">
                {dayRequestsCount}
              </span>
              <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 mt-1 leading-tight">
                {dayRequestsCount === 1 ? 'طلب' : 'طلبات'}
              </span>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center w-[62px] h-[62px] rounded-full border-2 border-sky-200 dark:border-sky-900/70 bg-sky-50/70 dark:bg-sky-950/35 text-center shrink-0 px-1">
              <CalendarDays className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span className="text-[10px] font-semibold text-sky-700 dark:text-sky-300 mt-0.5 leading-tight">
                قادم
              </span>
            </div>
          )}
        </div>
      </div>

      <div
        className="mt-3.5 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
          {isUpcoming ? (
            resolvedPeriod.timeRange ? (
              <span dir="ltr" className="font-mono">
                {resolvedPeriod.timeRange}
              </span>
            ) : (
              'جاهزة للاختبار'
            )
          ) : attendanceStarted ? (
            <>
              الحضور <strong className="font-mono text-slate-800 dark:text-slate-200">{presentCount}/{students.length}</strong>
              {absentCount > 0 && (
                <>
                  {' · '}
                  <strong className="font-mono text-red-700 dark:text-red-400">غائب {absentCount}</strong>
                </>
              )}
            </>
          ) : isPast ? (
            'لا يوجد تحضير مسجل'
          ) : (
            'بانتظار التحضير'
          )}
        </span>

        {isLive ? (
          <button
            type="button"
            onClick={() => onQuickRequest(committee)}
            className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[34px] px-3 sm:px-2.5 py-1.5 text-xs font-semibold text-[#0A2A66] dark:text-sky-200 bg-[#F1F5FD] dark:bg-slate-800/80 hover:text-white hover:bg-[#0A2A66] dark:hover:bg-[#1D4ED8] dark:hover:text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/35"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            تسجيل طلب
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onSelect(committee)}
            className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50/80 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-950/70 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPast ? 'عرض الأحداث' : 'تفاصيل اليوم'}
          </button>
        )}
      </div>
    </article>
  );
}
