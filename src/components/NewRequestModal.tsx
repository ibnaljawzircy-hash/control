import React, { useEffect, useRef, useState } from 'react';
import { Send, X } from 'lucide-react';
import {
  Committee,
  EMERGENCY_REASONS,
  REQUEST_TYPE_META,
  RequestType,
  SUPPLIES_PRESETS,
  URGENT_ATTENDANCE_REASONS,
} from '../types/control';
import { CreateRequestInput } from '../hooks/useControlRoom';
import { formatActionError } from '../utils/errorFormat';
import { RequestIcon } from './RequestIcon';

interface NewRequestModalProps {
  open: boolean;
  committees: Committee[];
  initialCommitteeId?: string;
  onClose: () => void;
  onSubmit: (input: CreateRequestInput) => Promise<unknown>;
}

const REQUEST_TYPES: RequestType[] = [
  RequestType.ABSENCE,
  RequestType.EMERGENCY_EXIT,
  RequestType.URGENT_ATTENDANCE,
  RequestType.SUPPLIES,
];

export function NewRequestModal({
  open,
  committees,
  initialCommitteeId,
  onClose,
  onSubmit,
}: NewRequestModalProps) {
  const [committeeId, setCommitteeId] = useState(initialCommitteeId || committees[0]?.id || '');
  const [type, setType] = useState<RequestType>(RequestType.ABSENCE);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [studentName, setStudentName] = useState('');
  const [seatNumber, setSeatNumber] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setCommitteeId(initialCommitteeId || committees[0]?.id || '');
      setType(RequestType.ABSENCE);
      setSelectedStudentId('');
      setStudentName('');
      setSeatNumber('');
      setGuardianPhone('');
      setSelectedItems([]);
      setNotes('');
      setError(null);
    }
    wasOpenRef.current = open;
  }, [open, initialCommitteeId, committees]);

  useEffect(() => {
    if (open && committees.length > 0 && !committees.some((c) => c.id === committeeId)) {
      setCommitteeId(committees[0].id);
    }
  }, [open, committees, committeeId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const currentCommittee = committees.find((c) => c.id === committeeId);
  const committeeStudents = currentCommittee?.students ?? [];

  const handleSelectStudent = (stuId: string) => {
    setSelectedStudentId(stuId);
    const found = committeeStudents.find((s) => s.id === stuId);
    if (found) {
      setStudentName(found.name);
      setSeatNumber(found.seatNumber);
      setGuardianPhone(found.guardianPhone || '');
    }
  };

  const toggleItem = (item: string) => {
    setSelectedItems((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const handleTypeChange = (nextType: RequestType) => {
    setType(nextType);
    setSelectedItems([]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!committeeId) {
      setError('يرجى اختيار اللجنة');
      return;
    }
    setSubmitting(true);
    setError(null);
    const isStudentRequest = type === RequestType.ABSENCE || type === RequestType.EMERGENCY_EXIT;
    try {
      await onSubmit({
        committeeId,
        type,
        studentName: isStudentRequest ? studentName.trim() || undefined : undefined,
        seatNumber: isStudentRequest ? seatNumber.trim() || undefined : undefined,
        guardianPhone: isStudentRequest ? guardianPhone.trim() || undefined : undefined,
        items:
          selectedItems.length > 0
            ? selectedItems
            : type === RequestType.EMERGENCY_EXIT
              ? ['خروج طالب اضطراري للضرورة']
              : undefined,
        notes: notes.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(formatActionError(err, 'تعذر إرسال الطلب'));
    } finally {
      setSubmitting(false);
    }
  };

  const presetList =
    type === RequestType.SUPPLIES
      ? SUPPLIES_PRESETS
      : type === RequestType.EMERGENCY_EXIT
        ? EMERGENCY_REASONS
        : type === RequestType.URGENT_ATTENDANCE
          ? URGENT_ATTENDANCE_REASONS
          : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/60 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="تسجيل طلب جديد من لجنة"
    >
      <div
        className="w-full sm:max-w-xl max-h-[92vh] rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
        </div>
        <div className="px-5 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
            تسجيل طلب من لجنة اختبار
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5 overflow-y-auto">
          {/* Committee selector */}
          <div>
            <label
              htmlFor="req-committee"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              اللجنة
            </label>
            <select
              id="req-committee"
              value={committeeId}
              onChange={(e) => {
                setCommitteeId(e.target.value);
                setSelectedStudentId('');
                setStudentName('');
                setSeatNumber('');
                setGuardianPhone('');
              }}
              className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600"
            >
              {committees.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {(c.room ?? '').trim() ? ` — ${(c.room ?? '').trim()}` : ''} ({c.proctorName})
                </option>
              ))}
            </select>
          </div>

          {/* 4 Request Type Options */}
          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              نوع الطلب
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {REQUEST_TYPES.map((t) => {
                const active = type === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleTypeChange(t)}
                    className={`flex items-center justify-center gap-2 min-h-[48px] px-3 py-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      active
                        ? 'bg-red-700 border-red-800 text-white'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <RequestIcon type={t} className="w-4 h-4 shrink-0" />
                    <span className="whitespace-nowrap">{REQUEST_TYPE_META[t].label}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {REQUEST_TYPE_META[type].description}
            </p>
          </div>

          {/* Contextual Student Selector + Name / Seat / Phone Fields */}
          {(type === RequestType.ABSENCE || type === RequestType.EMERGENCY_EXIT) && (
            <div className="space-y-3">
              {committeeStudents.length > 0 && (
                <div>
                  <label
                    htmlFor="req-student-roster"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    اختر الطالب من كشف اللجنة (يُجلب رقم الجوال تلقائياً)
                  </label>
                  <select
                    id="req-student-roster"
                    value={selectedStudentId}
                    onChange={(e) => handleSelectStudent(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600"
                  >
                    <option value="">— اختر من الكشف أو أدخل البيانات يدوياً —</option>
                    {committeeStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        مقعد {s.seatNumber} — {s.name}
                        {s.guardianPhone ? ` (${s.guardianPhone})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="req-student"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    اسم الطالب
                  </label>
                  <input
                    id="req-student"
                    type="text"
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="الاسم الثلاثي للطالب"
                    className="w-full min-h-[42px] px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="req-seat"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    رقم الجلوس / المقعد
                  </label>
                  <input
                    id="req-seat"
                    type="text"
                    value={seatNumber}
                    onChange={(e) => setSeatNumber(e.target.value)}
                    placeholder="مثال: 14"
                    className="w-full min-h-[42px] px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="req-phone"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  رقم جوال ولي الأمر / الطالب (للاتصال والواتساب الفوري)
                </label>
                <input
                  id="req-phone"
                  type="tel"
                  dir="ltr"
                  value={guardianPhone}
                  onChange={(e) => setGuardianPhone(e.target.value)}
                  placeholder="05XXXXXXXX"
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm font-mono tabular-nums text-right rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600"
                />
              </div>
            </div>
          )}

          {/* Contextual Quick Presets */}
          {presetList.length > 0 && (
            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                {type === RequestType.SUPPLIES
                  ? 'اختر الأدوات المطلوبة'
                  : type === RequestType.URGENT_ATTENDANCE
                    ? 'سبب الطلب العاجل للحضور للقاعة'
                    : 'سبب الخروج الاضطراري'}
              </span>
              <div className="flex flex-wrap gap-2">
                {presetList.map((item) => {
                  const selected = selectedItems.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => toggleItem(item)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white border-[#0A2A66] dark:border-[#1B428A]'
                          : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-400'
                      }`}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Notes */}
          <div>
            <label
              htmlFor="req-notes"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              ملاحظات إضافية (اختياري)
            </label>
            <textarea
              id="req-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={REQUEST_TYPE_META[type].placeholderNotes}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600 resize-none"
            />
          </div>

          {error && (
            <p className="text-xs font-medium text-red-700 dark:text-red-400">{error}</p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? 'جاري الإرسال...' : 'إرسال الطلب وتنبيه الكنترول'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
