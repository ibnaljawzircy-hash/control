import { PagePreviewButton } from './PagePreview';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileEdit,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { toLatinDigits } from '../utils/digits';
import { Committee, ExamSession, TeacherRecord } from '../types/control';
import {
  createDefaultGradeRows,
  createEmptyGradeRow,
  DEFAULT_GRADE_FORM_ROWS,
  exportGradeAdjustmentPdf,
  GRADE_FORM_A4_HEIGHT_MM,
  GRADE_FORM_A4_WIDTH_MM,
  GradeAdjustmentFormData,
  GradeAdjustmentRow,
  PrincipalDecision,
  renderGradeAdjustmentPageCanvas,
} from '../utils/gradeAdjustmentPdf';
import { getTodayHijriShort, loadRcjyLogoSourceImage } from '../utils/questionsSubmissionPdf';
import { getSessionStages } from '../utils/schedule';
import { resolveControlProfile } from '../utils/controlProfile';
import { buildQuestionEnvelopeItems } from '../utils/questionEnvelopePdf';
import { buildStudentOptions, defaultExamDayId, listExamDays, StudentOption } from '../utils/formAutofill';
import { AutoFillBar } from './AutoFillBar';

const STORAGE_KEY = 'control_room_grade_adjustment_form_v1';

const COMMON_REASONS = [
  'خطأ في الجمع',
  'خطأ في الرصد',
  'إعادة تصحيح سؤال',
  'تعديل بعد المراجعة',
  'تصحيح قراءة ورقة الإجابة',
];

interface GradeAdjustmentModalProps {
  open: boolean;
  session: ExamSession;
  committees: Committee[];
  teachers: TeacherRecord[];
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

export function GradeAdjustmentModal({
  open,
  session,
  committees,
  teachers,
  onClose,
  onSuccess,
}: GradeAdjustmentModalProps) {
  const [formData, setFormData] = useState<GradeAdjustmentFormData>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GradeAdjustmentFormData>;
        return {
          applicantName: typeof parsed.applicantName === 'string' ? parsed.applicantName : '',
          requestDate:
            typeof parsed.requestDate === 'string' ? parsed.requestDate : getTodayHijriShort(),
          rows:
            Array.isArray(parsed.rows) && parsed.rows.length > 0
              ? (parsed.rows as GradeAdjustmentRow[])
              : createDefaultGradeRows(DEFAULT_GRADE_FORM_ROWS),
          decision:
            parsed.decision === 'approved' || parsed.decision === 'rejected'
              ? parsed.decision
              : 'none',
          decisionNotes: typeof parsed.decisionNotes === 'string' ? parsed.decisionNotes : '',
          principalName: typeof parsed.principalName === 'string' ? parsed.principalName : '',
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      applicantName: '',
      requestDate: getTodayHijriShort(),
      rows: createDefaultGradeRows(DEFAULT_GRADE_FORM_ROWS),
      decision: 'none',
      decisionNotes: '',
      principalName: '',
    };
  });

  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit');
  // Everything below is read from the exam schedule, committees and teachers tables
  const examItems = useMemo(() => buildQuestionEnvelopeItems(session, committees), [session, committees]);
  const examDays = useMemo(() => listExamDays(examItems), [examItems]);
  const todayExamDayId = defaultExamDayId(session, examDays);
  const students = useMemo(() => buildStudentOptions(session, committees), [session, committees]);

  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(formData));
    } catch {
      // ignore
    }
  }, [formData]);

  useEffect(() => {
    if (!session.controlProfile) return;
    const profile = resolveControlProfile(session);
    setFormData((prev) => ({
      ...prev,
      principalName: profile.schoolPrincipal || prev.principalName,
    }));
  }, [session.controlProfile]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting && !printing) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, exporting, printing, onClose]);

  // Autocomplete catalogs from live app state
  const studentDirectory = useMemo(() => {
    const map = new Map<string, { name: string; grade: string }>();
    for (const c of committees) {
      for (const s of c.students ?? []) {
        const name = s.name?.trim();
        if (name && !map.has(name)) {
          map.set(name, { name, grade: s.grade?.trim() || '' });
        }
      }
    }
    return map;
  }, [committees]);

  const studentNames = useMemo(
    () => Array.from(studentDirectory.keys()).sort((a, b) => a.localeCompare(b, 'ar')),
    [studentDirectory]
  );

  const subjectSuggestions = useMemo(() => {
    const set = new Set<string>();
    const stages = getSessionStages(session);
    for (const st of stages) {
      for (const day of st.scheduleDays) {
        if (day.closed) continue;
        if (day.period1?.enabled && day.period1.subject?.trim()) {
          set.add(day.period1.subject.trim());
        }
        if (day.period2?.enabled && day.period2.subject?.trim()) {
          set.add(day.period2.subject.trim());
        }
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [session]);

  const teacherNames = useMemo(() => {
    const set = new Set<string>();
    for (const t of teachers) {
      if (t.name?.trim()) set.add(t.name.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [teachers]);

  // Render live A4 preview when in preview mode
  useEffect(() => {
    if (!open || viewMode !== 'preview' || !previewCanvasRef.current) return;
    let cancelled = false;
    void (async () => {
      if (!previewCanvasRef.current || cancelled) return;
      const slice = formData.rows.slice(0, DEFAULT_GRADE_FORM_ROWS);
      const totalPages = Math.max(1, Math.ceil(formData.rows.length / DEFAULT_GRADE_FORM_ROWS));
      await renderGradeAdjustmentPageCanvas(
        previewCanvasRef.current,
        formData,
        slice,
        1,
        0,
        totalPages,
        1400
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [open, viewMode, formData]);

  if (!open) return null;

  const filledRowsCount = formData.rows.filter(
    (r) => r.studentName.trim() || r.subject.trim() || r.scoreBefore.trim() || r.scoreAfter.trim()
  ).length;

  const updateRow = (id: string, patch: Partial<GradeAdjustmentRow>) => {
    setFormData((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    }));
  };

  const handleStudentNameChange = (row: GradeAdjustmentRow, value: string) => {
    const matched = studentDirectory.get(value.trim());
    updateRow(row.id, {
      studentName: value,
      ...(matched && matched.grade && !row.gradeLabel.trim() ? { gradeLabel: matched.grade } : {}),
    });
  };

  // Put the chosen student and that day's subject in the first empty row
  const handleAddStudent = (dayId: string, student: StudentOption | null) => {
    if (!student) return;
    const exam = examItems.find((it) => it.dayId === dayId && it.gradeLabel === student.gradeLabel);
    setFormData((prev) => {
      const at = prev.rows.findIndex((r) => !r.studentName.trim() && !r.subject.trim());
      const index = at >= 0 ? at : prev.rows.length;
      const rows = [...prev.rows];
      rows[index] = {
        ...(rows[index] ?? createEmptyGradeRow(index)),
        studentName: student.name,
        gradeLabel: student.gradeLabel,
        subject: exam?.subject || '',
      };
      return { ...prev, rows };
    });
  };

  const handleAddRow = () => {
    setFormData((prev) => ({
      ...prev,
      rows: [...prev.rows, createEmptyGradeRow(prev.rows.length)],
    }));
  };

  const handleDeleteRow = (id: string) => {
    setFormData((prev) => {
      const filtered = prev.rows.filter((r) => r.id !== id);
      return {
        ...prev,
        rows:
          filtered.length > 0 ? filtered : createDefaultGradeRows(DEFAULT_GRADE_FORM_ROWS),
      };
    });
  };

  const handleResetBlankForm = () => {
    setFormData((prev) => ({
      applicantName: '',
      requestDate: '',
      rows: createDefaultGradeRows(DEFAULT_GRADE_FORM_ROWS),
      decision: 'none',
      decisionNotes: '',
      principalName: prev.principalName,
    }));
  };

  const handleExportPdf = async () => {
    if (exporting || printing) return;
    setExporting(true);
    setLocalError(null);
    try {
      const pages = await exportGradeAdjustmentPdf(formData);
      onSuccess?.(`تم تصدير نموذج تعديل درجة بصيغة PDF بنجاح (${pages} صفحة A4).`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر تصدير ملف PDF');
    } finally {
      setExporting(false);
    }
  };

  const handleDirectPrint = async () => {
    if (exporting || printing) return;
    setPrinting(true);
    setLocalError(null);
    try {
      const logoSource = await loadRcjyLogoSourceImage();
      const effectiveRows =
        formData.rows.length > 0 ? formData.rows : createDefaultGradeRows(DEFAULT_GRADE_FORM_ROWS);
      const totalPages = Math.max(1, Math.ceil(effectiveRows.length / DEFAULT_GRADE_FORM_ROWS));
      const offscreen = document.createElement('canvas');
      const pageUrls: string[] = [];

      for (let p = 0; p < totalPages; p++) {
        const startIdx = p * DEFAULT_GRADE_FORM_ROWS;
        const slice = effectiveRows.slice(startIdx, startIdx + DEFAULT_GRADE_FORM_ROWS);
        await renderGradeAdjustmentPageCanvas(
          offscreen,
          formData,
          slice,
          startIdx + 1,
          p,
          totalPages,
          1850,
          logoSource
        );
        pageUrls.push(offscreen.toDataURL('image/jpeg', 0.95));
      }

      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);

      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (!doc) {
        document.body.removeChild(iframe);
        throw new Error('تعذر فتح إطار الطباعة في المتصفح.');
      }

      const pagesHtml = pageUrls
        .map((url) => `<div class="sheet"><img src="${url}" alt="نموذج تعديل درجة" /></div>`)
        .join('');

      doc.open();
      doc.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>نموذج تعديل درجة</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: #fff; }
    .sheet {
      width: ${GRADE_FORM_A4_WIDTH_MM}mm;
      height: ${GRADE_FORM_A4_HEIGHT_MM}mm;
      page-break-after: always;
      break-after: page;
      overflow: hidden;
    }
    .sheet:last-child { page-break-after: auto; break-after: auto; }
    .sheet img { width: 100%; height: 100%; display: block; object-fit: fill; }
  </style>
</head>
<body>${pagesHtml}</body>
</html>`);
      doc.close();

      await new Promise((r) => window.setTimeout(r, 250));
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 2000);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر بدء الطباعة المباشرة');
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="grade-adjustment-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting && !printing) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[1260px] max-h-[95vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Autocomplete Datalists */}
        <datalist id="grade-form-students">
          {studentNames.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <datalist id="grade-form-subjects">
          {subjectSuggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <datalist id="grade-form-teachers">
          {teacherNames.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
        <datalist id="grade-form-reasons">
          {COMMON_REASONS.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>

        {/* Top Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0A2A66] text-white flex items-center justify-center shrink-0">
              <FileEdit className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="grade-adjustment-modal-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                نموذج تعديل درجة
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {filledRowsCount > 0
                  ? `تم تعبئة ${filledRowsCount} من أصل ${formData.rows.length} صف — جاهز للمعاينة والتصدير A4`
                  : `نموذج رسمي مكون من ${formData.rows.length} صف — يمكنك تعبئته إلكترونياً أو طباعته فارغاً`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Edit / Preview Toggle */}
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#EEF2F9] dark:bg-slate-800 border border-[#0A2A66]/15 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                  viewMode === 'edit'
                    ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white shadow-2xs'
                    : 'text-[#0A2A66] dark:text-slate-200 hover:bg-[#DFE8F6] dark:hover:bg-[#16346B]/50'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                تعبئة النموذج
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                  viewMode === 'preview'
                    ? 'bg-[#0A2A66] dark:bg-[#1B428A] text-white shadow-2xs'
                    : 'text-[#0A2A66] dark:text-slate-200 hover:bg-[#DFE8F6] dark:hover:bg-[#16346B]/50'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                معاينة A4
              </button>
            </div>

            <button
              type="button"
              disabled={exporting || printing}
              onClick={onClose}
              aria-label="إغلاق"
              className="p-2 rounded-lg text-[#0A2A66] dark:text-slate-200 bg-[#EEF2F9] dark:bg-[#16346B]/50 hover:bg-[#DFE8F6] dark:hover:bg-[#1D4285]/70 transition-colors cursor-pointer disabled:opacity-40"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main Content Area */}
        {viewMode === 'preview' ? (
          <div className="flex-1 min-h-0 overflow-auto bg-slate-100/90 dark:bg-slate-950/90 p-4 sm:p-6 flex justify-center">
            <div className="w-full max-w-[680px] h-fit bg-white rounded-xl shadow-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
              <canvas
                ref={previewCanvasRef}
                className="w-full h-auto block"
                aria-label="معاينة نموذج تعديل درجة A4"
              />
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-5">
            {localError && (
              <div className="px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-700 dark:text-red-300">
                {localError}
              </div>
            )}

            <AutoFillBar
              days={examDays}
              defaultDayId={todayExamDayId}
              students={students}
              actionLabel="إضافة إلى الجدول"
              onApply={handleAddStudent}
            />

            {/* Official Letter Header + Applicant Info */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3">
              <div className="space-y-1 text-right">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  المكرم / مدير المدرسة
                </p>
                <p className="text-xs font-semibold text-[#0A2A66] dark:text-[#8FB0EC]">
                  السلام عليكم ورحمة الله وبركاته
                </p>
                <p className="text-xs text-slate-700 dark:text-slate-300">
                  آمل التكرم بالموافقة على تعديل الدرجة / الدرجات للطلاب التالية أسمائهم ،، مع جزيل الشكر .
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    الاسم (مقدم الطلب)
                  </label>
                  <input
                    type="text"
                    list="grade-form-teachers"
                    value={formData.applicantName}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, applicantName: e.target.value }))
                    }
                    placeholder="اختر المعلم أو اكتب الاسم"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    التاريخ
                  </label>
                  <input
                    type="text"
                    value={toLatinDigits(formData.requestDate)}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, requestDate: e.target.value }))
                    }
                    placeholder="مثال: 25-11-1447هـ"
                    className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    التوقيع
                  </label>
                  <div className="h-9 px-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-900/50 flex items-center text-[11px] text-slate-500">
                    يُترك فارغاً للتوقيع بعد الطباعة
                  </div>
                </div>
              </div>
            </div>

            {/* Editable Table matching exact merged headers */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  بيانات الدرجات المطلوب تعديلها (يمكنك اختيار الطالب من القائمة ليُعبأ الصف تلقائياً)
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleResetBlankForm}
                    className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    تفريغ الحقول
                  </button>
                  <button
                    type="button"
                    onClick={handleAddRow}
                    className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    إضافة صف
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-right border-collapse min-w-[940px]">
                  <thead className="bg-[#0A2A66] text-white text-[11px] font-bold">
                    <tr>
                      <th rowSpan={2} className="py-2 px-2 text-center border-l border-[#1E4794] w-10">
                        م
                      </th>
                      <th rowSpan={2} className="py-2 px-2 border-l border-[#1E4794] w-32">
                        المادة
                      </th>
                      <th rowSpan={2} className="py-2 px-2 border-l border-[#1E4794] w-48">
                        اسم الطالب
                      </th>
                      <th rowSpan={2} className="py-2 px-2 border-l border-[#1E4794] w-28">
                        الصف
                      </th>
                      <th colSpan={2} className="py-1.5 px-2 text-center border-l border-b border-[#1E4794]">
                        الدرجة
                      </th>
                      <th rowSpan={2} className="py-2 px-2 border-l border-[#1E4794] w-44">
                        سبب التعديل
                      </th>
                      <th colSpan={2} className="py-1.5 px-2 text-center border-l border-b border-[#1E4794]">
                        مدخل البيانات
                      </th>
                      <th rowSpan={2} className="py-2 px-1.5 text-center w-10">
                        حذف
                      </th>
                    </tr>
                    <tr className="bg-[#12367A] text-[10px]">
                      <th className="py-1.5 px-2 text-center border-l border-[#1E4794] w-20">
                        قبل التعديل
                      </th>
                      <th className="py-1.5 px-2 text-center border-l border-[#1E4794] w-20">
                        بعد التعديل
                      </th>
                      <th className="py-1.5 px-2 text-center border-l border-[#1E4794] w-28">
                        تاريخ التعديل
                      </th>
                      <th className="py-1.5 px-2 text-center border-l border-[#1E4794] w-20">
                        التوقيع
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {formData.rows.map((row, idx) => (
                      <tr
                        key={row.id}
                        className={
                          idx % 2 === 1
                            ? 'bg-slate-50/60 dark:bg-slate-950/30'
                            : 'bg-white dark:bg-slate-900'
                        }
                      >
                        <td className="py-1.5 px-2 text-center font-mono font-bold text-slate-500 border-l border-slate-200 dark:border-slate-800">
                          {idx + 1}
                        </td>
                        <td className="p-1 border-l border-slate-200 dark:border-slate-800">
                          <input
                            type="text"
                            list="grade-form-subjects"
                            value={row.subject}
                            onChange={(e) => updateRow(row.id, { subject: e.target.value })}
                            placeholder="المادة"
                            className="w-full h-8 px-2 text-xs font-semibold rounded border border-transparent hover:border-slate-200 focus:border-[#0A2A66] bg-transparent focus:bg-white dark:focus:bg-slate-950 focus:outline-none"
                          />
                        </td>
                        <td className="p-1 border-l border-slate-200 dark:border-slate-800">
                          <input
                            type="text"
                            list="grade-form-students"
                            value={row.studentName}
                            onChange={(e) => handleStudentNameChange(row, e.target.value)}
                            placeholder="اسم الطالب"
                            className="w-full h-8 px-2 text-xs rounded border border-transparent hover:border-slate-200 focus:border-[#0A2A66] bg-transparent focus:bg-white dark:focus:bg-slate-950 focus:outline-none"
                          />
                        </td>
                        <td className="p-1 border-l border-slate-200 dark:border-slate-800">
                          <input
                            type="text"
                            value={row.gradeLabel}
                            onChange={(e) => updateRow(row.id, { gradeLabel: e.target.value })}
                            placeholder="الصف"
                            className="w-full h-8 px-2 text-xs text-center rounded border border-transparent hover:border-slate-200 focus:border-[#0A2A66] bg-transparent focus:bg-white dark:focus:bg-slate-950 focus:outline-none"
                          />
                        </td>
                        <td className="p-1 border-l border-slate-200 dark:border-slate-800">
                          <input
                            type="text"
                            value={row.scoreBefore}
                            onChange={(e) => updateRow(row.id, { scoreBefore: e.target.value })}
                            placeholder="—"
                            className="w-full h-8 px-1.5 text-xs text-center font-mono font-bold text-red-700 dark:text-red-400 rounded border border-transparent hover:border-slate-200 focus:border-[#0A2A66] bg-transparent focus:bg-white dark:focus:bg-slate-950 focus:outline-none"
                          />
                        </td>
                        <td className="p-1 border-l border-slate-200 dark:border-slate-800">
                          <input
                            type="text"
                            value={row.scoreAfter}
                            onChange={(e) => updateRow(row.id, { scoreAfter: e.target.value })}
                            placeholder="—"
                            className="w-full h-8 px-1.5 text-xs text-center font-mono font-bold text-emerald-700 dark:text-emerald-400 rounded border border-transparent hover:border-slate-200 focus:border-[#0A2A66] bg-transparent focus:bg-white dark:focus:bg-slate-950 focus:outline-none"
                          />
                        </td>
                        <td className="p-1 border-l border-slate-200 dark:border-slate-800">
                          <input
                            type="text"
                            list="grade-form-reasons"
                            value={row.reason}
                            onChange={(e) => updateRow(row.id, { reason: e.target.value })}
                            placeholder="سبب التعديل"
                            className="w-full h-8 px-2 text-xs rounded border border-transparent hover:border-slate-200 focus:border-[#0A2A66] bg-transparent focus:bg-white dark:focus:bg-slate-950 focus:outline-none"
                          />
                        </td>
                        <td className="p-1 border-l border-slate-200 dark:border-slate-800">
                          <input
                            type="text"
                            value={toLatinDigits(row.editDate)}
                            onChange={(e) => updateRow(row.id, { editDate: e.target.value })}
                            placeholder="التاريخ"
                            className="w-full h-8 px-1.5 text-[11px] text-center font-mono rounded border border-transparent hover:border-slate-200 focus:border-[#0A2A66] bg-transparent focus:bg-white dark:focus:bg-slate-950 focus:outline-none"
                          />
                        </td>
                        <td className="p-1 text-center text-[10px] text-slate-400 border-l border-slate-200 dark:border-slate-800">
                          —
                        </td>
                        <td className="p-1 text-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row.id)}
                            title="حذف الصف"
                            className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Bottom Decision & Principal Approval Section */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4">
              {/* القرار */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">القرار</p>
                <div className="flex flex-col gap-2">
                  {(
                    [
                      ['approved', 'الموافقة'],
                      ['rejected', 'عدم الموافقة'],
                      ['none', 'ترك القرار فارغاً للتأشير يدوياً'],
                    ] as Array<[PrincipalDecision, string]>
                  ).map(([val, label]) => (
                    <label
                      key={val}
                      className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      <input
                        type="radio"
                        name="principal-decision"
                        checked={formData.decision === val}
                        onChange={() => setFormData((p) => ({ ...p, decision: val }))}
                        className="accent-[#0A2A66] cursor-pointer"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* الملاحظات */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-900 dark:text-slate-100">
                  الملاحظات
                </label>
                <textarea
                  rows={3}
                  value={formData.decisionNotes}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, decisionNotes: e.target.value }))
                  }
                  placeholder="أضف ملاحظات (أو اتركه فارغاً للكتابة اليدوية بعد الطباعة)"
                  className="w-full p-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 resize-none"
                />
              </div>

              {/* مدير المدرسة */}
              <div className="space-y-2.5">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">مدير المدرسة</p>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    الاسم
                  </label>
                  <input
                    type="text"
                    value={formData.principalName}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, principalName: e.target.value }))
                    }
                    placeholder="اسم مدير المدرسة"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#0A2A66] dark:text-[#8FB0EC] shrink-0" />
                  <span>خانة توقيع مدير المدرسة جاهزة أسفل الاسم في النسخة المطبوعة</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            مقاس الصفحة: <strong>A4 طولي (210 × 297 مم)</strong> — يحفظ البيانات تلقائياً ويدعم خط الهوية المعتمد.
          </p>

          <div className="flex items-center gap-2">
            <PagePreviewButton
              title="نموذج تعديل درجة"
              render={(canvas) => renderGradeAdjustmentPageCanvas(canvas, formData, formData.rows.slice(0, DEFAULT_GRADE_FORM_ROWS), 1, 0, Math.max(1, Math.ceil(formData.rows.length / DEFAULT_GRADE_FORM_ROWS)), 1600)}
            />

            <button
              type="button"
              disabled={exporting || printing}
              onClick={handleDirectPrint}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/70 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285] rounded-xl transition-colors cursor-pointer disabled:opacity-40"
            >
              {printing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Printer className="w-4 h-4" />
              )}
              طباعة مباشرة
            </button>

            <button
              type="button"
              disabled={exporting || printing}
              onClick={handleExportPdf}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-xl transition-colors cursor-pointer disabled:opacity-40"
            >
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              تصدير PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
