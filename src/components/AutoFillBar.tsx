import { useState } from 'react';
import { ExamDayChoice, listGrades, StudentOption } from '../utils/formAutofill';

const FIELD_CLASS =
  'w-full h-9 px-2.5 text-xs rounded-lg border border-[#0A2A66]/25 dark:border-[#3A60A8]/60 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 cursor-pointer';
const LABEL_CLASS = 'block text-[11px] font-bold text-[#0A2A66] dark:text-slate-200 mb-1';

interface AutoFillBarProps {
  days: ExamDayChoice[];
  defaultDayId: string;
  students?: StudentOption[];
  /** When set, the selection is applied by a button instead of immediately. */
  actionLabel?: string;
  onApply: (dayId: string, student: StudentOption | null) => void;
}

/** Day -> grade -> student selector shared by the student forms. */
export function AutoFillBar({ days, defaultDayId, students, actionLabel, onApply }: AutoFillBarProps) {
  const [pickedDay, setPickedDay] = useState('');
  const [grade, setGrade] = useState('');
  const [studentKey, setStudentKey] = useState('');
  const dayId = pickedDay || defaultDayId;
  const gradeStudents = (students ?? []).filter((s) => s.gradeLabel === grade);
  const find = (key: string) => gradeStudents.find((s) => s.key === key) ?? null;

  return (
    <div className="rounded-xl border border-[#0A2A66]/20 dark:border-[#2C5299]/60 bg-[#F0F4FA] dark:bg-[#0A2A66]/20 p-3.5 flex flex-col sm:flex-row sm:items-end gap-3">
      <label className="flex-1 min-w-0">
        <span className={LABEL_CLASS}>يوم الاختبار (من الجدول)</span>
        <select
          value={dayId}
          onChange={(e) => {
            setPickedDay(e.target.value);
            if (!actionLabel) onApply(e.target.value, find(studentKey));
          }}
          className={FIELD_CLASS}
        >
          {days.length === 0 && <option value="">لا توجد أيام اختبار في الجدول</option>}
          {days.map((d) => (
            <option key={d.id} value={d.id}>
              {d.dayName} {d.dateText ? `(${d.dateText})` : ''}
            </option>
          ))}
        </select>
      </label>
      {students && (
        <>
          <label className="flex-1 min-w-0">
            <span className={LABEL_CLASS}>الصف</span>
            <select
              value={grade}
              onChange={(e) => {
                setGrade(e.target.value);
                setStudentKey('');
              }}
              className={FIELD_CLASS}
            >
              <option value="">— اختر الصف —</option>
              {listGrades(students).map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </label>
          <label className="flex-[1.4] min-w-0">
            <span className={LABEL_CLASS}>الطالب</span>
            <select
              value={studentKey}
              disabled={!grade}
              onChange={(e) => {
                setStudentKey(e.target.value);
                if (!actionLabel && e.target.value) onApply(dayId, find(e.target.value));
              }}
              className={`${FIELD_CLASS} disabled:opacity-50`}
            >
              <option value="">{grade ? '— اختر الطالب —' : 'حدد الصف أولاً'}</option>
              {gradeStudents.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {actionLabel && (
        <button
          type="button"
          disabled={!studentKey}
          onClick={() => {
            onApply(dayId, find(studentKey));
            setStudentKey('');
          }}
          className="h-9 px-4 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] rounded-lg shrink-0 cursor-pointer disabled:opacity-40"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
