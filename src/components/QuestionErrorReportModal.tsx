import { PagePreviewButton } from './PagePreview';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Edit3,
  Eye,
  FileWarning,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { Committee, ExamSession, TeacherRecord } from '../types/control';
import {
  createBlankQuestionErrorReportData,
  createDefaultErrorRows,
  createDefaultQuestionErrorReportData,
  createDefaultRedistributionRows,
  exportQuestionErrorReportPdf,
  GradeRedistributionRow,
  QUESTION_ERROR_A4_HEIGHT_MM,
  QUESTION_ERROR_A4_WIDTH_MM,
  QuestionErrorReportData,
  QuestionErrorRow,
  renderQuestionErrorReportCanvas,
} from '../utils/questionErrorReportPdf';
import { buildQuestionEnvelopeItems } from '../utils/questionEnvelopePdf';
import { loadRcjyLogoSourceImage } from '../utils/questionsSubmissionPdf';
import { resolveControlProfile } from '../utils/controlProfile';

const STORAGE_KEY = 'control_room_question_error_report_v1';

interface QuestionErrorReportModalProps {
  open: boolean;
  session: ExamSession;
  committees: Committee[];
  teachers: TeacherRecord[];
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

export function QuestionErrorReportModal({
  open,
  session,
  committees,
  teachers,
  onClose,
  onSuccess,
}: QuestionErrorReportModalProps) {
  const [data, setData] = useState<QuestionErrorReportData>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<QuestionErrorReportData>;
        return createDefaultQuestionErrorReportData({
          ...parsed,
          errorRows:
            Array.isArray(parsed.errorRows) && parsed.errorRows.length > 0
              ? (parsed.errorRows as QuestionErrorRow[])
              : createDefaultErrorRows(3),
          redistributionRows:
            Array.isArray(parsed.redistributionRows) && parsed.redistributionRows.length > 0
              ? (parsed.redistributionRows as GradeRedistributionRow[])
              : createDefaultRedistributionRows(3),
        });
      }
    } catch {
      // ignore storage errors
    }
    return createDefaultQuestionErrorReportData();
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
      semester: profile.semester || prev.semester,
      academicYear: profile.academicYear || prev.academicYear,
      controlCommitteeName: profile.controlHead || prev.controlCommitteeName,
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

  const schedulePresets = useMemo(
    () => buildQuestionEnvelopeItems(session, committees),
    [session, committees]
  );

  const teacherNames = useMemo(() => {
    const set = new Set<string>();
    for (const t of teachers) {
      if (t.name?.trim()) set.add(t.name.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [teachers]);

  // Live A4 preview renderer
  useEffect(() => {
    if (!open || viewMode !== 'preview' || !previewCanvasRef.current) return;
    let cancelled = false;
    void (async () => {
      if (!previewCanvasRef.current || cancelled) return;
      await renderQuestionErrorReportCanvas(previewCanvasRef.current, data, 1400);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, viewMode, data]);

  if (!open) return null;

  const update = (patch: Partial<QuestionErrorReportData>) => {
    setData((prev) => ({ ...prev, ...patch }));
  };

  const handleApplySchedulePreset = (presetKey: string) => {
    if (!presetKey) return;
    const found = schedulePresets.find((p) => p.id === presetKey);
    if (!found) return;

    // Try matching a subject teacher automatically if available
    const subjectLower = found.subject.trim();
    const matchedTeacher = teachers.find((t) => {
      const spec = (t.specialty || '').trim();
      return spec && (spec.includes(subjectLower) || subjectLower.includes(spec));
    });

    update({
      subject: found.subject,
      gradeLabel: found.gradeLabel,
      ...(matchedTeacher?.name && !data.subjectTeacherName.trim()
        ? { subjectTeacherName: matchedTeacher.name }
        : {}),
    });
  };

  const updateErrorRow = (idx: number, patch: Partial<QuestionErrorRow>) => {
    setData((prev) => ({
      ...prev,
      errorRows: prev.errorRows.map((row, i) => (i === idx ? { ...row, ...patch } : row)),
    }));
  };

  const addErrorRow = () => {
    if (data.errorRows.length >= 6) return;
    setData((prev) => ({
      ...prev,
      errorRows: [
        ...prev.errorRows,
        {
          id: `err-${Date.now()}`,
          questionNumber: '',
          itemLabel: '',
          errorDescription: '',
          allocatedGrade: '',
        },
      ],
    }));
  };

  const removeErrorRow = (idx: number) => {
    if (data.errorRows.length <= 1) return;
    setData((prev) => ({
      ...prev,
      errorRows: prev.errorRows.filter((_, i) => i !== idx),
    }));
  };

  const updateRedistributionRow = (idx: number, patch: Partial<GradeRedistributionRow>) => {
    setData((prev) => ({
      ...prev,
      redistributionRows: prev.redistributionRows.map((row, i) =>
        i === idx ? { ...row, ...patch } : row
      ),
    }));
  };

  const addRedistributionRow = () => {
    if (data.redistributionRows.length >= 6) return;
    setData((prev) => ({
      ...prev,
      redistributionRows: [
        ...prev.redistributionRows,
        {
          id: `red-${Date.now()}`,
          questionNumber: '',
          itemLabel: '',
          previousGrade: '',
          currentGrade: '',
        },
      ],
    }));
  };

  const removeRedistributionRow = (idx: number) => {
    if (data.redistributionRows.length <= 1) return;
    setData((prev) => ({
      ...prev,
      redistributionRows: prev.redistributionRows.filter((_, i) => i !== idx),
    }));
  };

  const handleResetBlank = () => {
    setData((prev) =>
      createBlankQuestionErrorReportData(
        prev.controlCommitteeName,
        prev.vicePrincipalName,
        prev.principalName
      )
    );
  };

  const handleExportPdf = async () => {
    if (exporting || printing) return;
    setExporting(true);
    setLocalError(null);
    try {
      const slug = data.subject.trim()
        ? `محضر_خطأ_أسئلة_${data.subject.trim().replace(/\s+/g, '_')}.pdf`
        : 'محضر_حدوث_خطأ_في_الأسئلة.pdf';
      await exportQuestionErrorReportPdf(data, slug);
      onSuccess?.('تم تصدير نموذج محضر حدوث خطأ في الأسئلة بصيغة PDF بنجاح.');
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
      await renderQuestionErrorReportCanvas(offscreen, data, 1850, logoSource);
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
  <title>نموذج محضر حدوث خطأ في الأسئلة</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: #fff; }
    .sheet { width: ${QUESTION_ERROR_A4_WIDTH_MM}mm; height: ${QUESTION_ERROR_A4_HEIGHT_MM}mm; overflow: hidden; }
    .sheet img { width: 100%; height: 100%; display: block; object-fit: fill; }
  </style>
</head>
<body><div class="sheet"><img src="${url}" alt="نموذج محضر حدوث خطأ في الأسئلة" /></div></body>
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
      aria-labelledby="question-error-report-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting && !printing) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[1060px] max-h-[95vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <datalist id="question-error-teachers">
          {teacherNames.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>

        {/* Top Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0A2A66] text-white flex items-center justify-center shrink-0">
              <FileWarning className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="question-error-report-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                نموذج محضر حدوث خطأ في الأسئلة
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                توثيق الأخطاء الواردة في ورقة الأسئلة وقرار اللجنة (إهداء الدرجة أو إعادة توزيعها) وتوقيع أعضاء اللجنة.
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
                aria-label="معاينة محضر حدوث خطأ في الأسئلة A4"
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

            {/* Section 1: Quick Schedule Autofill + Subject/Grade Info */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  بيانات المادة والصف والعام الدراسي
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
                      <option value="">تعبئة سريعة من جدول الاختبارات...</option>
                      {schedulePresets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.subject} — {p.gradeLabel} ({p.dayName})
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={handleResetBlank}
                    className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    تفريغ الحقول (نسخة فارغة)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    المادة
                  </label>
                  <input
                    type="text"
                    value={data.subject}
                    onChange={(e) => update({ subject: e.target.value })}
                    placeholder="مثال: الرياضيات"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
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
                    placeholder="مثال: الرابع الابتدائي"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    الفصل الدراسي
                  </label>
                  <input
                    type="text"
                    value={data.semester}
                    onChange={(e) => update({ semester: e.target.value })}
                    placeholder="مثال: الثاني"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    العام الدراسي (هـ)
                  </label>
                  <input
                    type="text"
                    value={data.academicYear}
                    onChange={(e) => update({ academicYear: e.target.value })}
                    placeholder="1447"
                    className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Table 1 (Question Errors) */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  جدول الأخطاء المكتشفة في الأسئلة
                </h3>
                <button
                  type="button"
                  disabled={data.errorRows.length >= 6}
                  onClick={addErrorRow}
                  className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إضافة صف
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-24">
                        رقم السؤال
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-24">
                        الفقرة
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700">
                        الخطأ
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-32">
                        الدرجة المخصصة
                      </th>
                      <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.errorRows.map((row, idx) => (
                      <tr key={row.id}>
                        <td className="p-1.5 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            value={row.questionNumber}
                            onChange={(e) =>
                              updateErrorRow(idx, { questionNumber: e.target.value })
                            }
                            placeholder="س1"
                            className="w-full h-8 px-2 text-xs text-center rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="p-1.5 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            value={row.itemLabel}
                            onChange={(e) =>
                              updateErrorRow(idx, { itemLabel: e.target.value })
                            }
                            placeholder="أ / 1"
                            className="w-full h-8 px-2 text-xs text-center rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="p-1.5 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            value={row.errorDescription}
                            onChange={(e) =>
                              updateErrorRow(idx, { errorDescription: e.target.value })
                            }
                            placeholder="وصف الخطأ المطبعي أو العلمي..."
                            className="w-full h-8 px-2 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="p-1.5 border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            value={row.allocatedGrade}
                            onChange={(e) =>
                              updateErrorRow(idx, { allocatedGrade: e.target.value })
                            }
                            placeholder="1"
                            className="w-full h-8 px-2 text-xs text-center font-mono rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="p-1.5 border border-slate-200 dark:border-slate-700 text-center">
                          <button
                            type="button"
                            disabled={data.errorRows.length <= 1}
                            onClick={() => removeErrorRow(idx)}
                            aria-label="حذف الصف"
                            className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 cursor-pointer"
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

            {/* Section 3: Committee Decision & Table 2 */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                وبناءً على ما ورد في دليل أنظمة وتعليمات الاختبارات في مراحل التعليم العام فقد رأت اللجنة :
              </p>

              <div className="space-y-2">
                <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={data.decisionGiftGrade}
                    onChange={(e) => update({ decisionGiftGrade: e.target.checked })}
                    className="w-4 h-4 rounded accent-[#0A2A66] cursor-pointer shrink-0"
                  />
                  <span>إهداء درجة السؤال لجميع الطلاب .</span>
                </label>

                <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={data.decisionRedistribute}
                    onChange={(e) => update({ decisionRedistribute: e.target.checked })}
                    className="w-4 h-4 rounded accent-[#0A2A66] cursor-pointer shrink-0"
                  />
                  <span>
                    الإبقاء على الفقرة الخاطئة ، وتوزيع درجتها على إحدى فقرات الأسئلة على النحو الآتي :
                  </span>
                </label>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    جدول إعادة توزيع الدرجة
                  </span>
                  <button
                    type="button"
                    disabled={data.redistributionRows.length >= 6}
                    onClick={addRedistributionRow}
                    className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    إضافة صف
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                        <th className="p-2 font-bold border border-slate-200 dark:border-slate-700">
                          رقم السؤال
                        </th>
                        <th className="p-2 font-bold border border-slate-200 dark:border-slate-700">
                          الفقرة
                        </th>
                        <th className="p-2 font-bold border border-slate-200 dark:border-slate-700">
                          الدرجة السابقة
                        </th>
                        <th className="p-2 font-bold border border-slate-200 dark:border-slate-700">
                          الدرجة الحالية
                        </th>
                        <th className="p-2 font-bold border border-slate-200 dark:border-slate-700 w-10" />
                      </tr>
                    </thead>
                    <tbody>
                      {data.redistributionRows.map((row, idx) => (
                        <tr key={row.id}>
                          <td className="p-1.5 border border-slate-200 dark:border-slate-700">
                            <input
                              type="text"
                              value={row.questionNumber}
                              onChange={(e) =>
                                updateRedistributionRow(idx, {
                                  questionNumber: e.target.value,
                                })
                              }
                              placeholder="س2"
                              className="w-full h-8 px-2 text-xs text-center rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            />
                          </td>
                          <td className="p-1.5 border border-slate-200 dark:border-slate-700">
                            <input
                              type="text"
                              value={row.itemLabel}
                              onChange={(e) =>
                                updateRedistributionRow(idx, { itemLabel: e.target.value })
                              }
                              placeholder="ب / 2"
                              className="w-full h-8 px-2 text-xs text-center rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            />
                          </td>
                          <td className="p-1.5 border border-slate-200 dark:border-slate-700">
                            <input
                              type="text"
                              value={row.previousGrade}
                              onChange={(e) =>
                                updateRedistributionRow(idx, {
                                  previousGrade: e.target.value,
                                })
                              }
                              placeholder="1"
                              className="w-full h-8 px-2 text-xs text-center font-mono rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            />
                          </td>
                          <td className="p-1.5 border border-slate-200 dark:border-slate-700">
                            <input
                              type="text"
                              value={row.currentGrade}
                              onChange={(e) =>
                                updateRedistributionRow(idx, {
                                  currentGrade: e.target.value,
                                })
                              }
                              placeholder="2"
                              className="w-full h-8 px-2 text-xs text-center font-mono rounded border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            />
                          </td>
                          <td className="p-1.5 border border-slate-200 dark:border-slate-700 text-center">
                            <button
                              type="button"
                              disabled={data.redistributionRows.length <= 1}
                              onClick={() => removeRedistributionRow(idx)}
                              aria-label="حذف الصف"
                              className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 cursor-pointer"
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
            </div>

            {/* Section 4: Committee Members Signatures & Principal Approval */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  اسم معلم المادة
                </label>
                <input
                  type="text"
                  list="question-error-teachers"
                  value={data.subjectTeacherName}
                  onChange={(e) => update({ subjectTeacherName: e.target.value })}
                  placeholder="اختر المعلم أو اتركه فارغاً"
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  لجنة الكنترول
                </label>
                <input
                  type="text"
                  list="question-error-teachers"
                  value={data.controlCommitteeName}
                  onChange={(e) => update({ controlCommitteeName: e.target.value })}
                  placeholder="اسم عضو / رئيس الكنترول"
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  وكيل المدرسة
                </label>
                <input
                  type="text"
                  list="question-error-teachers"
                  value={data.vicePrincipalName}
                  onChange={(e) => update({ vicePrincipalName: e.target.value })}
                  placeholder="اسم وكيل المدرسة"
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
                  placeholder="عبدالعزيز بن محمد الشهري"
                  className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            مقاس الصفحة: <strong>A4 طولي (210 × 297 مم)</strong> — يشمل جدول الأخطاء، قرار اللجنة، جدول توزيع الدرجة، وتوقيعات أعضاء اللجنة.
          </p>

          <div className="flex items-center gap-2">
            <PagePreviewButton
              title="محضر حدوث خطأ في الأسئلة"
              render={(canvas) => renderQuestionErrorReportCanvas(canvas, data, 1600)}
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
