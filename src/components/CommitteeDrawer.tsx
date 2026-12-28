import { useState } from 'react';
import {
  Archive,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Plus,
  QrCode,
  X,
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
import { resolveRequestPhone } from '../utils/phone';
import {
  LiveScheduleState,
  ResolvedProctorDuty,
  resolveScheduledPeriodForDisplay,
} from '../utils/schedule';
import { formatDurationBetween, formatElapsed, formatTimeShort } from '../utils/time';
import { copyTextToClipboard } from '../utils/clipboard';
import { formatActionError } from '../utils/errorFormat';
import { getTeacherAccessUrl } from '../utils/accessLinks';
import { QuickContactActions } from './QuickContactActions';
import { RequestIcon } from './RequestIcon';

interface CommitteeDrawerProps {
  committee: Committee | null;
  requests: CommitteeRequest[];
  schedule?: LiveScheduleState | null;
  proctorDuty?: ResolvedProctorDuty | null;
  dayViewMode?: 'live' | 'past' | 'upcoming';
  completedAt?: string | null;
  dayLabel?: string;
  nowMs: number;
  onClose: () => void;
  onQuickRequest: (committee: Committee) => void;
  onAcknowledge: (requestId: string) => Promise<unknown> | void;
  onResolve: (requestId: string) => Promise<unknown> | void;
  /** Without these two the barcode and teacher-screen buttons are not shown */
  onShowQr?: (committee: Committee) => void;
  onOpenProctorView?: (committeeId: string) => void;
  onArchiveCommittee?: (committeeId: string) => Promise<void>;
}

export function CommitteeDrawer({
  committee,
  requests,
  schedule,
  proctorDuty,
  dayViewMode = 'live',
  completedAt = null,
  dayLabel,
  nowMs,
  onClose,
  onQuickRequest,
  onAcknowledge,
  onResolve,
  onShowQr,
  onOpenProctorView,
  onArchiveCommittee,
}: CommitteeDrawerProps) {
  const [copied, setCopied] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archiveNotice, setArchiveNotice] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [busyReqId, setBusyReqId] = useState<string | null>(null);

  if (!committee) return null;

  const isLive = dayViewMode === 'live';
  const isPast = dayViewMode === 'past';
  const isUpcoming = dayViewMode === 'upcoming';

  const resolvedPeriod = schedule ? resolveScheduledPeriodForDisplay(schedule) : null;
  const effectiveSubject = resolvedPeriod ? resolvedPeriod.subject : committee.subject;
  const effectiveTimeRange = resolvedPeriod?.timeRange || null;

  const activeRequests = requests.filter((r) => r.status !== RequestStatus.RESOLVED);
  const resolvedRequests = requests.filter((r) => r.status === RequestStatus.RESOLVED);

  const students = committee.students ?? [];
  const presentCount = students.filter((s) => s.status === AttendanceStatus.PRESENT).length;
  const absentStudents = students.filter((s) => s.status === AttendanceStatus.ABSENT);
  const unmarkedCount = students.length - presentCount - absentStudents.length;

  const handleCopyLink = async () => {
    const teacherUrl = await getTeacherAccessUrl(committee.id).catch(() => null);
    const ok = teacherUrl ? await copyTextToClipboard(teacherUrl) : false;
    if (ok) {
      setArchiveError(null);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      setArchiveError('تعذر نسخ الرابط تلقائياً، يمكنك فتح شاشة المعلم مباشرة.');
    }
  };

  const handleRequestAction = async (
    reqId: string,
    fn: (id: string) => Promise<unknown> | void
  ) => {
    if (busyReqId) return;
    setBusyReqId(reqId);
    try {
      await fn(reqId);
    } finally {
      setBusyReqId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-slate-950/50 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`تفاصيل ${committee.name}`}
    >
      <div
        className="w-full sm:max-w-lg max-h-[88vh] sm:max-h-none sm:h-full rounded-t-3xl sm:rounded-none bg-white dark:bg-slate-900 border-t sm:border-t-0 sm:border-r border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Drag Handle */}
        <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
        </div>

        {/* Header */}
        <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4 shrink-0">
          <div>
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                {committee.name}
              </h2>
              {(() => {
                const loc = [committee.room, committee.floor]
                  .map((v) => (v ?? '').trim())
                  .filter(Boolean)
                  .join(' · ');
                return loc ? (
                  <span className="text-sm text-slate-500 dark:text-slate-400">{loc}</span>
                ) : null;
              })()}
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              {proctorDuty?.proctorName || committee.proctorName}{' '}
              <span aria-hidden="true">·</span> {effectiveSubject}{' '}
              <span aria-hidden="true">·</span>{' '}
              <span className="tabular-nums">{committee.studentCount} طالب</span>
            </p>
            {(proctorDuty?.reserve1 || proctorDuty?.reserve2) && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {[
                  proctorDuty.reserve1 ? `منتظر أول: ${proctorDuty.reserve1}` : '',
                  proctorDuty.reserve2 ? `منتظر ثاني: ${proctorDuty.reserve2}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            {schedule && resolvedPeriod && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                {schedule.stageName} <span aria-hidden="true">·</span> {schedule.day.dayName}
                {schedule.dateText ? ` ${schedule.dateText}` : ''} <span aria-hidden="true">·</span>{' '}
                {resolvedPeriod.periodLabel}
                {effectiveTimeRange && (
                  <>
                    {' '}
                    <span aria-hidden="true">·</span>{' '}
                    <span dir="ltr" className="font-mono">
                      {effectiveTimeRange}
                    </span>
                  </>
                )}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-6">
          {/* Day Context Banner for Past Archive / Upcoming / Completed Live Committee */}
          {isPast && (
            <div className="rounded-xl border border-[#0A2A66]/20 dark:border-[#2C5299]/70 bg-[#EEF2F9]/80 dark:bg-[#0A2A66]/35 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[#0A2A66] dark:text-slate-200">
              <div className="flex items-center gap-2 font-bold">
                <Archive className="w-4 h-4 text-[#0A2A66] dark:text-slate-200 shrink-0" />
                <span>سجل محفوظ — {dayLabel || schedule?.day.dayName}</span>
              </div>
              {completedAt && (
                <span className="font-mono tabular-nums text-[11px] text-[#0A2A66]/80 dark:text-slate-300">
                  تم الحفظ {formatTimeShort(completedAt)}
                </span>
              )}
            </div>
          )}

          {isUpcoming && (
            <div className="rounded-xl border border-[#0A2A66]/20 dark:border-[#2C5299]/70 bg-[#EEF2F9]/80 dark:bg-[#0A2A66]/35 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-[#0A2A66] dark:text-slate-200">
              <CalendarDays className="w-4 h-4 text-[#0A2A66] dark:text-slate-200 shrink-0" />
              <span>جدول يوم قادم — {dayLabel || schedule?.day.dayName}</span>
            </div>
          )}

          {/* Quick Actions Row (Live Day Only) */}
          {isLive && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onQuickRequest(committee)}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 text-xs font-semibold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  تسجيل طلب
                </button>
                {onShowQr && (
                <button
                  type="button"
                  onClick={() => onShowQr(committee)}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 text-xs font-semibold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <QrCode className="w-4 h-4" />
                  باركود القاعة
                </button>
                )}
                {onShowQr && (
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copied ? 'تم النسخ' : 'نسخ الرابط'}
                </button>
                )}
                {onOpenProctorView && (
                <button
                  type="button"
                  onClick={() => onOpenProctorView(committee.id)}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  شاشة المعلم
                </button>
                )}
                {onArchiveCommittee && (
                  <button
                    type="button"
                    disabled={archiving}
                    onClick={async () => {
                      setArchiving(true);
                      setArchiveNotice(null);
                      setArchiveError(null);
                      try {
                        await onArchiveCommittee(committee.id);
                        setArchiveNotice('تم حفظ اللجنة وجميع أحداثها لليوم في الأرشيف.');
                      } catch (err) {
                        setArchiveError(formatActionError(err, 'تعذر حفظ سجل اللجنة لليوم'));
                      } finally {
                        setArchiving(false);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55 ${
                      completedAt
                        ? 'text-[#0A2A66] dark:text-slate-200 bg-[#EEF2F9] dark:bg-[#0A2A66]/45 border border-[#0A2A66]/25 dark:border-[#2C5299] hover:bg-[#E2E9F6] dark:hover:bg-[#0A2A66]/70'
                        : 'text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3]'
                    }`}
                  >
                    {completedAt ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <Archive className="w-4 h-4" />
                    )}
                    {archiving
                      ? 'جاري الحفظ...'
                      : completedAt
                        ? `محفوظة (${formatTimeShort(completedAt)}) · تحديث الحفظ`
                        : 'حفظ وإنهاء اللجنة لليوم'}
                  </button>
                )}
              </div>
              {archiveNotice && (
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  {archiveNotice}
                </p>
              )}
              {archiveError && (
                <p className="text-xs font-semibold text-red-700 dark:text-red-400">
                  {archiveError}
                </p>
              )}
            </div>
          )}

          {/* Live Attendance Summary */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                تحضير طلاب القاعة
              </h3>
              {committee.attendanceSubmittedAt ? (
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
                  معتمد الساعة {formatTimeShort(committee.attendanceSubmittedAt)}
                </span>
              ) : (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  لم يُعتمد بعد
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              <span>
                حاضر: <strong className="font-mono text-emerald-700 dark:text-emerald-400">{presentCount}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                غائب: <strong className="font-mono text-red-700 dark:text-red-400">{absentStudents.length}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                متبقي: <strong className="font-mono text-slate-900 dark:text-slate-100">{unmarkedCount}</strong>
              </span>
            </div>
            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              <span>
                استلام الأوراق:{' '}
                {committee.papersReceivedAt ? (
                  <strong className="font-mono text-[#0A2A66] dark:text-[#8FB0EC]">
                    تم {formatTimeShort(committee.papersReceivedAt)}
                  </strong>
                ) : (
                  <span className="text-slate-400">لم تُستلم</span>
                )}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                تسليم للكنترول:{' '}
                {committee.papersReturnedAt ? (
                  <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                    تم {formatTimeShort(committee.papersReturnedAt)}
                  </strong>
                ) : (
                  <span className="text-slate-400">لم تُسلّم</span>
                )}
              </span>
            </div>
            {absentStudents.length > 0 && (
              <div className="pt-2 space-y-2 border-t border-slate-200/80 dark:border-slate-800">
                <p className="text-xs font-bold text-red-700 dark:text-red-400">
                  الطلاب الغائبون ({absentStudents.length}):
                </p>
                <div className="space-y-2">
                  {absentStudents.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-lg border border-red-200/80 dark:border-red-900/60 bg-white dark:bg-slate-900 p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {s.name}
                        </span>
                        <span className="font-mono tabular-nums text-slate-500">
                          مقعد {s.seatNumber}
                        </span>
                      </div>
                      <QuickContactActions
                        phone={s.guardianPhone}
                        studentName={s.name}
                        committeeName={committee.name}
                        room={committee.room}
                        variant="compact"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Active Requests Section */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                الطلبات النشطة ({activeRequests.length})
              </h3>
            </div>

            {activeRequests.length === 0 ? (
              <div className="py-6 px-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-center">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  اللجنة مستقرة ولا توجد طلبات مفتوحة حالياً
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {activeRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2 text-red-800 dark:text-red-300 font-bold text-sm">
                        <RequestIcon type={req.type} className="w-4 h-4 shrink-0" />
                        <span>{REQUEST_TYPE_META[req.type].label}</span>
                      </div>
                      <div className="text-xs font-mono tabular-nums text-red-700 dark:text-red-300">
                        منذ <span dir="ltr">{formatElapsed(req.createdAt, nowMs)}</span>
                      </div>
                    </div>

                    <div className="text-xs text-slate-700 dark:text-slate-300 space-y-1">
                      {(req.studentName || req.seatNumber) && (
                        <p>
                          <span className="text-slate-500 dark:text-slate-400">الطالب: </span>
                          <span className="font-semibold">
                            {req.studentName || 'غير محدد'}
                            {req.seatNumber ? ` — مقعد ${req.seatNumber}` : ''}
                          </span>
                        </p>
                      )}
                      {req.items && req.items.length > 0 && (
                        <p>
                          <span className="text-slate-500 dark:text-slate-400">التفاصيل: </span>
                          <span className="font-medium">{req.items.join('، ')}</span>
                        </p>
                      )}
                      {req.notes && (
                        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                          {req.notes}
                        </p>
                      )}
                      <p className="text-slate-500 dark:text-slate-400 tabular-nums pt-1">
                        وقت الإرسال: {formatTimeShort(req.createdAt)} · الحالة:{' '}
                        <span className="font-semibold text-red-700 dark:text-red-300">
                          {REQUEST_STATUS_META[req.status].label}
                        </span>
                      </p>
                    </div>

                    {(req.studentName || req.seatNumber) && (
                      <QuickContactActions
                        absent={req.type === RequestType.ABSENCE}
                        phone={resolveRequestPhone(req, committee)}
                        studentName={req.studentName}
                        committeeName={committee.name}
                        room={committee.room}
                        variant="default"
                      />
                    )}

                    {isLive && (
                      <div className="flex items-center gap-2 pt-1">
                        {req.status === RequestStatus.PENDING && (
                          <button
                            type="button"
                            disabled={busyReqId === req.id}
                            onClick={() => handleRequestAction(req.id, onAcknowledge)}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            {busyReqId === req.id ? 'جاري التنفيذ...' : 'تم التوجيه'}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyReqId === req.id}
                          onClick={() => handleRequestAction(req.id, onResolve)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 py-2 text-xs font-semibold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {busyReqId === req.id ? 'جاري التنفيذ...' : 'إنهاء ومعالجة'}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Resolved History for This Committee */}
          <section className="pt-4 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
              {isPast ? 'الطلبات والأحداث المسجلة في هذا اليوم' : 'الطلبات المعالجة اليوم'} ({resolvedRequests.length})
            </h3>
            {resolvedRequests.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                لم يتم تسجيل طلبات سابقة لهذه اللجنة خلال هذه الفترة.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {resolvedRequests.map((req) => (
                  <div key={req.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                        <RequestIcon type={req.type} className="w-3.5 h-3.5 text-slate-500" />
                        <span>{REQUEST_TYPE_META[req.type].label}</span>
                      </div>
                      <p className="text-slate-500 dark:text-slate-400">
                        {[req.studentName, req.items?.join('، '), req.notes].filter(Boolean).join(' · ') || 'تمت المعالجة'}
                      </p>
                    </div>
                    <div className="text-left shrink-0 text-slate-500 dark:text-slate-400 tabular-nums">
                      <div>{formatTimeShort(req.createdAt)}</div>
                      <div className="text-emerald-700 dark:text-emerald-400">
                        استجابة {formatDurationBetween(req.createdAt, req.resolvedAt)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
