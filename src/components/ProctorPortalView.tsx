import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BellRing,
  Check,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  DoorOpen,
  FileCheck2,
  FileInput,
  FileText,
  PenTool,
  Pencil,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  Send,
  UserX,
} from 'lucide-react';
import {
  AttendanceStatus,
  Committee,
  CommitteeRequest,
  CountdownStage,
  EMERGENCY_REASONS,
  REQUEST_STATUS_META,
  REQUEST_TYPE_META,
  RequestStatus,
  RequestType,
  URGENT_ATTENDANCE_REASONS,
} from '../types/control';
import { CreateRequestInput } from '../hooks/useControlRoom';
import {
  LiveScheduleState,
  ResolvedProctorDuty,
  resolveScheduledPeriodForDisplay,
} from '../utils/schedule';
import { formatElapsed, formatTimeShort } from '../utils/time';
import {
  playDispatchNoticeTone,
  playResolvedNoticeTone,
  triggerShortVibration,
  unlockAudioContext,
} from '../utils/sound';
import { formatActionError } from '../utils/errorFormat';
import { CircularCountdown } from './CircularCountdown';
import { RequestIcon } from './RequestIcon';

interface ProctorPortalViewProps {
  committees: Committee[];
  requests: CommitteeRequest[];
  selectedCommitteeId: string;
  lockedCommittee: boolean;
  schedule: LiveScheduleState;
  proctorDuty?: ResolvedProctorDuty | null;
  nowMs: number;
  onSelectCommittee: (id: string) => void;
  onSubmitRequest: (input: CreateRequestInput) => Promise<unknown>;
  onUpdateAttendance: (
    committeeId: string,
    payload: {
      updates?: Array<{ studentId: string; status: string }>;
      markAllStatus?: string;
      submit?: boolean;
      notifyAbsence?: boolean;
    }
  ) => Promise<{
    committee: Committee;
    createdAbsenceRequests: CommitteeRequest[];
    resolvedAbsenceRequests?: CommitteeRequest[];
  }>;
  onAddStudent: (
    committeeId: string,
    name: string,
    seatNumber?: string,
    guardianPhone?: string
  ) => Promise<unknown>;
  onUpdatePapers?: (
    committeeId: string,
    payload: { papersReceivedAt?: string | null; papersReturnedAt?: string | null }
  ) => Promise<Committee>;
  onShowQr?: (committee: Committee) => void;
  onBackToControl?: () => void;
}

type TeacherSection = 'attendance' | 'emergency_exit' | 'urgent_call';

const QUICK_SUPPLY_BUTTONS = [
  { id: 'papers', label: 'طلب أوراق', item: 'أوراق إجابة إضافية', Icon: FileText },
  { id: 'pens', label: 'أقلام', item: 'أقلام حبر', Icon: PenTool },
  { id: 'pencils', label: 'مرسام', item: 'مرسام (قلم رصاص)', Icon: Pencil },
] as const;

export function ProctorPortalView({
  committees,
  requests,
  selectedCommitteeId,
  lockedCommittee,
  schedule,
  proctorDuty,
  nowMs,
  onSelectCommittee,
  onSubmitRequest,
  onUpdateAttendance,
  onAddStudent,
  onUpdatePapers,
  onShowQr,
  onBackToControl,
}: ProctorPortalViewProps) {
  const committee = useMemo(
    () => committees.find((c) => c.id === selectedCommitteeId) ?? committees[0],
    [committees, selectedCommitteeId]
  );

  const [section, setSection] = useState<TeacherSection>('attendance');

  // Attendance state
  const [studentSearch, setStudentSearch] = useState('');
  const [savingAttendance, setSavingAttendance] = useState(false);
  const [confirmResetAttendance, setConfirmResetAttendance] = useState(false);
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [newStudentName, setNewStudentName] = useState('');
  const [newStudentSeat, setNewStudentSeat] = useState('');
  const [newStudentPhone, setNewStudentPhone] = useState('');

  // Quick supply sending state
  const [sendingQuickSupply, setSendingQuickSupply] = useState<string | null>(null);
  const [updatingPapers, setUpdatingPapers] = useState<'receive' | 'return' | null>(null);

  // Emergency exit state
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [manualStudentName, setManualStudentName] = useState('');
  const [manualSeatNumber, setManualSeatNumber] = useState('');
  const [exitReasons, setExitReasons] = useState<string[]>([]);
  const [exitNotes, setExitNotes] = useState('');

  // Urgent attendance call state
  const [urgentReasons, setUrgentReasons] = useState<string[]>([]);
  const [urgentNotes, setUrgentNotes] = useState('');

  const [addingStudent, setAddingStudent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [resolvedToast, setResolvedToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const prevStatusesRef = useRef<Map<string, RequestStatus> | null>(null);
  const prevCommitteeIdRef = useRef<string | undefined>(undefined);
  const resolvedTimerRef = useRef<number | null>(null);
  const sectionPanelRef = useRef<HTMLDivElement | null>(null);

  const committeeRequests = useMemo(() => {
    if (!committee) return [];
    return requests.filter((r) => r.committeeId === committee.id);
  }, [requests, committee]);

  const activeRequests = committeeRequests.filter((r) => r.status !== RequestStatus.RESOLVED);
  const hasDispatchedRequest = activeRequests.some((r) => r.status === RequestStatus.IN_PROGRESS);

  const students = committee?.students ?? [];
  const attendanceStats = useMemo(() => {
    let present = 0;
    let absent = 0;
    let unmarked = 0;
    for (const s of students) {
      if (s.status === AttendanceStatus.PRESENT) present++;
      else if (s.status === AttendanceStatus.ABSENT) absent++;
      else unmarked++;
    }
    return { total: students.length, present, absent, unmarked };
  }, [students]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) => s.name.toLowerCase().includes(q) || s.seatNumber.toLowerCase().includes(q)
    );
  }, [students, studentSearch]);

  const showToast = (msg: string) => {
    setError(null);
    setFeedback(msg);
    window.setTimeout(() => setFeedback((curr) => (curr === msg ? null : curr)), 5000);
  };

  // Unlock AudioContext on first user interaction (required by mobile Safari/Chrome autoplay policies)
  useEffect(() => {
    const handleFirstGesture = () => {
      unlockAudioContext();
    };
    window.addEventListener('pointerdown', handleFirstGesture, { once: true, passive: true });
    window.addEventListener('touchstart', handleFirstGesture, { once: true, passive: true });
    window.addEventListener('keydown', handleFirstGesture, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('touchstart', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
  }, []);

  // Cleanup completion toast timeout on unmount
  useEffect(() => {
    return () => {
      if (resolvedTimerRef.current !== null) {
        window.clearTimeout(resolvedTimerRef.current);
      }
    };
  }, []);

  // Detect live status transitions from Control Room (IN_PROGRESS -> sound+vibrate, RESOLVED -> green toast)
  const activeCommitteeId = committee?.id;
  useEffect(() => {
    if (!activeCommitteeId) return;

    // Reset baseline without firing alerts when opening or switching committees
    if (prevCommitteeIdRef.current !== activeCommitteeId || prevStatusesRef.current === null) {
      prevCommitteeIdRef.current = activeCommitteeId;
      prevStatusesRef.current = new Map(committeeRequests.map((r) => [r.id, r.status]));
      return;
    }

    const prevMap = prevStatusesRef.current;
    let newlyDispatched = false;
    let newlyResolved = false;

    for (const req of committeeRequests) {
      const prevStatus = prevMap.get(req.id);
      if (prevStatus && prevStatus !== req.status) {
        if (req.status === RequestStatus.IN_PROGRESS) {
          newlyDispatched = true;
        } else if (req.status === RequestStatus.RESOLVED) {
          newlyResolved = true;
        }
      }
    }

    prevStatusesRef.current = new Map(committeeRequests.map((r) => [r.id, r.status]));

    if (newlyDispatched) {
      playDispatchNoticeTone();
      triggerShortVibration([120, 60, 140]);
    }

    if (newlyResolved) {
      playResolvedNoticeTone();
      triggerShortVibration(80);
      const msg = 'تمت معالجة الطلب وإغلاقه بنجاح';
      setResolvedToast(msg);
      if (resolvedTimerRef.current !== null) {
        window.clearTimeout(resolvedTimerRef.current);
      }
      resolvedTimerRef.current = window.setTimeout(() => {
        setResolvedToast((curr) => (curr === msg ? null : curr));
        resolvedTimerRef.current = null;
      }, 4500);
    }
  }, [activeCommitteeId, committeeRequests]);

  useEffect(() => {
    setStudentSearch('');
    setConfirmResetAttendance(false);
    setShowAddStudent(false);
    setNewStudentName('');
    setNewStudentSeat('');
    setNewStudentPhone('');
    setSelectedStudentId('');
    setManualStudentName('');
    setManualSeatNumber('');
    setExitReasons([]);
    setExitNotes('');
    setUrgentReasons([]);
    setUrgentNotes('');
    setError(null);
    setFeedback(null);
    setResolvedToast(null);
  }, [activeCommitteeId]);

  if (!committee) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        لا توجد لجان مضافة بعد.
      </div>
    );
  }

  // Allow toggling a student's status freely (tap active status again to undo back to unmarked)
  const handleToggleStudentStatus = async (
    studentId: string,
    currentStatus: AttendanceStatus,
    targetStatus: AttendanceStatus,
    studentName: string
  ) => {
    unlockAudioContext();
    setError(null);
    const nextStatus =
      currentStatus === targetStatus ? AttendanceStatus.UNMARKED : targetStatus;
    try {
      const res = await onUpdateAttendance(committee.id, {
        updates: [{ studentId, status: nextStatus }],
        notifyAbsence: nextStatus === AttendanceStatus.ABSENT,
      });
      if ((res.resolvedAbsenceRequests?.length ?? 0) > 0) {
        showToast(`تم تعديل حالة ${studentName} وإلغاء تنبيه الغياب من شاشة الكنترول تلقائياً.`);
      } else if ((res.createdAbsenceRequests?.length ?? 0) > 0) {
        showToast(`تم تسجيل غياب ${studentName} وظهوره مباشرة في الكنترول مع رقم الجوال.`);
      }
    } catch (err) {
      setError(formatActionError(err, 'تعذر تعديل حالة الطالب'));
    }
  };

  const handleMarkAllPresent = async () => {
    setSavingAttendance(true);
    setConfirmResetAttendance(false);
    setError(null);
    try {
      const res = await onUpdateAttendance(committee.id, {
        markAllStatus: AttendanceStatus.PRESENT,
      });
      if ((res.resolvedAbsenceRequests?.length ?? 0) > 0) {
        showToast('تم تعديل الكشف لتحضير الجميع (حاضر) وإلغاء تنبيهات الغياب السابقة.');
      } else {
        showToast('تم تحضير جميع طلاب القاعة (حاضر). يمكنك تعديل أي طالب بالضغط على اسمه.');
      }
    } catch (err) {
      setError(formatActionError(err, 'تعذر تحديث الكشف'));
    } finally {
      setSavingAttendance(false);
    }
  };

  const handleResetAllAttendance = async () => {
    setSavingAttendance(true);
    setConfirmResetAttendance(false);
    setError(null);
    try {
      await onUpdateAttendance(committee.id, {
        markAllStatus: AttendanceStatus.UNMARKED,
      });
      showToast('تم مسح التحضير وإعادة ضبط الكشف لتتمكن من إعادة التحضير.');
    } catch (err) {
      setError(formatActionError(err, 'تعذر إعادة ضبط الكشف'));
    } finally {
      setSavingAttendance(false);
    }
  };

  const handleSubmitAttendance = async () => {
    unlockAudioContext();
    setSavingAttendance(true);
    setError(null);
    try {
      const res = await onUpdateAttendance(committee.id, {
        submit: true,
        notifyAbsence: true,
      });
      if (res.createdAbsenceRequests.length > 0) {
        showToast(
          `تم اعتماد التحضير وإرسال تنبيه غياب للكنترول (${res.createdAbsenceRequests.length} طالب). يمكنك التعديل في أي وقت.`
        );
      } else if (attendanceStats.absent > 0) {
        showToast('تم تحديث كشف التحضير بنجاح (تنبيه الغياب مسجل في الكنترول).');
      } else {
        showToast('تم اعتماد التحضير وإرسال النتيجة للكنترول — جميع الطلاب حاضرون.');
      }
    } catch (err) {
      setError(formatActionError(err, 'تعذر اعتماد التحضير'));
    } finally {
      setSavingAttendance(false);
    }
  };

  const handleTogglePapersReceived = async () => {
    if (!onUpdatePapers) return;
    setUpdatingPapers('receive');
    setError(null);
    try {
      const nextVal = committee.papersReceivedAt ? null : new Date().toISOString();
      await onUpdatePapers(committee.id, { papersReceivedAt: nextVal });
      if (nextVal) {
        showToast(
          `تم تسجيل استلام أوراق الاختبار من الكنترول الساعة ${formatTimeShort(nextVal)}.`
        );
      } else {
        showToast('تم إلغاء تسجيل استلام أوراق الاختبار.');
      }
    } catch (err) {
      setError(formatActionError(err, 'تعذر تحديث حالة استلام الأوراق'));
    } finally {
      setUpdatingPapers(null);
    }
  };

  const handleTogglePapersReturned = async () => {
    if (!onUpdatePapers) return;
    setUpdatingPapers('return');
    setError(null);
    try {
      const nextVal = committee.papersReturnedAt ? null : new Date().toISOString();
      await onUpdatePapers(committee.id, { papersReturnedAt: nextVal });
      if (nextVal) {
        showToast(
          `تم تسجيل تسليم أوراق الاختبار للكنترول بعد الانتهاء الساعة ${formatTimeShort(nextVal)}.`
        );
      } else {
        showToast('تم إلغاء تسجيل تسليم الأوراق للكنترول.');
      }
    } catch (err) {
      setError(formatActionError(err, 'تعذر تحديث حالة تسليم الأوراق'));
    } finally {
      setUpdatingPapers(null);
    }
  };

  const handleQuickSupplyRequest = async (id: string, label: string, item: string) => {
    unlockAudioContext();
    setSendingQuickSupply(id);
    setError(null);
    try {
      await onSubmitRequest({
        committeeId: committee.id,
        type: RequestType.SUPPLIES,
        items: [item],
        notes: `طلب سريع من شاشة المعلم (${label})`,
      });
      showToast(`تم إرسال (${label}) إلى شاشة الكنترول باللون الأحمر فوراً.`);
    } catch (err) {
      setError(formatActionError(err, 'تعذر إرسال الطلب'));
    } finally {
      setSendingQuickSupply(null);
    }
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStudentName.trim() || addingStudent) return;
    setAddingStudent(true);
    setError(null);
    try {
      await onAddStudent(
        committee.id,
        newStudentName.trim(),
        newStudentSeat.trim() || undefined,
        newStudentPhone.trim() || undefined
      );
      setNewStudentName('');
      setNewStudentSeat('');
      setNewStudentPhone('');
      setShowAddStudent(false);
      showToast('تمت إضافة الطالب إلى كشف القاعة.');
    } catch (err) {
      setError(formatActionError(err, 'تعذر إضافة الطالب'));
    } finally {
      setAddingStudent(false);
    }
  };

  const toggleItem = (list: string[], setList: (v: string[]) => void, item: string) => {
    setList(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  };

  const handleSelectSection = (nextSection: TeacherSection) => {
    setSection(nextSection);
    setError(null);
    if (nextSection !== 'attendance') {
      window.requestAnimationFrame(() => {
        sectionPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }
  };

  const handleSubmitEmergencyExit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    unlockAudioContext();
    setSubmitting(true);
    setError(null);
    try {
      const chosen = students.find((s) => s.id === selectedStudentId);
      await onSubmitRequest({
        committeeId: committee.id,
        type: RequestType.EMERGENCY_EXIT,
        studentName: chosen ? chosen.name : manualStudentName.trim() || undefined,
        seatNumber: chosen ? chosen.seatNumber : manualSeatNumber.trim() || undefined,
        guardianPhone: chosen?.guardianPhone || undefined,
        items: exitReasons.length > 0 ? exitReasons : ['خروج طالب اضطراري للضرورة'],
        notes: exitNotes.trim() || undefined,
      });
      setSelectedStudentId('');
      setManualStudentName('');
      setManualSeatNumber('');
      setExitReasons([]);
      setExitNotes('');
      showToast('تم إرسال طلب خروج الطالب الاضطراري وتنبيه الكنترول باللون الأحمر فوراً.');
    } catch (err) {
      setError(formatActionError(err, 'تعذر إرسال طلب الخروج الاضطراري'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitUrgentCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    unlockAudioContext();
    setSubmitting(true);
    setError(null);
    try {
      await onSubmitRequest({
        committeeId: committee.id,
        type: RequestType.URGENT_ATTENDANCE,
        items:
          urgentReasons.length > 0 ? urgentReasons : ['طلب حضور عاجل للكنترول إلى القاعة'],
        notes: urgentNotes.trim() || undefined,
      });
      setUrgentReasons([]);
      setUrgentNotes('');
      showToast('تم إرسال نداء الحضور العاجل للقاعة — يظهر الآن بالأحمر على شاشة الكنترول.');
    } catch (err) {
      setError(formatActionError(err, 'تعذر إرسال النداء العاجل'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto space-y-3.5 pb-8">
      {/* Mobile-First Teacher Hall Header Card */}
      <header className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-xs font-semibold text-red-700 dark:text-red-400">
                شاشة المعلم مشرف اللجنة
              </p>
              <div className="flex items-center gap-1">
                {onShowQr && (
                <button
                  type="button"
                  onClick={() => onShowQr(committee)}
                  aria-label="عرض باركود القاعة"
                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <QrCode className="w-4 h-4" />
                </button>
                )}
                {onBackToControl && (
                  <button
                    type="button"
                    onClick={onBackToControl}
                    aria-label="العودة لشاشة الكنترول"
                    className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1 truncate">
              {committee.name}
              {(committee.room ?? '').trim() ? ` · ${(committee.room ?? '').trim()}` : ''}
            </h1>
            {(() => {
              const resolvedPeriod = resolveScheduledPeriodForDisplay(schedule);
              return (
                <>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    {proctorDuty?.proctorName || committee.proctorName}{' '}
                    <span aria-hidden="true">·</span> {resolvedPeriod.subject}
                    {(committee.floor ?? '').trim() && (
                      <>
                        {' '}
                        <span aria-hidden="true">·</span> {(committee.floor ?? '').trim()}
                      </>
                    )}
                  </p>
                  {(proctorDuty?.reserve1 || proctorDuty?.reserve2) && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {[
                        proctorDuty.reserve1 ? `منتظر أول: ${proctorDuty.reserve1}` : '',
                        proctorDuty.reserve2 ? `منتظر ثاني: ${proctorDuty.reserve2}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                    {schedule.stageName} · {schedule.day.dayName}
                    {schedule.dateText ? ` ${schedule.dateText}` : ''} ·{' '}
                    {resolvedPeriod.periodLabel}
                    {resolvedPeriod.timeRange ? (
                      <>
                        {' · '}
                        <span dir="ltr" className="font-mono">
                          {resolvedPeriod.timeRange}
                        </span>
                      </>
                    ) : (
                      <span> (بدون اختبار)</span>
                    )}
                  </p>
                </>
              );
            })()}
          </div>

          {/* Circular Countdown Timer in Top-Left Corner of Teacher Screen */}
          <CircularCountdown schedule={schedule} size="md" />
        </div>

        {schedule.stage === CountdownStage.MIDPOINT && (
          <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
            <span>تنبيه: تم الوصول إلى منتصف وقت {schedule.periodLabel}</span>
            <span className="font-mono tabular-nums" dir="ltr">
              {schedule.midpointTime}
            </span>
          </div>
        )}

        {schedule.stage === CountdownStage.FINISHED && (
          <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-xs font-bold text-rose-800 dark:text-rose-200 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5">
              <BellRing className="w-4 h-4 shrink-0" />
              إشارة انتهاء: انتهى وقت {schedule.periodLabel}
            </span>
            <span className="font-mono tabular-nums" dir="ltr">
              {schedule.endTime}
            </span>
          </div>
        )}

        {/* Committee switcher when previewing from desktop/control */}
        {!lockedCommittee && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <label
              htmlFor="teacher-hall-select"
              className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0"
            >
              تبديل القاعة:
            </label>
            <select
              id="teacher-hall-select"
              value={committee.id}
              onChange={(e) => onSelectCommittee(e.target.value)}
              className="flex-1 min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {committees.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {(c.room ?? '').trim() ? ` — ${(c.room ?? '').trim()}` : ''} ({c.proctorName})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Quiet unboxed attendance summary + Exam Papers Pickup / Return Actions */}
        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
            <span>
              حاضر:{' '}
              <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {attendanceStats.present}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              غائب:{' '}
              <strong className="font-mono tabular-nums text-red-700 dark:text-red-400">
                {attendanceStats.absent}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              متبقي:{' '}
              <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {attendanceStats.unmarked}
              </strong>
            </span>
          </div>

          {onUpdatePapers && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={updatingPapers !== null}
                onClick={handleTogglePapersReceived}
                title={
                  committee.papersReceivedAt
                    ? `تم استلام أوراق الاختبار الساعة ${formatTimeShort(committee.papersReceivedAt)} (اضغط للإلغاء)`
                    : 'تأكيد استلام أوراق الاختبار من الكنترول'
                }
                className={`inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                  committee.papersReceivedAt
                    ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-500 hover:text-blue-700 dark:hover:text-blue-400'
                }`}
              >
                {committee.papersReceivedAt ? (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>استلام</span>
                    <span dir="ltr" className="font-mono tabular-nums text-[10px]">
                      {formatTimeShort(committee.papersReceivedAt)}
                    </span>
                  </>
                ) : (
                  <>
                    <FileInput className="w-3.5 h-3.5 shrink-0" />
                    <span>{updatingPapers === 'receive' ? '...' : 'استلام'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={updatingPapers !== null}
                onClick={handleTogglePapersReturned}
                title={
                  committee.papersReturnedAt
                    ? `تم تسليم الأوراق للكنترول الساعة ${formatTimeShort(committee.papersReturnedAt)} (اضغط للإلغاء)`
                    : 'تأكيد تسليم أوراق الاختبار للكنترول بعد الانتهاء وجمع الأوراق'
                }
                className={`inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                  committee.papersReturnedAt
                    ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-600 hover:text-emerald-700 dark:hover:text-emerald-400'
                }`}
              >
                {committee.papersReturnedAt ? (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>تسليم للكنترول</span>
                    <span dir="ltr" className="font-mono tabular-nums text-[10px]">
                      {formatTimeShort(committee.papersReturnedAt)}
                    </span>
                  </>
                ) : (
                  <>
                    <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{updatingPapers === 'return' ? '...' : 'تسليم للكنترول'}</span>
                  </>
                )}
              </button>
            </div>
          )}

          {committee.attendanceSubmittedAt && (
            <span className="text-emerald-700 dark:text-emerald-400 font-medium tabular-nums">
              معتمد {formatTimeShort(committee.attendanceSubmittedAt)}
            </span>
          )}
        </div>
      </header>

      {/* Live Active Requests Banner (Red when pending -> Amber with animated icon when dispatched) */}
      {activeRequests.length > 0 && (
        <section
          aria-label="الطلبات المفتوحة حالياً في الكنترول"
          aria-live="polite"
          className={`rounded-2xl border p-4 space-y-2.5 transition-colors duration-300 ${
            hasDispatchedRequest
              ? 'border-amber-400 dark:border-amber-600 bg-amber-400 dark:bg-amber-600 text-slate-950 dark:text-white shadow-sm'
              : 'border-red-800 bg-red-700 text-white'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {hasDispatchedRequest ? (
                <BellRing
                  className="w-4 h-4 shrink-0 animate-bounce text-slate-950 dark:text-white"
                  aria-hidden="true"
                />
              ) : (
                <BellRing className="w-4 h-4 shrink-0 text-red-100" aria-hidden="true" />
              )}
              <span className="text-xs font-extrabold">
                {hasDispatchedRequest
                  ? 'تم استلام طلبك، يتم التوجيه الآن'
                  : `طلبات نشطة الآن على شاشة الكنترول (${activeRequests.length})`}
              </span>
            </div>
            <span
              className={`text-[11px] font-semibold shrink-0 ${
                hasDispatchedRequest ? 'text-amber-950/80 dark:text-amber-100' : 'text-red-100'
              }`}
            >
              تحديث لحظي
            </span>
          </div>
          <div
            className={`divide-y ${
              hasDispatchedRequest ? 'divide-slate-950/15 dark:divide-white/20' : 'divide-white/20'
            }`}
          >
            {activeRequests.map((req) => {
              const isDispatched = req.status === RequestStatus.IN_PROGRESS;
              return (
                <div key={req.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0 font-semibold">
                    <RequestIcon type={req.type} className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      {REQUEST_TYPE_META[req.type].label}
                      {req.studentName
                        ? ` — ${req.studentName}`
                        : req.items && req.items.length > 0
                          ? ` — ${req.items.join('، ')}`
                          : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-[11px]">
                    <span
                      className={`inline-flex items-center gap-1 font-bold ${
                        hasDispatchedRequest
                          ? isDispatched
                            ? 'text-slate-950 dark:text-white'
                            : 'text-amber-950/80 dark:text-amber-100'
                          : 'text-red-100 font-medium'
                      }`}
                    >
                      {isDispatched && (
                        <span
                          className="w-2 h-2 rounded-full bg-emerald-700 dark:bg-emerald-300 animate-pulse"
                          aria-hidden="true"
                        />
                      )}
                      {isDispatched ? 'تم التوجيه' : REQUEST_STATUS_META[req.status].label}
                    </span>
                    <span
                      className={`font-mono tabular-nums px-1.5 py-0.5 rounded ${
                        hasDispatchedRequest
                          ? 'bg-slate-950/10 dark:bg-black/25'
                          : 'bg-black/20'
                      }`}
                      dir="ltr"
                    >
                      {formatElapsed(req.createdAt, nowMs)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Green Completion Toast when Control resolves/closes a request */}
      {resolvedToast && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2.5 p-3.5 rounded-xl bg-emerald-600 text-white border border-emerald-700 shadow-sm text-xs font-bold"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{resolvedToast}</span>
        </div>
      )}

      {/* Feedback / Error Notice */}
      {feedback && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-800 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Row 1: 3 Primary Mobile Action Mode Switcher */}
      <nav aria-label="خدمات مشرف اللجنة" className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => handleSelectSection('attendance')}
          className={`flex flex-col items-center justify-center gap-1.5 min-h-[76px] p-3 rounded-2xl border text-center transition-all active:scale-[0.98] cursor-pointer ${
            section === 'attendance'
              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100 font-bold'
              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 font-semibold'
          }`}
        >
          <ClipboardCheck className="w-5 h-5" aria-hidden="true" />
          <span className="text-xs leading-tight">تحضير الطلاب</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectSection('emergency_exit')}
          className={`flex flex-col items-center justify-center gap-1.5 min-h-[76px] p-3 rounded-2xl border text-center transition-all active:scale-[0.98] cursor-pointer ${
            section === 'emergency_exit'
              ? 'bg-red-700 text-white border-red-800 font-bold'
              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 font-semibold'
          }`}
        >
          <DoorOpen className="w-5 h-5" aria-hidden="true" />
          <span className="text-xs leading-tight">خروج طالب اضطراري</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectSection('urgent_call')}
          className={`flex flex-col items-center justify-center gap-1.5 min-h-[76px] p-3 rounded-2xl border text-center transition-all active:scale-[0.98] cursor-pointer ${
            section === 'urgent_call'
              ? 'bg-red-700 text-white border-red-800 font-bold'
              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 font-semibold'
          }`}
        >
          <BellRing className="w-5 h-5" aria-hidden="true" />
          <span className="text-xs leading-tight">حضور عاجل للقاعة</span>
        </button>
      </nav>

      {/* Row 2: 3 Direct 1-Tap Quick Supply Buttons (طلب أوراق · أقلام · مرسام) */}
      <section aria-label="طلبات سريعة للأدوات والأوراق" className="grid grid-cols-3 gap-2">
        {QUICK_SUPPLY_BUTTONS.map(({ id, label, item, Icon }) => {
          const isSending = sendingQuickSupply === id;
          return (
            <button
              key={id}
              type="button"
              disabled={sendingQuickSupply !== null}
              onClick={() => handleQuickSupplyRequest(id, label, item)}
              className="flex flex-col items-center justify-center gap-1.5 min-h-[68px] px-2.5 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-red-300 dark:hover:border-red-800 hover:bg-red-50/50 dark:hover:bg-red-950/30 active:scale-[0.97] disabled:opacity-60 transition-all cursor-pointer"
            >
              <Icon className="w-4 h-4 text-red-700 dark:text-red-400" aria-hidden="true" />
              <span className="text-xs font-bold leading-tight whitespace-nowrap">
                {isSending ? 'جاري الإرسال...' : label}
              </span>
            </button>
          );
        })}
      </section>

      {/* SECTION 1: STUDENT ATTENDANCE (تحضير الطلاب — قابل للتعديل في أي وقت) */}
      {section === 'attendance' && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  كشف تحضير طلاب القاعة ({attendanceStats.total})
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  يمكن تعديل الحضور والغياب في أي وقت — اضغط على الحالة مرة أخرى للتراجع عنها.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddStudent((v) => !v)}
                className="inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                إضافة طالب
              </button>
            </div>

            {showAddStudent && (
              <form
                onSubmit={handleCreateStudent}
                className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-2"
              >
                <input
                  type="text"
                  required
                  value={newStudentName}
                  onChange={(e) => setNewStudentName(e.target.value)}
                  placeholder="اسم الطالب الثلاثي"
                  className="sm:col-span-5 min-h-[42px] px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={newStudentSeat}
                  onChange={(e) => setNewStudentSeat(e.target.value)}
                  placeholder="المقعد"
                  className="sm:col-span-2 min-h-[42px] px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
                <input
                  type="tel"
                  dir="ltr"
                  value={newStudentPhone}
                  onChange={(e) => setNewStudentPhone(e.target.value)}
                  placeholder="05XXXXXXXX"
                  className="sm:col-span-3 min-h-[42px] px-3 py-2 text-xs font-mono text-right rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={addingStudent || !newStudentName.trim()}
                  className="sm:col-span-2 min-h-[42px] px-4 py-2 text-xs font-bold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {addingStudent ? 'جاري الحفظ...' : 'حفظ'}
                </button>
              </form>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="ابحث بالاسم أو رقم الجلوس..."
                  className="w-full h-11 pr-9 pl-3 text-xs leading-normal rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={savingAttendance}
                  onClick={handleMarkAllPresent}
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 h-11 px-3 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 rounded-xl whitespace-nowrap cursor-pointer"
                >
                  <CheckCheck className="w-4 h-4" />
                  الكل حاضر
                </button>

                {confirmResetAttendance ? (
                  <button
                    type="button"
                    disabled={savingAttendance}
                    onClick={handleResetAllAttendance}
                    className="inline-flex items-center justify-center gap-1 h-11 px-3 text-xs font-bold text-white bg-red-700 hover:bg-red-800 rounded-xl whitespace-nowrap cursor-pointer"
                  >
                    تأكيد المسح
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={savingAttendance}
                    onClick={() => setConfirmResetAttendance(true)}
                    title="إعادة ضبط التحضير"
                    className="inline-flex items-center justify-center gap-1 h-11 px-3 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    إعادة ضبط
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Touch-Friendly Student Roster Rows */}
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
            {filteredStudents.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-500">
                لا يوجد طالب مطابق للبحث
              </p>
            ) : (
              filteredStudents.map((stu) => {
                const isPresent = stu.status === AttendanceStatus.PRESENT;
                const isAbsent = stu.status === AttendanceStatus.ABSENT;
                return (
                  <div
                    key={stu.id}
                    className={`px-4 py-3 min-h-[60px] flex items-center justify-between gap-3 transition-colors ${
                      isAbsent
                        ? 'bg-red-50/70 dark:bg-red-950/25'
                        : isPresent
                          ? 'bg-emerald-50/30 dark:bg-emerald-950/10'
                          : ''
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-3">
                      <span className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono tabular-nums text-xs font-bold inline-flex items-center justify-center shrink-0">
                        {stu.seatNumber}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {stu.name}
                        </p>
                        {(stu.grade || stu.section || stu.nationalId || stu.guardianPhone) && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                            {[
                              stu.grade,
                              stu.section ? `شعبة ${stu.section}` : '',
                              stu.guardianPhone,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                        <p
                          className={`text-[11px] ${
                            isPresent
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : isAbsent
                                ? 'text-red-700 dark:text-red-400 font-semibold'
                                : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {isPresent ? 'حاضر (اضغط للتعديل)' : isAbsent ? 'غائب (اضغط للتعديل)' : 'لم يُحضّر بعد'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        aria-pressed={isPresent}
                        onClick={() =>
                          handleToggleStudentStatus(
                            stu.id,
                            stu.status,
                            AttendanceStatus.PRESENT,
                            stu.name
                          )
                        }
                        className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1 transition-all active:scale-[0.97] cursor-pointer ${
                          isPresent
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        حاضر
                      </button>
                      <button
                        type="button"
                        aria-pressed={isAbsent}
                        onClick={() =>
                          handleToggleStudentStatus(
                            stu.id,
                            stu.status,
                            AttendanceStatus.ABSENT,
                            stu.name
                          )
                        }
                        className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1 transition-all active:scale-[0.97] cursor-pointer ${
                          isAbsent
                            ? 'bg-red-700 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-red-50 dark:hover:bg-red-950/50'
                        }`}
                      >
                        <UserX className="w-3.5 h-3.5" />
                        غائب
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Submit / Update Attendance CTA */}
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
            <button
              type="button"
              disabled={savingAttendance}
              onClick={handleSubmitAttendance}
              className="w-full min-h-[50px] px-4 py-3 rounded-xl text-sm font-bold text-white bg-slate-900 dark:bg-red-700 hover:bg-slate-800 dark:hover:bg-red-800 active:scale-[0.99] disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <Send className="w-4 h-4" />
              {savingAttendance
                ? 'جاري الحفظ...'
                : attendanceStats.absent > 0
                  ? `اعتماد / تحديث التحضير وإبلاغ الكنترول بالغياب (${attendanceStats.absent})`
                  : 'اعتماد / تحديث التحضير وإرسال للكنترول'}
            </button>
          </div>
        </section>
      )}

      {/* SECTION 2: EMERGENCY STUDENT EXIT (طلب خروج طالب اضطراري) */}
      {section === 'emergency_exit' && (
        <div ref={sectionPanelRef}>
          <form
            onSubmit={handleSubmitEmergencyExit}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
          >
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                طلب خروج طالب اضطراري
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                يظهر فوراً باللون الأحمر في الكنترول لتوجيه مرافقة مشرف الدور.
              </p>
            </div>

            <div>
              <label
                htmlFor="exit-student-select"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                اختر الطالب من كشف القاعة
              </label>
              <select
                id="exit-student-select"
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="w-full min-h-[46px] px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="">— اختر من القائمة أو اكتب الاسم أدناه —</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    مقعد {s.seatNumber} — {s.name}
                  </option>
                ))}
              </select>
            </div>

            {!selectedStudentId && (
              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    اسم الطالب (اختياري)
                  </label>
                  <input
                    type="text"
                    value={manualStudentName}
                    onChange={(e) => setManualStudentName(e.target.value)}
                    placeholder="الاسم الثلاثي"
                    className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    المقعد
                  </label>
                  <input
                    type="text"
                    value={manualSeatNumber}
                    onChange={(e) => setManualSeatNumber(e.target.value)}
                    placeholder="12"
                    className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            )}

            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                سبب الخروج الاضطراري
              </span>
              <div className="grid grid-cols-2 gap-2">
                {EMERGENCY_REASONS.map((reason) => {
                  const active = exitReasons.includes(reason);
                  return (
                    <button
                      key={reason}
                      type="button"
                      onClick={() => toggleItem(exitReasons, setExitReasons, reason)}
                      className={`min-h-[46px] px-3 py-2 rounded-xl text-xs font-semibold border text-center transition-colors cursor-pointer ${
                        active
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                          : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {reason}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                ملاحظات إضافية (اختياري)
              </label>
              <textarea
                rows={2}
                value={exitNotes}
                onChange={(e) => setExitNotes(e.target.value)}
                placeholder="مثال: يحتاج مرافقة فورية للعيادة"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 resize-none"
              />
            </div>

            {feedback && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-800 dark:text-emerald-300"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{feedback}</span>
              </div>
            )}
            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-800 dark:text-red-300"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[52px] px-5 py-3 text-sm font-bold text-white bg-red-700 hover:bg-red-800 active:scale-[0.99] disabled:opacity-60 rounded-xl inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <DoorOpen className="w-5 h-5" />
              {submitting ? 'جاري الإرسال...' : 'إرسال طلب خروج طالب اضطراري'}
            </button>
          </form>
        </div>
      )}

      {/* SECTION 3: URGENT CALL TO HALL (طلب عاجل للحضور للقاعة) */}
      {section === 'urgent_call' && (
        <div ref={sectionPanelRef}>
          <form
            onSubmit={handleSubmitUrgentCall}
            className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 p-5 space-y-4"
          >
            <div>
              <h2 className="text-base font-bold text-red-700 dark:text-red-400">
                طلب عاجل للحضور للقاعة
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                يُطلق تنبيهاً صوتياً فورياً وتتحول {committee.name}
                {(committee.room ?? '').trim() ? ` (${(committee.room ?? '').trim()})` : ''} للأحمر على شاشة الكنترول لحضور المشرف فوراً.
              </p>
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                حدد سبب الطلب العاجل (اختياري)
              </span>
              <div className="grid grid-cols-2 gap-2">
                {URGENT_ATTENDANCE_REASONS.map((reason) => {
                  const active = urgentReasons.includes(reason);
                  return (
                    <button
                      key={reason}
                      type="button"
                      onClick={() => toggleItem(urgentReasons, setUrgentReasons, reason)}
                      className={`min-h-[48px] px-3 py-2 rounded-xl text-xs font-semibold border text-center transition-colors cursor-pointer ${
                        active
                          ? 'bg-red-700 text-white border-red-800'
                          : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {reason}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                تفاصيل إضافية للكنترول (اختياري)
              </label>
              <textarea
                rows={2}
                value={urgentNotes}
                onChange={(e) => setUrgentNotes(e.target.value)}
                placeholder="اكتب أي تفاصيل تساعد مشرف الدور قبل وصوله للقاعة..."
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 resize-none"
              />
            </div>

            {feedback && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-800 dark:text-emerald-300"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{feedback}</span>
              </div>
            )}
            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-800 dark:text-red-300"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[56px] px-5 py-3 text-sm font-bold text-white bg-red-700 hover:bg-red-800 active:scale-[0.99] disabled:opacity-60 rounded-xl inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <BellRing className="w-5 h-5" />
              {submitting ? 'جاري إرسال النداء...' : 'إرسال طلب عاجل للحضور للقاعة الآن'}
            </button>
          </form>
        </div>
      )}

      {/* Recent Committee Log */}
      {committeeRequests.length > 0 && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2.5">
            آخر الطلبات المرسلة من {committee.name}
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {committeeRequests.slice(0, 5).map((req) => (
              <div key={req.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-slate-800 dark:text-slate-200 font-medium min-w-0">
                  <RequestIcon type={req.type} className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span className="truncate">
                    {REQUEST_TYPE_META[req.type].label}
                    {req.studentName
                      ? ` · ${req.studentName}`
                      : req.items && req.items.length > 0
                        ? ` · ${req.items.join('، ')}`
                        : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                  <span
                    className={`font-semibold ${
                      req.status === RequestStatus.RESOLVED
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : req.status === RequestStatus.IN_PROGRESS
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {req.status === RequestStatus.RESOLVED
                      ? 'مُعالج / محفوظ'
                      : REQUEST_STATUS_META[req.status].label}
                  </span>
                  <span className="text-slate-400 font-mono">
                    <Clock className="w-3 h-3 inline ml-0.5" aria-hidden="true" />
                    {formatTimeShort(req.createdAt)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
