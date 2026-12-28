import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Check, Clock, Download, Search } from 'lucide-react';
import {
  Committee,
  CommitteeRequest,
  ExamSession,
  REQUEST_STATUS_META,
  REQUEST_TYPE_META,
  RequestStatus,
  RequestType,
} from '../types/control';
import { resolveRequestPhone } from '../utils/phone';
import { ExamDayOption, inferRequestExamDayId } from '../utils/schedule';
import {
  exportRequestsCsv,
  formatDurationBetween,
  formatElapsed,
  formatTimeShort,
} from '../utils/time';
import { QuickContactActions } from './QuickContactActions';
import { RequestIcon } from './RequestIcon';

interface RequestsLogViewProps {
  requests: CommitteeRequest[];
  committees: Committee[];
  session: ExamSession;
  examDays: ExamDayOption[];
  liveDayId: string;
  nowMs: number;
  onAcknowledge: (requestId: string) => Promise<unknown> | void;
  onResolve: (requestId: string) => Promise<unknown> | void;
  onNewRequest: () => void;
}

export function RequestsLogView({
  requests,
  committees,
  session,
  examDays,
  liveDayId,
  nowMs,
  onAcknowledge,
  onResolve,
  onNewRequest,
}: RequestsLogViewProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | RequestType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'resolved'>('all');
  const [dayFilter, setDayFilter] = useState<string>('today');
  const [busyReqId, setBusyReqId] = useState<string | null>(null);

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

  const effectiveDayId = dayFilter === 'today' ? liveDayId : dayFilter;

  const dayNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of examDays) {
      map.set(d.id, d.dayName);
    }
    return map;
  }, [examDays]);

  const typeStripRef = useRef<HTMLDivElement | null>(null);
  const typeBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hasCenteredTypeRef = useRef(false);

  useEffect(() => {
    const container = typeStripRef.current;
    const btn = typeBtnRefs.current[typeFilter];
    if (!container || !btn) return;
    const behavior: ScrollBehavior = hasCenteredTypeRef.current ? 'smooth' : 'auto';
    const rafId = window.requestAnimationFrame(() => {
      const containerRect = container.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      if (containerRect.width === 0 || btnRect.width === 0) return;
      const delta =
        btnRect.left + btnRect.width / 2 - (containerRect.left + containerRect.width / 2);
      if (Math.abs(delta) >= 1) {
        container.scrollBy({ left: delta, behavior });
      }
      hasCenteredTypeRef.current = true;
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [typeFilter]);

  const committeeMap = useMemo(
    () => new Map(committees.map((c) => [c.id, c])),
    [committees]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((req) => {
      if (effectiveDayId !== 'all') {
        const reqDayId = inferRequestExamDayId(req, session, liveDayId);
        if (reqDayId !== effectiveDayId) return false;
      }
      if (typeFilter !== 'all' && req.type !== typeFilter) return false;
      if (statusFilter === 'active' && req.status === RequestStatus.RESOLVED) return false;
      if (statusFilter === 'resolved' && req.status !== RequestStatus.RESOLVED) return false;

      if (!q) return true;
      const com = committeeMap.get(req.committeeId);
      const haystack = [
        com?.name,
        com?.room,
        com?.proctorName,
        REQUEST_TYPE_META[req.type].label,
        req.studentName,
        req.seatNumber,
        resolveRequestPhone(req, com),
        req.items?.join(' '),
        req.notes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [requests, committeeMap, search, typeFilter, statusFilter, effectiveDayId, session, liveDayId]);

  // Retained CSV export logic without rendering the button in UI
  const _handleExportCsv = () => exportRequestsCsv(filtered, committees);
  void _handleExportCsv;
  void Download;

  return (
    <section className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200/85 dark:border-slate-800/85">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-3 min-w-0 w-full">
          <div className="relative min-w-[230px] w-full sm:w-auto sm:flex-initial">
            <Search
              className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باللجنة، الطالب، الملاحظ، أو التفاصيل..."
              className="w-full min-h-[40px] pr-9 pl-3 py-2 text-xs rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 surface-card text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/20 focus:border-[#0A2A66]/60"
            />
          </div>

          {examDays.length > 0 && (
            <div className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 surface-card self-start shrink-0">
              <CalendarDays className="w-3.5 h-3.5 text-[#0A2A66] dark:text-slate-200 shrink-0" aria-hidden="true" />
              <select
                aria-label="تصفية الطلبات حسب يوم الاختبار"
                value={dayFilter}
                onChange={(e) => setDayFilter(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 py-1.5 pl-1 focus:outline-none cursor-pointer"
              >
                <option value="today">
                  اليوم ({dayNameById.get(liveDayId) ?? 'الحالي'})
                </option>
                <option value="all">جميع الأيام</option>
                {examDays.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.dayName}
                    {d.id === liveDayId ? ' (اليوم)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/65 dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 self-start shrink-0">
            {(
              [
                ['all', 'الكل'],
                ['active', 'نشطة'],
                ['resolved', 'معالجة'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`px-3 py-1.5 text-xs rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === val
                    ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                    : 'text-slate-600 dark:text-slate-400 font-medium hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Horizontal Sliding Request-Type Filter Strip */}
          <div
            ref={typeStripRef}
            className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/65 dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 overflow-x-auto snap-x snap-proximity no-scrollbar max-w-full"
          >
            <button
              ref={(el) => {
                typeBtnRefs.current['all'] = el;
              }}
              type="button"
              onClick={() => setTypeFilter('all')}
              className={`snap-center px-3 py-1.5 text-xs rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                typeFilter === 'all'
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-[0_1px_2px_rgba(15,23,42,0.08)] font-semibold'
                  : 'text-slate-600 dark:text-slate-400 font-medium hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              جميع الأنواع
            </button>
            {Object.values(RequestType).map((t) => (
              <button
                key={t}
                ref={(el) => {
                  typeBtnRefs.current[t] = el;
                }}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`snap-center px-3 py-1.5 text-xs rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  typeFilter === t
                    ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-[0_1px_2px_rgba(15,23,42,0.08)] font-semibold'
                    : 'text-slate-600 dark:text-slate-400 font-medium hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {REQUEST_TYPE_META[t].shortLabel}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <div className="py-16 px-6 rounded-2xl border border-slate-200/85 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card text-center space-y-3">
          <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            لا توجد طلبات مطابقة للفلتر الحالي
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            ستظهر هنا جميع طلبات اللجان فور إرسالها مع وقت الاستجابة وتفاصيل المعالجة.
          </p>
          <button
            type="button"
            onClick={onNewRequest}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-xl shadow-xs transition-all cursor-pointer"
          >
            تسجيل طلب جديد
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Mobile Card List */}
          <div className="md:hidden space-y-3">
            {filtered.map((req) => {
              const com = committeeMap.get(req.committeeId);
              const isActive = req.status !== RequestStatus.RESOLVED;
              const detailText = [
                req.studentName
                  ? `${req.studentName}${req.seatNumber ? ` (مقعد ${req.seatNumber})` : ''}`
                  : req.seatNumber
                    ? `مقعد ${req.seatNumber}`
                    : null,
                req.items && req.items.length > 0 ? req.items.join('، ') : null,
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <article
                  key={req.id}
                  className={`rounded-xl border p-4 space-y-3 ${
                    isActive
                      ? 'border-red-300 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {com?.name ?? req.committeeId}
                        </span>
                        {com?.room?.trim() && (
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {com.room}
                          </span>
                        )}
                      </div>
                      <div
                        className={`mt-1 inline-flex items-center gap-1.5 text-xs font-bold ${
                          isActive
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <RequestIcon type={req.type} className="w-3.5 h-3.5" />
                        <span>{REQUEST_TYPE_META[req.type].label}</span>
                      </div>
                    </div>

                    <div className="text-left text-xs font-mono tabular-nums shrink-0">
                      <div className="text-slate-500 dark:text-slate-400">
                        {formatTimeShort(req.createdAt)}
                      </div>
                      {effectiveDayId === 'all' && (
                        <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                          {dayNameById.get(inferRequestExamDayId(req, session, liveDayId)) ?? ''}
                        </div>
                      )}
                      <div
                        className={`font-semibold mt-0.5 ${
                          req.status === RequestStatus.PENDING
                            ? 'text-red-700 dark:text-red-400'
                            : req.status === RequestStatus.IN_PROGRESS
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {REQUEST_STATUS_META[req.status].label}
                      </div>
                    </div>
                  </div>

                  {(detailText || req.notes) && (
                    <div className="text-xs space-y-1 text-slate-700 dark:text-slate-300">
                      {detailText && <p className="font-medium">{detailText}</p>}
                      {req.notes && (
                        <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                          {req.notes}
                        </p>
                      )}
                    </div>
                  )}

                  {(req.studentName || req.seatNumber) && (
                    <QuickContactActions
                      absent={req.type === RequestType.ABSENCE} phone={resolveRequestPhone(req, com)}
                      studentName={req.studentName}
                      committeeName={com?.name}
                      room={com?.room}
                      variant="default"
                    />
                  )}

                  <div className="pt-2.5 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {isActive ? (
                        <span className="text-red-700 dark:text-red-400 font-semibold" dir="ltr">
                          منذ {formatElapsed(req.createdAt, nowMs)}
                        </span>
                      ) : (
                        `استجابة: ${formatDurationBetween(req.createdAt, req.resolvedAt)}`
                      )}
                    </span>

                    {isActive ? (
                      <div className="flex items-center gap-2">
                        {req.status === RequestStatus.PENDING && (
                          <button
                            type="button"
                            disabled={busyReqId === req.id}
                            onClick={() => handleRequestAction(req.id, onAcknowledge)}
                            className="inline-flex items-center gap-1 min-h-[44px] px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 disabled:opacity-60 rounded-lg cursor-pointer"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            {busyReqId === req.id ? 'جاري...' : 'توجيه'}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyReqId === req.id}
                          onClick={() => handleRequestAction(req.id, onResolve)}
                          className="inline-flex items-center gap-1 min-h-[44px] px-3.5 py-2 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-60 rounded-lg cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {busyReqId === req.id ? 'جاري...' : 'إنهاء'}
                        </button>
                      </div>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500">
                        {req.handledBy || 'الكنترول'}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                  <th className="py-3 px-4 whitespace-nowrap">الوقت</th>
                  <th className="py-3 px-4 whitespace-nowrap">اللجنة</th>
                  <th className="py-3 px-4 whitespace-nowrap">نوع الطلب</th>
                  <th className="py-3 px-4">التفاصيل</th>
                  <th className="py-3 px-4 whitespace-nowrap">الحالة</th>
                  <th className="py-3 px-4 whitespace-nowrap">الانتظار / الاستجابة</th>
                  <th className="py-3 px-4 whitespace-nowrap text-left">الإجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filtered.map((req) => {
                  const com = committeeMap.get(req.committeeId);
                  const isActive = req.status !== RequestStatus.RESOLVED;
                  return (
                    <tr
                      key={req.id}
                      className={`transition-colors ${
                        isActive
                          ? 'bg-red-50/50 dark:bg-red-950/20 hover:bg-red-50 dark:hover:bg-red-950/35'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        <div>{formatTimeShort(req.createdAt)}</div>
                        {effectiveDayId === 'all' && (
                          <div className="font-sans text-[11px] text-slate-400 dark:text-slate-500">
                            {dayNameById.get(inferRequestExamDayId(req, session, liveDayId)) ?? ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {com?.name ?? req.committeeId}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">
                          {[com?.room?.trim(), com?.proctorName].filter(Boolean).join(' · ')}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div
                          className={`inline-flex items-center gap-1.5 font-semibold ${
                            isActive
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          <RequestIcon type={req.type} className="w-3.5 h-3.5" />
                          <span>{REQUEST_TYPE_META[req.type].label}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-md">
                        <div className="text-slate-800 dark:text-slate-200 font-medium">
                          {[
                            req.studentName
                              ? `${req.studentName}${req.seatNumber ? ` (مقعد ${req.seatNumber})` : ''}`
                              : req.seatNumber
                                ? `مقعد ${req.seatNumber}`
                                : null,
                            req.items && req.items.length > 0 ? req.items.join('، ') : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </div>
                        {req.notes && (
                          <p className="text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                            {req.notes}
                          </p>
                        )}
                        {(req.studentName || req.seatNumber) && (
                          <div className="mt-1.5">
                            <QuickContactActions
                              absent={req.type === RequestType.ABSENCE} phone={resolveRequestPhone(req, com)}
                              studentName={req.studentName}
                              committeeName={com?.name}
                              room={com?.room}
                              variant="compact"
                            />
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            req.status === RequestStatus.PENDING
                              ? 'text-red-700 dark:text-red-400'
                              : req.status === RequestStatus.IN_PROGRESS
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {REQUEST_STATUS_META[req.status].label}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                        {isActive ? (
                          <span className="text-red-700 dark:text-red-400 font-semibold" dir="ltr">
                            {formatElapsed(req.createdAt, nowMs)}
                          </span>
                        ) : (
                          formatDurationBetween(req.createdAt, req.resolvedAt)
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-left">
                        {isActive ? (
                          <div className="inline-flex items-center gap-1.5">
                            {req.status === RequestStatus.PENDING && (
                              <button
                                type="button"
                                disabled={busyReqId === req.id}
                                onClick={() => handleRequestAction(req.id, onAcknowledge)}
                                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 rounded-md cursor-pointer"
                              >
                                <Clock className="w-3.5 h-3.5" />
                                {busyReqId === req.id ? 'جاري...' : 'توجيه'}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyReqId === req.id}
                              onClick={() => handleRequestAction(req.id, onResolve)}
                              className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 text-xs font-semibold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-60 rounded-md cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              {busyReqId === req.id ? 'جاري...' : 'إنهاء'}
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500">
                            {req.handledBy || 'الكنترول'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
