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
import { getTelHref, resolveRequestPhone } from '../utils/phone';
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

  // Requests about a student list his name with the guardian phone directly under it
  const studentRequests = activeRequests.filter((r) => r.studentName || r.seatNumber);
  const shownStudentRequests = studentRequests.slice(0, 3);
  const hiddenRequestsCount =
    activeRequests.length -
    new Set([...shownStudentRequests, ...(primaryRequest ? [primaryRequest] : [])]).size;

  const getDetailSummary = (req: CommitteeRequest): string => {
    const parts: string[] = [];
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
        className={`group flex flex-col justify-between rounded-2xl border border-s-[6px] bg-white dark:bg-slate-900 surface-card-interactive cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66]/35 ${
          hasPending
            ? 'border-red-200 dark:border-red-900/70 border-s-red-600 dark:border-s-red-500'
            : 'border-amber-200 dark:border-amber-900/70 border-s-amber-500 dark:border-s-amber-400'
        } ${wallboardMode ? 'p-5 min-h-[228px]' : 'p-4.5 min-h-[210px]'}`}
      >
        <div>
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2 flex-wrap">
                <h3 className={`font-display font-bold text-[#0A2A66] dark:text-white tabular-nums ${wallboardMode ? 'text-2xl' : 'text-lg'}`}>
                  {committee.name}
                </h3>
                {(committee.room ?? '').trim() && (
                  <span className="text-sm text-slate-600 dark:text-slate-300 truncate">{committee.room}</span>
                )}
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                {displayProctor} <span aria-hidden="true">·</span> {effectiveSubject}
              </p>
            </div>
            <CircularCountdown schedule={schedule} size="sm" />
          </div>

          <div
            className={`mt-3 rounded-xl px-3 py-2.5 ${
              hasPending ? 'bg-red-50 dark:bg-red-950/40' : 'bg-amber-50 dark:bg-amber-950/30'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div
                className={`flex items-center gap-2 min-w-0 ${
                  hasPending ? 'text-red-800 dark:text-red-200' : 'text-amber-900 dark:text-amber-200'
                }`}
              >
                <RequestIcon type={primaryRequest.type} className="w-5 h-5 shrink-0" />
                <span className={`font-bold truncate ${wallboardMode ? 'text-lg' : 'text-base'}`}>
                  {REQUEST_TYPE_META[primaryRequest.type].label}
                </span>
              </div>
              <span
                className={`inline-flex items-center gap-1 font-mono tabular-nums text-sm font-bold shrink-0 ${
                  hasPending ? 'text-red-800 dark:text-red-200' : 'text-amber-900 dark:text-amber-200'
                }`}
              >
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 ${hasPending ? 'animate-alert-beacon' : ''}`}
                  aria-hidden="true"
                />
                <span dir="ltr">{formatElapsed(primaryRequest.createdAt, nowMs)}</span>
              </span>
            </div>
            {!studentRequests.includes(primaryRequest) && (
              <p className="mt-1 text-sm text-slate-800 dark:text-slate-200 line-clamp-2 leading-relaxed">
                {getDetailSummary(primaryRequest)}
              </p>
            )}
            {shownStudentRequests.map((req) => {
              const phone = resolveRequestPhone(req, committee);
              return (
                <div
                  key={req.id}
                  className="mt-2 pt-2 border-t border-slate-900/10 dark:border-white/10 space-y-1.5"
                >
                  <p className={`font-bold text-slate-900 dark:text-white ${wallboardMode ? 'text-lg' : 'text-base'}`}>
                    {req.studentName || 'طالب'}
                    {req.seatNumber && (
                      <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
                        {' '}
                        (مقعد {req.seatNumber})
                      </span>
                    )}
                  </p>
                  {getTelHref(phone) ? (
                    <QuickContactActions
                      phone={phone}
                      studentName={req.studentName}
                      committeeName={committee.name}
                      room={committee.room}
                      absent={req.type === RequestType.ABSENCE}
                    />
                  ) : (
                    <p className="text-sm text-slate-600 dark:text-slate-300">لا يوجد رقم جوال مسجل</p>
                  )}
                  {(req.type !== RequestType.ABSENCE || req.type !== primaryRequest.type) && (
                    <p className="text-sm text-slate-700 dark:text-slate-300 line-clamp-2">
                      {[
                        req.type !== primaryRequest.type && REQUEST_TYPE_META[req.type].label,
                        req.type !== RequestType.ABSENCE && getDetailSummary(req),
                      ]
                        .filter(Boolean)
                        .join(': ')}
                    </p>
                  )}
                </div>
              );
            })}
            {hiddenRequestsCount > 0 && (
              <p className="mt-2 text-sm font-bold text-slate-900 dark:text-white">
                + {hiddenRequestsCount} طلب إضافي في نفس اللجنة
              </p>
            )}
          </div>

          {(committee.papersReturnedAt || committee.papersReceivedAt) && (
            <p className="mt-2.5 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 tabular-nums">
              {committee.papersReturnedAt ? (
                <FileCheck2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <FileInput className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              {committee.papersReturnedAt ? 'تم تسليم الأوراق' : 'تم استلام الأسئلة'}
              <span dir="ltr" className="font-mono">
                {formatTimeShort((committee.papersReturnedAt || committee.papersReceivedAt) as string)}
              </span>
            </p>
          )}
        </div>

        <div className="mt-3.5 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
          {primaryRequest.status === RequestStatus.PENDING ? (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleAckClick}
              className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-sm font-bold text-[#0A2A66] dark:text-slate-200 bg-white dark:bg-slate-900 border border-[#0A2A66]/30 dark:border-slate-600 hover:bg-[#F0F4FA] dark:hover:bg-slate-800 active:scale-[0.98] disabled:opacity-60 rounded-lg transition-all whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66]/35"
            >
              <Clock className="w-4 h-4" aria-hidden="true" />
              {busyAction === 'ack' ? 'جاري التوجيه...' : 'تم التوجيه'}
            </button>
          ) : (
            <span className="flex-1 text-sm font-bold text-amber-800 dark:text-amber-300">
              {REQUEST_STATUS_META[primaryRequest.status].label}
            </span>
          )}
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleResolveClick}
            className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-sm font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] active:scale-[0.98] disabled:opacity-60 rounded-lg transition-all whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66]/35"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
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
      className={`group flex flex-col justify-between rounded-2xl border border-s-[6px] bg-white dark:bg-slate-900 surface-card-interactive cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66]/35 dark:focus-visible:ring-[#5B80C4] ${
        paperHighlight === 'returned'
          ? 'border-emerald-500 ring-2 ring-emerald-500/35'
          : paperHighlight === 'received'
            ? 'border-[#0A2A66] ring-2 ring-[#0A2A66]/30'
            : 'border-slate-200/85 dark:border-slate-800/85'
      } ${
        isLive ? 'border-s-emerald-500 dark:border-s-emerald-500' : 'border-s-slate-300 dark:border-s-slate-700'
      } ${wallboardMode ? 'p-5 min-h-[228px]' : 'p-4.5 min-h-[202px]'}`}
    >
      <div>
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h3 className={`font-display font-bold text-[#0A2A66] dark:text-white tabular-nums ${wallboardMode ? 'text-2xl' : 'text-lg'}`}>
                {committee.name}
              </h3>
              {(committee.room ?? '').trim() && (
                <span className="text-sm text-slate-600 dark:text-slate-300 truncate">
                  {committee.room}
                </span>
              )}
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              {isUpcoming ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0A2A66] dark:text-slate-300 whitespace-nowrap">
                  <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>مجدولة ليوم قادم</span>
                </span>
              ) : isPast ? (
                completedAt ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-bold bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border border-[#0A2A66]/20 dark:border-[#2C5299]/60 whitespace-nowrap">
                    <Archive className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>مكتملة ومحفوظة</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>سجل يوم سابق</span>
                  </span>
                )
              ) : (
                <>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>مستقرة</span>
                  </span>
                  {completedAt && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-sm font-bold bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border border-[#0A2A66]/20 dark:border-[#2C5299]/60 whitespace-nowrap">
                      <Archive className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>محفوظة</span>
                    </span>
                  )}
                </>
              )}

              {!isUpcoming && committee.papersReturnedAt ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 whitespace-nowrap tabular-nums">
                  <FileCheck2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>تم تسليم الأوراق</span>
                  <span dir="ltr" className="font-mono text-sm">
                    {formatTimeShort(committee.papersReturnedAt)}
                  </span>
                </span>
              ) : !isUpcoming && committee.papersReceivedAt ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-bold bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border border-[#0A2A66]/20 dark:border-[#2C5299]/60 whitespace-nowrap tabular-nums">
                  <FileInput className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>تم استلام الأسئلة</span>
                  <span dir="ltr" className="font-mono text-sm">
                    {formatTimeShort(committee.papersReceivedAt)}
                  </span>
                </span>
              ) : null}
            </div>

            <div className="mt-2.5 space-y-1 text-sm text-slate-600 dark:text-slate-400">
              <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                {displayProctor}
              </p>
              <p className="flex items-center gap-1.5 flex-wrap text-slate-600 dark:text-slate-300">
                <span>{effectiveSubject}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{committee.studentCount} طالب</span>
                {(showStageLabel ? schedule.stageName : (committee.floor ?? '').trim()) && (
                  <>
                    <span className="basis-full">{showStageLabel ? schedule.stageName : committee.floor}</span>
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Right/End Visual Indicator: Live Countdown on current day, Day Archive/Upcoming Badge otherwise */}
          {isLive ? (
            <CircularCountdown schedule={schedule} size="sm" onAlertCard={false} />
          ) : isPast ? (
            <div className="flex flex-col items-center justify-center w-[62px] h-[62px] rounded-full border-2 border-[#0A2A66]/25 dark:border-[#2C5299]/70 bg-[#EEF2F9]/80 dark:bg-[#0A2A66]/35 text-center shrink-0 px-1">
              <span className="font-mono tabular-nums text-sm font-bold text-[#0A2A66] dark:text-slate-100 leading-none">
                {dayRequestsCount}
              </span>
              <span className="text-sm font-semibold text-[#0A2A66]/80 dark:text-slate-300 mt-1 leading-tight">
                {dayRequestsCount === 1 ? 'طلب' : 'طلبات'}
              </span>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center w-[62px] h-[62px] rounded-full border-2 border-[#0A2A66]/25 dark:border-[#2C5299]/70 bg-[#EEF2F9]/80 dark:bg-[#0A2A66]/35 text-center shrink-0 px-1">
              <CalendarDays className="w-4 h-4 text-[#0A2A66] dark:text-slate-200" aria-hidden="true" />
              <span className="text-sm font-semibold text-[#0A2A66] dark:text-slate-200 mt-0.5 leading-tight">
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
        <span className="text-sm text-slate-600 dark:text-slate-300 tabular-nums truncate">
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
            className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[34px] px-3 sm:px-2.5 py-1.5 text-sm font-semibold text-[#0A2A66] dark:text-slate-200 bg-[#F0F4FA] dark:bg-slate-800/80 hover:text-white hover:bg-[#0A2A66] dark:hover:bg-[#1B428A] dark:hover:text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66]/35"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            تسجيل طلب
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onSelect(committee)}
            className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 text-sm font-semibold text-[#0A2A66] dark:text-slate-200 bg-[#F0F4FA] dark:bg-[#0A2A66]/35 hover:bg-[#E4ECF7] dark:hover:bg-[#0A2A66]/55 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPast ? 'عرض الأحداث' : 'تفاصيل اليوم'}
          </button>
        )}
      </div>
    </article>
  );
}
