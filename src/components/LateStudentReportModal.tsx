import { PagePreviewButton } from './PagePreview';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Download,
  Edit3,
  Eye,
  Loader2,
  Printer,
  RotateCcw,
  X,
} from 'lucide-react';
import { toLatinDigits } from '../utils/digits';
import { Committee, ExamSession, TeacherRecord } from '../types/control';
import {
  createEmptyLateReportData,
  exportLateStudentReportPdf,
  LATE_REPORT_A4_HEIGHT_MM,
  LATE_REPORT_A4_WIDTH_MM,
  LateStudentReportData,
  renderLateStudentReportCanvas,
} from '../utils/lateStudentReportPdf';
import { getTodayHijriShort, loadRcjyLogoSourceImage } from '../utils/questionsSubmissionPdf';
import {
  getSessionStages,
} from '../utils/schedule';
import { resolveControlProfile } from '../utils/controlProfile';
import { buildQuestionEnvelopeItems } from '../utils/questionEnvelopePdf';
import { buildStudentOptions, defaultExamDayId, getExamSlot, getScheduledProctor, listExamDays, StudentOption } from '../utils/formAutofill';
import { AutoFillBar } from './AutoFillBar';

const STORAGE_KEY = 'control_room_late_student_report_v1';

interface LateStudentReportModalProps {
  open: boolean;
  session: ExamSession;
  committees: Committee[];
  teachers: TeacherRecord[];
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

function getCurrentHHMM(): string {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function LateStudentReportModal({
  open,
  session,
  committees,
  teachers,
  onClose,
  onSuccess,
}: LateStudentReportModalProps) {
  const [data, setData] = useState<LateStudentReportData>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<LateStudentReportData>;
        return {
          ...createEmptyLateReportData(),
          ...parsed,
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      ...createEmptyLateReportData(),
      decisionDate: getTodayHijriShort(),
      guardianAckDate: getTodayHijriShort(),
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
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // ignore
    }
  }, [data]);

  useEffect(() => {
    if (!session.controlProfile) return;
    const profile = resolveControlProfile(session);
    setData((prev) => ({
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

  const stages = useMemo(() => getSessionStages(session), [session]);
  const defaultStageId = session.activeStageId || stages[0]?.id || 'stage-elementary';

  // Build student directory with committee stage so selecting a student auto-fills grade, today's subject, and start time
  const studentDirectory = useMemo(() => {
    const map = new Map<string, { name: string; grade: string; stageId: string }>();
    for (const c of committees) {
      const stId = c.stageId || defaultStageId;
      for (const s of c.students ?? []) {
        const name = s.name?.trim();
        if (name && !map.has(name)) {
          map.set(name, { name, grade: s.grade?.trim() || '', stageId: stId });
        }
      }
    }
    return map;
  }, [committees, defaultStageId]);

  const studentNames = useMemo(
    () => Array.from(studentDirectory.keys()).sort((a, b) => a.localeCompare(b, 'ar')),
    [studentDirectory]
  );

  const subjectSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const st of stages) {
      for (const d of st.scheduleDays) {
        if (d.closed) continue;
        if (d.period1?.enabled && d.period1.subject?.trim()) set.add(d.period1.subject.trim());
        if (d.period2?.enabled && d.period2.subject?.trim()) set.add(d.period2.subject.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [stages]);

  const teacherNames = useMemo(() => {
    const set = new Set<string>();
    for (const t of teachers) {
      if (t.name?.trim()) set.add(t.name.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [teachers]);

  // Render live A4 preview when switched to preview mode
  useEffect(() => {
    if (!open || viewMode !== 'preview' || !previewCanvasRef.current) return;
    let cancelled = false;
    void (async () => {
      if (!previewCanvasRef.current || cancelled) return;
      await renderLateStudentReportCanvas(previewCanvasRef.current, data, 1400);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, viewMode, data]);

  if (!open) return null;

  const update = (patch: Partial<LateStudentReportData>) => {
    setData((prev) => ({ ...prev, ...patch }));
  };

  const applySelection = (dayId: string, student: StudentOption | null) => {
    const day = examDays.find((d) => d.id === dayId);
    const patch: Partial<LateStudentReportData> = day
      ? { decisionDate: day.dateText, guardianAckDate: day.dateText }
      : {};
    if (student) {
      const exam = examItems.find(
        (it) => it.dayId === dayId && it.gradeLabel === student.gradeLabel
      );
      Object.assign(patch, {
        studentName: student.name,
        gradeLabel: student.gradeLabel,
        subject: exam?.subject || '',
        examStartTime: (exam && getExamSlot(session, exam).slot?.startTime) || '',
        proctorName: getScheduledProctor(session, student.committee, dayId, exam?.periodNumber ?? 1),
      });
    }
    update(patch);
  };

  const handleStudentChange = (val: string) => {
    const matched = studentDirectory.get(val.trim());
    const option = students.find((s) => s.name === val.trim());
    if (!matched || !option) {
      update({ studentName: val });
      return;
    }
    const day = examDays.find((d) => d.dateText === toLatinDigits(data.decisionDate));
    applySelection(day?.id || todayExamDayId, option);
  };

  const handleResetBlank = () => {
    setData((prev) => createEmptyLateReportData(prev.principalName));
  };

  const handleExportPdf = async () => {
    if (exporting || printing) return;
    setExporting(true);
    setLocalError(null);
    try {
      const slug = data.studentName.trim()
        ? `محضر_تأخر_${data.studentName.trim().replace(/\s+/g, '_')}.pdf`
        : 'محضر_تأخر_طالب_عن_الاختبار.pdf';
      await exportLateStudentReportPdf(data, slug);
      onSuccess?.('تم تصدير نموذج محضر تأخر طالب بصيغة PDF بنجاح.');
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
      const offscreen = document.createElement('canvas');
      await renderLateStudentReportCanvas(offscreen, data, 1850, logoSource);
      const url = offscreen.toDataURL('image/jpeg', 0.95);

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

      doc.open();
      doc.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>نموذج محضر تأخر طالب</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: #fff; }
    .sheet { width: ${LATE_REPORT_A4_WIDTH_MM}mm; height: ${LATE_REPORT_A4_HEIGHT_MM}mm; overflow: hidden; }
    .sheet img { width: 100%; height: 100%; display: block; object-fit: fill; }
  </style>
</head>
<body><div class="sheet"><img src="${url}" alt="محضر تأخر طالب" /></div></body>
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
      aria-labelledby="late-student-report-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting && !printing) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[1060px] max-h-[95vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Autocomplete Datalists */}
        <datalist id="late-report-students">
          {studentNames.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <datalist id="late-report-subjects">
          {subjectSuggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <datalist id="late-report-teachers">
          {teacherNames.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>

        {/* Top Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0A2A66] text-white flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="late-student-report-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                نموذج محضر تأخر طالب أكثر من (15) دقيقة / تكرار تأخر
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                اختر اسم الطالب لتعبئة الصف والمادة ووقت بدء الاختبار تلقائياً، أو اطبعه فارغاً للتعبئة اليدوية.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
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
                تعبئة المحضر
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

        {/* Main Body */}
        {viewMode === 'preview' ? (
          <div className="flex-1 min-h-0 overflow-auto bg-slate-100/90 dark:bg-slate-950/90 p-4 sm:p-6 flex justify-center">
            <div className="w-full max-w-[680px] h-fit bg-white rounded-xl shadow-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
              <canvas
                ref={previewCanvasRef}
                className="w-full h-auto block"
                aria-label="معاينة محضر تأخر طالب A4"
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
              onApply={applySelection}
            />

            {/* Section 1: Student & Exam Info */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  بيانات الطالب والاختبار
                </h3>
                <button
                  type="button"
                  onClick={handleResetBlank}
                  className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  تفريغ الحقول (نسخة فارغة)
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    اسم الطالب
                  </label>
                  <input
                    type="text"
                    list="late-report-students"
                    value={data.studentName}
                    onChange={(e) => handleStudentChange(e.target.value)}
                    placeholder="اختر الطالب من القائمة أو اكتب الاسم"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    الصف الدراسي
                  </label>
                  <input
                    type="text"
                    value={data.gradeLabel}
                    onChange={(e) => update({ gradeLabel: e.target.value })}
                    placeholder="مثال: الرابع الابتدائي"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    المادة
                  </label>
                  <input
                    type="text"
                    list="late-report-subjects"
                    value={data.subject}
                    onChange={(e) => update({ subject: e.target.value })}
                    placeholder="مثال: الرياضيات"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    وقت بدء الاختبار
                  </label>
                  <input
                    type="text"
                    value={data.examStartTime}
                    onChange={(e) => update({ examStartTime: e.target.value })}
                    placeholder="مثال: 07:30"
                    className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    وقت حضور الطالب
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={data.arrivalTime}
                      onChange={(e) => update({ arrivalTime: e.target.value })}
                      placeholder="مثال: 07:50"
                      className="flex-1 min-w-0 h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => update({ arrivalTime: getCurrentHHMM() })}
                      className="h-9 px-2.5 text-[11px] font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      الآن
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    اسم الملاحظ (اختياري — أو يُترك فارغاً للتوقيع)
                  </label>
                  <input
                    type="text"
                    list="late-report-teachers"
                    value={data.proctorName}
                    onChange={(e) => update({ proctorName: e.target.value })}
                    placeholder="يُترك فارغاً للتوقيع اليدوي أو يُكتب الاسم"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Reasons */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
              <div>
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  أسباب التأخر / تكرار التأخر
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  حسب إفادة الطالب / ولي أمره / أوراق رسمية (اتركه فارغاً ليُطبع بأسطر مسطّرة جاهزة للكتابة اليدوية)
                </p>
              </div>
              <textarea
                rows={4}
                value={data.reasons}
                onChange={(e) => update({ reasons: e.target.value })}
                placeholder="اكتب أسباب التأخر هنا أو اترك المساحة فارغة للكتابة اليدوية بعد الطباعة..."
                className="w-full p-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 resize-y"
              />
              <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-lg px-3 py-2">
                * من المستحسن دراسة عذر الطالب ومنحه الموافقة من عدمها بشكل عاجل قبل السماح له بدخول الاختبار إذا سمح الوقت .
              </p>
            </div>

            {/* Section 3: Decision Checkboxes */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                بعد دراسة أسباب التأخر المقدمة من الطالب المذكور أعلاه وبناءً على ما توصلت له لجنة التحكم والضبط فقد تقرر ما يلي:
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={data.decisionAccepted}
                    onChange={(e) => update({ decisionAccepted: e.target.checked })}
                    className="w-4 h-4 rounded accent-[#0A2A66] cursor-pointer"
                  />
                  <span>قبول عذر الطالب وتصحح أوراق إجابته</span>
                </label>

                <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={data.decisionRejected}
                    onChange={(e) => update({ decisionRejected: e.target.checked })}
                    className="w-4 h-4 rounded accent-[#0A2A66] cursor-pointer"
                  />
                  <span>عدم قبول عذر الطالب ولا تعتمد إجابته</span>
                </label>

                <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={data.decisionDeductBehavior}
                    onChange={(e) => update({ decisionDeductBehavior: e.target.checked })}
                    className="w-4 h-4 rounded accent-[#0A2A66] cursor-pointer"
                  />
                  <span>يحسم على الطالب درجة من درجات السلوك</span>
                </label>

                <div className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <input
                    type="checkbox"
                    checked={data.decisionOther}
                    onChange={(e) => update({ decisionOther: e.target.checked })}
                    aria-label="إجراء آخر"
                    className="w-4 h-4 rounded accent-[#0A2A66] cursor-pointer shrink-0"
                  />
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 shrink-0">
                    إجراء آخر:
                  </span>
                  <input
                    type="text"
                    value={data.decisionOtherText}
                    onChange={(e) =>
                      update({
                        decisionOtherText: e.target.value,
                        ...(e.target.value.trim() ? { decisionOther: true } : {}),
                      })
                    }
                    placeholder="اكتب الإجراء..."
                    className="flex-1 min-w-0 h-7 px-2 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Section 4: Principal Approval & Dates */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  اسم مدير المدرسة
                </label>
                <input
                  type="text"
                  value={data.principalName}
                  onChange={(e) => update({ principalName: e.target.value })}
                  placeholder="اسم مدير المدرسة"
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  تاريخ اعتماد مدير المدرسة
                </label>
                <input
                  type="text"
                  value={toLatinDigits(data.decisionDate)}
                  onChange={(e) => update({ decisionDate: e.target.value })}
                  placeholder="مثال: 25-11-1447هـ"
                  className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  تاريخ علم الطالب / ولي الأمر
                </label>
                <input
                  type="text"
                  value={toLatinDigits(data.guardianAckDate)}
                  onChange={(e) => update({ guardianAckDate: e.target.value })}
                  placeholder="مثال: 25-11-1447هـ"
                  className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            مقاس الصفحة: <strong>A4 طولي (210 × 297 مم)</strong> — يشمل خانات التوقيع وختم مدير المدرسة وتوقيع ولي الأمر بالعلم.
          </p>

          <div className="flex items-center gap-2">
            <PagePreviewButton
              title="محضر تأخر طالب"
              render={(canvas) => renderLateStudentReportCanvas(canvas, data, 1600)}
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
