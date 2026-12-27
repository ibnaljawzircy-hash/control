import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PaperClassSection, TeacherRecord } from '../types/control';
import {
  downloadTeachersExcelTemplate,
  ImportedTeacherRow,
  parseTeachersExcelFile,
} from '../utils/excel';
import { formatActionError } from '../utils/errorFormat';

interface TeachersManagementPanelProps {
  teachers: TeacherRecord[];
  paperClasses: Record<string, PaperClassSection[]>;
  onImportTeachers: (
    rows: ImportedTeacherRow[],
    autoAssign: boolean
  ) => Promise<{ teachers: TeacherRecord[]; assignedCount: number }>;
  onAddTeacher: (input: {
    name: string;
    specialty?: string;
    phone?: string;
    teachingClasses?: string;
  }) => Promise<unknown>;
  onUpdateTeacher: (
    id: string,
    patch: {
      name?: string;
      specialty?: string;
      phone?: string;
      teachingClasses?: string;
    }
  ) => Promise<unknown>;
  onDeleteTeacher: (id: string) => Promise<unknown>;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

const DEFAULT_ELEMENTARY_CLASSES = ['رابع1', 'رابع2', 'خامس1', 'خامس2', 'سادس1', 'سادس2'];
const DEFAULT_MIDDLE_CLASSES = [
  'أول متوسط1',
  'أول متوسط2',
  'أول متوسط3',
  'ثاني متوسط1',
  'ثاني متوسط2',
  'ثالث متوسط1',
  'ثالث متوسط2',
];

function normalizeArabicDigitsClient(input: string): string {
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const easternIndic = '۰۱۲۳۴۵۶۷۸۹';
  let out = '';
  for (const ch of input) {
    const i1 = arabicIndic.indexOf(ch);
    if (i1 !== -1) {
      out += String(i1);
      continue;
    }
    const i2 = easternIndic.indexOf(ch);
    if (i2 !== -1) {
      out += String(i2);
      continue;
    }
    out += ch;
  }
  return out;
}

function formatClassNameWordDigit(raw: string): string {
  const s = normalizeArabicDigitsClient(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';

  const suffixMap: Record<string, string> = {
    'أول': '1',
    'اول': '1',
    'الأول': '1',
    'الاول': '1',
    'أ': '1',
    'ا': '1',
    'ثاني': '2',
    'الثاني': '2',
    'ب': '2',
    'ثالث': '3',
    'الثالث': '3',
    'ج': '3',
    'رابع': '4',
    'الرابع': '4',
    'د': '4',
    'خامس': '5',
    'الخامس': '5',
    'ه': '5',
    'هـ': '5',
    'سادس': '6',
    'السادس': '6',
    'و': '6',
  };

  const midMatch = s.match(
    /^(?:الصف\s+)?(?:ال)?(أول|اول|ثاني|ثالث)\s+(?:ال)?متوسط(?:\s*[/\-–—]\s*|\s*)(\d+|أول|اول|الأول|الاول|ثاني|الثاني|ثالث|الثالث|رابع|خامس|سادس|أ|ا|ب|ج|د|هـ|ه|و)$/
  );
  if (midMatch) {
    const gradeWord =
      midMatch[1] === 'اول' || midMatch[1] === 'أول'
        ? 'أول متوسط'
        : midMatch[1] === 'ثاني'
          ? 'ثاني متوسط'
          : 'ثالث متوسط';
    const secToken = midMatch[2];
    const num = /^\d+$/.test(secToken) ? secToken : suffixMap[secToken] || secToken;
    return `${gradeWord}${num}`;
  }

  const elemMatch = s.match(
    /^(?:الصف\s+)?(?:ال)?(رابع|خامس|سادس|أول|اول|ثاني|ثالث)(?:\s+(?:ال)?ابتدائي)?(?:\s*[/\-–—]\s*|\s*)(\d+|أول|اول|الأول|الاول|ثاني|الثاني|ثالث|الثالث|رابع|خامس|سادس|أ|ا|ب|ج|د|هـ|ه|و)$/
  );
  if (elemMatch) {
    const gradeWord = elemMatch[1] === 'اول' ? 'أول' : elemMatch[1];
    const secToken = elemMatch[2];
    const num = /^\d+$/.test(secToken) ? secToken : suffixMap[secToken] || secToken;
    return `${gradeWord}${num}`;
  }

  return s.replace(/(?:\s*[/\-–—]\s*|\s+)(\d+)$/, '$1');
}

function parseClassesList(raw?: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const list: string[] = [];
  for (const token of raw.split(/[،,]+/)) {
    const formatted = formatClassNameWordDigit(token);
    if (formatted && !seen.has(formatted)) {
      seen.add(formatted);
      list.push(formatted);
    }
  }
  return list;
}

export function TeachersManagementPanel({
  teachers,
  paperClasses,
  onImportTeachers,
  onAddTeacher,
  onUpdateTeacher,
  onDeleteTeacher,
  onNotify,
  onError,
}: TeachersManagementPanelProps) {
  const teacherFileInputRef = useRef<HTMLInputElement | null>(null);

  // Excel import preview state
  const [parsedTeachers, setParsedTeachers] = useState<ImportedTeacherRow[]>([]);
  const [autoAssignOnImport, setAutoAssignOnImport] = useState(true);
  const [importingTeachers, setImportingTeachers] = useState(false);

  // Search & filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [specialtyFilter, setSpecialtyFilter] = useState<string>('all');
  const [classFilter, setClassFilter] = useState<string>('all');

  // Add new teacher collapsible panel state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newSpecialty, setNewSpecialty] = useState('');
  const [newClassesList, setNewClassesList] = useState<string[]>([]);
  const [newCustomClass, setNewCustomClass] = useState('');
  const [savingNew, setSavingNew] = useState(false);

  // Inline teacher editor state
  const [editingTeacherId, setEditingTeacherId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editSpecialty, setEditSpecialty] = useState('');
  const [editClassesList, setEditClassesList] = useState<string[]>([]);
  const [editCustomClass, setEditCustomClass] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [busyQuickId, setBusyQuickId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Available classes grouped by Elementary & Middle (merges defaults + paperClasses + existing teachers)
  const { elementaryClasses, middleClasses, extraClasses, allKnownClasses } = useMemo(() => {
    const elemSet = new Set<string>(DEFAULT_ELEMENTARY_CLASSES);
    const midSet = new Set<string>(DEFAULT_MIDDLE_CLASSES);
    const otherSet = new Set<string>();

    for (const cls of paperClasses['stage-elementary'] ?? []) {
      const f = formatClassNameWordDigit(cls.name);
      if (f) elemSet.add(f);
    }
    for (const cls of paperClasses['stage-middle'] ?? []) {
      const f = formatClassNameWordDigit(cls.name);
      if (f) midSet.add(f);
    }
    for (const [stageId, list] of Object.entries(paperClasses)) {
      if (stageId === 'stage-elementary' || stageId === 'stage-middle') continue;
      for (const cls of list ?? []) {
        const f = formatClassNameWordDigit(cls.name);
        if (f && !elemSet.has(f) && !midSet.has(f)) otherSet.add(f);
      }
    }
    for (const t of teachers) {
      for (const c of parseClassesList(t.teachingClasses)) {
        if (elemSet.has(c) || midSet.has(c)) continue;
        if (c.includes('متوسط')) midSet.add(c);
        else if (/^(رابع|خامس|سادس)/.test(c)) elemSet.add(c);
        else otherSet.add(c);
      }
    }

    const elemArr = Array.from(elemSet);
    const midArr = Array.from(midSet);
    const extraArr = Array.from(otherSet);
    return {
      elementaryClasses: elemArr,
      middleClasses: midArr,
      extraClasses: extraArr,
      allKnownClasses: [...elemArr, ...midArr, ...extraArr],
    };
  }, [paperClasses, teachers]);

  // Distinct specialties sorted alphabetically with counts
  const specialtiesWithCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of teachers) {
      const sp = (t.specialty || '').trim();
      if (!sp) continue;
      map.set(sp, (map.get(sp) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0], 'ar'));
  }, [teachers]);

  // Filtered teachers list
  const filteredTeachers = useMemo(() => {
    const q = normalizeArabicDigitsClient(searchQuery).trim().toLowerCase();
    return teachers.filter((t) => {
      if (specialtyFilter !== 'all') {
        if (specialtyFilter === '__none__') {
          if (t.specialty && t.specialty.trim()) return false;
        } else if ((t.specialty || '').trim() !== specialtyFilter) {
          return false;
        }
      }
      const classes = parseClassesList(t.teachingClasses);
      if (classFilter !== 'all') {
        if (classFilter === '__none__') {
          if (classes.length > 0) return false;
        } else if (!classes.includes(classFilter)) {
          return false;
        }
      }
      if (q) {
        const hay = `${t.name} ${t.phone || ''} ${t.specialty || ''} ${classes.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [teachers, searchQuery, specialtyFilter, classFilter]);

  const assignedTeachersCount = useMemo(
    () => teachers.filter((t) => parseClassesList(t.teachingClasses).length > 0).length,
    [teachers]
  );

  // Excel import handlers
  const handleTeacherFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rows = await parseTeachersExcelFile(file);
      setParsedTeachers(rows);
      onNotify(`تمت قراءة ${rows.length} معلم من الملف. اضغط اعتماد الاستيراد للحفظ.`);
    } catch (err) {
      setParsedTeachers([]);
      onError(formatActionError(err, 'تعذر قراءة ملف المعلمين'));
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmTeachersImport = async () => {
    if (parsedTeachers.length === 0 || importingTeachers) return;
    setImportingTeachers(true);
    try {
      const res = await onImportTeachers(parsedTeachers, autoAssignOnImport);
      setParsedTeachers([]);
      onNotify(
        `تم استيراد المعلمين بنجاح (${res.teachers.length} معلم)${
          res.assignedCount > 0 ? ` وتوزيع ${res.assignedCount} منهم على اللجان.` : '.'
        }`
      );
    } catch (err) {
      onError(formatActionError(err, 'تعذر استيراد المعلمين'));
    } finally {
      setImportingTeachers(false);
    }
  };

  // Toggle class helper for both Add & Edit forms
  const toggleClassInList = (list: string[], className: string): string[] => {
    if (list.includes(className)) {
      return list.filter((c) => c !== className);
    }
    return [...list, className];
  };

  const addCustomClassToList = (
    raw: string,
    current: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    clearInput: () => void
  ) => {
    const parsed = parseClassesList(raw);
    if (parsed.length === 0) return;
    const merged = Array.from(new Set([...current, ...parsed]));
    setter(merged);
    clearInput();
  };

  // Add new teacher submit
  const handleAddTeacherSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSavingNew(true);
    try {
      const combined = [
        ...newClassesList,
        ...parseClassesList(newCustomClass),
      ];
      const uniqueClasses = Array.from(new Set(combined));
      await onAddTeacher({
        name: newName.trim(),
        phone: newPhone.trim() || undefined,
        specialty: newSpecialty.trim() || undefined,
        teachingClasses: uniqueClasses.length > 0 ? uniqueClasses.join('، ') : undefined,
      });
      setNewName('');
      setNewPhone('');
      setNewSpecialty('');
      setNewClassesList([]);
      setNewCustomClass('');
      setShowAddForm(false);
      onNotify('تمت إضافة المعلم بنجاح.');
    } catch (err) {
      onError(formatActionError(err, 'تعذر إضافة المعلم'));
    } finally {
      setSavingNew(false);
    }
  };

  // Start editing a teacher row
  const startEditTeacher = (teacher: TeacherRecord) => {
    setConfirmDeleteId(null);
    setEditingTeacherId(teacher.id);
    setEditName(teacher.name);
    setEditPhone(teacher.phone || '');
    setEditSpecialty(teacher.specialty || '');
    setEditClassesList(parseClassesList(teacher.teachingClasses));
    setEditCustomClass('');
  };

  const cancelEditTeacher = () => {
    setEditingTeacherId(null);
    setEditCustomClass('');
  };

  const handleSaveEditTeacher = async () => {
    if (!editingTeacherId || !editName.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      const combined = [
        ...editClassesList,
        ...parseClassesList(editCustomClass),
      ];
      const uniqueClasses = Array.from(new Set(combined));
      await onUpdateTeacher(editingTeacherId, {
        name: editName.trim(),
        phone: editPhone.trim(),
        specialty: editSpecialty.trim(),
        teachingClasses: uniqueClasses.join('، '),
      });
      setEditingTeacherId(null);
      setEditCustomClass('');
      onNotify(`تم حفظ تعديلات المعلم ${editName.trim()} وتحديث فصوله.`);
    } catch (err) {
      onError(formatActionError(err, 'تعذر حفظ تعديلات المعلم'));
    } finally {
      setSavingEdit(false);
    }
  };

  // One-click remove single class directly from table row without opening full editor
  const handleQuickRemoveClass = async (teacher: TeacherRecord, classToRemove: string) => {
    setBusyQuickId(teacher.id);
    try {
      const remaining = parseClassesList(teacher.teachingClasses).filter(
        (c) => c !== classToRemove
      );
      await onUpdateTeacher(teacher.id, {
        teachingClasses: remaining.join('، '),
      });
      onNotify(`تم حذف الفصل (${classToRemove}) من المعلم ${teacher.name}.`);
    } catch (err) {
      onError(formatActionError(err, 'تعذر حذف الفصل'));
    } finally {
      setBusyQuickId(null);
    }
  };

  const handleConfirmDeleteTeacher = async (teacher: TeacherRecord) => {
    if (deletingId) return;
    setDeletingId(teacher.id);
    try {
      await onDeleteTeacher(teacher.id);
      setConfirmDeleteId(null);
      onNotify(`تم حذف المعلم «${teacher.name}» بنجاح.`);
    } catch (err) {
      onError(formatActionError(err, 'تعذر حذف المعلم'));
    } finally {
      setDeletingId(null);
    }
  };

  const renderClassPickerGrid = (
    selected: string[],
    setSelected: React.Dispatch<React.SetStateAction<string[]>>,
    customVal: string,
    setCustomVal: React.Dispatch<React.SetStateAction<string>>
  ) => {
    const allElemSelected =
      elementaryClasses.length > 0 && elementaryClasses.every((c) => selected.includes(c));
    const allMidSelected =
      middleClasses.length > 0 && middleClasses.every((c) => selected.includes(c));

    const toggleStageBatch = (stageClasses: string[], allSelected: boolean) => {
      if (allSelected) {
        setSelected((prev) => prev.filter((c) => !stageClasses.includes(c)));
      } else {
        setSelected((prev) => Array.from(new Set([...prev, ...stageClasses])));
      }
    };

    return (
      <div className="space-y-3">
        {/* Selected classes summary with direct remove buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5 min-h-[28px]">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 ml-1">
              الفصول المسندة ({selected.length}):
            </span>
            {selected.length === 0 ? (
              <span className="text-xs text-slate-400 dark:text-slate-500">
                لا توجد فصول محددة — اختر من القوائم أدناه لإضافة فصول
              </span>
            ) : (
              selected.map((cls) => (
                <button
                  key={cls}
                  type="button"
                  onClick={() => setSelected((prev) => prev.filter((c) => c !== cls))}
                  title={`حذف ${cls}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-md bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-200 border border-red-200 dark:border-red-900/70 hover:bg-red-100 dark:hover:bg-red-900/60 transition-colors cursor-pointer"
                >
                  <span>{cls}</span>
                  <X className="w-3 h-3 opacity-75" />
                </button>
              ))
            )}
          </div>
          {selected.length > 0 && (
            <button
              type="button"
              onClick={() => setSelected([])}
              className="text-[11px] font-semibold text-slate-500 hover:text-red-700 dark:text-slate-400 dark:hover:text-red-400 transition-colors whitespace-nowrap cursor-pointer"
            >
              مسح جميع الفصول
            </button>
          )}
        </div>

        {/* Stage grouped quick toggle selectors */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* Elementary stage classes */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                المرحلة الابتدائية
              </span>
              <button
                type="button"
                onClick={() => toggleStageBatch(elementaryClasses, allElemSelected)}
                className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 underline underline-offset-2 cursor-pointer"
              >
                {allElemSelected ? 'إلغاء الكل' : 'تحديد كل الابتدائي'}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {elementaryClasses.map((cls) => {
                const active = selected.includes(cls);
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => setSelected((prev) => toggleClassInList(prev, cls))}
                    className={`inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white border-[#0A2A66] dark:border-[#1B428A]'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500'
                    }`}
                  >
                    {active ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3 opacity-60" />}
                    {cls}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Middle stage classes */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                المرحلة المتوسطة
              </span>
              <button
                type="button"
                onClick={() => toggleStageBatch(middleClasses, allMidSelected)}
                className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 underline underline-offset-2 cursor-pointer"
              >
                {allMidSelected ? 'إلغاء الكل' : 'تحديد كل المتوسط'}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {middleClasses.map((cls) => {
                const active = selected.includes(cls);
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => setSelected((prev) => toggleClassInList(prev, cls))}
                    className={`inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white border-[#0A2A66] dark:border-[#1B428A]'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500'
                    }`}
                  >
                    {active ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3 opacity-60" />}
                    {cls}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Extra custom classes if any + manual custom class input */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {extraClasses.map((cls) => {
            const active = selected.includes(cls);
            return (
              <button
                key={cls}
                type="button"
                onClick={() => setSelected((prev) => toggleClassInList(prev, cls))}
                className={`inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white border-[#0A2A66] dark:border-[#1B428A]'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                }`}
              >
                {active ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3 opacity-60" />}
                {cls}
              </button>
            );
          })}
          <div className="flex items-center gap-1.5 mr-auto">
            <input
              type="text"
              value={customVal}
              onChange={(e) => setCustomVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustomClassToList(customVal, selected, setSelected, () => setCustomVal(''));
                }
              }}
              placeholder="إضافة فصل آخر (مثال: رابع3)"
              className="h-8 w-48 px-2.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600/30 focus:border-red-600"
            />
            <button
              type="button"
              onClick={() =>
                addCustomClassToList(customVal, selected, setSelected, () => setCustomVal(''))
              }
              className="inline-flex items-center gap-1 h-8 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              إضافة
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      {/* Top Header & Primary Actions */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            إدارة المعلمين والفصول المسندة
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            إجمالي المعلمين: {teachers.length} · مسند لهم فصول: {assignedTeachersCount} · أعمدة
            الإكسل: اسم المعلم · الجوال · التخصص · الفصول التي يدرسها
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={downloadTeachersExcelTemplate}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            قالب إكسل
          </button>
          <input
            ref={teacherFileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleTeacherFileSelected}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => teacherFileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            استيراد إكسل
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              showAddForm
                ? 'bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] text-white'
            }`}
          >
            {showAddForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {showAddForm ? 'إغلاق النموذج' : 'إضافة معلم'}
          </button>
        </div>
      </div>

      {/* Excel Import Preview Banner (Only shown after file selection) */}
      {parsedTeachers.length > 0 && (
        <div className="px-5 py-3.5 bg-emerald-50/60 dark:bg-emerald-950/25 border-b border-emerald-200 dark:border-emerald-900/70 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-1">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                جاهز للاستيراد: {parsedTeachers.length} معلم من ملف الإكسل
              </p>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoAssignOnImport}
                  onChange={(e) => setAutoAssignOnImport(e.target.checked)}
                  className="rounded border-slate-300 text-red-700"
                />
                <span>توزيع المعلمين تلقائياً على اللجان عند الاستيراد</span>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setParsedTeachers([])}
                className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={importingTeachers}
                onClick={handleConfirmTeachersImport}
                className="min-h-[36px] px-4 py-1.5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg cursor-pointer"
              >
                {importingTeachers ? 'جاري الحفظ...' : 'اعتماد استيراد المعلمين'}
              </button>
            </div>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400">
            {parsedTeachers
              .slice(0, 8)
              .map((t) => `${t.name}${t.specialty ? ` (${t.specialty})` : ''}`)
              .join(' · ')}
            {parsedTeachers.length > 8 ? ` · + ${parsedTeachers.length - 8} آخرين` : ''}
          </p>
        </div>
      )}

      {/* Collapsible Add New Teacher Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddTeacherSubmit}
          className="px-5 py-4 bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
              إضافة معلم جديد
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              اختر الفصول التي يدرسها بالنقر المباشر أو اكتب فصلاً جديداً
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                اسم المعلم *
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="مثال: نايف عبدالمحسن اللهيبي"
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600/30 focus:border-red-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                رقم الجوال
              </label>
              <input
                type="text"
                dir="ltr"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="05XXXXXXXX"
                className="w-full h-9 px-3 text-xs font-mono tabular-nums text-right rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600/30 focus:border-red-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                التخصص
              </label>
              <input
                type="text"
                value={newSpecialty}
                onChange={(e) => setNewSpecialty(e.target.value)}
                placeholder="مثال: الرياضيات، العلوم، العربية..."
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600/30 focus:border-red-600"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800">
            {renderClassPickerGrid(
              newClassesList,
              setNewClassesList,
              newCustomClass,
              setNewCustomClass
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="min-h-[36px] px-3.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingNew || !newName.trim()}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-4 py-1.5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {savingNew ? 'جاري الإضافة...' : 'حفظ المعلم'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter Toolbar */}
      <div className="px-5 py-3 bg-slate-50/50 dark:bg-slate-950/30 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search
            className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث باسم المعلم، رقم الجوال، التخصص، أو الفصل (مثل رابع1)..."
            className="w-full h-9 pr-9 pl-8 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600/25 focus:border-red-600"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="مسح البحث"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={specialtyFilter}
            onChange={(e) => setSpecialtyFilter(e.target.value)}
            aria-label="تصفية حسب التخصص"
            className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-red-600/25"
          >
            <option value="all">جميع التخصصات ({teachers.length})</option>
            {specialtiesWithCounts.map(([sp, count]) => (
              <option key={sp} value={sp}>
                {sp} ({count})
              </option>
            ))}
            <option value="__none__">بدون تخصص</option>
          </select>

          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            aria-label="تصفية حسب الفصل"
            className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-red-600/25"
          >
            <option value="all">جميع الفصول</option>
            {allKnownClasses.map((cls) => (
              <option key={cls} value={cls}>
                {cls}
              </option>
            ))}
            <option value="__none__">بدون فصول مسندة</option>
          </select>

          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap px-1">
            عرض {filteredTeachers.length} من {teachers.length}
          </span>
        </div>
      </div>

      {/* Structured High-Density Teachers Data Table */}
      {teachers.length === 0 ? (
        <div className="px-6 py-10 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            لا يوجد معلمون مسجلون حالياً
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            يمكنك استيراد قائمة المعلمين من ملف إكسل أو إضافة معلم جديد من الأزرار أعلاه.
          </p>
        </div>
      ) : filteredTeachers.length === 0 ? (
        <div className="px-6 py-8 text-center space-y-2">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            لا توجد نتائج مطابقة لخيارات البحث أو التصفية الحالية.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSpecialtyFilter('all');
              setClassFilter('all');
            }}
            className="text-xs font-semibold text-red-700 dark:text-red-400 hover:underline cursor-pointer"
          >
            إعادة تعيين الفلاتر
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
          <table className="w-full text-right border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
              <tr className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
                <th className="py-2.5 pr-4 pl-2 w-10 text-center">#</th>
                <th className="py-2.5 px-3 min-w-[180px]">اسم المعلم</th>
                <th className="py-2.5 px-3 w-32">الجوال</th>
                <th className="py-2.5 px-3 w-32">التخصص</th>
                <th className="py-2.5 px-3 min-w-[280px]">الفصول التي يدرسها</th>
                <th className="py-2.5 pl-4 pr-3 w-36 text-left">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredTeachers.map((teacher, idx) => {
                const isEditing = editingTeacherId === teacher.id;
                const assignedClasses = parseClassesList(teacher.teachingClasses);
                const isBusyQuick = busyQuickId === teacher.id;

                if (isEditing) {
                  return (
                    <tr
                      key={teacher.id}
                      className="bg-slate-50/95 dark:bg-slate-950/80"
                    >
                      <td colSpan={6} className="p-4 sm:p-5">
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              تعديل بيانات وفصول المعلم: {teacher.name}
                            </span>
                            <button
                              type="button"
                              onClick={cancelEditTeacher}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                              إغلاق
                            </button>
                          </div>

                          {/* Teacher core details */}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                اسم المعلم
                              </label>
                              <input
                                type="text"
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600/30 focus:border-red-600"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                رقم الجوال
                              </label>
                              <input
                                type="text"
                                dir="ltr"
                                value={editPhone}
                                onChange={(e) => setEditPhone(e.target.value)}
                                className="w-full h-9 px-3 text-xs font-mono tabular-nums text-right rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600/30 focus:border-red-600"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                التخصص
                              </label>
                              <input
                                type="text"
                                value={editSpecialty}
                                onChange={(e) => setEditSpecialty(e.target.value)}
                                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600/30 focus:border-red-600"
                              />
                            </div>
                          </div>

                          {/* Interactive Add / Remove Classes Matrix */}
                          <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800">
                            {renderClassPickerGrid(
                              editClassesList,
                              setEditClassesList,
                              editCustomClass,
                              setEditCustomClass
                            )}
                          </div>

                          {/* Save / Cancel Footer */}
                          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                            <button
                              type="button"
                              onClick={cancelEditTeacher}
                              className="min-h-[36px] px-3.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                            >
                              إلغاء
                            </button>
                            <button
                              type="button"
                              disabled={savingEdit || !editName.trim()}
                              onClick={handleSaveEditTeacher}
                              className="inline-flex items-center gap-1.5 min-h-[36px] px-4 py-1.5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              {savingEdit ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr
                    key={teacher.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors align-middle"
                  >
                    <td className="py-3 pr-4 pl-2 text-center font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-3 px-3 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {teacher.name}
                    </td>
                    <td
                      dir="ltr"
                      className="py-3 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-400 whitespace-nowrap"
                    >
                      {teacher.phone || '—'}
                    </td>
                    <td className="py-3 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {teacher.specialty || '—'}
                    </td>
                    <td className="py-3 px-3">
                      {assignedClasses.length === 0 ? (
                        <button
                          type="button"
                          onClick={() => startEditTeacher(teacher)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-red-700 dark:text-slate-500 dark:hover:text-red-400 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          إضافة فصول
                        </button>
                      ) : (
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          {assignedClasses.map((cls, cIdx) => (
                            <span
                              key={cls}
                              className="inline-flex items-center gap-1 text-xs text-slate-800 dark:text-slate-200 group"
                            >
                              <span className="font-medium">{cls}</span>
                              <button
                                type="button"
                                disabled={isBusyQuick}
                                onClick={() => handleQuickRemoveClass(teacher, cls)}
                                aria-label={`حذف ${cls} من ${teacher.name}`}
                                title={`حذف ${cls}`}
                                className="inline-flex items-center justify-center w-4 h-4 rounded text-slate-300 dark:text-slate-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/60 group-hover:text-slate-500 transition-colors cursor-pointer"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                              {cIdx < assignedClasses.length - 1 && (
                                <span
                                  aria-hidden="true"
                                  className="text-slate-300 dark:text-slate-700 select-none"
                                >
                                  ·
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEditTeacher(teacher)}
                          className="inline-flex items-center gap-1 min-h-[30px] px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 hover:bg-white dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          تعديل
                        </button>
                        {confirmDeleteId === teacher.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === teacher.id}
                              onClick={() => handleConfirmDeleteTeacher(teacher)}
                              className="min-h-[30px] px-2 py-1 text-[11px] font-bold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                            >
                              {deletingId === teacher.id ? 'جاري...' : 'تأكيد'}
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === teacher.id}
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[30px] px-2 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={deletingId === teacher.id}
                            onClick={() => setConfirmDeleteId(teacher.id)}
                            aria-label={`حذف المعلم ${teacher.name}`}
                            title="حذف المعلم"
                            className="inline-flex items-center justify-center w-[30px] h-[30px] text-slate-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/50 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
