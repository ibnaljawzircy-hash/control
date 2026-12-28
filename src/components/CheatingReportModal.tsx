import { PagePreviewButton } from './PagePreview';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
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
  CHEATING_REPORT_A4_HEIGHT_MM,
  CHEATING_REPORT_A4_WIDTH_MM,
  CheatingExamTypeChoice,
  CheatingReportData,
  CheatingSemesterChoice,
  createBlankCheatingReportData,
  createDefaultCheatingReportData,
  exportCheatingReportPdf,
  renderCheatingReportCanvas,
} from '../utils/cheatingReportPdf';
import { getTodayHijriShort, loadRcjyLogoSourceImage } from '../utils/questionsSubmissionPdf';
import {
  getSessionStages,
} from '../utils/schedule';
import { mapSemesterToChoice, resolveControlProfile } from '../utils/controlProfile';
import { buildQuestionEnvelopeItems } from '../utils/questionEnvelopePdf';
import {
  buildStudentOptions,
  defaultExamDayId,
  getScheduledProctor,
  listExamDays,
  StudentOption,
} from '../utils/formAutofill';
import { AutoFillBar } from './AutoFillBar';

const STORAGE_KEY = 'control_room_cheating_report_v1';

interface CheatingReportModalProps {
  open: boolean;
  session: ExamSession;
  committees: Committee[];
  teachers: TeacherRecord[];
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

interface StudentDirectoryEntry {
  name: string;
  seatNumber: string;
  gradeAndClass: string;
  stageId: string;
  proctorName: string;
}

export function CheatingReportModal({
  open,
  session,
  committees,
  teachers,
  onClose,
  onSuccess,
}: CheatingReportModalProps) {
  const [data, setData] = useState<CheatingReportData>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CheatingReportData>;
        return {
          ...createDefaultCheatingReportData(),
          ...parsed,
        };
      }
    } catch {
      // ignore storage errors
    }
    return createDefaultCheatingReportData({
      dateText: getTodayHijriShort(),
    });
  });

  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit');
  // Everything below is read from the exam schedule, committees and teachers tables
  const examItems = useMemo(() => buildQuestionEnvelopeItems(session, committees), [session, committees]);
  const examDays = useMemo(() => listExamDays(examItems), [examItems]);
  const todayExamDayId = defaultExamDayId(session, examDays);
  const students = useMemo(() => buildStudentOptions(session, committees), [session, committees]);

  // Year, exam type, day and date default to the schedule; an already started report is kept
  useEffect(() => {
    const day = examDays.find((d) => d.id === todayExamDayId);
    if (!open || !day) return;
    setData((prev) =>
      prev.studentName.trim()
        ? prev
        : {
            ...prev,
            examType: prev.examType === 'none' ? 'final' : prev.examType,
            dayName: day.dayName,
            dateText: day.dateText,
          }
    );
  }, [open, todayExamDayId]);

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
    const profile = resolveControlProfile(session);
    const mappedSemester = mapSemesterToChoice(profile.semester);
    setData((prev) => ({
      ...prev,
      academicYear: profile.academicYear || prev.academicYear,
      semester: mappedSemester !== 'none' ? mappedSemester : prev.semester,
      controlHeadName: profile.examCommitteeChair,
      principalName: profile.schoolPrincipal || prev.principalName,
    }));
  }, [JSON.stringify(resolveControlProfile(session))]);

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

  // Directory of students for 1-click autofill of seatNumber, grade/section, subject, period, day, date, and proctor
  const studentDirectory = useMemo(() => {
    const map = new Map<string, StudentDirectoryEntry>();
    for (const c of committees) {
      const stId = c.stageId || defaultStageId;
      for (const s of c.students ?? []) {
        const name = s.name?.trim();
        if (name && !map.has(name)) {
          const grade = s.grade?.trim() || '';
          const section = s.section?.trim() || '';
          const gradeAndClass =
            grade && section ? `${grade} / ${section}` : grade || section;
          map.set(name, {
            name,
            seatNumber: s.seatNumber?.trim() || '',
            gradeAndClass,
            stageId: stId,
            proctorName: c.proctorName?.trim() || '',
          });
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

  // Render live A4 preview
  useEffect(() => {
    if (!open || viewMode !== 'preview' || !previewCanvasRef.current) return;
    let cancelled = false;
    void (async () => {
      if (!previewCanvasRef.current || cancelled) return;
      await renderCheatingReportCanvas(previewCanvasRef.current, data, 1400);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, viewMode, data]);

  if (!open) return null;

  const update = (patch: Partial<CheatingReportData>) => {
    setData((prev) => ({ ...prev, ...patch }));
  };

  const applySelection = (dayId: string, student: StudentOption | null) => {
    const day = examDays.find((d) => d.id === dayId);
    const patch: Partial<CheatingReportData> = day
      ? { dayName: day.dayName, dateText: day.dateText }
      : {};
    if (student) {
      const exam = examItems.find(
        (it) => it.dayId === dayId && it.gradeLabel === student.gradeLabel
      );
      Object.assign(patch, {
        studentName: student.name,
        seatNumber: student.seatNumber,
        gradeAndClass: [student.gradeLabel, student.section].filter(Boolean).join(' / '),
        subject: exam?.subject || '',
        periodLabel: exam?.periodLabel || '',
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
    const day = examDays.find((d) => d.dateText === toLatinDigits(data.dateText));
    applySelection(day?.id || todayExamDayId, option);
  };

  const handleResetBlank = () => {
    setData((prev) => createBlankCheatingReportData(prev.controlHeadName, prev.principalName));
  };

  const handleExportPdf = async () => {
    if (exporting || printing) return;
    setExporting(true);
    setLocalError(null);
    try {
      const slug = data.studentName.trim()
        ? `محضر_غش_${data.studentName.trim().replace(/\s+/g, '_')}.pdf`
        : 'نموذج_محضر_غش_طالب.pdf';
      await exportCheatingReportPdf(data, slug);
      onSuccess?.('تم تصدير نموذج محضر غش طالب بصيغة PDF بنجاح.');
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
      await renderCheatingReportCanvas(offscreen, data, 1850, logoSource);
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
  <title>نموذج محضر غش طالب</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: #fff; }
    .sheet { width: ${CHEATING_REPORT_A4_WIDTH_MM}mm; height: ${CHEATING_REPORT_A4_HEIGHT_MM}mm; overflow: hidden; }
    .sheet img { width: 100%; height: 100%; display: block; object-fit: fill; }
  </style>
</head>
<body><div class="sheet"><img src="${url}" alt="نموذج محضر غش طالب" /></div></body>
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
      aria-labelledby="cheating-report-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting && !printing) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[1060px] max-h-[95vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Autocomplete Datalists */}
        <datalist id="cheating-report-students">
          {studentNames.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <datalist id="cheating-report-subjects">
          {subjectSuggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <datalist id="cheating-report-teachers">
          {teacherNames.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>

        {/* Top Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0A2A66] text-white flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="cheating-report-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                نموذج محضر غش طالب
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                اختر الطالب لتعبئة رقم الجلوس والصف والمادة والفترة تلقائياً، أو اطبع نسخة فارغة جاهزة للتعبئة اليدوية.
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

        {/* Body */}
        {viewMode === 'preview' ? (
          <div className="flex-1 min-h-0 overflow-auto bg-slate-100/90 dark:bg-slate-950/90 p-4 sm:p-6 flex justify-center">
            <div className="w-full max-w-[680px] h-fit bg-white rounded-xl shadow-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
              <canvas
                ref={previewCanvasRef}
                className="w-full h-auto block"
                aria-label="معاينة نموذج محضر غش طالب A4"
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

            {/* Section 1: Header Metadata Table */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  بيانات العام والاختبار والتاريخ
                </h3>
                <button
                  type="button"
                  onClick={handleResetBlank}
                  className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  تفريغ الحقول (نسخة فارغة)
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    العام الدراسي
                  </label>
                  <input
                    type="text"
                    value={data.academicYear}
                    onChange={(e) => update({ academicYear: e.target.value })}
                    placeholder="1447هـ"
                    className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    الفصل الدراسي
                  </label>
                  <select
                    value={data.semester}
                    onChange={(e) =>
                      update({ semester: e.target.value as CheatingSemesterChoice })
                    }
                    className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    <option value="none">غير محدد (يدوي)</option>
                    <option value="first">الأول</option>
                    <option value="second">الثاني</option>
                    <option value="third">الثالث</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    نوع الاختبار
                  </label>
                  <select
                    value={data.examType}
                    onChange={(e) =>
                      update({ examType: e.target.value as CheatingExamTypeChoice })
                    }
                    className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    <option value="none">غير محدد (يدوي)</option>
                    <option value="final">نهاية الفصل</option>
                    <option value="second_round">دور ثاني</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    اليوم
                  </label>
                  <input
                    type="text"
                    value={data.dayName}
                    onChange={(e) => update({ dayName: e.target.value })}
                    placeholder="مثال: الأحد"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    التاريخ
                  </label>
                  <input
                    type="text"
                    value={toLatinDigits(data.dateText)}
                    onChange={(e) => update({ dateText: e.target.value })}
                    placeholder="/   / 14هـ"
                    className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Student & Subject Info */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                بيانات الطالب والمادة
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    اسم الطالب
                  </label>
                  <input
                    type="text"
                    list="cheating-report-students"
                    value={data.studentName}
                    onChange={(e) => handleStudentChange(e.target.value)}
                    placeholder="اختر الطالب من القائمة أو اكتب الاسم"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    رقم الجلوس
                  </label>
                  <input
                    type="text"
                    value={data.seatNumber}
                    onChange={(e) => update({ seatNumber: e.target.value })}
                    placeholder="رقم الجلوس"
                    className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    الصف / الفصل
                  </label>
                  <input
                    type="text"
                    value={data.gradeAndClass}
                    onChange={(e) => update({ gradeAndClass: e.target.value })}
                    placeholder="مثال: الرابع / أ"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    الفترة
                  </label>
                  <input
                    type="text"
                    value={data.periodLabel}
                    onChange={(e) => update({ periodLabel: e.target.value })}
                    placeholder="الأولى / الثانية"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    المادة
                  </label>
                  <input
                    type="text"
                    list="cheating-report-subjects"
                    value={data.subject}
                    onChange={(e) => update({ subject: e.target.value })}
                    placeholder="مثال: الرياضيات"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Section 3: Violation Checkboxes & Details */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-relaxed">
                إنه في اليوم والتاريخ المذكور أعلاه تم ضبط الطالب أعلاه في المادة المذكورة أعلاه وبعد إنذاره من الملاحظ في المرة الأولى وتكرار ذلك صدر منه الآتي:
              </p>

              <div className="space-y-2">
                <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={data.violationHelpedOthers}
                    onChange={(e) => update({ violationHelpedOthers: e.target.checked })}
                    className="w-4 h-4 rounded accent-[#0A2A66] cursor-pointer shrink-0"
                  />
                  <span>يساعد غيره على الغش.</span>
                </label>

                <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={data.violationAttemptedCheating}
                    onChange={(e) => update({ violationAttemptedCheating: e.target.checked })}
                    className="w-4 h-4 rounded accent-[#0A2A66] cursor-pointer shrink-0"
                  />
                  <span>محاولة الغش.</span>
                </label>

                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                    تفاصيل إضافية (تُطبع على 3 أسطر منقّطة — اتركها فارغة للكتابة اليدوية)
                  </label>
                  <textarea
                    rows={3}
                    value={data.violationDetails}
                    onChange={(e) => update({ violationDetails: e.target.value })}
                    placeholder="اكتب وصف الحالة إن وجد أو اتركها فارغة لتُطبع أسطر منقّطة جاهزة للكتابة اليدوية..."
                    className="w-full p-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 resize-y"
                  />
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={data.violationInsultOrDefamation}
                    onChange={(e) => update({ violationInsultOrDefamation: e.target.checked })}
                    className="w-4 h-4 mt-0.5 rounded accent-[#0A2A66] cursor-pointer shrink-0"
                  />
                  <span>
                    ضمّن ورقته تعريضاً أو إهانة أو شتماً أو قذفاً للأشخاص الرسميين أو المعلمين أو النظام أو الشريعة الإسلامية.
                  </span>
                </label>
              </div>
            </div>

            {/* Section 4: Signatures & Approvals */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  اسم الملاحظ
                </label>
                <input
                  type="text"
                  list="cheating-report-teachers"
                  value={data.proctorName}
                  onChange={(e) => update({ proctorName: e.target.value })}
                  placeholder="اختر المعلم أو اتركه فارغاً"
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  رئيس لجنة الاختبارات
                </label>
                <input
                  type="text"
                  list="cheating-report-teachers"
                  value={data.controlHeadName}
                  onChange={(e) => update({ controlHeadName: e.target.value })}
                  placeholder="رئيس لجنة الاختبارات"
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  مدير المدرسة
                </label>
                <input
                  type="text"
                  value={data.principalName}
                  onChange={(e) => update({ principalName: e.target.value })}
                  placeholder="عبدالعزيز الشهري"
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            مقاس الصفحة: <strong>A4 طولي (210 × 297 مم)</strong> — يشمل خانات توقيع الطالب والملاحظ ورئيس لجنة الاختبارات واعتماد مدير المدرسة.
          </p>

          <div className="flex items-center gap-2">
            <PagePreviewButton
              title="محضر غش طالب"
              render={(canvas) => renderCheatingReportCanvas(canvas, data, 1600)}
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
