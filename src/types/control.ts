export const RequestType = {
  ABSENCE: 'absence',
  SUPPLIES: 'supplies',
  EMERGENCY_EXIT: 'emergency_exit',
  URGENT_ATTENDANCE: 'urgent_attendance',
} as const;
export type RequestType = (typeof RequestType)[keyof typeof RequestType];

export const RequestStatus = {
  PENDING: 'pending',
  IN_PROGRESS: 'in_progress',
  RESOLVED: 'resolved',
} as const;
export type RequestStatus = (typeof RequestStatus)[keyof typeof RequestStatus];

export const AttendanceStatus = {
  UNMARKED: 'unmarked',
  PRESENT: 'present',
  ABSENT: 'absent',
} as const;
export type AttendanceStatus = (typeof AttendanceStatus)[keyof typeof AttendanceStatus];

export const CountdownStage = {
  IDLE: 'idle',
  WAITING: 'waiting',
  MORNING: 'morning',
  RUNNING: 'running',
  MIDPOINT: 'midpoint',
  BREAK: 'break',
  FINISHED: 'finished',
} as const;
export type CountdownStage = (typeof CountdownStage)[keyof typeof CountdownStage];

export interface StudentRecord {
  id: string;
  seatNumber: string;
  name: string;
  nationalId?: string;
  grade?: string;
  section?: string;
  guardianPhone?: string;
  status: AttendanceStatus;
  updatedAt?: string;
}

export interface TeacherRecord {
  id: string;
  name: string;
  specialty?: string;
  phone?: string;
  teachingClasses?: string;
  assignedCommitteeId?: string;
}

export interface Committee {
  id: string;
  number: number;
  name: string;
  room: string;
  floor: string;
  proctorName: string;
  subject: string;
  stageId?: string;
  studentCount: number;
  students: StudentRecord[];
  attendanceSubmittedAt?: string;
  papersReceivedAt?: string | null;
  papersReturnedAt?: string | null;
}

export interface CommitteeRequest {
  id: string;
  committeeId: string;
  type: RequestType;
  status: RequestStatus;
  studentName?: string;
  seatNumber?: string;
  guardianPhone?: string;
  items?: string[];
  notes?: string;
  examDayId?: string;
  createdAt: string; // ISO timestamp
  acknowledgedAt?: string;
  resolvedAt?: string;
  handledBy?: string;
}

export interface MorningBlock {
  id: string;
  label: string;
  startTime: string; // HH:MM
  endTime: string; // HH:MM
}

export interface ExamPeriodSchedule {
  subject: string;
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  enabled: boolean;
}

export interface ExamDaySchedule {
  id: string;
  weekdayIndex: number; // 0=Sunday .. 4=Thursday
  dayName: string;
  dateLabel: string;
  closed?: boolean; // true = day closed (no exams / بدون اختبار)
  period1: ExamPeriodSchedule;
  breakStart: string; // HH:MM
  breakEnd: string; // HH:MM
  period2: ExamPeriodSchedule;
}

export interface StageSchedule {
  id: string;
  name: string;
  morningBlocks: MorningBlock[];
  scheduleDays: ExamDaySchedule[];
}

export interface CommitteeProctorDuty {
  proctor: string; // المراقب
  reserve1: string; // منتظر أول
  reserve2: string; // منتظر ثاني
}

export interface StageDayProctorSchedule {
  period1: Record<string, CommitteeProctorDuty>; // keyed by committeeId
  breakSupervisors?: string[]; // 5 break supervisors (إشراف الفسحة)
  breakDuty?: CommitteeProctorDuty; // legacy fallback
  period2: Record<string, CommitteeProctorDuty>; // keyed by committeeId
}

// dayId ('day-sun' .. 'day-thu') -> stageId -> StageDayProctorSchedule
export type ProctorScheduleTable = Record<string, Record<string, StageDayProctorSchedule>>;

export interface ControlMemberEntry {
  id: string;
  name: string;
  role?: string;
  phone?: string;
}

export interface ControlBasicProfile {
  academicYear?: string; // العام الدراسي (تلقائي ويمكن التعديل)
  semester?: string; // الفصل الدراسي (ويمكن التعديل)
  schoolPrincipal: string; // مدير المدرسة
  examCommitteeChair: string; // رئيس لجنة الاختبارات
  controlHead: string; // رئيس الكنترول (رئيس لجنة النظام والمراقبة)
  controlMembers: ControlMemberEntry[]; // أعضاء الكنترول
}

export interface ExamSession {
  title: string;
  period: string;
  dateLabel: string;
  durationMinutes: number;
  timerRunning: boolean;
  timerStartedAt: string | null;
  remainingSeconds: number;
  activeDayId: string; // 'auto' or 'day-sun' .. 'day-thu'
  weekStartDate?: string; // YYYY-MM-DD date of Sunday; Mon-Thu auto-calculated from this
  activeStageId: string; // e.g. 'stage-elementary' | 'stage-middle' | custom
  stages: StageSchedule[];
  morningBlocks: MorningBlock[];
  scheduleDays: ExamDaySchedule[];
  proctorSchedule?: ProctorScheduleTable;
  lateStudents?: Record<string, string[]>; // exam date (YYYY-MM-DD) -> 'committeeId::studentId'
  controlProfile?: ControlBasicProfile;
  scheduleDefaultVersion?: number;
  simulationTime: string | null; // HH:MM:SS when previewing, null for live clock
  simulationStartedAt: string | null; // ISO timestamp when simulation started
}

export interface PaperClassSection {
  id: string;
  stageId: string;
  name: string; // e.g. 'رابع أول', 'رابع ثاني', 'خامس أول'
  teacherName?: string;
}

export interface PaperTrackingRecord {
  key: string; // `${dayId}::p${periodNumber}::${stageId}::${classId}`
  dayId: string;
  periodNumber: 1 | 2;
  stageId: string;
  classId: string;
  teacherName?: string;
  questionsCopiedAt?: string | null; // 1. تصوير الأسئلة
  receivedFromProctorsAt?: string | null; // 2. الاستلام من الملاحظين
  essayGradedAt?: string | null; // 3. تصحيح مقالي
  autoGradedAt?: string | null; // 4. التصحيح الآلي
  recordedAt?: string | null; // 5. الرصد
  auditedAt?: string | null; // 6. التدقيق
  printedAt?: string | null; // 7. الطباعة
  matchedAt?: string | null; // 8. المطابقة
  answerSheetsReceivedAt?: string | null; // 9. استلام أوراق الإجابة
  archivedAt?: string | null; // 10. الحفظ
  notes?: string;
  updatedAt?: string;
}

export type PaperTrackingMap = Record<string, PaperTrackingRecord>;

export interface CommitteeDayArchive {
  id: string; // `${dayId}__${committeeId}`
  dayId: string;
  dayName?: string;
  dateText?: string;
  committeeId: string;
  committeeNumber: number;
  committeeName: string;
  room?: string;
  floor?: string;
  stageId: string;
  proctorName?: string;
  subject?: string;
  studentCount: number;
  students: StudentRecord[];
  attendanceSubmittedAt?: string | null;
  papersReceivedAt?: string | null;
  papersReturnedAt?: string | null;
  completedAt?: string | null;
  savedAtIso: string;
}

export type CommitteeDayArchiveMap = Record<string, CommitteeDayArchive>;

export interface ControlRoomState {
  session: ExamSession;
  committees: Committee[];
  requests: CommitteeRequest[];
  teachers: TeacherRecord[];
  paperClasses?: Record<string, PaperClassSection[]>;
  paperTracking?: PaperTrackingMap;
  dayArchives?: CommitteeDayArchiveMap;
}

export type ServerEvent =
  | { event: 'state:init'; payload: ControlRoomState }
  | { event: 'request:created'; payload: CommitteeRequest }
  | { event: 'request:updated'; payload: CommitteeRequest }
  | { event: 'request:deleted'; payload: { id: string } }
  | { event: 'committee:created'; payload: Committee }
  | { event: 'committee:updated'; payload: Committee }
  | { event: 'committee:deleted'; payload: { id: string } }
  | { event: 'committees:replaced'; payload: Committee[] }
  | { event: 'teachers:updated'; payload: TeacherRecord[] }
  | { event: 'paper-classes:updated'; payload: Record<string, PaperClassSection[]> }
  | { event: 'paper-tracking:updated'; payload: PaperTrackingMap }
  | { event: 'session:updated'; payload: ExamSession };

export const DEFAULT_MORNING_BLOCKS: MorningBlock[] = [
  { id: 'attendance', label: 'الحضور والتهيئة ودخول اللجان', startTime: '07:00', endTime: '07:30' },
];

export const DEFAULT_EXAM_DAYS: ExamDaySchedule[] = [
  {
    id: 'day-sun',
    weekdayIndex: 0,
    dayName: 'الأحد',
    dateLabel: 'الأحد',
    closed: false,
    period1: { subject: 'الرياضيات', startTime: '07:30', endTime: '10:00', enabled: true },
    breakStart: '10:00',
    breakEnd: '10:20',
    period2: { subject: 'الدراسات الإسلامية', startTime: '10:20', endTime: '11:50', enabled: false },
  },
  {
    id: 'day-mon',
    weekdayIndex: 1,
    dayName: 'الاثنين',
    dateLabel: 'الاثنين',
    closed: false,
    period1: { subject: 'اللغة الإنجليزية', startTime: '07:30', endTime: '09:30', enabled: true },
    breakStart: '09:30',
    breakEnd: '09:50',
    period2: { subject: 'الدراسات الاجتماعية', startTime: '09:50', endTime: '11:20', enabled: false },
  },
  {
    id: 'day-tue',
    weekdayIndex: 2,
    dayName: 'الثلاثاء',
    dateLabel: 'الثلاثاء',
    closed: false,
    period1: { subject: 'العلوم', startTime: '07:30', endTime: '09:30', enabled: true },
    breakStart: '09:30',
    breakEnd: '09:50',
    period2: { subject: 'المهارات الرقمية', startTime: '09:50', endTime: '11:20', enabled: false },
  },
  {
    id: 'day-wed',
    weekdayIndex: 3,
    dayName: 'الأربعاء',
    dateLabel: 'الأربعاء',
    closed: false,
    period1: { subject: 'اللغة العربية', startTime: '07:30', endTime: '10:00', enabled: true },
    breakStart: '10:00',
    breakEnd: '10:20',
    period2: { subject: 'التربية الفنية / التقنية', startTime: '10:20', endTime: '11:50', enabled: false },
  },
  {
    id: 'day-thu',
    weekdayIndex: 4,
    dayName: 'الخميس',
    dateLabel: 'الخميس',
    closed: true,
    period1: { subject: 'الدراسات الاجتماعية', startTime: '07:30', endTime: '09:30', enabled: true },
    breakStart: '09:30',
    breakEnd: '09:50',
    period2: { subject: 'التفكير الناقد', startTime: '09:50', endTime: '11:20', enabled: false },
  },
];

export const DEFAULT_MIDDLE_EXAM_DAYS: ExamDaySchedule[] = [
  {
    id: 'day-sun',
    weekdayIndex: 0,
    dayName: 'الأحد',
    dateLabel: 'الأحد',
    closed: false,
    period1: { subject: 'الرياضيات', startTime: '07:30', endTime: '10:00', enabled: true },
    breakStart: '10:00',
    breakEnd: '10:20',
    period2: { subject: 'الدراسات الإسلامية', startTime: '10:20', endTime: '11:50', enabled: false },
  },
  {
    id: 'day-mon',
    weekdayIndex: 1,
    dayName: 'الاثنين',
    dateLabel: 'الاثنين',
    closed: false,
    period1: { subject: 'اللغة الإنجليزية', startTime: '07:30', endTime: '09:30', enabled: true },
    breakStart: '09:30',
    breakEnd: '09:50',
    period2: { subject: 'الدراسات الاجتماعية', startTime: '09:50', endTime: '11:20', enabled: false },
  },
  {
    id: 'day-tue',
    weekdayIndex: 2,
    dayName: 'الثلاثاء',
    dateLabel: 'الثلاثاء',
    closed: false,
    period1: { subject: 'العلوم', startTime: '07:30', endTime: '09:30', enabled: true },
    breakStart: '09:30',
    breakEnd: '09:50',
    period2: { subject: 'المهارات الرقمية', startTime: '09:50', endTime: '11:20', enabled: false },
  },
  {
    id: 'day-wed',
    weekdayIndex: 3,
    dayName: 'الأربعاء',
    dateLabel: 'الأربعاء',
    closed: false,
    period1: { subject: 'لغتي', startTime: '07:30', endTime: '10:00', enabled: true },
    breakStart: '10:00',
    breakEnd: '10:20',
    period2: { subject: 'التفكير الناقد', startTime: '10:20', endTime: '11:50', enabled: false },
  },
  {
    id: 'day-thu',
    weekdayIndex: 4,
    dayName: 'الخميس',
    dateLabel: 'الخميس',
    closed: true,
    period1: { subject: 'المهارات الحياتية والأسرية', startTime: '07:30', endTime: '09:30', enabled: true },
    breakStart: '09:30',
    breakEnd: '09:50',
    period2: { subject: 'التربية الفنية', startTime: '09:50', endTime: '11:20', enabled: false },
  },
];

export const DEFAULT_STAGE_SCHEDULES: StageSchedule[] = [
  {
    id: 'stage-elementary',
    name: 'المرحلة الابتدائية',
    morningBlocks: DEFAULT_MORNING_BLOCKS,
    scheduleDays: DEFAULT_EXAM_DAYS,
  },
  {
    id: 'stage-middle',
    name: 'المرحلة المتوسطة',
    morningBlocks: DEFAULT_MORNING_BLOCKS,
    scheduleDays: DEFAULT_MIDDLE_EXAM_DAYS,
  },
];

export const REQUEST_TYPE_META: Record<
  RequestType,
  {
    label: string;
    shortLabel: string;
    description: string;
    placeholderNotes: string;
  }
> = {
  [RequestType.ABSENCE]: {
    label: 'غياب طالب',
    shortLabel: 'غياب طالب',
    description: 'تسجيل حالة غياب طالب في اللجنة وتحديث كشف الكنترول',
    placeholderNotes: 'مثال: لم يحضر منذ بداية الفترة الأولى',
  },
  [RequestType.EMERGENCY_EXIT]: {
    label: 'خروج طالب اضطراري',
    shortLabel: 'خروج اضطراري',
    description: 'حالة خروج اضطرارية تستدعي مرافقة مشرف الدور أو الكنترول',
    placeholderNotes: 'مثال: إعياء مفاجئ / طلب التوجه لدورة المياه بمرافقة',
  },
  [RequestType.URGENT_ATTENDANCE]: {
    label: 'طلب عاجل للحضور للقاعة',
    shortLabel: 'حضور عاجل للقاعة',
    description: 'نداء فوري لحضور مشرف الدور أو عضو الكنترول إلى القاعة حالاً',
    placeholderNotes: 'مثال: استفسار عاجل في ورقة الأسئلة أو حالة طارئة بالقاعة',
  },
  [RequestType.SUPPLIES]: {
    label: 'طلب أدوات مدرسية',
    shortLabel: 'أدوات مدرسية',
    description: 'طلب أقلام أو مساطر أو آلات حاسبة أو أوراق إجابة إضافية',
    placeholderNotes: 'مثال: نحتاج 3 أوراق إجابة إضافية وقلم أزرق',
  },
};

export const REQUEST_STATUS_META: Record<
  RequestStatus,
  {
    label: string;
  }
> = {
  [RequestStatus.PENDING]: { label: 'طلب جديد' },
  [RequestStatus.IN_PROGRESS]: { label: 'تم التوجيه' },
  [RequestStatus.RESOLVED]: { label: 'تمت المعالجة' },
};

export const SUPPLIES_PRESETS = [
  'قلم حبر أزرق',
  'قلم رصاص وممحاة',
  'آلة حاسبة',
  'أدوات هندسة ومسطرة',
  'ورقة إجابة إضافية',
  'نسخة اختبار بديلة',
];

export const EMERGENCY_REASONS = [
  'حالة صحية / إعياء',
  'دورة مياه (بمرافقة)',
  'استدعاء إداري عاجل',
  'حالة توتر أو قلق',
];

export const URGENT_ATTENDANCE_REASONS = [
  'مشكلة في أوراق الاختبار',
  'حالة صحية طارئة',
  'مخالفة / اشتباه غش',
  'استدعاء مشرف الدور فوراً',
];
