import { PagePreviewButton } from './PagePreview';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardList,
  Download,
  Edit3,
  Eye,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { toLatinDigits } from '../utils/digits';
import { AttendanceStatus, Committee, ExamSession, TeacherRecord } from '../types/control';
import {
  AnswerSheetReceiptRow,
  AnswerSheetsReceiptData,
  computeReceiptTotals,
  createBlankAnswerSheetsReceiptData,
  createDefaultAnswerSheetsReceiptData,
  createDefaultReceiptRows,
  exportAnswerSheetsReceiptPdf,
  RECEIPT_A4_HEIGHT_MM,
  RECEIPT_A4_WIDTH_MM,
  ReceiptExamType,
  renderAnswerSheetsReceiptCanvas,
} from '../utils/answerSheetsReceiptPdf';
import { buildQuestionEnvelopeItems } from '../utils/questionEnvelopePdf';
import { loadRcjyLogoSourceImage } from '../utils/questionsSubmissionPdf';
import { getSessionStages } from '../utils/schedule';
import { resolveControlProfile } from '../utils/controlProfile';
import { buildStudentOptions, defaultExamDayId, getScheduledProctor, isActiveExamDay, listExamDays } from '../utils/formAutofill';
import { AutoFillBar } from './AutoFillBar';

const STORAGE_KEY = 'control_room_answer_sheets_receipt_v1';

interface AnswerSheetsReceiptModalProps {
  open: boolean;
  session: ExamSession;
  committees: Committee[];
  teachers: TeacherRecord[];
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

export function AnswerSheetsReceiptModal({
  open,
  session,
  committees,
  teachers,
  onClose,
  onSuccess,
}: AnswerSheetsReceiptModalProps) {
  const [data, setData] = useState<AnswerSheetsReceiptData>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AnswerSheetsReceiptData>;
        return createDefaultAnswerSheetsReceiptData({
          ...parsed,
          rows:
            Array.isArray(parsed.rows) && parsed.rows.length > 0
              ? (parsed.rows as AnswerSheetReceiptRow[])
              : createDefaultReceiptRows(11),
        });
      }
    } catch {
      // ignore storage errors
    }
    return createDefaultAnswerSheetsReceiptData();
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
    const profile = resolveControlProfile(session);
    setData((prev) => ({
      ...prev,
      semester: profile.semester || prev.semester,
      academicYear: profile.academicYear || prev.academicYear,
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

  const schedulePresets = useMemo(
    () => buildQuestionEnvelopeItems(session, committees),
    [session, committees]
  );
  const examDays = useMemo(() => listExamDays(schedulePresets), [schedulePresets]);
  const todayExamDayId = defaultExamDayId(session, examDays);
  const students = useMemo(() => buildStudentOptions(session, committees), [session, committees]);

  // Load today's first exam once per day; later edits on the same day are kept
  useEffect(() => {
    const first = schedulePresets.find((p) => p.dayId === todayExamDayId);
    if (open && first && !(data.subject && toLatinDigits(data.dateText) === first.dateText)) {
      handleApplySchedulePreset(first.id);
    }
  }, [open, todayExamDayId]);

  const teacherNames = useMemo(() => {
    const set = new Set<string>();
    for (const t of teachers) {
      if (t.name?.trim()) set.add(t.name.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [teachers]);

  const totals = useMemo(() => computeReceiptTotals(data.rows), [data.rows]);

  // Live A4 preview
  useEffect(() => {
    if (!open || viewMode !== 'preview' || !previewCanvasRef.current) return;
    let cancelled = false;
    void (async () => {
      if (!previewCanvasRef.current || cancelled) return;
      await renderAnswerSheetsReceiptCanvas(previewCanvasRef.current, data, 1400);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, viewMode, data]);

  const update = (patch: Partial<AnswerSheetsReceiptData>) => {
    setData((prev) => ({ ...prev, ...patch }));
  };

  const buildRowsFromCommittees = (
    targetCommittees: Committee[],
    dayId?: string,
    periodNumber?: 1 | 2,
    gradeLabel?: string
  ): AnswerSheetReceiptRow[] => {
    const sorted = [...targetCommittees].sort((a, b) => a.number - b.number);
    const receiver = resolveControlProfile(session).controlHead;

    const mapped: AnswerSheetReceiptRow[] = sorted.map((c) => {
      const proctorName = dayId
        ? getScheduledProctor(session, c, dayId, periodNumber ?? 1)
        : (c.proctorName || '').trim();

      // Count only this grade's students when the committee mixes several grades
      const gradeNames = new Set(
        students.filter((s) => s.committee === c && s.gradeLabel === gradeLabel).map((s) => s.name)
      );
      const members = (c.students ?? []).filter((s) => !gradeLabel || gradeNames.has(s.name.trim()));
      const totalNum = members.length || (gradeLabel ? 0 : c.studentCount) || 0;
      const absentNum = members.filter((s) => s.status === AttendanceStatus.ABSENT).length;
      const presentNum = members.filter((s) => s.status === AttendanceStatus.PRESENT).length;
      const hasAttendance =
        (!dayId || isActiveExamDay(session, dayId)) &&
        members.some((s) => s.status !== AttendanceStatus.UNMARKED);

      return {
        id: `rec-c-${c.id}`,
        committeeNumber: String(c.number),
        proctorName,
        presentCount: hasAttendance ? String(presentNum) : '',
        absentCount: hasAttendance ? String(absentNum) : '',
        totalCount: totalNum > 0 ? String(totalNum) : '',
        cheatingReportsCount: '',
        notes: '',
        receiver,
      };
    });

    // Pad up to 11 rows if fewer than 11 committees exist
    while (!gradeLabel && mapped.length < 11) {
      const nextNum = mapped.length + 1;
      mapped.push({
        id: `rec-pad-${nextNum}`,
        committeeNumber: String(nextNum),
        proctorName: '',
        presentCount: '',
        absentCount: '',
        totalCount: '',
        cheatingReportsCount: '',
        notes: '',
        receiver: '',
      });
    }

    return mapped;
  };

  const handleApplySchedulePreset = (presetId: string) => {
    if (!presetId) return;
    const found = schedulePresets.find((p) => p.id === presetId);
    if (!found) return;

    const stageCommittees = committees.filter(
      (c) => (c.stageId || defaultStageId) === found.stageId
    );
    const gradeCommittees = committees.filter((c) =>
      students.some((s) => s.committee === c && s.gradeLabel === found.gradeLabel)
    );
    const listToUse =
      gradeCommittees.length > 0
        ? gradeCommittees
        : stageCommittees.length > 0
          ? stageCommittees
          : committees;

    update({
      gradeLabel: found.gradeLabel,
      subject: found.subject,
      dayName: found.dayName,
      dateText: found.dateText,
      rows: buildRowsFromCommittees(
        listToUse,
        found.dayId,
        found.periodNumber,
        gradeCommittees.length > 0 ? found.gradeLabel : undefined
      ),
    });
  };

  if (!open) return null;

  const handleFillAllCommittees = () => {
    if (committees.length === 0) return;
    update({
      rows: buildRowsFromCommittees(committees),
    });
  };

  const updateRow = (idx: number, patch: Partial<AnswerSheetReceiptRow>) => {
    setData((prev) => ({
      ...prev,
      rows: prev.rows.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        // Auto-sync total when present or absent changes
        if ('presentCount' in patch || 'absentCount' in patch) {
          const p = Number(next.presentCount.trim());
          const a = Number(next.absentCount.trim());
          const hasP = next.presentCount.trim() !== '' && Number.isFinite(p);
          const hasA = next.absentCount.trim() !== '' && Number.isFinite(a);
          if (hasP || hasA) {
            next.totalCount = String((hasP ? p : 0) + (hasA ? a : 0));
          }
        }
        return next;
      }),
    }));
  };

  const addRow = () => {
    if (data.rows.length >= 20) return;
    setData((prev) => ({
      ...prev,
      rows: [
        ...prev.rows,
        {
          id: `rec-row-${Date.now()}`,
          committeeNumber: String(prev.rows.length + 1),
          proctorName: '',
          presentCount: '',
          absentCount: '',
          totalCount: '',
          cheatingReportsCount: '',
          notes: '',
          receiver: '',
        },
      ],
    }));
  };

  const removeRow = (idx: number) => {
    if (data.rows.length <= 1) return;
    setData((prev) => ({
      ...prev,
      rows: prev.rows.filter((_, i) => i !== idx),
    }));
  };

  const handleResetBlank = () => {
    setData((prev) =>
      createBlankAnswerSheetsReceiptData(prev.controlHeadName, prev.principalName)
    );
  };

  const handleExportPdf = async () => {
    if (exporting || printing) return;
    setExporting(true);
    setLocalError(null);
    try {
      const slug = data.subject.trim()
        ? `سجل_استلام_أوراق_${data.subject.trim().replace(/\s+/g, '_')}.pdf`
        : 'سجل_استلام_أوراق_الإجابة_من_الملاحظين.pdf';
      await exportAnswerSheetsReceiptPdf(data, slug);
      onSuccess?.('تم تصدير سجل استلام أوراق الإجابة من الملاحظين بصيغة PDF بنجاح.');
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
      await renderAnswerSheetsReceiptCanvas(offscreen, data, 1850, logoSource);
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
  <title>سجل استلام أوراق الإجابة من الملاحظين</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: #fff; }
    .sheet { width: ${RECEIPT_A4_WIDTH_MM}mm; height: ${RECEIPT_A4_HEIGHT_MM}mm; overflow: hidden; }
    .sheet img { width: 100%; height: 100%; display: block; object-fit: fill; }
  </style>
</head>
<body><div class="sheet"><img src="${url}" alt="سجل استلام أوراق الإجابة من الملاحظين" /></div></body>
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
      aria-labelledby="answer-sheets-receipt-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting && !printing) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[1160px] max-h-[95vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <datalist id="receipt-teachers-list">
          {teacherNames.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>

        {/* Top Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0A2A66] text-white flex items-center justify-center shrink-0">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="answer-sheets-receipt-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                سجل استلام أوراق الإجابة من الملاحظين
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                كشف استلام مظاريف الإجابة للجان (1–11) مع الحاضرين والغائبين والمجموع التلقائي وعدد محاضر الغش والمستلم.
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
                تعبئة السجل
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
                aria-label="معاينة سجل استلام أوراق الإجابة من الملاحظين A4"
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
              onApply={(dayId) => {
                const first =
                  schedulePresets.find(
                    (p) => p.dayId === dayId && p.gradeLabel === data.gradeLabel
                  ) || schedulePresets.find((p) => p.dayId === dayId);
                if (first) handleApplySchedulePreset(first.id);
              }}
            />

            {/* Section 1: Quick Autofill & Metadata */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  بيانات السجل والاختبار
                </h3>

                <div className="flex flex-wrap items-center gap-2">
                  {schedulePresets.length > 0 && (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        handleApplySchedulePreset(e.target.value);
                        e.target.value = '';
                      }}
                      className="h-7 px-2.5 text-[11px] font-semibold rounded-lg border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 bg-[#E8EEF8] dark:bg-[#16346B]/60 text-[#0A2A66] dark:text-slate-100 cursor-pointer"
                    >
                      <option value="">تعبئة تلقائية من الجدول واللجان...</option>
                      {schedulePresets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.subject} — {p.gradeLabel} ({p.dayName})
                        </option>
                      ))}
                    </select>
                  )}

                  {committees.length > 0 && (
                    <button
                      type="button"
                      onClick={handleFillAllCommittees}
                      className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      سحب جميع اللجان ({committees.length})
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleResetBlank}
                    className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    نسخة فارغة (1–11)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    الفصل الدراسي
                  </label>
                  <input
                    type="text"
                    value={data.semester}
                    onChange={(e) => update({ semester: e.target.value })}
                    placeholder="الثاني"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    نوع الاختبار
                  </label>
                  <select
                    value={data.examType}
                    onChange={(e) =>
                      update({ examType: e.target.value as ReceiptExamType })
                    }
                    className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    <option value="none">فارغ (يدوي)</option>
                    <option value="final">نهاية الفصل</option>
                    <option value="second_round">دور ثاني</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    العام الدراسي
                  </label>
                  <input
                    type="text"
                    value={data.academicYear}
                    onChange={(e) => update({ academicYear: e.target.value })}
                    placeholder="1447"
                    className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    الصف
                  </label>
                  <input
                    type="text"
                    value={data.gradeLabel}
                    onChange={(e) => update({ gradeLabel: e.target.value })}
                    placeholder="الصف / المرحلة"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    المادة
                  </label>
                  <input
                    type="text"
                    value={data.subject}
                    onChange={(e) => update({ subject: e.target.value })}
                    placeholder="المادة"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>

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
                    value={toLatinDigits(data.dateText)}
                    onChange={(e) => update({ dateText: e.target.value })}
                    placeholder="25-11-1447هـ"
                    className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Editable Receipt Table (Rows 1..11+) */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  جدول اللجان واستلام الأوراق ({data.rows.length} لجنة)
                </h3>
                <button
                  type="button"
                  disabled={data.rows.length >= 20}
                  onClick={addRow}
                  className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إضافة لجنة
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs min-w-[820px]">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-16 text-center">
                        اللجنة
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[170px]">
                        اسم الملاحظ
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-20 text-center">
                        الحاضرون
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-20 text-center">
                        الغائبون
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-20 text-center">
                        المجموع
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-24 text-center">
                        محاضر الغش
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-24">
                        ملاحظات عامة
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 min-w-[230px]">
                        المستلم
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row, idx) => (
                      <tr key={row.id}>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            value={row.committeeNumber}
                            onChange={(e) =>
                              updateRow(idx, { committeeNumber: e.target.value })
                            }
                            className="w-full h-8 px-1 text-xs text-center font-mono font-bold rounded border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            list="receipt-teachers-list"
                            value={row.proctorName}
                            onChange={(e) =>
                              updateRow(idx, { proctorName: e.target.value })
                            }
                            placeholder="اسم الملاحظ"
                            className="w-full h-8 px-2 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={row.presentCount}
                            onChange={(e) =>
                              updateRow(idx, { presentCount: e.target.value })
                            }
                            className="w-full h-8 px-1 text-xs text-center font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 font-bold"
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={row.absentCount}
                            onChange={(e) =>
                              updateRow(idx, { absentCount: e.target.value })
                            }
                            className="w-full h-8 px-1 text-xs text-center font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-red-700 dark:text-red-300 font-bold"
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={row.totalCount}
                            onChange={(e) =>
                              updateRow(idx, { totalCount: e.target.value })
                            }
                            className="w-full h-8 px-1 text-xs text-center font-mono rounded border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-bold"
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={row.cheatingReportsCount}
                            onChange={(e) =>
                              updateRow(idx, { cheatingReportsCount: e.target.value })
                            }
                            className="w-full h-8 px-1 text-xs text-center font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            value={row.notes}
                            onChange={(e) => updateRow(idx, { notes: e.target.value })}
                            placeholder="ملاحظات"
                            className="w-full h-8 px-2 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            list="receipt-teachers-list"
                            value={row.receiver}
                            onChange={(e) => updateRow(idx, { receiver: e.target.value })}
                            placeholder="المستلم"
                            className="w-full h-8 px-2 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="p-1 border border-slate-200 dark:border-slate-700 text-center">
                          <button
                            type="button"
                            disabled={data.rows.length <= 1}
                            onClick={() => removeRow(idx)}
                            aria-label="حذف الصف"
                            className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#EEF2F9] dark:bg-[#0A2A66]/30 font-bold text-slate-900 dark:text-slate-100">
                      <td
                        colSpan={2}
                        className="p-2 text-center border border-slate-200 dark:border-slate-700"
                      >
                        المجموع الكلي
                      </td>
                      <td className="p-2 text-center font-mono text-emerald-700 dark:text-emerald-300 border border-slate-200 dark:border-slate-700">
                        {totals.present || '—'}
                      </td>
                      <td className="p-2 text-center font-mono text-red-700 dark:text-red-300 border border-slate-200 dark:border-slate-700">
                        {totals.absent || '—'}
                      </td>
                      <td className="p-2 text-center font-mono border border-slate-200 dark:border-slate-700">
                        {totals.total || '—'}
                      </td>
                      <td className="p-2 text-center font-mono border border-slate-200 dark:border-slate-700">
                        {totals.cheating || '—'}
                      </td>
                      <td
                        colSpan={3}
                        className="p-2 border border-slate-200 dark:border-slate-700 text-[11px] font-normal text-slate-500 dark:text-slate-400"
                      >
                        يُحسب تلقائياً عند إدخال الأعداد
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Section 3: Approvals */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  رئيس لجنة الاختبارات
                </label>
                <input
                  type="text"
                  list="receipt-teachers-list"
                  value={data.controlHeadName}
                  onChange={(e) => update({ controlHeadName: e.target.value })}
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  يعتمد مدير المدرسة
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
            مقاس الصفحة: <strong>A4 طولي (210 × 297 مم)</strong> — سجل استلام أوراق الإجابة للجان مع المجموع الكلي والاعتماد.
          </p>

          <div className="flex items-center gap-2">
            <PagePreviewButton
              title="سجل استلام أوراق الإجابة من الملاحظين"
              render={(canvas) => renderAnswerSheetsReceiptCanvas(canvas, data, 1600)}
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
