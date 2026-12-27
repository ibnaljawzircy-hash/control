import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Edit3,
  Eye,
  Loader2,
  PhoneCall,
  Printer,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { AttendanceStatus, Committee, ExamSession, TeacherRecord } from '../types/control';
import {
  ABSENCE_REPORT_A4_HEIGHT_MM,
  ABSENCE_REPORT_A4_WIDTH_MM,
  AbsenceRoundChoice,
  AbsenceSemesterChoice,
  AbsenteeCallRow,
  AttendanceAbsenceReportData,
  AttendanceOutcomeChoice,
  CallResultChoice,
  CallStatusChoice,
  CommitteeStatCell,
  createBlankAttendanceAbsenceReportData,
  createDefaultAbsenteeCallRows,
  createDefaultAttendanceAbsenceReportData,
  createDefaultCommitteeStats,
  exportAttendanceAbsenceReportPdf,
  renderAttendanceAbsenceReportCanvas,
} from '../utils/attendanceAbsenceReportPdf';
import { loadRcjyLogoSourceImage } from '../utils/questionsSubmissionPdf';
import {
  computeDateFromSunday,
  computeLiveScheduleState,
  getDefaultSundayISO,
  getSchoolDayOffset,
  getSessionStages,
} from '../utils/schedule';
import { resolveControlProfile } from '../utils/controlProfile';

const STORAGE_KEY = 'control_room_attendance_absence_report_v1';

interface AttendanceAbsenceReportModalProps {
  open: boolean;
  session: ExamSession;
  committees: Committee[];
  teachers: TeacherRecord[];
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

export function AttendanceAbsenceReportModal({
  open,
  session,
  committees,
  teachers,
  onClose,
  onSuccess,
}: AttendanceAbsenceReportModalProps) {
  const [data, setData] = useState<AttendanceAbsenceReportData>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AttendanceAbsenceReportData>;
        return createDefaultAttendanceAbsenceReportData({
          ...parsed,
          callRows:
            Array.isArray(parsed.callRows) && parsed.callRows.length > 0
              ? (parsed.callRows as AbsenteeCallRow[]).slice(0, 10)
              : createDefaultAbsenteeCallRows(10),
          committeeStats:
            Array.isArray(parsed.committeeStats) && parsed.committeeStats.length > 0
              ? (parsed.committeeStats as CommitteeStatCell[])
              : createDefaultCommitteeStats(11),
        });
      }
    } catch {
      // ignore storage errors
    }
    return createDefaultAttendanceAbsenceReportData();
  });

  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit');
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
      controlHeadName: profile.controlHead || prev.controlHeadName,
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

  const studentDirectory = useMemo(() => {
    const map = new Map<string, { name: string; phone: string }>();
    for (const c of committees) {
      for (const s of c.students ?? []) {
        const name = s.name?.trim();
        if (name && !map.has(name)) {
          map.set(name, { name, phone: s.guardianPhone?.trim() || '' });
        }
      }
    }
    return map;
  }, [committees]);

  const studentNames = useMemo(
    () => Array.from(studentDirectory.keys()).sort((a, b) => a.localeCompare(b, 'ar')),
    [studentDirectory]
  );

  const teacherNames = useMemo(() => {
    const set = new Set<string>();
    for (const t of teachers) {
      if (t.name?.trim()) set.add(t.name.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [teachers]);

  const subjectSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const st of stages) {
      for (const d of st.scheduleDays) {
        if (d.period1?.subject?.trim()) set.add(d.period1.subject.trim());
        if (d.period2?.subject?.trim()) set.add(d.period2.subject.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [stages]);

  // Live A4 preview
  useEffect(() => {
    if (!open || viewMode !== 'preview' || !previewCanvasRef.current) return;
    let cancelled = false;
    void (async () => {
      if (!previewCanvasRef.current || cancelled) return;
      await renderAttendanceAbsenceReportCanvas(previewCanvasRef.current, data, 1400);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, viewMode, data]);

  if (!open) return null;

  const update = (patch: Partial<AttendanceAbsenceReportData>) => {
    setData((prev) => ({ ...prev, ...patch }));
  };

  // Pull live absent students, today's schedule subjects, and committee registered counts in 1 click
  const handleAutoPullLiveData = () => {
    const liveSched = computeLiveScheduleState(session, Date.now(), session.activeStageId);
    const sundayIso = session.weekStartDate || getDefaultSundayISO();
    const offset = Number.isFinite(liveSched.day.weekdayIndex)
      ? liveSched.day.weekdayIndex
      : getSchoolDayOffset(0);
    const computedDate = computeDateFromSunday(sundayIso, offset);

    // Collect all currently marked absent students across all committees
    const absentStudents: Array<{ name: string; phone: string }> = [];
    const sortedCommittees = [...committees].sort((a, b) => a.number - b.number);
    for (const c of sortedCommittees) {
      for (const s of c.students ?? []) {
        if (s.status === AttendanceStatus.ABSENT && s.name?.trim()) {
          absentStudents.push({
            name: s.name.trim(),
            phone: s.guardianPhone?.trim() || '',
          });
        }
      }
    }

    const nextCallRows: AbsenteeCallRow[] = createDefaultAbsenteeCallRows(10).map((row, idx) => {
      const abs = absentStudents[idx];
      if (!abs) return row;
      return {
        ...row,
        studentName: abs.name,
        phone: abs.phone,
      };
    });

    const statsList: CommitteeStatCell[] =
      sortedCommittees.length > 0
        ? sortedCommittees.slice(0, 12).map((c) => ({
            committeeNumber: String(c.number),
            registeredCount: String(c.students?.length || c.studentCount || 0),
          }))
        : createDefaultCommitteeStats(11);

    update({
      dayName: liveSched.day.dayName || data.dayName,
      dateText: computedDate?.hijri || data.dateText,
      period1Subject: liveSched.day.period1?.enabled ? liveSched.day.period1.subject : '',
      period1AbsenceCount: absentStudents.length > 0 ? String(absentStudents.length) : '',
      period2Subject: liveSched.day.period2?.enabled ? liveSched.day.period2.subject : '',
      callRows: nextCallRows,
      committeeStats: statsList,
    });
  };

  const updateCallRow = (idx: number, patch: Partial<AbsenteeCallRow>) => {
    setData((prev) => ({
      ...prev,
      callRows: prev.callRows.map((row, i) => (i === idx ? { ...row, ...patch } : row)),
    }));
  };

  const handleRowStudentChange = (idx: number, val: string) => {
    const matched = studentDirectory.get(val.trim());
    updateCallRow(idx, {
      studentName: val,
      ...(matched?.phone ? { phone: matched.phone } : {}),
    });
  };

  const updateStatCell = (idx: number, patch: Partial<CommitteeStatCell>) => {
    setData((prev) => ({
      ...prev,
      committeeStats: prev.committeeStats.map((cell, i) =>
        i === idx ? { ...cell, ...patch } : cell
      ),
    }));
  };

  const handleResetBlank = () => {
    setData((prev) =>
      createBlankAttendanceAbsenceReportData(prev.controlHeadName, prev.principalName)
    );
  };

  const handleExportPdf = async () => {
    if (exporting || printing) return;
    setExporting(true);
    setLocalError(null);
    try {
      const slug = data.dayName.trim()
        ? `تقرير_حضور_وغياب_${data.dayName.trim().replace(/\s+/g, '_')}.pdf`
        : 'تقرير_حضور_وغياب_الطلاب_أثناء_الاختبارات.pdf';
      await exportAttendanceAbsenceReportPdf(data, slug);
      onSuccess?.('تم تصدير تقرير حضور وغياب الطلاب أثناء الاختبارات بصيغة PDF بنجاح.');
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
      await renderAttendanceAbsenceReportCanvas(offscreen, data, 1850, logoSource);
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
  <title>تقرير عن حضور وغياب الطلاب أثناء الاختبارات</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: #fff; }
    .sheet { width: ${ABSENCE_REPORT_A4_WIDTH_MM}mm; height: ${ABSENCE_REPORT_A4_HEIGHT_MM}mm; overflow: hidden; }
    .sheet img { width: 100%; height: 100%; display: block; object-fit: fill; }
  </style>
</head>
<body><div class="sheet"><img src="${url}" alt="تقرير حضور وغياب الطلاب أثناء الاختبارات" /></div></body>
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
      aria-labelledby="attendance-absence-report-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting && !printing) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[1160px] max-h-[95vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <datalist id="absence-report-students">
          {studentNames.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <datalist id="absence-report-teachers">
          {teacherNames.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
        <datalist id="absence-report-subjects">
          {subjectSuggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>

        {/* Top Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0A2A66] text-white flex items-center justify-center shrink-0">
              <PhoneCall className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="attendance-absence-report-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                تقرير عن حضور وغياب الطلاب أثناء الاختبارات
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                حصر الغائبين في الفترتين، سجل الاتصال بأولياء الأمور، إحصائية اللجان، وتوقيعات مشرف الكنترول والمتصل ومدير المدرسة.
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
                تعبئة التقرير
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
                aria-label="معاينة تقرير حضور وغياب الطلاب A4"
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

            {/* Section 1: Metadata & Quick Pull */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  بيانات اليوم والاختبار
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAutoPullLiveData}
                    className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    سحب الغائبين وإحصائية اللجان تلقائياً
                  </button>
                  <button
                    type="button"
                    onClick={handleResetBlank}
                    className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    نسخة فارغة للطباعة
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    اليوم
                  </label>
                  <input
                    type="text"
                    value={data.dayName}
                    onChange={(e) => update({ dayName: e.target.value })}
                    placeholder="الأحد"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    التاريخ
                  </label>
                  <input
                    type="text"
                    value={data.dateText}
                    onChange={(e) => update({ dateText: e.target.value })}
                    placeholder="25-11-1447هـ"
                    className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="flex items-end">
                  <label className="w-full h-9 px-3 flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={data.examTypeFinal}
                      onChange={(e) => update({ examTypeFinal: e.target.checked })}
                      className="w-4 h-4 rounded accent-[#0A2A66] cursor-pointer"
                    />
                    <span>نوع الاختبار: نهائي</span>
                  </label>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    الفصل الدراسي
                  </label>
                  <select
                    value={data.semester}
                    onChange={(e) =>
                      update({ semester: e.target.value as AbsenceSemesterChoice })
                    }
                    className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    <option value="none">فارغ (يدوي)</option>
                    <option value="first">الأول</option>
                    <option value="second">الثاني</option>
                    <option value="third">الثالث</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    الدور
                  </label>
                  <select
                    value={data.round}
                    onChange={(e) => update({ round: e.target.value as AbsenceRoundChoice })}
                    className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    <option value="none">فارغ (يدوي)</option>
                    <option value="first">الأول</option>
                    <option value="second">الثاني</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Section 2: Periods 1 & 2 */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                <h3 className="text-xs font-bold text-[#0A2A66] dark:text-[#8FB0EC]">
                  الفترة الأولى
                </h3>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                      المادة
                    </label>
                    <input
                      type="text"
                      list="absence-report-subjects"
                      value={data.period1Subject}
                      onChange={(e) => update({ period1Subject: e.target.value })}
                      className="w-full h-8 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                      عدد الغياب
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={data.period1AbsenceCount}
                      onChange={(e) => update({ period1AbsenceCount: e.target.value })}
                      className="w-full h-8 px-2.5 text-xs text-center font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                      اسم الملاحظ
                    </label>
                    <input
                      type="text"
                      list="absence-report-teachers"
                      value={data.period1Proctor}
                      onChange={(e) => update({ period1Proctor: e.target.value })}
                      className="w-full h-8 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                <h3 className="text-xs font-bold text-[#0A2A66] dark:text-[#8FB0EC]">
                  الفترة الثانية
                </h3>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                      المادة
                    </label>
                    <input
                      type="text"
                      list="absence-report-subjects"
                      value={data.period2Subject}
                      onChange={(e) => update({ period2Subject: e.target.value })}
                      className="w-full h-8 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                      عدد الغياب
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={data.period2AbsenceCount}
                      onChange={(e) => update({ period2AbsenceCount: e.target.value })}
                      className="w-full h-8 px-2.5 text-xs text-center font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                      اسم الملاحظ
                    </label>
                    <input
                      type="text"
                      list="absence-report-teachers"
                      value={data.period2Proctor}
                      onChange={(e) => update({ period2Proctor: e.target.value })}
                      className="w-full h-8 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Section 3: الاتصال بالطلاب الغائبين (1..10) */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                الاتصال بالطلاب الغائبين (1 – 10)
              </h3>

              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs min-w-[820px]">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-10 text-center">
                        م
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[180px]">
                        اسم الطالب
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-36">
                        رقم الهاتف
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-28">
                        الاتصال
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-24 text-center">
                        الساعة
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-28">
                        نتيجة الاتصال
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-28">
                        الحالة
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.callRows.map((row, idx) => (
                      <tr key={row.id}>
                        <td className="p-1 text-center font-mono font-bold text-slate-500 border border-slate-200 dark:border-slate-700">
                          {idx + 1}
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            list="absence-report-students"
                            value={row.studentName}
                            onChange={(e) => handleRowStudentChange(idx, e.target.value)}
                            placeholder="اختر الطالب أو اكتب الاسم"
                            className="w-full h-8 px-2 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            value={row.phone}
                            onChange={(e) => updateCallRow(idx, { phone: e.target.value })}
                            placeholder="05xxxxxxxx"
                            className="w-full h-8 px-2 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <select
                            value={row.callStatus}
                            onChange={(e) =>
                              updateCallRow(idx, {
                                callStatus: e.target.value as CallStatusChoice,
                              })
                            }
                            className="w-full h-8 px-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          >
                            <option value="none">—</option>
                            <option value="done">تم</option>
                            <option value="not_done">لم يتم</option>
                          </select>
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            value={row.callTime}
                            onChange={(e) => updateCallRow(idx, { callTime: e.target.value })}
                            placeholder="07:45"
                            className="w-full h-8 px-1.5 text-xs text-center font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <select
                            value={row.callResult}
                            onChange={(e) =>
                              updateCallRow(idx, {
                                callResult: e.target.value as CallResultChoice,
                              })
                            }
                            className="w-full h-8 px-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          >
                            <option value="none">—</option>
                            <option value="answered">رد</option>
                            <option value="no_answer">لم يرد</option>
                          </select>
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <select
                            value={row.outcome}
                            onChange={(e) =>
                              updateCallRow(idx, {
                                outcome: e.target.value as AttendanceOutcomeChoice,
                              })
                            }
                            className="w-full h-8 px-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          >
                            <option value="none">—</option>
                            <option value="attended">حضر</option>
                            <option value="did_not_attend">لم يحضر</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Section 4: إحصائية عامة عن لجان الصف */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  إحصائية عامة عن لجان الصف:
                </h3>
                <input
                  type="text"
                  value={data.statsGradeLabel}
                  onChange={(e) => update({ statsGradeLabel: e.target.value })}
                  placeholder="مثال: الابتدائي والمتوسط (أو اتركه فارغاً)"
                  className="h-8 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 w-64"
                />
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-center border-collapse text-xs">
                  <tbody>
                    <tr className="bg-slate-100 dark:bg-slate-800">
                      <th className="p-1.5 font-bold border border-slate-200 dark:border-slate-700 w-24">
                        رقم اللجنة
                      </th>
                      {data.committeeStats.map((cell, idx) => (
                        <td
                          key={`num-${idx}`}
                          className="p-1 border border-slate-200 dark:border-slate-700"
                        >
                          <input
                            type="text"
                            value={cell.committeeNumber}
                            onChange={(e) =>
                              updateStatCell(idx, { committeeNumber: e.target.value })
                            }
                            className="w-11 h-7 text-center font-mono font-bold text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <th className="p-1.5 font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                        المسجلون
                      </th>
                      {data.committeeStats.map((cell, idx) => (
                        <td
                          key={`reg-${idx}`}
                          className="p-1 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          <input
                            type="text"
                            inputMode="numeric"
                            value={cell.registeredCount}
                            onChange={(e) =>
                              updateStatCell(idx, { registeredCount: e.target.value })
                            }
                            className="w-11 h-7 text-center font-mono text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Section 5: Signatures */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  اسم مشرف الكنترول
                </label>
                <input
                  type="text"
                  list="absence-report-teachers"
                  value={data.controlSupervisorName}
                  onChange={(e) => update({ controlSupervisorName: e.target.value })}
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  اسم المتصل
                </label>
                <input
                  type="text"
                  list="absence-report-teachers"
                  value={data.callerName}
                  onChange={(e) => update({ callerName: e.target.value })}
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  رئيس لجنة النظام والمراقبة
                </label>
                <input
                  type="text"
                  list="absence-report-teachers"
                  value={data.controlHeadName}
                  onChange={(e) => update({ controlHeadName: e.target.value })}
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  يعتمد ،، مدير المدرسة
                </label>
                <input
                  type="text"
                  value={data.principalName}
                  onChange={(e) => update({ principalName: e.target.value })}
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            مقاس الصفحة: <strong>A4 طولي (210 × 297 مم)</strong> — يشمل الفترتين، جدول الاتصال بـ 10 طلاب، إحصائية اللجان، الاعتمادات، والتعليمات الأربع.
          </p>

          <div className="flex items-center gap-2">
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
