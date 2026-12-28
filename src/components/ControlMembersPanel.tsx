import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  ControlBasicProfile,
  ControlMemberEntry,
  ExamSession,
  TeacherRecord,
} from '../types/control';
import {
  CONTROL_MEMBER_ROLE_PRESETS,
  CONTROL_SEMESTER_PRESETS,
  DEFAULT_SEMESTER,
  getAutoAcademicYear,
  resolveControlProfile,
  sanitizeControlProfile,
} from '../utils/controlProfile';
import { formatActionError } from '../utils/errorFormat';
import { ControlAccessLinkCard } from './ControlAccessLinkCard';
import { ScreenLinksCard } from './ScreenLinksCard';

interface ControlMembersPanelProps {
  session: ExamSession;
  teachers: TeacherRecord[];
  onSaveProfile: (profile: ControlBasicProfile) => Promise<void>;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}

function makeMemberId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)
      : Math.random().toString(36).replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);
  return `cm-${rand}`;
}

function serializeProfile(p: ControlBasicProfile): string {
  return JSON.stringify(sanitizeControlProfile(p));
}

export function ControlMembersPanel({
  session,
  teachers,
  onSaveProfile,
  onSuccess,
  onError,
}: ControlMembersPanelProps) {
  const resolvedFromSession = useMemo(() => resolveControlProfile(session), [session]);
  const autoAcademicYear = useMemo(() => getAutoAcademicYear(session), [session]);

  const [academicYear, setAcademicYear] = useState(
    resolvedFromSession.academicYear || autoAcademicYear
  );
  const [semester, setSemester] = useState(resolvedFromSession.semester || DEFAULT_SEMESTER);
  const [schoolPrincipal, setSchoolPrincipal] = useState(resolvedFromSession.schoolPrincipal);
  const [examCommitteeChair, setExamCommitteeChair] = useState(
    resolvedFromSession.examCommitteeChair
  );
  const [controlHead, setControlHead] = useState(resolvedFromSession.controlHead);
  const [controlMembers, setControlMembers] = useState<ControlMemberEntry[]>(
    resolvedFromSession.controlMembers
  );

  // Add-member draft inputs
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<string>('عضو كنترول');
  const [newMemberPhone, setNewMemberPhone] = useState('');
  const [saving, setSaving] = useState(false);

  // Sync local draft when session.controlProfile updates
  useEffect(() => {
    setAcademicYear(resolvedFromSession.academicYear || autoAcademicYear);
    setSemester(resolvedFromSession.semester || DEFAULT_SEMESTER);
    setSchoolPrincipal(resolvedFromSession.schoolPrincipal);
    setExamCommitteeChair(resolvedFromSession.examCommitteeChair);
    setControlHead(resolvedFromSession.controlHead);
    setControlMembers(resolvedFromSession.controlMembers);
  }, [resolvedFromSession, autoAcademicYear]);

  const sortedTeachers = useMemo(() => {
    return [...teachers]
      .filter((t) => t.name && t.name.trim().length > 0)
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [teachers]);

  const teacherByName = useMemo(() => {
    const map = new Map<string, TeacherRecord>();
    for (const t of sortedTeachers) {
      map.set(t.name.trim(), t);
    }
    return map;
  }, [sortedTeachers]);

  const currentDraft: ControlBasicProfile = useMemo(
    () => ({
      academicYear,
      semester,
      schoolPrincipal,
      examCommitteeChair,
      controlHead,
      controlMembers,
    }),
    [academicYear, semester, schoolPrincipal, examCommitteeChair, controlHead, controlMembers]
  );

  const hasUnsavedChanges = useMemo(() => {
    return serializeProfile(currentDraft) !== serializeProfile(resolvedFromSession);
  }, [currentDraft, resolvedFromSession]);

  const handlePickTeacherForNewMember = (teacherName: string) => {
    if (!teacherName) return;
    setNewMemberName(teacherName);
    const matched = teacherByName.get(teacherName.trim());
    if (matched?.phone) {
      setNewMemberPhone(matched.phone);
    }
  };

  const handleAddMember = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanedName = newMemberName.trim();
    if (!cleanedName) return;
    if (controlMembers.length >= 40) {
      onError('الحد الأقصى لعدد أعضاء الكنترول هو 40 عضواً.');
      return;
    }

    const exists = controlMembers.some(
      (m) => m.name.trim().toLowerCase() === cleanedName.toLowerCase()
    );
    if (exists) {
      onError(`العضو «${cleanedName}» مضاف مسبقاً في قائمة أعضاء الكنترول.`);
      return;
    }

    const matchedTeacher = teacherByName.get(cleanedName);
    const resolvedPhone = newMemberPhone.trim() || matchedTeacher?.phone?.trim() || '';

    setControlMembers((prev) => [
      ...prev,
      {
        id: makeMemberId(),
        name: cleanedName,
        role: newMemberRole.trim() || 'عضو كنترول',
        phone: resolvedPhone,
      },
    ]);
    setNewMemberName('');
    setNewMemberRole('عضو كنترول');
    setNewMemberPhone('');
  };

  const handleUpdateMember = (id: string, patch: Partial<ControlMemberEntry>) => {
    setControlMembers((prev) =>
      prev.map((m) => (m.id === id ? { ...m, ...patch } : m))
    );
  };

  const handleRemoveMember = (id: string) => {
    setControlMembers((prev) => prev.filter((m) => m.id !== id));
  };

  const handleMoveMember = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= controlMembers.length) return;
    setControlMembers((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const clean = sanitizeControlProfile(currentDraft);
      await onSaveProfile(clean);
      onSuccess(
        'تم حفظ البيانات الأساسية للكنترول وأعضائه ومزامنتها تلقائياً مع جميع النماذج والمحاضر الرسمية.'
      );
    } catch (err) {
      onError(formatActionError(err, 'تعذر حفظ بيانات الكنترول الأساسية'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Header & Save Action */}
      <div className="rounded-2xl border border-[#0A2A66]/10 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#EEF2F9] dark:bg-[#0A2A66]/40 border border-[#0A2A66]/15 dark:border-[#2C5299]/60 text-[#0A2A66] dark:text-slate-200 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base sm:text-lg font-bold text-[#0A2A66] dark:text-white">
                  البيانات الأساسية للكنترول وأعضائه
                </h2>
                {hasUnsavedChanges ? (
                  <span className="inline-flex items-center px-2.5 py-0.5 text-[11px] font-semibold rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200/90 dark:border-amber-800">
                    تغييرات غير محفوظة
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-900/60">
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    محفوظ ومزامن
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                إدارة أسماء القيادة ومسؤولي لجنة الاختبارات وأعضاء الكنترول؛ وتُدرج هذه البيانات تلقائياً في النماذج والمحاضر الرسمية.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={saving || !hasUnsavedChanges}
            onClick={handleSave}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-500 rounded-xl transition-all cursor-pointer disabled:cursor-not-allowed shrink-0 shadow-xs"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="w-4 h-4" aria-hidden="true" />
            )}
            {saving ? 'جارٍ الحفظ...' : 'حفظ البيانات الأساسية'}
          </button>
        </div>

        {/* Academic Year (Auto & Editable) + Semester (Editable) */}
        <div className="mt-4 pt-4 border-t border-[#0A2A66]/10 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-[#0A2A66]/12 dark:border-slate-800 bg-[#F7F9FD] dark:bg-slate-950/60 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="control-academic-year"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0A2A66] dark:text-slate-100"
              >
                <Calendar className="w-3.5 h-3.5 text-[#0A2A66] dark:text-[#8FB0EC]" aria-hidden="true" />
                العام الدراسي
              </label>
              <div className="flex items-center gap-1.5">
                {academicYear.trim() !== autoAcademicYear && (
                  <button
                    type="button"
                    onClick={() => setAcademicYear(autoAcademicYear)}
                    title={`استعادة العام التلقائي (${autoAcademicYear})`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 hover:bg-[#D8E3F4] rounded-md transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
                    تلقائي
                  </button>
                )}
                <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  تلقائي · قابل للتعديل
                </span>
              </div>
            </div>
            <input
              id="control-academic-year"
              type="text"
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              maxLength={40}
              placeholder={autoAcademicYear}
              className="w-full h-9 px-3 text-xs font-bold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/20 focus:border-[#0A2A66]"
            />
          </div>

          <div className="rounded-xl border border-[#0A2A66]/12 dark:border-slate-800 bg-[#F7F9FD] dark:bg-slate-950/60 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="control-semester"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0A2A66] dark:text-slate-100"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#0A2A66] dark:text-[#8FB0EC]" aria-hidden="true" />
                الفصل الدراسي
              </label>
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                قابل للتعديل
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                id="control-semester"
                type="text"
                list="control-semester-presets"
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                maxLength={40}
                placeholder="مثال: الثاني"
                className="flex-1 min-w-0 h-9 px-3 text-xs font-bold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/20 focus:border-[#0A2A66]"
              />
              <div className="inline-flex items-center gap-1 shrink-0">
                {CONTROL_SEMESTER_PRESETS.map((preset) => {
                  const active = semester.trim() === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSemester(preset)}
                      className={`h-9 px-2.5 text-[11px] font-bold rounded-lg transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white'
                          : 'bg-[#E8EEF8] dark:bg-[#16346B]/60 text-[#0A2A66] dark:text-slate-100 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>
            <datalist id="control-semester-presets">
              {CONTROL_SEMESTER_PRESETS.map((preset) => (
                <option key={preset} value={preset} />
              ))}
            </datalist>
          </div>
        </div>
      </div>

      <ControlAccessLinkCard />
      <ScreenLinksCard />

      {/* Leadership Cards (مدير المدرسة · رئيس لجنة الاختبارات · رئيس الكنترول) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 1. مدير المدرسة */}
        <div className="rounded-2xl border border-slate-200/85 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0">
                <Award className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <label
                  htmlFor="control-school-principal"
                  className="block font-display text-sm font-bold text-slate-950 dark:text-white"
                >
                  مدير المدرسة
                </label>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  الاعتماد الرسمي في جميع النماذج
                </span>
              </div>
            </div>
          </div>

          <input
            id="control-school-principal"
            type="text"
            value={schoolPrincipal}
            onChange={(e) => setSchoolPrincipal(e.target.value)}
            maxLength={120}
            placeholder="مثال: عبدالعزيز بن محمد الشهري"
            className="w-full h-10 px-3 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600/30 focus:border-red-600"
          />

          {sortedTeachers.length > 0 && (
            <select
              aria-label="اختيار مدير المدرسة من قائمة المعلمين"
              value=""
              onChange={(e) => {
                if (e.target.value) setSchoolPrincipal(e.target.value);
              }}
              className="w-full h-8 px-2.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 cursor-pointer"
            >
              <option value="">اختيار سريع من قائمة المعلمين...</option>
              {sortedTeachers.map((t) => (
                <option key={t.id} value={t.name}>
                  {t.name}
                  {t.specialty ? ` (${t.specialty})` : ''}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* 2. رئيس لجنة الاختبارات */}
        <div className="rounded-2xl border border-slate-200/85 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#EEF2F9] dark:bg-[#0A2A66]/40 border border-[#0A2A66]/15 dark:border-[#2C5299]/60 text-[#0A2A66] dark:text-slate-200 flex items-center justify-center shrink-0">
                <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <label
                  htmlFor="control-exam-chair"
                  className="block font-display text-sm font-bold text-slate-950 dark:text-white"
                >
                  رئيس لجنة الاختبارات
                </label>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  الإشراف العام على سير الاختبارات
                </span>
              </div>
            </div>
          </div>

          <input
            id="control-exam-chair"
            type="text"
            value={examCommitteeChair}
            onChange={(e) => setExamCommitteeChair(e.target.value)}
            maxLength={120}
            placeholder="أدخل اسم رئيس لجنة الاختبارات"
            className="w-full h-10 px-3 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600/30 focus:border-red-600"
          />

          {sortedTeachers.length > 0 && (
            <select
              aria-label="اختيار رئيس لجنة الاختبارات من قائمة المعلمين"
              value=""
              onChange={(e) => {
                if (e.target.value) setExamCommitteeChair(e.target.value);
              }}
              className="w-full h-8 px-2.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 cursor-pointer"
            >
              <option value="">اختيار سريع من قائمة المعلمين...</option>
              {sortedTeachers.map((t) => (
                <option key={t.id} value={t.name}>
                  {t.name}
                  {t.specialty ? ` (${t.specialty})` : ''}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* 3. رئيس الكنترول */}
        <div className="rounded-2xl border border-slate-200/85 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                <UserCheck className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <label
                  htmlFor="control-head-name"
                  className="block font-display text-sm font-bold text-slate-950 dark:text-white"
                >
                  رئيس الكنترول
                </label>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  رئيس لجنة النظام والمراقبة
                </span>
              </div>
            </div>
          </div>

          <input
            id="control-head-name"
            type="text"
            value={controlHead}
            onChange={(e) => setControlHead(e.target.value)}
            maxLength={120}
            placeholder="مثال: حسن محمد الزهراني"
            className="w-full h-10 px-3 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600/30 focus:border-red-600"
          />

          {sortedTeachers.length > 0 && (
            <select
              aria-label="اختيار رئيس الكنترول من قائمة المعلمين"
              value=""
              onChange={(e) => {
                if (e.target.value) setControlHead(e.target.value);
              }}
              className="w-full h-8 px-2.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 cursor-pointer"
            >
              <option value="">اختيار سريع من قائمة المعلمين...</option>
              {sortedTeachers.map((t) => (
                <option key={t.id} value={t.name}>
                  {t.name}
                  {t.specialty ? ` (${t.specialty})` : ''}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Control Room Members Section (أعضاء الكنترول) */}
      <div className="rounded-2xl border border-slate-200/85 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3.5 border-b border-slate-200/85 dark:border-slate-800/85">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EEF2F9] dark:bg-[#0A2A66]/40 border border-[#0A2A66]/15 dark:border-[#2C5299]/60 text-[#0A2A66] dark:text-slate-200 flex items-center justify-center shrink-0">
              <Users className="w-4.5 h-4.5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-950 dark:text-white">
                أعضاء الكنترول
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                أضف أعضاء لجنة الكنترول بالاختيار من قائمة المعلمين أو بالكتابة المباشرة مع تحديد الدور ورقم الجوال.
              </p>
            </div>
          </div>

          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100/90 dark:bg-slate-800 px-3 py-1.5 rounded-xl self-start sm:self-center tabular-nums">
            إجمالي الأعضاء: {controlMembers.length}
          </div>
        </div>

        {/* Add New Member Form */}
        <form
          onSubmit={handleAddMember}
          className="grid grid-cols-1 md:grid-cols-12 gap-2.5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800"
        >
          {sortedTeachers.length > 0 && (
            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                اختيار من المعلمين
              </label>
              <select
                value=""
                onChange={(e) => handlePickTeacherForNewMember(e.target.value)}
                className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                <option value="">اختر معلماً...</option>
                {sortedTeachers.map((t) => (
                  <option key={t.id} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={sortedTeachers.length > 0 ? 'md:col-span-3' : 'md:col-span-5'}>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              اسم عضو الكنترول
            </label>
            <input
              type="text"
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
              maxLength={120}
              placeholder="اكتب الاسم أو اختر من القائمة"
              className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              الدور / المهمة
            </label>
            <input
              type="text"
              list="control-role-presets"
              value={newMemberRole}
              onChange={(e) => setNewMemberRole(e.target.value)}
              maxLength={80}
              placeholder="عضو كنترول"
              className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              الجوال (اختياري)
            </label>
            <input
              type="text"
              dir="ltr"
              value={newMemberPhone}
              onChange={(e) => setNewMemberPhone(e.target.value)}
              maxLength={32}
              placeholder="05xxxxxxxx"
              className="w-full h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-left"
            />
          </div>

          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={!newMemberName.trim()}
              className="w-full h-9 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white dark:text-slate-950 disabled:opacity-40 rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              إضافة عضو
            </button>
          </div>
        </form>

        <datalist id="control-role-presets">
          {CONTROL_MEMBER_ROLE_PRESETS.map((role) => (
            <option key={role} value={role} />
          ))}
        </datalist>

        {/* Members Table */}
        {controlMembers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/30 py-8 px-4 text-center space-y-1.5">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
              لم يتم إضافة أعضاء للكنترول بعد
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              استخدم الحقول أعلاه لإضافة أعضاء الكنترول ثم اضغط «حفظ البيانات الأساسية» لاعتماد القائمة.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <table className="w-full border-collapse text-right text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-3 w-12 text-center">#</th>
                  <th className="py-2.5 px-3 min-w-[200px]">اسم عضو الكنترول</th>
                  <th className="py-2.5 px-3 min-w-[170px]">الدور / المهمة</th>
                  <th className="py-2.5 px-3 min-w-[130px]">الجوال</th>
                  <th className="py-2.5 px-3 w-28 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {controlMembers.map((member, idx) => (
                  <tr
                    key={member.id}
                    className="bg-white dark:bg-slate-900 hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                  >
                    <td className="py-2 px-3 text-center font-mono font-bold text-slate-500 dark:text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={member.name}
                        onChange={(e) => handleUpdateMember(member.id, { name: e.target.value })}
                        maxLength={120}
                        aria-label={`اسم عضو الكنترول رقم ${idx + 1}`}
                        className="w-full h-8 px-2.5 text-xs font-semibold rounded-md border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-red-600 focus:outline-none bg-transparent focus:bg-white dark:focus:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        list="control-role-presets"
                        value={member.role || ''}
                        onChange={(e) => handleUpdateMember(member.id, { role: e.target.value })}
                        maxLength={80}
                        placeholder="عضو كنترول"
                        aria-label={`دور عضو الكنترول رقم ${idx + 1}`}
                        className="w-full h-8 px-2.5 text-xs rounded-md border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-red-600 focus:outline-none bg-transparent focus:bg-white dark:focus:bg-slate-950 text-slate-700 dark:text-slate-300"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        dir="ltr"
                        value={member.phone || ''}
                        onChange={(e) => handleUpdateMember(member.id, { phone: e.target.value })}
                        maxLength={32}
                        placeholder="—"
                        aria-label={`جوال عضو الكنترول رقم ${idx + 1}`}
                        className="w-full h-8 px-2.5 text-xs font-mono text-left rounded-md border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-red-600 focus:outline-none bg-transparent focus:bg-white dark:focus:bg-slate-950 text-slate-700 dark:text-slate-300"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveMember(idx, -1)}
                          title="تحريك لأعلى"
                          aria-label="تحريك لأعلى"
                          className="w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === controlMembers.length - 1}
                          onClick={() => handleMoveMember(idx, 1)}
                          title="تحريك لأسفل"
                          aria-label="تحريك لأسفل"
                          className="w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(member.id)}
                          title="حذف العضو"
                          aria-label="حذف العضو"
                          className="w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:hover:border-red-800 dark:hover:bg-red-950/40 dark:hover:text-red-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Bottom Sticky Save Reminder when dirty */}
        {hasUnsavedChanges && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">
              يوجد تعديلات جديدة لم تُحفظ بعد — اضغط «حفظ البيانات الأساسية» لتعميمها على المنصة والنماذج.
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-4 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-50 rounded-lg transition-colors cursor-pointer shrink-0"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              حفظ الآن
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
