import {
  AlertTriangle,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Eye,
  FileCheck2,
  FileEdit,
  FileSpreadsheet,
  FileText,
  FileWarning,
  FolderOpen,
  FolderPlus,
  PhoneCall,
  Printer,
  QrCode,
  StickyNote,
  Tags,
} from 'lucide-react';
import { requestPagePreview } from './PagePreview';
import { Committee, ExamSession, StageSchedule, TeacherRecord } from '../types/control';

/** Forms in the order they are used: before, during, then after the exams. */
const FORM_PHASES = [
  {
    title: 'قبل الاختبارات',
    hint: 'تجهيز اللجان والأسئلة والمظاريف',
    formIds: [
      'questions-submission',
      'envelope-stickers',
      'question-envelope',
      'committee-stickers',
      'committee-qrcodes',
    ],
  },
  {
    title: 'أثناء الاختبارات',
    hint: 'محاضر وتقارير يوم الاختبار',
    formIds: [
      'envelope-opening-minutes',
      'attendance-absence-report',
      'late-student-report',
      'question-error-report',
      'cheating-report',
      'answer-sheet-handover',
    ],
  },
  {
    title: 'بعد الاختبارات',
    hint: 'استلام الأوراق والتصحيح والرصد',
    formIds: ['answer-sheets-receipt', 'daily-papers-flow', 'grade-adjustment'],
  },
];

interface ExamFormsViewProps {
  session: ExamSession;
  stages: StageSchedule[];
  committees: Committee[];
  teachers: TeacherRecord[];
  onOpenAnswerSheetHandover: () => void;
  onOpenAttendanceAbsenceReport: () => void;
  onOpenDailyPapersFlow: () => void;
  onOpenAnswerSheetsReceipt: () => void;
  onOpenQuestionErrorReport: () => void;
  onOpenCheatingReport: () => void;
  onOpenEnvelopeOpeningMinutes: () => void;
  onOpenLateStudentReport: () => void;
  onOpenGradeAdjustment: () => void;
  onOpenQuestionsSubmission: () => void;
  onOpenQuestionEnvelope: () => void;
  onOpenEnvelopeStickers: () => void;
  onOpenCommitteeStickers: () => void;
  onShowAllQr: () => void;
}

export function ExamFormsView({
  committees,
  teachers,
  onOpenAnswerSheetHandover,
  onOpenAttendanceAbsenceReport,
  onOpenDailyPapersFlow,
  onOpenAnswerSheetsReceipt,
  onOpenQuestionErrorReport,
  onOpenCheatingReport,
  onOpenEnvelopeOpeningMinutes,
  onOpenLateStudentReport,
  onOpenGradeAdjustment,
  onOpenQuestionsSubmission,
  onOpenQuestionEnvelope,
  onOpenEnvelopeStickers,
  onOpenCommitteeStickers,
  onShowAllQr,
}: ExamFormsViewProps) {
  const totalStudents = committees.reduce(
    (sum, c) => sum + (c.students?.length || c.studentCount || 0),
    0
  );

  const builtInForms = [
    {
      id: 'question-envelope',
      title: 'طباعة مظروف فتح الأسئلة',
      description:
        'تجهيز وطباعة مظاريف فتح الأسئلة لكل لجنة حسب اليوم والمادة والمرحلة تلقائياً.',
      meta: `${committees.length} لجنة · A4`,
      icon: FileText,
      iconTone:
        'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/15 dark:border-[#2C5299]/60',
      buttonLabel: 'طباعة مظروف فتح الأسئلة',
      onOpen: onOpenQuestionEnvelope,
    },
    {
      id: 'committee-stickers',
      title: 'طباعة استكرات اللجان (بطاقات مقاعد الاختبار A4)',
      description:
        'معاينة وطباعة وتصدير استكرات اللجان وبطاقات مقاعد الطلاب بقياس A4 (8 بطاقات في الصفحة) مع الشعار.',
      meta: `${totalStudents} طالب · A4`,
      icon: StickyNote,
      iconTone:
        'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/15 dark:border-[#2C5299]/60',
      buttonLabel: 'طباعة استكرات اللجان',
      onOpen: onOpenCommitteeStickers,
    },
    {
      id: 'answer-sheet-handover',
      title: 'كشف تسليم أوراق الإجابة',
      description:
        'كشف توقيع الطلاب (1–26) عند تسليم أوراق الإجابة داخل اللجنة (م، الصف، الاسم، وتوقيع الطالب مع المادة والفترة والتاريخ، وتذييل اسم الملاحظ وتوقيعه) بتعبئة تلقائية لكل اللجان أو كشف يدوي.',
      meta: 'A4 طولي · PDF / طباعة',
      icon: FileCheck2,
      iconTone:
        'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/15 dark:border-[#2C5299]/60',
      buttonLabel: 'فتح وتجهيز الكشوف',
      onOpen: onOpenAnswerSheetHandover,
    },
    {
      id: 'attendance-absence-report',
      title: 'تقرير عن حضور وغياب الطلاب أثناء الاختبارات',
      description:
        'حصر الغائبين للفترتين، جدول الاتصال بالطلاب الغائبين (1–10)، إحصائية اللجان، توقيعات مشرف الكنترول والمتصل ومدير المدرسة، وتعليمات المتابعة.',
      meta: 'A4 طولي · PDF / طباعة',
      icon: PhoneCall,
      iconTone:
        'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/15 dark:border-[#2C5299]/60',
      buttonLabel: 'فتح وتعبئة التقرير',
      onOpen: onOpenAttendanceAbsenceReport,
    },
    {
      id: 'daily-papers-flow',
      title: 'حركة سير أوراق إجابات الطلاب اليومية أثناء الاختبارات',
      description:
        'نموذج الهيئة الملكية بينبع (RC.S.0.P00.F00 — ابن الجوزي للموهوبين) لتوثيق استلام الأوراق بعد اللجنة والتصحيح والتدقيق والرصد والحفظ (الاسم وتحته التوقيع بمساحة واسعة).',
      meta: 'A4 أفقي · PDF / طباعة',
      icon: FileSpreadsheet,
      iconTone:
        'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/15 dark:border-[#2C5299]/60',
      buttonLabel: 'فتح وتعبئة النموذج',
      onOpen: onOpenDailyPapersFlow,
    },
    {
      id: 'answer-sheets-receipt',
      title: 'سجل استلام أوراق الإجابة من الملاحظين',
      description:
        'كشف استلام أوراق الإجابة للجان (1–11) يشمل اسم الملاحظ، الحاضرين، الغائبين، المجموع الكلي التلقائي، عدد محاضر الغش، الملاحظات والمستلم.',
      meta: 'A4 طولي · PDF / طباعة',
      icon: ClipboardList,
      iconTone:
        'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/15 dark:border-[#2C5299]/60',
      buttonLabel: 'فتح وتعبئة السجل',
      onOpen: onOpenAnswerSheetsReceipt,
    },
    {
      id: 'question-error-report',
      title: 'نموذج محضر حدوث خطأ في الأسئلة',
      description:
        'توثيق الأخطاء الواردة في الأسئلة، قرار اللجنة (إهداء الدرجة أو إعادة توزيعها)، جدول الدرجة السابقة والحالية، وتوقيعات معلم المادة ولجنة الكنترول ووكيل المدرسة.',
      meta: 'A4 طولي · PDF / طباعة',
      icon: FileWarning,
      iconTone:
        'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/15 dark:border-[#2C5299]/60',
      buttonLabel: 'فتح وتعبئة المحضر',
      onOpen: onOpenQuestionErrorReport,
    },
    {
      id: 'cheating-report',
      title: 'نموذج محضر غش طالب',
      description:
        'محضر ضبط مخالفة غش أو محاولة غش أو إساءة في ورقة الإجابة مع بيانات الطالب ورقم الجلوس وتوقيع الطالب والملاحظ ورئيس لجنة الاختبارات ومدير المدرسة.',
      meta: 'A4 طولي · PDF / طباعة',
      icon: AlertTriangle,
      iconTone:
        'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/15 dark:border-[#2C5299]/60',
      buttonLabel: 'فتح وتعبئة المحضر',
      onOpen: onOpenCheatingReport,
    },
    {
      id: 'envelope-opening-minutes',
      title: 'نموذج محضر فتح المظاريف',
      description:
        'توثيق فتح مظاريف الأسئلة (اليوم، التاريخ، الساعة، المادة، الصف، الفصل والدور، سلامة المظروف، أعضاء لجنة الفتح واعتماد رئيس الكنترول ومدير المدرسة).',
      meta: 'A4 طولي · PDF / طباعة',
      icon: FolderOpen,
      iconTone:
        'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/15 dark:border-[#2C5299]/60',
      buttonLabel: 'فتح وتعبئة المحضر',
      onOpen: onOpenEnvelopeOpeningMinutes,
    },
    {
      id: 'late-student-report',
      title: 'محضر تأخر طالب أكثر من (15) دقيقة / تكرار تأخر',
      description:
        'توثيق تأخر الطالب مع مساحة مسطّرة لأسباب التأخر وقرار لجنة التحكم والضبط واعتماد وختم مدير المدرسة وتوقيع الطالب / ولي الأمر بالعلم.',
      meta: 'A4 طولي · PDF / طباعة',
      icon: Clock,
      iconTone:
        'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/15 dark:border-[#2C5299]/60',
      buttonLabel: 'فتح وتعبئة المحضر',
      onOpen: onOpenLateStudentReport,
    },
    {
      id: 'grade-adjustment',
      title: 'نموذج تعديل درجة',
      description:
        'طلب رسمي موجه لمدير المدرسة لتعديل درجة طالب أو أكثر (قبل وبعد التعديل، سبب التعديل، مدخل البيانات، قرار الموافقة وتوقيع مدير المدرسة) جاهز للطباعة وPDF.',
      meta: 'A4 طولي · PDF / طباعة',
      icon: FileEdit,
      iconTone:
        'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/15 dark:border-[#2C5299]/60',
      buttonLabel: 'فتح وتعبئة النموذج',
      onOpen: onOpenGradeAdjustment,
    },
    {
      id: 'questions-submission',
      title: 'نموذج متابعة تسليم أسئلة الاختبارات',
      description:
        'متابعة استلام أسئلة الاختبار، نموذج الإجابة، كرت الإجابة، والأسئلة البديلة ونموذجها حسب الجدول ومعلمي المواد مع التصدير بصيغة PDF.',
      meta: 'كشف متابعة · PDF / إكسل',
      icon: ClipboardCheck,
      iconTone:
        'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/15 dark:border-[#2C5299]/60',
      buttonLabel: 'فتح كشف المتابعة',
      onOpen: onOpenQuestionsSubmission,
    },
    {
      id: 'envelope-stickers',
      title: 'ملصق مظروف الأسئلة (أصل وبديل — A4)',
      description:
        'ملصقات مظاريف الأسئلة بالهوية الرسمية (يمين الأصل ويسار البديل — مادتان في كل صفحة A4) مع تعبئة وتعديل اسم المعلم وإضافة ملصقات جديدة.',
      meta: 'A4 أفقي · أصل + بديل',
      icon: Tags,
      iconTone:
        'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/15 dark:border-[#2C5299]/60',
      buttonLabel: 'فتح وتجهيز الملصقات',
      onOpen: onOpenEnvelopeStickers,
    },
    {
      id: 'committee-qrcodes',
      title: 'نموذج باركود قاعات اللجان',
      description:
        'طباعة بطاقات الباركود الرسمية للجان الدخول السريع لشاشة المعلم مشرف اللجنة.',
      meta: `${committees.length} لجنة · ${teachers.length} معلم`,
      icon: QrCode,
      iconTone:
        'bg-[#EEF2F9] dark:bg-[#0A2A66]/40 text-[#0A2A66] dark:text-slate-200 border-[#0A2A66]/15 dark:border-[#2C5299]/60',
      buttonLabel: 'عرض وطباعة الباركود',
      onOpen: onShowAllQr,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <div className="rounded-2xl border border-[#0A2A66]/10 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#EEF2F9] dark:bg-[#0A2A66]/40 border border-[#0A2A66]/15 dark:border-[#2C5299]/60 text-[#0A2A66] dark:text-slate-200 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#0A2A66] dark:text-white">
                النماذج والمطبوعات الرسمية للاختبارات
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                مركز موحد لجميع نماذج سير أعمال الاختبارات المرتبطة تلقائياً ببيانات اللجان، الجدول، الطلاب، والمعلمين، والمطبوعة بالهوية الرسمية للهيئة الملكية للجبيل وينبع.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold text-[#0A2A66] dark:text-slate-200 bg-[#F4F7FC] dark:bg-slate-950/80 border border-[#0A2A66]/15 dark:border-slate-800 rounded-xl px-3.5 py-2.5 shrink-0 tabular-nums">
            <Printer className="w-4 h-4 text-[#0A2A66] dark:text-slate-200 shrink-0" />
            <span>النماذج المتوفرة: {builtInForms.length}</span>
          </div>
        </div>
      </div>

      {/* Ready Forms Grid */}
      {FORM_PHASES.map((phase, phaseIdx) => (
      <section key={phase.title} className="space-y-3.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="w-7 h-7 rounded-lg bg-[#0A2A66] dark:bg-[#1B428A] text-white text-xs font-bold inline-flex items-center justify-center tabular-nums">
            {phaseIdx + 1}
          </span>
          <h3 className="font-display text-base font-bold text-[#0A2A66] dark:text-slate-200">
            {phase.title}
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {phase.hint} · {phase.formIds.length} نماذج
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {phase.formIds.map((formId) => {
            const form = builtInForms.find((f) => f.id === formId);
            if (!form) return null;
            const Icon = form.icon;
            return (
              <div
                key={form.id}
                className="group rounded-2xl border border-slate-200/85 dark:border-slate-800/85 bg-white dark:bg-slate-900 surface-card-interactive p-5 flex flex-col justify-between gap-4 hover:border-[#0A2A66]/35 dark:hover:border-[#2C5299]"
              >
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${form.iconTone}`}
                    >
                      <Icon className="w-4.5 h-4.5" aria-hidden="true" />
                    </div>
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                      {form.meta}
                    </span>
                  </div>

                  <div>
                    <h4 className="font-display text-[14.5px] font-bold text-[#0A2A66] dark:text-white leading-snug">
                      {form.title}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                      {form.description}
                    </p>
                  </div>
                </div>

                <div className="flex gap-2">
                <button
                  type="button"
                  onClick={form.onOpen}
                  className="flex-1 min-w-0 inline-flex items-center justify-center gap-2 h-10 px-3.5 text-xs font-bold text-white bg-[#0A2A66] hover:bg-[#08204E] dark:bg-[#1B428A] dark:hover:bg-[#2350A3] rounded-xl transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {form.buttonLabel}
                </button>
                <button
                  type="button"
                  aria-label={`معاينة ${form.title}`}
                  onClick={() => {
                    requestPagePreview();
                    form.onOpen();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 text-xs font-bold text-[#0A2A66] dark:text-slate-100 bg-[#E8EEF8] dark:bg-[#16346B]/70 border border-[#0A2A66]/20 dark:border-[#3A60A8]/50 hover:bg-[#D8E3F4] dark:hover:bg-[#1D4285] rounded-xl transition-colors cursor-pointer shrink-0"
                >
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  معاينة
                </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      ))}

      {/* Upcoming Custom Forms Slot */}
      <div className="rounded-2xl border border-dashed border-slate-300/90 dark:border-slate-700/90 bg-white/60 dark:bg-slate-900/40 p-6 sm:p-8 text-center space-y-2.5">
        <div className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 text-slate-500 dark:text-slate-400 shadow-2xs">
          <FolderPlus className="w-5 h-5" aria-hidden="true" />
        </div>
        <h3 className="font-display text-sm font-bold text-slate-800 dark:text-slate-200">
          مساحة النماذج المخصّصة جاهزة للإدراج
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
          سيتم إضافة وبرمجة كل نموذج جديد تزوّدنا به هنا مباشرة، مع ربطه تلقائياً ببيانات الاختبارات واللجان واليوم والتاريخ ليكون جاهزاً للمعاينة والطباعة الفورية.
        </p>
      </div>
    </div>
  );
}
