import { PagePreviewButton } from './PagePreview';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Edit3,
  Eye,
  FolderOpen,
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
  createDefaultMinutesData,
  createDefaultOpeningMembers,
  DEFAULT_CONTROL_HEAD_NAME,
  DEFAULT_PRINCIPAL_NAME,
  EnvelopeIntegrityState,
  EnvelopeOpeningMinutesData,
  exportEnvelopeOpeningMinutesPdf,
  MINUTES_A4_HEIGHT_MM,
  MINUTES_A4_WIDTH_MM,
  OpeningCommitteeMember,
  renderEnvelopeOpeningMinutesCanvas,
} from '../utils/envelopeOpeningMinutesPdf';
import { buildQuestionEnvelopeItems } from '../utils/questionEnvelopePdf';
import { loadRcjyLogoSourceImage } from '../utils/questionsSubmissionPdf';
import { resolveControlProfile } from '../utils/controlProfile';
import { defaultExamDayId, getExamSlot, getTeachersForItem, listExamDays } from '../utils/formAutofill';
import { AutoFillBar } from './AutoFillBar';

const TEACHER_ROLE = 'معلم المادة';
const STORAGE_KEY = 'control_room_envelope_opening_minutes_v1';

interface EnvelopeOpeningMinutesModalProps {
  open: boolean;
  session: ExamSession;
  committees: Committee[];
  teachers: TeacherRecord[];
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

export function EnvelopeOpeningMinutesModal({
  open,
  session,
  committees,
  teachers,
  onClose,
  onSuccess,
}: EnvelopeOpeningMinutesModalProps) {
  const [data, setData] = useState<EnvelopeOpeningMinutesData>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<EnvelopeOpeningMinutesData>;
        return createDefaultMinutesData({
          ...parsed,
          members:
            Array.isArray(parsed.members) && parsed.members.length > 0
              ? (parsed.members as OpeningCommitteeMember[])
              : createDefaultOpeningMembers(),
          controlHeadName:
            typeof parsed.controlHeadName === 'string' && parsed.controlHeadName.trim()
              ? parsed.controlHeadName
              : DEFAULT_CONTROL_HEAD_NAME,
          principalName:
            typeof parsed.principalName === 'string' && parsed.principalName.trim()
              ? parsed.principalName
              : DEFAULT_PRINCIPAL_NAME,
        });
      }
    } catch {
      // ignore storage errors
    }
    return createDefaultMinutesData();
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

  // Scheduled envelope presets from the live exam schedule for 1-click autofill
  const schedulePresets = useMemo(() => {
    const items = buildQuestionEnvelopeItems(session, committees);
    return items.map((it) => ({
      ...it,
      startTime: getExamSlot(session, it).slot?.startTime || '',
      teacherNames: getTeachersForItem(teachers, it),
    }));
  }, [session, committees, teachers]);

  const examDays = useMemo(() => listExamDays(schedulePresets), [schedulePresets]);
  const todayExamDayId = defaultExamDayId(session, examDays);
  const [pickedDayId, setPickedDayId] = useState('');
  const selectedDayId = pickedDayId || todayExamDayId;
  const dayPresets = schedulePresets.filter((p) => p.dayId === selectedDayId);

  type Preset = (typeof schedulePresets)[number];
  const fillFromPreset = (
    prev: EnvelopeOpeningMinutesData,
    preset: Preset
  ): EnvelopeOpeningMinutesData => {
    // Keep typed committee members, replace the previous subject teachers with this subject's
    const others = prev.members.filter((m) => m.role !== TEACHER_ROLE);
    const [chair, ...rest] = others;
    const required = [
      ...(chair ? [chair] : []),
      ...rest.filter((m) => m.name.trim()),
      ...preset.teacherNames.map((name, i) => ({ id: `mem-t-${i}`, name, role: TEACHER_ROLE })),
    ];
    const members = [...required, ...rest.filter((m) => !m.name.trim())];
    return {
      ...prev,
      dayName: preset.dayName,
      dateText: preset.dateText,
      timeText: preset.startTime,
      subject: preset.subject,
      gradeLabel: preset.gradeLabel,
      members: members.slice(0, Math.max(4, required.length)),
    };
  };

  // Start on today's first subject as soon as the form opens
  useEffect(() => {
    const first = schedulePresets.find((p) => p.dayId === todayExamDayId);
    if (!open || !first) return;
    setData((prev) =>
      prev.subject && toLatinDigits(prev.dateText) === first.dateText ? prev : fillFromPreset(prev, first)
    );
  }, [open, todayExamDayId]);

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
      await renderEnvelopeOpeningMinutesCanvas(previewCanvasRef.current, data, 1400);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, viewMode, data]);

  if (!open) return null;

  const update = (patch: Partial<EnvelopeOpeningMinutesData>) => {
    setData((prev) => ({ ...prev, ...patch }));
  };

  const handleApplySchedulePreset = (presetId: string) => {
    const found = schedulePresets.find((p) => p.id === presetId);
    if (!found) return;
    setData((prev) => fillFromPreset(prev, found));
  };

  const updateMember = (id: string, patch: Partial<OpeningCommitteeMember>) => {
    setData((prev) => ({
      ...prev,
      members: prev.members.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    }));
  };

  const addMember = () => {
    setData((prev) => ({
      ...prev,
      members: [
        ...prev.members,
        { id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, name: '', role: 'عضو' },
      ],
    }));
  };

  const removeMember = (id: string) => {
    setData((prev) => {
      const next = prev.members.filter((m) => m.id !== id);
      return {
        ...prev,
        members: next.length > 0 ? next : createDefaultOpeningMembers(),
      };
    });
  };

  const handleResetBlank = () => {
    setData((prev) =>
      createDefaultMinutesData({
        semester: prev.semester,
        academicYear: prev.academicYear,
        roundLabel: prev.roundLabel,
        controlHeadName: prev.controlHeadName,
        principalName: prev.principalName,
      })
    );
  };

  const wholeDayForms = () => dayPresets.map((p) => fillFromPreset(data, p));

  const handleExportPdf = async (wholeDay = false) => {
    if (exporting || printing) return;
    setExporting(true);
    setLocalError(null);
    try {
      const slug = wholeDay
        ? `محاضر_فتح_المظاريف_${dayPresets[0]?.dayName || ''}.pdf`
        : data.subject.trim() && data.gradeLabel.trim()
          ? `محضر_فتح_مظروف_${data.subject.trim()}_${data.gradeLabel.trim()}.pdf`.replace(
              /\s+/g,
              '_'
            )
          : 'محضر_فتح_المظاريف.pdf';
      await exportEnvelopeOpeningMinutesPdf(wholeDay ? wholeDayForms() : data, slug);
      onSuccess?.('تم تصدير نموذج محضر فتح المظاريف بصيغة PDF بنجاح.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر تصدير ملف PDF');
    } finally {
      setExporting(false);
    }
  };

  const handleDirectPrint = async (wholeDay = false) => {
    if (exporting || printing) return;
    setPrinting(true);
    setLocalError(null);
    try {
      const logoSource = await loadRcjyLogoSourceImage();
      const offscreen = document.createElement('canvas');
      const sheets: string[] = [];
      for (const form of wholeDay ? wholeDayForms() : [data]) {
        await renderEnvelopeOpeningMinutesCanvas(offscreen, form, 1850, logoSource);
        const url = offscreen.toDataURL('image/jpeg', 0.95);
        sheets.push(`<div class="sheet"><img src="${url}" alt="محضر فتح المظاريف" /></div>`);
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

      doc.open();
      doc.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>نموذج محضر فتح المظاريف</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: #fff; }
    .sheet { width: ${MINUTES_A4_WIDTH_MM}mm; height: ${MINUTES_A4_HEIGHT_MM}mm; overflow: hidden; break-after: page; }
    .sheet:last-child { break-after: auto; }
    .sheet img { width: 100%; height: 100%; display: block; object-fit: fill; }
  </style>
</head>
<body>${sheets.join('')}</body>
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
      aria-labelledby="envelope-opening-minutes-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting && !printing) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[1060px] max-h-[95vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <datalist id="minutes-teachers-list">
          {teacherNames.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>

        {/* Top Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0A2A66] text-white flex items-center justify-center shrink-0">
              <FolderOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="envelope-opening-minutes-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                نموذج محضر فتح المظاريف
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                توثيق فتح مظاريف الأسئلة وحالة سلامتها وأعضاء لجنة الفتح واعتماد رئيس الكنترول ومدير المدرسة.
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
                aria-label="معاينة محضر فتح المظاريف A4"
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
                setPickedDayId(dayId);
                const first = schedulePresets.find((p) => p.dayId === dayId);
                if (first) handleApplySchedulePreset(first.id);
              }}
            />

            {dayPresets.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    مواد {dayPresets[0].dayName} ومعلموها ({dayPresets.length} محضر)
                  </h3>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={exporting || printing}
                      onClick={() => handleDirectPrint(true)}
                      className="inline-flex items-center gap-1.5 h-8 px-3 text-[11px] font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] rounded-lg cursor-pointer disabled:opacity-40"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      طباعة كامل اليوم
                    </button>
                    <button
                      type="button"
                      disabled={exporting || printing}
                      onClick={() => handleExportPdf(true)}
                      className="inline-flex items-center gap-1.5 h-8 px-3 text-[11px] font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 rounded-lg cursor-pointer disabled:opacity-40"
                    >
                      <Download className="w-3.5 h-3.5" />
                      PDF كامل اليوم
                    </button>
                  </div>
                </div>
                <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {dayPresets.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => handleApplySchedulePreset(p.id)}
                        className={`w-full text-right flex flex-wrap gap-x-3 px-2 py-2 rounded-md cursor-pointer ${
                          data.subject === p.subject && data.gradeLabel === p.gradeLabel
                            ? 'bg-[#E8EEF8] dark:bg-[#0A2A66]/45'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <strong>{p.subject}</strong>
                        <span>{p.gradeLabel}</span>
                        <span className="font-mono">{p.startTime}</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {p.teacherNames.join('، ') || 'لم يُحدد معلم لهذا الصف في جدول المعلمين'}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Quick Autofill Bar from Exam Schedule */}
            <div className="rounded-xl border border-[#0A2A66]/20 dark:border-[#2C5299]/60 bg-[#F0F4FA] dark:bg-[#0A2A66]/20 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex-1 min-w-0">
                <label className="block text-[11px] font-bold text-[#0A2A66] dark:text-slate-200 mb-1">
                  تعبئة سريعة من جدول الاختبارات (اختياري)
                </label>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) handleApplySchedulePreset(e.target.value);
                  }}
                  className="w-full h-9 px-3 text-xs rounded-lg border border-[#0A2A66]/25 dark:border-[#3A60A8]/60 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  <option value="">— اختر يوماً ومادة وصفاً لتعبئة البيانات تلقائياً —</option>
                  {schedulePresets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.dayName} ({p.dateText || '—'}) · {p.subject} · {p.gradeLabel}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleResetBlank}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/60 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285]/80 rounded-lg shrink-0 sm:mt-4 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                تفريغ الحقول (نسخة فارغة)
              </button>
            </div>

            {/* Table 1: اليوم / التاريخ / الساعة */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                توقيت فتح المظروف
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    اليوم
                  </label>
                  <input
                    type="text"
                    value={data.dayName}
                    onChange={(e) => update({ dayName: e.target.value })}
                    placeholder="مثال: الأحد"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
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
                    placeholder={toLatinDigits('مثال: 25/7/1448 هـ')}
                    className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    الساعة
                  </label>
                  <input
                    type="text"
                    value={data.timeText}
                    onChange={(e) => update({ timeText: e.target.value })}
                    placeholder="مثال: 07:15"
                    className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
              </div>
            </div>

            {/* Table 2: المادة / الصف / الفصل الدراسي / الدور + حالة المظروف */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                إنه في اليوم المذكور أعلاه تم بحمد الله فتح مظروف أسئلة :
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    العام الدراسي
                  </label>
                  <input
                    type="text"
                    value={data.academicYear || ''}
                    onChange={(e) => update({ academicYear: e.target.value })}
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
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
                    placeholder="مثال: الرياضيات"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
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
                    placeholder="مثال: الصف الرابع"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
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
                    placeholder="الثاني"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    الدور
                  </label>
                  <input
                    type="text"
                    value={data.roundLabel}
                    onChange={(e) => update({ roundLabel: e.target.value })}
                    placeholder="الأول"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              {/* Integrity radio */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-4">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  حالة المظروف عند الفتح (ووجد):
                </span>
                {(
                  [
                    ['intact', 'سليماً'],
                    ['compromised', 'غير سليم'],
                    ['none', 'تركه فارغاً للتأشير يدوياً'],
                  ] as Array<[EnvelopeIntegrityState, string]>
                ).map(([val, label]) => (
                  <label
                    key={val}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    <input
                      type="radio"
                      name="envelope-integrity"
                      checked={data.integrity === val}
                      onChange={() => update({ integrity: val })}
                      className="accent-[#0A2A66] cursor-pointer"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Table 3: Committee Members */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  أعضاء لجنة فتح المظروف
                </h3>
                <button
                  type="button"
                  onClick={addMember}
                  className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إضافة عضو
                </button>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-right border-collapse">
                  <thead className="bg-[#0A2A66] text-white text-[11px] font-bold">
                    <tr>
                      <th className="py-2 px-2.5 text-center w-12">م</th>
                      <th className="py-2 px-3">أعضاء اللجنة</th>
                      <th className="py-2 px-3 w-40">العمل</th>
                      <th className="py-2 px-3 text-center w-28">التوقيع</th>
                      <th className="py-2 px-2 text-center w-12">حذف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {data.members.map((member, idx) => (
                      <tr key={member.id}>
                        <td className="py-1.5 px-2.5 text-center font-mono font-bold text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            list="minutes-teachers-list"
                            value={member.name}
                            onChange={(e) => updateMember(member.id, { name: e.target.value })}
                            placeholder="اختر المعلم أو اكتب الاسم (أو اتركه فارغاً)"
                            className="w-full h-8 px-2.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={member.role}
                            onChange={(e) => updateMember(member.id, { role: e.target.value })}
                            className="w-full h-8 px-2.5 text-xs text-center font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="p-1.5 text-center text-[11px] text-slate-400">
                          خانة التوقيع
                        </td>
                        <td className="p-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => removeMember(member.id)}
                            title="حذف العضو"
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

            {/* Official Signatures Footer Names */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  رئيس لجنة الاختبارات
                </label>
                <input
                  type="text"
                  list="minutes-teachers-list"
                  value={data.controlHeadName}
                  onChange={(e) => update({ controlHeadName: e.target.value })}
                  placeholder={DEFAULT_CONTROL_HEAD_NAME}
                  className="w-full h-9 px-3 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  يعتمد ... مدير المدرسة
                </label>
                <input
                  type="text"
                  value={data.principalName}
                  onChange={(e) => update({ principalName: e.target.value })}
                  placeholder={DEFAULT_PRINCIPAL_NAME}
                  className="w-full h-9 px-3 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            مقاس الصفحة: <strong>A4 طولي (210 × 297 مم)</strong> — يحفظ الأسماء والتعديلات تلقائياً ويدعم خط الهوية المعتمد.
          </p>

          <div className="flex items-center gap-2">
            <PagePreviewButton
              title="محضر فتح المظاريف"
              render={(canvas) => renderEnvelopeOpeningMinutesCanvas(canvas, data, 1600)}
            />

            <button
              type="button"
              disabled={exporting || printing}
              onClick={() => handleDirectPrint()}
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
              onClick={() => handleExportPdf()}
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
