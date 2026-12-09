import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import {
  AttendanceStatus,
  DEFAULT_EXAM_DAYS,
  DEFAULT_MORNING_BLOCKS,
  DEFAULT_STAGE_SCHEDULES,
  RequestStatus,
  RequestType,
} from './src/types/control.ts';
import type {
  Committee,
  CommitteeProctorDuty,
  CommitteeRequest,
  ControlRoomState,
  ExamDaySchedule,
  ExamSession,
  MorningBlock,
  PaperClassSection,
  PaperTrackingMap,
  PaperTrackingRecord,
  ProctorScheduleTable,
  ServerEvent,
  StageDayProctorSchedule,
  StageSchedule,
  StudentRecord,
  TeacherRecord,
} from './src/types/control.ts';
import { distributeStudentsAcrossStages } from './src/utils/distribution.ts';
import type { DistributableStudentInput } from './src/utils/distribution.ts';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'control-state.json');
const CLOUD_MIGRATED_FILE = path.join(DATA_DIR, '.cloud-migrated');

const VALID_REQUEST_TYPES = new Set<string>(Object.values(RequestType));
const VALID_REQUEST_STATUSES = new Set<string>(Object.values(RequestStatus));
const VALID_ATTENDANCE_STATUSES = new Set<string>(Object.values(AttendanceStatus));

const FIRST_NAMES = [
  'أحمد', 'محمد', 'عبدالله', 'فهد', 'خالد', 'سعود', 'عمر', 'يوسف',
  'سلمان', 'ناصر', 'إبراهيم', 'تركي', 'فيصل', 'ماجد', 'سلطان', 'بندر',
  'زياد', 'راكان', 'مشعل', 'طلال', 'نواف', 'باسل', 'عادل', 'حسام',
];

const MIDDLE_NAMES = [
  'سعد', 'فهد', 'عبدالعزيز', 'محمد', 'خالد', 'بندر', 'صالح', 'حمد',
  'سليمان', 'ناصر', 'علي', 'إبراهيم', 'راشد', 'ماجد',
];

const LAST_NAMES = [
  'العتيبي', 'القحطاني', 'الشمري', 'الدوسري', 'الحربي', 'الزهراني',
  'الغامدي', 'العنزي', 'المطيري', 'السبيعي', 'المالكي', 'الشهري',
  'الرشيد', 'السالم', 'المنصور', 'التميمي',
];

const PHONE_PREFIXES = ['050', '055', '054', '056', '053', '059'];

function generateStudentPhone(committeeNum: number, idx: number): string {
  const prefix = PHONE_PREFIXES[(committeeNum + idx) % PHONE_PREFIXES.length];
  const tail = String(1000000 + ((committeeNum * 7919 + (idx + 1) * 3571) % 8999999)).slice(0, 7);
  return `${prefix}${tail}`;
}

const ELEMENTARY_GRADES = ['الصف الرابع', 'الصف الخامس', 'الصف السادس'];
const MIDDLE_GRADES = ['الأول المتوسط', 'الثاني المتوسط', 'الثالث المتوسط'];

function inferDefaultStudentGradeSection(
  stageId: string | undefined,
  committeeNum: number,
  studentIdx: number
): { grade: string; section: string } {
  const isMiddle = stageId === 'stage-middle';
  const grades = isMiddle ? MIDDLE_GRADES : ELEMENTARY_GRADES;
  const grade = grades[(committeeNum + studentIdx) % grades.length];
  const section = studentIdx % 2 === 0 ? '1' : '2';
  return { grade, section };
}

function generateRoster(
  committeeId: string,
  committeeNum: number,
  count: number,
  stageId?: string
): StudentRecord[] {
  const safeCount = Math.max(0, Math.min(80, count));
  const list: StudentRecord[] = [];
  for (let i = 0; i < safeCount; i++) {
    const seed = committeeNum * 31 + i * 7;
    const first = FIRST_NAMES[seed % FIRST_NAMES.length];
    const middle = MIDDLE_NAMES[(seed + i * 3) % MIDDLE_NAMES.length];
    const last = LAST_NAMES[(seed + i * 5) % LAST_NAMES.length];
    const { grade, section } = inferDefaultStudentGradeSection(stageId, committeeNum, i);
    list.push({
      id: `${committeeId}-stu-${i + 1}`,
      seatNumber: String(i + 1).padStart(2, '0'),
      name: `${first} ${middle} ${last}`,
      grade,
      section,
      guardianPhone: generateStudentPhone(committeeNum, i),
      status: AttendanceStatus.UNMARKED,
    });
  }
  return list;
}

const LEGACY_DEFAULT_TEACHER_NAMES = new Set([
  'أ. عبدالله الشمري',
  'أ. خالد الدوسري',
  'أ. فهد القحطاني',
  'أ. سلمان العتيبي',
  'أ. ناصر الحربي',
  'أ. سعد الزهراني',
  'أ. محمد الغامدي',
  'أ. تركي العنزي',
  'أ. إبراهيم السبيعي',
  'أ. عبدالعزيز المالكي',
  'أ. سلطان الشهري',
  'أ. ماجد المطيري',
]);

function formatClassSectionWordDigit(raw: string): string {
  const s = normalizeArabicDigits(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';

  // Map trailing Arabic ordinal/letter section suffix to digit (1..6)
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

  // Middle school: (أول|ثاني|ثالث) متوسط <suffix or digit>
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

  // Elementary school: (أول|ثاني|ثالث|رابع|خامس|سادس) [ابتدائي] <suffix or digit>
  const elemMatch = s.match(
    /^(?:الصف\s+)?(?:ال)?(رابع|خامس|سادس|أول|اول|ثاني|ثالث)(?:\s+(?:ال)?ابتدائي)?(?:\s*[/\-–—]\s*|\s*)(\d+|أول|اول|الأول|الاول|ثاني|الثاني|ثالث|الثالث|رابع|خامس|سادس|أ|ا|ب|ج|د|هـ|ه|و)$/
  );
  if (elemMatch) {
    const g = elemMatch[1];
    const gradeWord = g === 'اول' ? 'أول' : g;
    const secToken = elemMatch[2];
    const num = /^\d+$/.test(secToken) ? secToken : suffixMap[secToken] || secToken;
    return `${gradeWord}${num}`;
  }

  // Generic cleanup: attach trailing digit directly to word (e.g. 'فصل 1' or 'فصل/1' -> 'فصل1')
  return s.replace(/(?:\s*[/\-–—]\s*|\s+)(\d+)$/, '$1');
}

function formatTeachingClassesList(raw: string): string {
  const cleaned = cleanString(raw, 400);
  if (!cleaned) return '';
  return cleaned
    .split(/[،,]+/)
    .map((part) => formatClassSectionWordDigit(part))
    .filter(Boolean)
    .join('، ');
}

const DEFAULT_SCHOOL_TEACHERS: TeacherRecord[] = [
  {
    id: 'tch-1',
    name: 'علي محمد الشهري',
    phone: '0552090739',
    specialty: 'مدى الحياة',
    teachingClasses:
      'أول متوسط1، أول متوسط2، أول متوسط3، ثاني متوسط1، ثاني متوسط2، ثالث متوسط1، ثالث متوسط2',
  },
  {
    id: 'tch-2',
    name: 'محمد عبدالله البلوي',
    phone: '0550699045',
    specialty: 'مدى الحياة',
    teachingClasses: 'رابع1، رابع2، خامس1، خامس2، سادس1، سادس2',
  },
  {
    id: 'tch-3',
    name: 'محمد بن حسين القرافي',
    phone: '0504350520',
    specialty: 'الاجتماعيات',
    teachingClasses: 'رابع1، رابع2، خامس1، خامس2، سادس1، سادس2',
  },
  {
    id: 'tch-4',
    name: 'محمد سعد الجهني',
    phone: '0504390294',
    specialty: 'الاجتماعيات',
    teachingClasses:
      'أول متوسط1، أول متوسط2، أول متوسط3، ثاني متوسط1، ثاني متوسط2، ثالث متوسط1، ثالث متوسط2',
  },
  {
    id: 'tch-5',
    name: 'سالم حسن الشهري',
    phone: '0555365759',
    specialty: 'الإسلامية',
  },
  {
    id: 'tch-6',
    name: 'سلطان عطاالله العنزي',
    phone: '0503384380',
    specialty: 'الإسلامية',
    teachingClasses: 'رابع1، رابع2',
  },
  {
    id: 'tch-7',
    name: 'عثمان محمد اليوسف',
    phone: '0555121415',
    specialty: 'الإسلامية',
  },
  {
    id: 'tch-8',
    name: 'محمد جميل حريب',
    phone: '0556007215',
    specialty: 'الإسلامية',
  },
  {
    id: 'tch-9',
    name: 'ابراهيم عطيةالله المولد',
    phone: '0554681567',
    specialty: 'الإنجليزية',
    teachingClasses: 'رابع1، رابع2، خامس1، خامس2',
  },
  {
    id: 'tch-10',
    name: 'حسن خلف المعلوي',
    phone: '0531307133',
    specialty: 'الإنجليزية',
    teachingClasses: 'سادس1، سادس2، أول متوسط1',
  },
  {
    id: 'tch-11',
    name: 'طارق بن جزاء العمري',
    phone: '0545466122',
    specialty: 'الإنجليزية',
    teachingClasses: 'ثاني متوسط2، ثالث متوسط1، ثالث متوسط2',
  },
  {
    id: 'tch-12',
    name: 'محمد بن عبيدالله الرويثي',
    phone: '0569560430',
    specialty: 'الإنجليزية',
    teachingClasses: 'أول متوسط2، أول متوسط3، ثاني متوسط1',
  },
  {
    id: 'tch-13',
    name: 'عبدالله محمد اللهيبي',
    phone: '0532658442',
    specialty: 'البدنية',
    teachingClasses: 'رابع1، رابع2، خامس1، خامس2، سادس1، سادس2',
  },
  {
    id: 'tch-14',
    name: 'موسى بن محمد البنجابي',
    phone: '0545558719',
    specialty: 'البدنية',
    teachingClasses:
      'أول متوسط1، أول متوسط2، أول متوسط3، ثاني متوسط1، ثاني متوسط2، ثالث متوسط1، ثالث متوسط2',
  },
  {
    id: 'tch-15',
    name: 'اسعد محمد العباسي',
    phone: '0564565006',
    specialty: 'التفكير الناقد',
  },
  {
    id: 'tch-16',
    name: 'رامي محمد غنيم',
    phone: '0557770807',
    specialty: 'الرقمية',
    teachingClasses: 'رابع1، رابع2، خامس1، خامس2، سادس1، سادس2',
  },
  {
    id: 'tch-17',
    name: 'عبدالرحمن علي الفيفي',
    phone: '0547775250',
    specialty: 'الرقمية',
    teachingClasses:
      'أول متوسط1، أول متوسط2، أول متوسط3، ثاني متوسط1، ثاني متوسط2، ثالث متوسط1، ثالث متوسط2',
  },
  {
    id: 'tch-18',
    name: 'بندر عبدالهادي الغامدي',
    phone: '0598768787',
    specialty: 'الرياضيات',
    teachingClasses: 'خامس1، خامس2',
  },
  {
    id: 'tch-19',
    name: 'عبدالله مطر الزهراني',
    phone: '0556197874',
    specialty: 'الرياضيات',
    teachingClasses: 'ثاني متوسط1، ثاني متوسط2',
  },
  {
    id: 'tch-20',
    name: 'ماجد عطاالله الذبياني',
    phone: '0555594070',
    specialty: 'الرياضيات',
    teachingClasses: 'أول متوسط1، أول متوسط2',
  },
  {
    id: 'tch-21',
    name: 'محمد بن نافع العوفي',
    phone: '0541165411',
    specialty: 'الرياضيات',
    teachingClasses: 'سادس1، سادس2، أول متوسط3',
  },
  {
    id: 'tch-22',
    name: 'محمد جاري الشمراني',
    phone: '0532277225',
    specialty: 'الرياضيات',
    teachingClasses: 'ثالث متوسط1، ثالث متوسط2',
  },
  {
    id: 'tch-23',
    name: 'نايف عبدالمحسن اللهيبي',
    phone: '0555354233',
    specialty: 'الرياضيات',
    teachingClasses: 'رابع1، رابع2',
  },
  {
    id: 'tch-24',
    name: 'نايف عمر السالمي',
    phone: '0549886609',
    specialty: 'الرياضيات',
  },
  {
    id: 'tch-25',
    name: 'ابراهيم سليمان مسرحي',
    phone: '0534730930',
    specialty: 'العربية',
    teachingClasses: 'أول متوسط1، أول متوسط2، أول متوسط3، ثاني متوسط1',
  },
  {
    id: 'tch-26',
    name: 'احمد سنان الاسمري',
    phone: '0540056588',
    specialty: 'العربية',
    teachingClasses: 'خامس2، سادس1، سادس2',
  },
  {
    id: 'tch-27',
    name: 'نايف سعد السلمي',
    phone: '0555684586',
    specialty: 'العربية',
    teachingClasses: 'رابع1، رابع2، خامس1',
  },
  {
    id: 'tch-28',
    name: 'هيثم لافي الصاعدي',
    phone: '0542535750',
    specialty: 'العربية',
    teachingClasses: 'ثاني متوسط2، ثالث متوسط1، ثالث متوسط2',
  },
  {
    id: 'tch-29',
    name: 'صالح عبدالرحمن العصماني',
    phone: '0504392115',
    specialty: 'العلوم',
    teachingClasses: 'سادس1، سادس2',
  },
  {
    id: 'tch-30',
    name: 'عبدالله احمد دغار',
    phone: '0542360871',
    specialty: 'العلوم',
    teachingClasses: 'ثاني متوسط2، ثالث متوسط1، ثالث متوسط2',
  },
  {
    id: 'tch-31',
    name: 'محمد بن موسى الربعي',
    phone: '0551253024',
    specialty: 'العلوم',
    teachingClasses: 'أول متوسط2، أول متوسط3، ثاني متوسط1',
  },
  {
    id: 'tch-32',
    name: 'محمد لافي اللهيبي',
    phone: '0502399209',
    specialty: 'العلوم',
    teachingClasses: 'رابع1، رابع2',
  },
  {
    id: 'tch-33',
    name: 'عبدالعزيز محمد اللقماني',
    phone: '0547497779',
    specialty: 'العلوم',
    teachingClasses: 'خامس1، خامس2، أول متوسط1',
  },
  {
    id: 'tch-34',
    name: 'أحمد محمد الجهني',
    phone: '0542650050',
    specialty: 'الفنية',
    teachingClasses: 'رابع1، رابع2، خامس1، خامس2، سادس1، سادس2',
  },
  {
    id: 'tch-35',
    name: 'عاصم حسن كابلي',
    phone: '0553342833',
    specialty: 'الفنية',
    teachingClasses:
      'أول متوسط1، أول متوسط2، أول متوسط3، ثاني متوسط1، ثاني متوسط2، ثالث متوسط1، ثالث متوسط2',
  },
  {
    id: 'tch-36',
    name: 'سفر بن حسين الشمراني',
    phone: '0594347879',
    specialty: 'مهارات حياتية',
  },
];

function cloneDefaultTeachers(): TeacherRecord[] {
  return DEFAULT_SCHOOL_TEACHERS.map((t) => ({ ...t }));
}

function createInitialState(): ControlRoomState {
  const now = Date.now();
  const teachers: TeacherRecord[] = cloneDefaultTeachers();
  const baseCommittees: Omit<Committee, 'students'>[] = [
    { id: 'com-1', number: 1, name: 'لجنة 1', room: '', floor: '', proctorName: teachers[0].name, subject: 'الرياضيات', stageId: 'stage-elementary', studentCount: 16 },
    { id: 'com-2', number: 2, name: 'لجنة 2', room: '', floor: '', proctorName: teachers[1].name, subject: 'الرياضيات', stageId: 'stage-elementary', studentCount: 16 },
    { id: 'com-3', number: 3, name: 'لجنة 3', room: '', floor: '', proctorName: teachers[2].name, subject: 'العلوم', stageId: 'stage-elementary', studentCount: 15 },
    { id: 'com-4', number: 4, name: 'لجنة 4', room: '', floor: '', proctorName: teachers[3].name, subject: 'العلوم', stageId: 'stage-elementary', studentCount: 15 },
    { id: 'com-5', number: 5, name: 'لجنة 5', room: '', floor: '', proctorName: teachers[4].name, subject: 'اللغة العربية', stageId: 'stage-elementary', studentCount: 16 },
    { id: 'com-6', number: 6, name: 'لجنة 6', room: '', floor: '', proctorName: teachers[5].name, subject: 'اللغة العربية', stageId: 'stage-elementary', studentCount: 16 },
    { id: 'com-7', number: 7, name: 'لجنة 7', room: '', floor: '', proctorName: teachers[6].name, subject: 'الرياضيات', stageId: 'stage-middle', studentCount: 18 },
    { id: 'com-8', number: 8, name: 'لجنة 8', room: '', floor: '', proctorName: teachers[7].name, subject: 'الرياضيات', stageId: 'stage-middle', studentCount: 16 },
    { id: 'com-9', number: 9, name: 'لجنة 9', room: '', floor: '', proctorName: teachers[8].name, subject: 'اللغة الإنجليزية', stageId: 'stage-middle', studentCount: 15 },
    { id: 'com-10', number: 10, name: 'لجنة 10', room: '', floor: '', proctorName: teachers[9].name, subject: 'اللغة الإنجليزية', stageId: 'stage-middle', studentCount: 15 },
    { id: 'com-11', number: 11, name: 'لجنة 11', room: '', floor: '', proctorName: teachers[10].name, subject: 'اللغة العربية', stageId: 'stage-middle', studentCount: 20 },
    { id: 'com-12', number: 12, name: 'لجنة 12', room: '', floor: '', proctorName: teachers[11].name, subject: 'العلوم', stageId: 'stage-middle', studentCount: 14 },
  ];

  const committees: Committee[] = baseCommittees.map((c) => {
    const students = generateRoster(c.id, c.number, c.studentCount, c.stageId);
    if (c.id === 'com-1') {
      students.forEach((s) => {
        s.status = AttendanceStatus.PRESENT;
      });
      return { ...c, students, attendanceSubmittedAt: new Date(now - 900_000).toISOString() };
    }
    if (c.id === 'com-2') {
      students.forEach((s, idx) => {
        s.status = idx === 7 ? AttendanceStatus.ABSENT : AttendanceStatus.PRESENT;
      });
      return { ...c, students, attendanceSubmittedAt: new Date(now - 1_500_000).toISOString() };
    }
    return { ...c, students };
  });

  // Assign initial committees to the first 12 teachers
  for (let i = 0; i < committees.length && i < teachers.length; i++) {
    teachers[i].assignedCommitteeId = committees[i].id;
  }

  const requests: CommitteeRequest[] = [
    {
      id: 'req-seed-1',
      committeeId: 'com-3',
      type: RequestType.EMERGENCY_EXIT,
      status: RequestStatus.PENDING,
      studentName: committees[2].students[4]?.name ?? 'يوسف بندر السالم',
      seatNumber: '05',
      items: ['حالة صحية / إعياء'],
      notes: 'يشعر بدوار خفيف ويحتاج مرافقة للعيادة المدرسية',
      createdAt: new Date(now - 95_000).toISOString(),
    },
    {
      id: 'req-seed-2',
      committeeId: 'com-7',
      type: RequestType.URGENT_ATTENDANCE,
      status: RequestStatus.PENDING,
      items: ['مشكلة في أوراق الاختبار'],
      notes: 'نرجو حضور مشرف الدور فوراً لوجود نقص في نسخة اختبار',
      createdAt: new Date(now - 180_000).toISOString(),
    },
    {
      id: 'req-seed-3',
      committeeId: 'com-2',
      type: RequestType.ABSENCE,
      status: RequestStatus.RESOLVED,
      studentName: committees[1].students[7]?.name ?? 'عمر فيصل الرشيد',
      seatNumber: '08',
      guardianPhone: committees[1].students[7]?.guardianPhone,
      notes: 'لم يحضر الطالب بعد مرور 20 دقيقة من بدء الاختبار',
      createdAt: new Date(now - 1_600_000).toISOString(),
      acknowledgedAt: new Date(now - 1_540_000).toISOString(),
      resolvedAt: new Date(now - 1_400_000).toISOString(),
      handledBy: 'رئيس الكنترول',
    },
    {
      id: 'req-seed-4',
      committeeId: 'com-11',
      type: RequestType.SUPPLIES,
      status: RequestStatus.RESOLVED,
      items: ['ورقة إجابة إضافية'],
      notes: 'تم تسليم 3 أوراق إجابة إضافية للملاحظ',
      createdAt: new Date(now - 2_400_000).toISOString(),
      acknowledgedAt: new Date(now - 2_320_000).toISOString(),
      resolvedAt: new Date(now - 2_180_000).toISOString(),
      handledBy: 'مشرف الدور الأرضي',
    },
  ];

  const initialStages = cloneDefaultStages();
  const session: ExamSession = {
    title: 'اختبارات نهاية الفصل الدراسي',
    period: 'الفترة الأولى',
    dateLabel: new Date().toLocaleDateString('ar-SA-u-nu-latn', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }),
    durationMinutes: 120,
    timerRunning: true,
    timerStartedAt: new Date(now).toISOString(),
    remainingSeconds: 84 * 60,
    activeDayId: 'auto',
    weekStartDate: getDefaultSundayIso(),
    activeStageId: initialStages[0].id,
    stages: initialStages,
    morningBlocks: initialStages[0].morningBlocks,
    scheduleDays: initialStages[0].scheduleDays,
    simulationTime: null,
    simulationStartedAt: null,
  };

  const paperClasses = buildDefaultPaperClasses(initialStages, teachers);
  return { session, committees, requests, teachers, paperClasses, paperTracking: {} };
}

function buildDefaultPaperClasses(
  stages: StageSchedule[],
  _teachers: TeacherRecord[]
): Record<string, PaperClassSection[]> {
  const map: Record<string, PaperClassSection[]> = {};

  for (const stage of stages) {
    let classNames: string[];
    if (stage.id === 'stage-elementary' || stage.name.includes('الابتدائ')) {
      classNames = ['رابع1', 'رابع2', 'خامس1', 'خامس2', 'سادس1', 'سادس2'];
    } else if (stage.id === 'stage-middle' || stage.name.includes('المتوسط')) {
      classNames = [
        'أول متوسط1',
        'أول متوسط2',
        'أول متوسط3',
        'ثاني متوسط1',
        'ثاني متوسط2',
        'ثالث متوسط1',
        'ثالث متوسط2',
      ];
    } else {
      classNames = ['فصل1', 'فصل2', 'فصل3'];
    }

    map[stage.id] = classNames.map((name, idx) => ({
      id: `${stage.id}-cls-${idx + 1}`,
      stageId: stage.id,
      name,
      teacherName: '',
    }));
  }

  return map;
}

function getDefaultSundayIso(): string {
  const d = new Date();
  d.setDate(d.getDate() - d.getDay());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function cleanDateIso(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function cloneDefaultStages(): StageSchedule[] {
  return DEFAULT_STAGE_SCHEDULES.map((st) => ({
    id: st.id,
    name: st.name,
    morningBlocks: st.morningBlocks.map((b) => ({ ...b })),
    scheduleDays: st.scheduleDays.map((d) => ({
      ...d,
      period1: { ...d.period1 },
      period2: { ...d.period2 },
    })),
  }));
}

function hydrateState(state: ControlRoomState): ControlRoomState {
  let mutated = false;

  let session = state.session;
  const hasValidStages = Array.isArray(session.stages) && session.stages.length > 0;
  if (
    !hasValidStages ||
    !session.activeStageId ||
    !session.weekStartDate ||
    !Array.isArray(session.morningBlocks) ||
    session.morningBlocks.length === 0 ||
    !Array.isArray(session.scheduleDays) ||
    session.scheduleDays.length === 0 ||
    session.activeDayId === undefined
  ) {
    mutated = true;
    const savedMorning =
      Array.isArray(session.morningBlocks) && session.morningBlocks.length > 0
        ? session.morningBlocks
        : DEFAULT_MORNING_BLOCKS;
    const savedDays =
      Array.isArray(session.scheduleDays) && session.scheduleDays.length > 0
        ? session.scheduleDays
        : DEFAULT_EXAM_DAYS;

    const stages = hasValidStages
      ? session.stages
      : cloneDefaultStages().map((st, idx) =>
          idx === 0
            ? {
                ...st,
                morningBlocks: savedMorning,
                scheduleDays: savedDays,
              }
            : st
        );

    const activeStage =
      stages.find((s) => s.id === session.activeStageId) ?? stages[0];

    session = {
      ...session,
      activeDayId: session.activeDayId || 'auto',
      weekStartDate: cleanDateIso(session.weekStartDate) ?? getDefaultSundayIso(),
      activeStageId: activeStage.id,
      stages,
      morningBlocks: activeStage.morningBlocks,
      scheduleDays: activeStage.scheduleDays,
      simulationTime: session.simulationTime ?? null,
      simulationStartedAt: session.simulationStartedAt ?? null,
    };
  }

  const validStageIds = new Set(session.stages.map((s) => s.id));
  const hasElementaryAndMiddle =
    validStageIds.has('stage-elementary') && validStageIds.has('stage-middle');

  const committees = state.committees.map((c) => {
    let nextC = c;
    if (!nextC.stageId || !validStageIds.has(nextC.stageId)) {
      mutated = true;
      const inferredStageId = hasElementaryAndMiddle
        ? nextC.number <= 6
          ? 'stage-elementary'
          : 'stage-middle'
        : session.activeStageId;
      nextC = {
        ...nextC,
        stageId: inferredStageId,
      };
    }
    if (!Array.isArray(nextC.students) || nextC.students.length === 0) {
      mutated = true;
      const targetCount = Math.max(10, Math.min(30, nextC.studentCount || 16));
      nextC = {
        ...nextC,
        students: generateRoster(nextC.id, nextC.number, targetCount, nextC.stageId),
      };
    } else if (nextC.students.some((s) => !s.guardianPhone || !s.grade)) {
      mutated = true;
      nextC = {
        ...nextC,
        students: nextC.students.map((s, idx) => {
          const defaults = inferDefaultStudentGradeSection(nextC.stageId, nextC.number, idx);
          return {
            ...s,
            guardianPhone: s.guardianPhone || generateStudentPhone(nextC.number, idx),
            grade: s.grade || defaults.grade,
            section: s.section || defaults.section,
          };
        }),
      };
    }
    return nextC;
  });

  let teachers = state.teachers;
  const hasOnlyLegacyTeachers =
    Array.isArray(teachers) &&
    teachers.length > 0 &&
    teachers.every((t) => LEGACY_DEFAULT_TEACHER_NAMES.has((t.name || '').trim()));

  if (!Array.isArray(teachers) || hasOnlyLegacyTeachers) {
    mutated = true;
    teachers = cloneDefaultTeachers();
    for (let i = 0; i < committees.length && i < teachers.length; i++) {
      teachers[i].assignedCommitteeId = committees[i].id;
    }
  }

  // Normalize all teachers' teachingClasses to word+digit format (e.g. رابع1، أول متوسط1)
  teachers = teachers.map((t) => {
    if (!t.teachingClasses) return t;
    const formatted = formatTeachingClassesList(t.teachingClasses);
    if (formatted !== t.teachingClasses) {
      mutated = true;
      return { ...t, teachingClasses: formatted };
    }
    return t;
  });

  // Replace any legacy placeholder proctor names on committees with real teachers
  const migratedCommittees = committees.map((c, idx) => {
    if (LEGACY_DEFAULT_TEACHER_NAMES.has((c.proctorName || '').trim()) && teachers.length > 0) {
      mutated = true;
      return {
        ...c,
        proctorName: teachers[idx % teachers.length].name,
      };
    }
    return c;
  });

  const defaultPaperClasses = buildDefaultPaperClasses(session.stages, teachers);
  const existingPaperClasses =
    state.paperClasses && typeof state.paperClasses === 'object' ? { ...state.paperClasses } : {};
  for (const st of session.stages) {
    if (!Array.isArray(existingPaperClasses[st.id])) {
      existingPaperClasses[st.id] = defaultPaperClasses[st.id] ?? [];
      mutated = true;
    } else {
      // Clear legacy placeholder teacher names and normalize class names to word+digit format
      let list = existingPaperClasses[st.id].map((cls) => {
        let nextCls = cls;
        const formattedName = formatClassSectionWordDigit(cls.name);
        if (formattedName && formattedName !== cls.name) {
          mutated = true;
          nextCls = { ...nextCls, name: formattedName };
        }
        if (nextCls.teacherName && LEGACY_DEFAULT_TEACHER_NAMES.has(nextCls.teacherName.trim())) {
          mutated = true;
          nextCls = { ...nextCls, teacherName: '' };
        }
        return nextCls;
      });
      // Ensure أول متوسط3 exists alongside default أول متوسط1/2
      if (
        st.id === 'stage-middle' &&
        list.some((c) => c.name === 'أول متوسط2') &&
        !list.some((c) => c.name === 'أول متوسط3' || c.name === 'أول3')
      ) {
        const idxB = list.findIndex((c) => c.name === 'أول متوسط2');
        list = [
          ...list.slice(0, idxB + 1),
          {
            id: `${st.id}-cls-first-c`,
            stageId: st.id,
            name: 'أول متوسط3',
            teacherName: '',
          },
          ...list.slice(idxB + 1),
        ];
        mutated = true;
      }
      existingPaperClasses[st.id] = list;
    }
  }

  let hydrated: ControlRoomState = {
    ...state,
    session,
    committees: migratedCommittees,
    teachers,
    paperClasses: existingPaperClasses,
    paperTracking: state.paperTracking ?? {},
  };
  const serialized = JSON.stringify(hydrated);
  if (/[٠-٩۰-۹]/.test(serialized)) {
    hydrated = JSON.parse(normalizeArabicDigits(serialized)) as ControlRoomState;
    mutated = true;
  }
  if (mutated) {
    saveState(hydrated);
  }
  return hydrated;
}

function loadState(): ControlRoomState {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as ControlRoomState;
      if (parsed && Array.isArray(parsed.committees) && Array.isArray(parsed.requests) && parsed.session) {
        return hydrateState(parsed);
      }
    }
  } catch (err) {
    console.error('Failed to read saved control state, creating fresh state:', err);
  }
  const initial = createInitialState();
  saveState(initial);
  return initial;
}

function saveState(state: ControlRoomState): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to persist control state:', err);
  }
}

function cleanString(value: unknown, maxLen = 200): string {
  if (typeof value !== 'string') return '';
  return normalizeArabicDigits(value).trim().slice(0, maxLen);
}

function cleanTime(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    const [h, m, s] = trimmed.split(':');
    const hh = String(Math.min(23, Math.max(0, Number(h)))).padStart(2, '0');
    const mm = String(Math.min(59, Math.max(0, Number(m)))).padStart(2, '0');
    if (s !== undefined) {
      const ss = String(Math.min(59, Math.max(0, Number(s)))).padStart(2, '0');
      return `${hh}:${mm}:${ss}`;
    }
    return `${hh}:${mm}`;
  }
  return fallback;
}

function cleanStringArray(value: unknown, maxItems = 10): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((s) => s.trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, maxItems);
}

function sanitizeMorningBlocks(raw: unknown, fallback: MorningBlock[]): MorningBlock[] {
  if (!Array.isArray(raw) || raw.length === 0) return fallback;
  return raw.slice(0, 8).map((item, idx) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const def = fallback[idx] ?? { id: `block-${idx}`, label: `فترة ${idx + 1}`, startTime: '07:15', endTime: '07:30' };
    return {
      id: cleanString(obj.id, 40) || def.id,
      label: cleanString(obj.label, 60) || def.label,
      startTime: cleanTime(obj.startTime, def.startTime),
      endTime: cleanTime(obj.endTime, def.endTime),
    };
  });
}

function sanitizeScheduleDays(raw: unknown, fallback: ExamDaySchedule[]): ExamDaySchedule[] {
  if (!Array.isArray(raw) || raw.length === 0) return fallback;
  return raw.slice(0, 7).map((item, idx) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const def = fallback[idx] ?? DEFAULT_EXAM_DAYS[idx % DEFAULT_EXAM_DAYS.length];
    const p1Raw = (obj.period1 && typeof obj.period1 === 'object' ? obj.period1 : {}) as Record<string, unknown>;
    const p2Raw = (obj.period2 && typeof obj.period2 === 'object' ? obj.period2 : {}) as Record<string, unknown>;
    const p1Start = cleanTime(p1Raw.startTime, def.period1.startTime);
    const p1End = cleanTime(p1Raw.endTime, def.period1.endTime);
    const p2Start = cleanTime(p2Raw.startTime, def.period2.startTime);
    const p2End = cleanTime(p2Raw.endTime, def.period2.endTime);

    return {
      id: cleanString(obj.id, 30) || def.id,
      weekdayIndex:
        typeof obj.weekdayIndex === 'number' && Number.isFinite(obj.weekdayIndex)
          ? Math.max(0, Math.min(6, Math.floor(obj.weekdayIndex)))
          : def.weekdayIndex,
      dayName: cleanString(obj.dayName, 40) || def.dayName,
      dateLabel: cleanString(obj.dateLabel, 60) || def.dateLabel,
      closed: typeof obj.closed === 'boolean' ? obj.closed : false,
      period1: {
        subject: cleanString(p1Raw.subject, 80) || def.period1.subject,
        startTime: p1Start,
        endTime: p1End,
        enabled: typeof p1Raw.enabled === 'boolean' ? p1Raw.enabled : true,
      },
      breakStart: cleanTime(obj.breakStart, p1End),
      breakEnd: cleanTime(obj.breakEnd, p2Start),
      period2: {
        subject: cleanString(p2Raw.subject, 80) || def.period2.subject,
        startTime: p2Start,
        endTime: p2End,
        enabled: typeof p2Raw.enabled === 'boolean' ? p2Raw.enabled : def.period2.enabled,
      },
    };
  });
}

function sanitizeStages(raw: unknown, fallback: StageSchedule[]): StageSchedule[] {
  if (!Array.isArray(raw) || raw.length === 0) return fallback;
  const usedIds = new Set<string>();
  const cleaned: StageSchedule[] = [];

  for (let idx = 0; idx < Math.min(10, raw.length); idx++) {
    const item = raw[idx];
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const fallbackStage = fallback[idx] ?? fallback[0] ?? DEFAULT_STAGE_SCHEDULES[0];
    let id = cleanString(obj.id, 48) || `stage-${idx + 1}`;
    if (usedIds.has(id)) {
      id = `${id}-${idx + 1}`;
    }
    usedIds.add(id);

    const name = cleanString(obj.name, 60) || fallbackStage.name || `المرحلة ${idx + 1}`;
    cleaned.push({
      id,
      name,
      morningBlocks: sanitizeMorningBlocks(obj.morningBlocks, fallbackStage.morningBlocks),
      scheduleDays: sanitizeScheduleDays(obj.scheduleDays, fallbackStage.scheduleDays),
    });
  }

  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeDuty(raw: unknown): CommitteeProctorDuty {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    proctor: cleanString(obj.proctor, 100),
    reserve1: cleanString(obj.reserve1, 100),
    reserve2: cleanString(obj.reserve2, 100),
  };
}

function sanitizeCommitteeDutyMap(raw: unknown): Record<string, CommitteeProctorDuty> {
  const result: Record<string, CommitteeProctorDuty> = {};
  if (!raw || typeof raw !== 'object') return result;
  const entries = Object.entries(raw as Record<string, unknown>).slice(0, 120);
  for (const [committeeId, dutyRaw] of entries) {
    const cid = cleanString(committeeId, 64);
    if (!cid) continue;
    const duty = sanitizeDuty(dutyRaw);
    if (duty.proctor || duty.reserve1 || duty.reserve2) {
      result[cid] = duty;
    }
  }
  return result;
}

function sanitizeBreakSupervisors(raw: unknown, legacyDutyRaw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from({ length: 5 }, (_, idx) => cleanString(raw[idx], 100));
  }
  if (legacyDutyRaw && typeof legacyDutyRaw === 'object') {
    const legacy = sanitizeDuty(legacyDutyRaw);
    return [legacy.proctor, legacy.reserve1, legacy.reserve2, '', ''];
  }
  return ['', '', '', '', ''];
}

function sanitizeProctorSchedule(raw: unknown): ProctorScheduleTable {
  const table: ProctorScheduleTable = {};
  if (!raw || typeof raw !== 'object') return table;

  const dayEntries = Object.entries(raw as Record<string, unknown>).slice(0, 7);
  for (const [dayKey, stagesRaw] of dayEntries) {
    const dayId = cleanString(dayKey, 32);
    if (!dayId || !stagesRaw || typeof stagesRaw !== 'object') continue;
    const stageMap: Record<string, StageDayProctorSchedule> = {};
    const stageEntries = Object.entries(stagesRaw as Record<string, unknown>).slice(0, 10);
    for (const [stageKey, stageScheduleRaw] of stageEntries) {
      const stageId = cleanString(stageKey, 48);
      if (!stageId || !stageScheduleRaw || typeof stageScheduleRaw !== 'object') continue;
      const obj = stageScheduleRaw as Record<string, unknown>;
      stageMap[stageId] = {
        period1: sanitizeCommitteeDutyMap(obj.period1),
        breakSupervisors: sanitizeBreakSupervisors(obj.breakSupervisors, obj.breakDuty),
        period2: sanitizeCommitteeDutyMap(obj.period2),
      };
    }
    table[dayId] = stageMap;
  }

  return table;
}

function detectStageIdFromGrade(
  grade: string | undefined,
  stages: StageSchedule[],
  fallbackStageId: string
): string {
  if (!grade) return fallbackStageId;
  const g = normalizeArabicDigits(grade.trim());
  if (!g) return fallbackStageId;

  if (
    /^0?[456]30$/.test(g) ||
    g.includes('ابتدائ') ||
    g.includes('رابع') ||
    g.includes('خامس') ||
    g.includes('سادس') ||
    /^0?[456]$/.test(g)
  ) {
    const elem = stages.find((s) => s.id === 'stage-elementary' || s.name.includes('ابتدائ'));
    if (elem) return elem.id;
  }
  if (/^0?[789]30$/.test(g) || g.includes('متوسط') || /^0?[789]$/.test(g) || /^0?[123]$/.test(g)) {
    const mid = stages.find((s) => s.id === 'stage-middle' || s.name.includes('متوسط'));
    if (mid) return mid.id;
  }
  if (g.includes('ثانوي')) {
    const high = stages.find((s) => s.name.includes('ثانوي'));
    if (high) return high.id;
  }
  const direct = stages.find((s) => {
    const keyword = s.name.replace('المرحلة', '').trim();
    return keyword.length >= 3 && g.includes(keyword);
  });
  return direct?.id ?? fallbackStageId;
}

function normalizeArabicDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

function getStageSubjectForSession(session: ExamSession, stageId?: string): string {
  const stage =
    session.stages.find((s) => s.id === stageId) ??
    session.stages.find((s) => s.id === session.activeStageId) ??
    session.stages[0];
  const days = stage?.scheduleDays ?? session.scheduleDays ?? DEFAULT_EXAM_DAYS;
  let day = days[0];
  if (session.activeDayId && session.activeDayId !== 'auto') {
    const exact = days.find((d) => d.id === session.activeDayId);
    if (exact) day = exact;
  } else {
    const weekday = new Date().getDay();
    const matched = days.find((d) => d.weekdayIndex === weekday);
    if (matched) day = matched;
  }
  if (day?.closed) return 'بدون اختبار';
  return day?.period1?.subject || 'الاختبار العام';
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  let state = loadState();

  function broadcast(event: ServerEvent) {
    const message = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  }

  wss.on('connection', (ws) => {
    const initEvent: ServerEvent = { event: 'state:init', payload: state };
    ws.send(JSON.stringify(initEvent));
  });

  // REST API Routes
  app.get('/api/state', (_req, res) => {
    res.json(state);
  });

  app.get('/api/state/migration-status', (_req, res) => {
    res.json({ migrated: fs.existsSync(CLOUD_MIGRATED_FILE) });
  });

  app.post('/api/state/migrate-from-cloud', (req, res) => {
    if (fs.existsSync(CLOUD_MIGRATED_FILE)) {
      return res.json({ alreadyMigrated: true, state });
    }
    const body = req.body ?? {};
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ error: 'بيانات غير صالحة' });
    }

    const incomingCommittees = Array.isArray(body.committees) ? body.committees.slice(0, 100) : null;
    const incomingTeachers = Array.isArray(body.teachers) ? body.teachers.slice(0, 200) : null;
    const incomingRequests = Array.isArray(body.requests) ? body.requests.slice(0, 300) : null;

    if (body.session && typeof body.session === 'object') {
      state.session = {
        ...state.session,
        ...body.session,
        stages: Array.isArray(body.session.stages)
          ? sanitizeStages(body.session.stages, state.session.stages)
          : state.session.stages,
      };
    }

    if (incomingCommittees && incomingCommittees.length > 0) {
      state.committees = incomingCommittees
        .filter((c: unknown): c is Committee => Boolean(c && typeof c === 'object'))
        .map((c: Committee, idx: number) => ({
          id: cleanString(c.id, 64) || `com-${idx + 1}`,
          number: Number.isFinite(Number(c.number)) && Number(c.number) > 0 ? Math.floor(Number(c.number)) : idx + 1,
          name: cleanString(c.name, 100) || `لجنة ${idx + 1}`,
          room: cleanString(c.room, 100),
          floor: cleanString(c.floor, 80),
          proctorName: cleanString(c.proctorName, 120) || 'مشرف اللجنة',
          subject: cleanString(c.subject, 120) || 'الاختبار العام',
          stageId: cleanString(c.stageId, 64) || state.session.activeStageId,
          studentCount: Array.isArray(c.students) ? c.students.length : Math.max(0, Number(c.studentCount) || 0),
          students: Array.isArray(c.students) ? c.students.slice(0, 200) : [],
          attendanceSubmittedAt: c.attendanceSubmittedAt ?? undefined,
          papersReceivedAt: c.papersReceivedAt ?? null,
          papersReturnedAt: c.papersReturnedAt ?? null,
        }))
        .sort((a: Committee, b: Committee) => a.number - b.number);
    }

    if (incomingTeachers && incomingTeachers.length > 0) {
      state.teachers = incomingTeachers
        .filter((t: unknown): t is TeacherRecord => Boolean(t && typeof t === 'object' && cleanString((t as TeacherRecord).name, 120)))
        .map((t: TeacherRecord, idx: number) => ({
          id: cleanString(t.id, 64) || `tch-${idx + 1}`,
          name: cleanString(t.name, 120),
          specialty: cleanString(t.specialty, 100) || undefined,
          phone: cleanString(t.phone, 32) || undefined,
          teachingClasses: cleanString(t.teachingClasses, 300) || undefined,
          assignedCommitteeId: cleanString(t.assignedCommitteeId, 128) || undefined,
        }));
    }

    if (incomingRequests) {
      state.requests = incomingRequests.filter((r: unknown): r is CommitteeRequest =>
        Boolean(r && typeof r === 'object' && cleanString((r as CommitteeRequest).id, 64))
      );
    }

    if (body.paperClasses && typeof body.paperClasses === 'object') {
      state.paperClasses = body.paperClasses as Record<string, PaperClassSection[]>;
    }

    if (body.paperTracking && typeof body.paperTracking === 'object') {
      state.paperTracking = body.paperTracking as PaperTrackingMap;
    }

    saveState(state);
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(CLOUD_MIGRATED_FILE, new Date().toISOString(), 'utf8');
    } catch {
      // ignore sentinel write error
    }
    broadcast({ event: 'state:init', payload: state });
    return res.json({ migrated: true, state });
  });

  app.post('/api/requests', (req, res) => {
    const { committeeId, type, studentName, seatNumber, guardianPhone, items, notes } = req.body ?? {};
    const cid = cleanString(committeeId, 64);
    const committee = state.committees.find((c) => c.id === cid);
    if (!committee) {
      return res.status(400).json({ error: 'اللجنة المحددة غير موجودة' });
    }
    if (typeof type !== 'string' || !VALID_REQUEST_TYPES.has(type)) {
      return res.status(400).json({ error: 'نوع الطلب غير صحيح' });
    }

    const cleanedName = cleanString(studentName, 100);
    const cleanedSeat = cleanString(seatNumber, 24);
    let resolvedPhone = cleanString(guardianPhone, 30);
    if (!resolvedPhone && (cleanedName || cleanedSeat)) {
      const matchedStudent = committee.students.find(
        (s) =>
          (cleanedSeat && s.seatNumber === cleanedSeat) ||
          (cleanedName && s.name === cleanedName)
      );
      resolvedPhone = matchedStudent?.guardianPhone ?? '';
    }

    const newRequest: CommitteeRequest = {
      id: `req-${crypto.randomUUID().slice(0, 8)}`,
      committeeId: cid,
      type: type as RequestType,
      status: RequestStatus.PENDING,
      studentName: cleanedName || undefined,
      seatNumber: cleanedSeat || undefined,
      guardianPhone: resolvedPhone || undefined,
      items: cleanStringArray(items),
      notes: cleanString(notes, 300) || undefined,
      createdAt: new Date().toISOString(),
    };

    state.requests = [newRequest, ...state.requests];
    saveState(state);
    broadcast({ event: 'request:created', payload: newRequest });
    return res.status(201).json(newRequest);
  });

  app.patch('/api/requests/:id', (req, res) => {
    const { id } = req.params;
    const { status, handledBy, notes } = req.body ?? {};
    const existing = state.requests.find((r) => r.id === id);
    if (!existing) {
      return res.status(404).json({ error: 'الطلب غير موجود' });
    }
    if (status !== undefined && (typeof status !== 'string' || !VALID_REQUEST_STATUSES.has(status))) {
      return res.status(400).json({ error: 'حالة الطلب غير صالحة' });
    }

    const nowIso = new Date().toISOString();
    const nextStatus = (status as RequestStatus) ?? existing.status;

    const updated: CommitteeRequest = {
      ...existing,
      status: nextStatus,
      handledBy: handledBy !== undefined ? cleanString(handledBy, 80) || existing.handledBy : existing.handledBy,
      notes: notes !== undefined ? cleanString(notes, 300) : existing.notes,
      acknowledgedAt:
        nextStatus === RequestStatus.IN_PROGRESS && !existing.acknowledgedAt
          ? nowIso
          : nextStatus === RequestStatus.RESOLVED && !existing.acknowledgedAt
            ? nowIso
            : existing.acknowledgedAt,
      resolvedAt:
        nextStatus === RequestStatus.RESOLVED
          ? existing.resolvedAt ?? nowIso
          : undefined,
    };

    state.requests = state.requests.map((r) => (r.id === id ? updated : r));
    saveState(state);
    broadcast({ event: 'request:updated', payload: updated });
    return res.json(updated);
  });

  app.delete('/api/requests/:id', (req, res) => {
    const { id } = req.params;
    const exists = state.requests.some((r) => r.id === id);
    if (!exists) {
      return res.status(404).json({ error: 'الطلب غير موجود' });
    }
    state.requests = state.requests.filter((r) => r.id !== id);
    saveState(state);
    broadcast({ event: 'request:deleted', payload: { id } });
    return res.json({ ok: true, id });
  });

  app.post('/api/committees', (req, res) => {
    const { number, name, room, floor, proctorName, subject, stageId, studentCount } = req.body ?? {};
    const parsedNum = Number(number);
    const nextNumber =
      Number.isFinite(parsedNum) && parsedNum > 0
        ? Math.floor(parsedNum)
        : state.committees.reduce((max, c) => Math.max(max, c.number), 0) + 1;

    const parsedStudents = Number(studentCount);
    const finalCount =
      Number.isFinite(parsedStudents) && parsedStudents >= 0
        ? Math.min(80, Math.floor(parsedStudents))
        : 16;

    const cleanedStageId = cleanString(stageId, 48);
    const validStageId =
      cleanedStageId && state.session.stages.some((s) => s.id === cleanedStageId)
        ? cleanedStageId
        : state.session.activeStageId;

    const id = `com-${crypto.randomUUID().slice(0, 8)}`;
    const cleanedSubject = cleanString(subject, 80);
    const resolvedSubject =
      cleanedSubject && cleanedSubject !== 'الاختبار العام'
        ? cleanedSubject
        : getStageSubjectForSession(state.session, validStageId);

    const committee: Committee = {
      id,
      number: nextNumber,
      name: cleanString(name, 60) || `لجنة ${nextNumber}`,
      room: cleanString(room, 60),
      floor: cleanString(floor, 40),
      proctorName: cleanString(proctorName, 80) || 'مشرف اللجنة',
      subject: resolvedSubject,
      stageId: validStageId,
      studentCount: finalCount,
      students: generateRoster(id, nextNumber, finalCount),
    };

    state.committees = [...state.committees, committee].sort((a, b) => a.number - b.number);
    saveState(state);
    broadcast({ event: 'committee:created', payload: committee });
    return res.status(201).json(committee);
  });

  app.patch('/api/committees/:id', (req, res) => {
    const { id } = req.params;
    const existing = state.committees.find((c) => c.id === id);
    if (!existing) {
      return res.status(404).json({ error: 'اللجنة غير موجودة' });
    }
    const { number, name, room, floor, proctorName, subject, stageId, studentCount } = req.body ?? {};
    const parsedNum = number !== undefined ? Number(number) : existing.number;
    const parsedStudents = studentCount !== undefined ? Number(studentCount) : existing.studentCount;
    const nextCount =
      Number.isFinite(parsedStudents) && parsedStudents >= 0
        ? Math.min(80, Math.floor(parsedStudents))
        : existing.studentCount;

    let nextStudents = existing.students;
    if (nextCount > existing.students.length) {
      const extra = generateRoster(existing.id, existing.number, nextCount).slice(existing.students.length);
      nextStudents = [...existing.students, ...extra];
    } else if (nextCount < existing.students.length) {
      nextStudents = existing.students.slice(0, nextCount);
    }

    const cleanedStageId = stageId !== undefined ? cleanString(stageId, 48) : undefined;
    const nextStageId =
      cleanedStageId && state.session.stages.some((s) => s.id === cleanedStageId)
        ? cleanedStageId
        : existing.stageId ?? state.session.activeStageId;
    const stageChanged = nextStageId !== existing.stageId;
    const nextSubject =
      subject !== undefined
        ? cleanString(subject, 80) || getStageSubjectForSession(state.session, nextStageId)
        : stageChanged
          ? getStageSubjectForSession(state.session, nextStageId)
          : existing.subject;

    const updated: Committee = {
      ...existing,
      number: Number.isFinite(parsedNum) && parsedNum > 0 ? Math.floor(parsedNum) : existing.number,
      name: name !== undefined ? cleanString(name, 60) || existing.name : existing.name,
      room: room !== undefined ? cleanString(room, 60) : existing.room,
      floor: floor !== undefined ? cleanString(floor, 40) : existing.floor,
      proctorName: proctorName !== undefined ? cleanString(proctorName, 80) || existing.proctorName : existing.proctorName,
      subject: nextSubject,
      stageId: nextStageId,
      studentCount: nextStudents.length,
      students: nextStudents,
    };

    state.committees = state.committees
      .map((c) => (c.id === id ? updated : c))
      .sort((a, b) => a.number - b.number);
    saveState(state);
    broadcast({ event: 'committee:updated', payload: updated });
    return res.json(updated);
  });

  app.patch('/api/committees/:id/papers', (req, res) => {
    const { id } = req.params;
    const existing = state.committees.find((c) => c.id === id);
    if (!existing) {
      return res.status(404).json({ error: 'اللجنة غير موجودة' });
    }
    const { papersReceivedAt, papersReturnedAt } = req.body ?? {};
    const cleanStamp = (val: unknown, fallback?: string | null): string | null | undefined => {
      if (val === undefined) return fallback;
      if (val === null || val === '') return null;
      return cleanString(val, 40) || null;
    };

    const updated: Committee = {
      ...existing,
      papersReceivedAt: cleanStamp(papersReceivedAt, existing.papersReceivedAt),
      papersReturnedAt: cleanStamp(papersReturnedAt, existing.papersReturnedAt),
    };

    state.committees = state.committees.map((c) => (c.id === id ? updated : c));
    saveState(state);
    broadcast({ event: 'committee:updated', payload: updated });
    return res.json(updated);
  });

  // Bulk Excel Import for Committees & Students (الشعبة، الصف، الاسم، الهوية، رقم الجلوس، اللجنة)
  app.post('/api/import/committees-students', (req, res) => {
    const { rows, mode, stageId } = req.body ?? {};
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ error: 'لا توجد بيانات طلاب للاستيراد' });
    }

    const explicitStageId = cleanString(stageId, 48);
    const validExplicitStageId =
      explicitStageId && state.session.stages.some((s) => s.id === explicitStageId)
        ? explicitStageId
        : undefined;

    const cappedRows = rows.slice(0, 2500);
    const grouped = new Map<
      number,
      { label: string; students: StudentRecord[] }
    >();

    for (let i = 0; i < cappedRows.length; i++) {
      const r = cappedRows[i] as Record<string, unknown>;
      const name = cleanString(r?.name, 120);
      if (!name) continue;
      const rawNum = Number(r?.committeeNumber);
      const committeeNumber = Number.isFinite(rawNum) && rawNum > 0 ? Math.floor(rawNum) : 1;
      const label = cleanString(r?.committeeLabel, 60) || `لجنة ${committeeNumber}`;

      const bucket = grouped.get(committeeNumber) ?? {
        label,
        students: [],
      };

      const seatNumber =
        cleanString(r?.seatNumber, 24) || String(bucket.students.length + 1).padStart(2, '0');

      bucket.students.push({
        id: `com-${committeeNumber}-stu-${bucket.students.length + 1}-${crypto.randomUUID().slice(0, 4)}`,
        seatNumber,
        name,
        nationalId: cleanString(r?.nationalId, 32) || undefined,
        grade: cleanString(r?.grade, 60) || undefined,
        section: cleanString(r?.section, 32) || undefined,
        guardianPhone: cleanString(r?.guardianPhone, 30) || undefined,
        status: AttendanceStatus.UNMARKED,
      });
      grouped.set(committeeNumber, bucket);
    }

    if (grouped.size === 0) {
      return res.status(400).json({ error: 'لم يتم العثور على صفوف صالحة للاستيراد' });
    }

    const existingByNumber = new Map<number, Committee>();
    for (const c of state.committees) {
      existingByNumber.set(c.number, c);
    }

    const sortedNumbers = Array.from(grouped.keys()).sort((a, b) => a - b);
    const importedCommittees: Committee[] = sortedNumbers.map((num, idx) => {
      const bucket = grouped.get(num)!;
      const existing = existingByNumber.get(num);
      const fallbackTeacher = state.teachers[idx % Math.max(1, state.teachers.length)]?.name;
      const firstGrade = bucket.students.find((s) => s.grade)?.grade;
      const resolvedStageId =
        validExplicitStageId ??
        detectStageIdFromGrade(
          firstGrade,
          state.session.stages,
          existing?.stageId ?? state.session.activeStageId
        );
      const matchedStage = state.session.stages.find((s) => s.id === resolvedStageId);
      const activeDay = matchedStage?.scheduleDays?.[0] ?? state.session.scheduleDays?.[0];

      return {
        id: existing?.id ?? `com-${num}`,
        number: num,
        name: bucket.label,
        room: existing?.room ?? '',
        floor: existing?.floor ?? '',
        proctorName: existing?.proctorName ?? fallbackTeacher ?? 'مشرف اللجنة',
        subject: existing?.subject ?? activeDay?.period1?.subject ?? 'الاختبار العام',
        stageId: resolvedStageId,
        studentCount: bucket.students.length,
        students: bucket.students,
        attendanceSubmittedAt: undefined,
      };
    });

    if (mode === 'merge') {
      const importedNums = new Set(sortedNumbers);
      const kept = state.committees.filter((c) => !importedNums.has(c.number));
      state.committees = [...kept, ...importedCommittees].sort((a, b) => a.number - b.number);
    } else {
      state.committees = importedCommittees;
      const validIds = new Set(importedCommittees.map((c) => c.id));
      state.requests = state.requests.filter((r) => validIds.has(r.committeeId));
    }

    const studentsCount = importedCommittees.reduce((acc, c) => acc + c.students.length, 0);
    saveState(state);
    broadcast({ event: 'committees:replaced', payload: state.committees });

    return res.json({
      committees: state.committees,
      committeesCount: importedCommittees.length,
      studentsCount,
    });
  });

  // Automatic Mixed-Grade Committee Generation & Student Distribution
  // Splits each class (grade + section) sequentially across the requested committee count per stage
  // Elementary committees mix 4th + 5th + 6th; Middle committees mix 1st + 2nd + 3rd middle
  app.post('/api/committees/auto-distribute', (req, res) => {
    const rawElem = Number(req.body?.elementaryCount ?? 0);
    const rawMid = Number(req.body?.middleCount ?? 0);
    const elementaryCount = Number.isFinite(rawElem) ? Math.max(0, Math.min(60, Math.floor(rawElem))) : 0;
    const middleCount = Number.isFinite(rawMid) ? Math.max(0, Math.min(60, Math.floor(rawMid))) : 0;

    if (elementaryCount === 0 && middleCount === 0) {
      return res.status(400).json({ error: 'يرجى تحديد عدد اللجان للمرحلة الابتدائية أو المتوسطة' });
    }

    const rawRows = Array.isArray(req.body?.rows) ? req.body.rows : null;
    const pool: DistributableStudentInput[] = [];

    if (rawRows && rawRows.length > 0) {
      for (const item of rawRows.slice(0, 3000)) {
        if (!item || typeof item !== 'object') continue;
        const r = item as Record<string, unknown>;
        const name = cleanString(r.name, 120);
        if (!name) continue;
        pool.push({
          name,
          seatNumber: cleanString(r.seatNumber, 24) || undefined,
          nationalId: cleanString(r.nationalId, 32) || undefined,
          grade: cleanString(r.grade, 60) || undefined,
          section: cleanString(r.section, 32) || undefined,
          guardianPhone: cleanString(r.guardianPhone, 30) || undefined,
          sourceStageId: cleanString(r.sourceStageId, 48) || undefined,
        });
      }
    } else {
      for (const c of state.committees) {
        for (const s of c.students) {
          pool.push({
            id: s.id,
            name: s.name,
            seatNumber: s.seatNumber,
            nationalId: s.nationalId,
            grade: s.grade,
            section: s.section,
            guardianPhone: s.guardianPhone,
            sourceStageId: c.stageId,
          });
        }
      }
    }

    if (pool.length === 0) {
      return res.status(400).json({ error: 'لا يوجد طلاب مسجلون لتوزيعهم على اللجان' });
    }

    const elemStage = state.session.stages.find((s) => s.id === 'stage-elementary');
    const midStage = state.session.stages.find((s) => s.id === 'stage-middle');

    const distribution = distributeStudentsAcrossStages(pool, elementaryCount, middleCount, {
      elementary: elemStage?.name || 'المرحلة الابتدائية',
      middle: midStage?.name || 'المرحلة المتوسطة',
    });

    const existingByNumber = new Map<number, Committee>();
    for (const c of state.committees) {
      existingByNumber.set(c.number, c);
    }

    const generatedCommittees: Committee[] = distribution.buckets.map((bucket, idx) => {
      const existing = existingByNumber.get(bucket.number);
      const fallbackTeacher = state.teachers[idx % Math.max(1, state.teachers.length)]?.name;
      const prevRoom = (existing?.room ?? '').trim();
      const prevFloor = (existing?.floor ?? '').trim();
      const isLegacyAutoLocation =
        /^قاعة\s*\d+$/.test(prevRoom) &&
        (prevFloor === 'الدور الأول' ||
          prevFloor === 'الدور الثاني' ||
          prevFloor === 'الدور الثالث');

      return {
        id: existing?.id ?? `com-${bucket.number}`,
        number: bucket.number,
        name: bucket.name,
        room: existing && !isLegacyAutoLocation ? existing.room : '',
        floor: existing && !isLegacyAutoLocation ? existing.floor : '',
        proctorName: existing?.proctorName ?? fallbackTeacher ?? 'مشرف اللجنة',
        subject: getStageSubjectForSession(state.session, bucket.stageId),
        stageId: bucket.stageId,
        studentCount: bucket.students.length,
        students: bucket.students.map((stu, stuIdx) => ({
          ...stu,
          id: `com-${bucket.number}-stu-${stuIdx + 1}-${crypto.randomUUID().slice(0, 4)}`,
          seatNumber: stu.seatNumber,
          status: AttendanceStatus.UNMARKED,
        })),
        attendanceSubmittedAt: undefined,
        papersReceivedAt: null,
        papersReturnedAt: null,
      };
    });

    state.committees = generatedCommittees;
    const validIds = new Set(generatedCommittees.map((c) => c.id));
    state.requests = state.requests.filter((r) => validIds.has(r.committeeId));

    saveState(state);
    broadcast({ event: 'committees:replaced', payload: state.committees });

    return res.json({
      committees: state.committees,
      distribution,
    });
  });

  // Teachers CRUD & Bulk Excel Import
  app.post('/api/teachers', (req, res) => {
    const name = cleanString(req.body?.name, 100);
    if (!name) {
      return res.status(400).json({ error: 'يرجى كتابة اسم المعلم' });
    }
    const newTeacher: TeacherRecord = {
      id: `tch-${crypto.randomUUID().slice(0, 8)}`,
      name,
      specialty: cleanString(req.body?.specialty, 80) || undefined,
      phone: cleanString(req.body?.phone, 30) || undefined,
      teachingClasses:
        formatTeachingClassesList(cleanString(req.body?.teachingClasses, 400)) || undefined,
    };
    state.teachers = [...state.teachers, newTeacher];
    saveState(state);
    broadcast({ event: 'teachers:updated', payload: state.teachers });
    return res.status(201).json(newTeacher);
  });

  app.patch('/api/teachers/:id', (req, res) => {
    const { id } = req.params;
    const idx = state.teachers.findIndex((t) => t.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: 'المعلم غير موجود' });
    }
    const existing = state.teachers[idx];
    const nextName =
      req.body?.name !== undefined ? cleanString(req.body.name, 100) : existing.name;
    if (!nextName) {
      return res.status(400).json({ error: 'يرجى كتابة اسم المعلم' });
    }
    const nextSpecialty =
      req.body?.specialty !== undefined
        ? cleanString(req.body.specialty, 80) || undefined
        : existing.specialty;
    const nextPhone =
      req.body?.phone !== undefined
        ? cleanString(req.body.phone, 30) || undefined
        : existing.phone;
    const nextTeachingClasses =
      req.body?.teachingClasses !== undefined
        ? formatTeachingClassesList(cleanString(req.body.teachingClasses, 400)) || undefined
        : existing.teachingClasses;

    const updatedTeacher: TeacherRecord = {
      ...existing,
      name: nextName,
      specialty: nextSpecialty,
      phone: nextPhone,
      teachingClasses: nextTeachingClasses,
    };
    state.teachers = state.teachers.map((t) => (t.id === id ? updatedTeacher : t));
    saveState(state);
    broadcast({ event: 'teachers:updated', payload: state.teachers });
    return res.json(updatedTeacher);
  });

  app.delete('/api/teachers/:id', (req, res) => {
    const { id } = req.params;
    state.teachers = state.teachers.filter((t) => t.id !== id);
    saveState(state);
    broadcast({ event: 'teachers:updated', payload: state.teachers });
    return res.json({ ok: true, id });
  });

  app.post('/api/import/teachers', (req, res) => {
    const { rows, autoAssign } = req.body ?? {};
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ error: 'لا توجد بيانات معلمين للاستيراد' });
    }

    const imported: TeacherRecord[] = [];
    const explicitAssignments = new Map<number, string>();

    for (const raw of rows.slice(0, 500)) {
      const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const name = cleanString(obj.name, 100);
      if (!name) continue;
      const committeeLabel = cleanString(obj.committeeLabel, 40);
      const match = normalizeArabicDigits(committeeLabel).match(/\d+/);
      if (match) {
        const cNum = Number(match[0]);
        if (Number.isFinite(cNum) && cNum > 0) {
          explicitAssignments.set(cNum, name);
        }
      }
      imported.push({
        id: `tch-${crypto.randomUUID().slice(0, 8)}`,
        name,
        phone: cleanString(obj.phone, 30) || undefined,
        specialty: cleanString(obj.specialty, 80) || undefined,
        teachingClasses:
          formatTeachingClassesList(cleanString(obj.teachingClasses, 400)) || undefined,
      });
    }

    if (imported.length === 0) {
      return res.status(400).json({ error: 'لم يتم العثور على أسماء معلمين صالحة' });
    }

    // Merge unique by name (update phone/specialty/teachingClasses if teacher already exists)
    const importedByName = new Map(imported.map((t) => [t.name, t]));
    const updatedExisting = state.teachers.map((existing) => {
      const incoming = importedByName.get(existing.name);
      if (!incoming) return existing;
      return {
        ...existing,
        phone: incoming.phone || existing.phone,
        specialty: incoming.specialty || existing.specialty,
        teachingClasses: incoming.teachingClasses || existing.teachingClasses,
      };
    });
    const existingNames = new Set(state.teachers.map((t) => t.name));
    const added = imported.filter((t) => !existingNames.has(t.name));
    state.teachers = [...updatedExisting, ...added];

    let assignedCount = 0;
    if (autoAssign || explicitAssignments.size > 0) {
      state.committees = state.committees.map((c, idx) => {
        const explicitName = explicitAssignments.get(c.number);
        if (explicitName) {
          assignedCount += 1;
          return { ...c, proctorName: explicitName };
        }
        if (autoAssign && imported[idx]) {
          assignedCount += 1;
          return { ...c, proctorName: imported[idx].name };
        }
        return c;
      });
    }

    saveState(state);
    broadcast({ event: 'teachers:updated', payload: state.teachers });
    if (assignedCount > 0) {
      broadcast({ event: 'committees:replaced', payload: state.committees });
    }
    return res.json({ teachers: state.teachers, assignedCount });
  });

  app.post('/api/teachers/auto-assign', (_req, res) => {
    if (state.teachers.length === 0) {
      return res.status(400).json({ error: 'لا يوجد معلمون للتوزيع' });
    }
    state.committees = state.committees.map((c, idx) => ({
      ...c,
      proctorName: state.teachers[idx % state.teachers.length].name,
    }));
    saveState(state);
    broadcast({ event: 'committees:replaced', payload: state.committees });
    return res.json({ committees: state.committees });
  });

  // Update attendance for a committee's students (single, batch, or submit & notify absences)
  app.patch('/api/committees/:id/attendance', (req, res) => {
    const { id } = req.params;
    const existing = state.committees.find((c) => c.id === id);
    if (!existing) {
      return res.status(404).json({ error: 'اللجنة غير موجودة' });
    }

    const { updates, markAllStatus, submit, notifyAbsence } = req.body ?? {};
    const nowIso = new Date().toISOString();

    let nextStudents = [...existing.students];

    if (typeof markAllStatus === 'string' && VALID_ATTENDANCE_STATUSES.has(markAllStatus)) {
      nextStudents = nextStudents.map((stu) => ({
        ...stu,
        status: markAllStatus as AttendanceStatus,
        updatedAt: nowIso,
      }));
    }

    if (Array.isArray(updates)) {
      const updateMap = new Map<string, AttendanceStatus>();
      for (const item of updates) {
        if (
          item &&
          typeof item.studentId === 'string' &&
          typeof item.status === 'string' &&
          VALID_ATTENDANCE_STATUSES.has(item.status)
        ) {
          updateMap.set(item.studentId, item.status as AttendanceStatus);
        }
      }
      if (updateMap.size > 0) {
        nextStudents = nextStudents.map((stu) => {
          const nextSt = updateMap.get(stu.id);
          return nextSt ? { ...stu, status: nextSt, updatedAt: nowIso } : stu;
        });
      }
    }

    const updatedCommittee: Committee = {
      ...existing,
      students: nextStudents,
      studentCount: nextStudents.length,
      attendanceSubmittedAt: submit ? nowIso : existing.attendanceSubmittedAt,
    };

    state.committees = state.committees.map((c) => (c.id === id ? updatedCommittee : c));

    const createdRequests: CommitteeRequest[] = [];
    const autoResolvedRequests: CommitteeRequest[] = [];

    // Automatically resolve any open absence alert for students corrected to present or unmarked
    const nonAbsentStudents = nextStudents.filter((s) => s.status !== AttendanceStatus.ABSENT);
    if (nonAbsentStudents.length > 0) {
      state.requests = state.requests.map((r) => {
        if (
          r.committeeId === id &&
          r.type === RequestType.ABSENCE &&
          r.status !== RequestStatus.RESOLVED
        ) {
          const correctedStudent = nonAbsentStudents.find(
            (s) =>
              (r.seatNumber && s.seatNumber === r.seatNumber) ||
              (r.studentName && s.name === r.studentName)
          );
          if (correctedStudent) {
            const resolved: CommitteeRequest = {
              ...r,
              status: RequestStatus.RESOLVED,
              acknowledgedAt: r.acknowledgedAt ?? nowIso,
              resolvedAt: nowIso,
              handledBy: 'تعديل تحضير المعلم',
              notes: 'تم تعديل حالة الطالب من كشف التحضير',
            };
            autoResolvedRequests.push(resolved);
            return resolved;
          }
        }
        return r;
      });
    }

    if (notifyAbsence) {
      const absentStudents = nextStudents.filter((s) => s.status === AttendanceStatus.ABSENT);
      if (absentStudents.length > 0) {
        for (const stu of absentStudents) {
          const alreadyOpen = state.requests.some(
            (r) =>
              r.committeeId === id &&
              r.type === RequestType.ABSENCE &&
              r.status !== RequestStatus.RESOLVED &&
              r.studentName === stu.name &&
              r.seatNumber === stu.seatNumber
          );
          if (!alreadyOpen) {
            const absenceReq: CommitteeRequest = {
              id: `req-${crypto.randomUUID().slice(0, 8)}`,
              committeeId: id,
              type: RequestType.ABSENCE,
              status: RequestStatus.PENDING,
              studentName: stu.name,
              seatNumber: stu.seatNumber,
              guardianPhone: stu.guardianPhone,
              notes: 'تم رصد الغياب من كشف تحضير شاشة المعلم مشرف اللجنة',
              createdAt: nowIso,
            };
            state.requests = [absenceReq, ...state.requests];
            createdRequests.push(absenceReq);
          }
        }
      }
    }

    saveState(state);
    broadcast({ event: 'committee:updated', payload: updatedCommittee });
    for (const reqItem of autoResolvedRequests) {
      broadcast({ event: 'request:updated', payload: reqItem });
    }
    for (const reqItem of createdRequests) {
      broadcast({ event: 'request:created', payload: reqItem });
    }

    return res.json({
      committee: updatedCommittee,
      createdAbsenceRequests: createdRequests,
      resolvedAbsenceRequests: autoResolvedRequests,
    });
  });

  app.post('/api/committees/:id/students', (req, res) => {
    const { id } = req.params;
    const existing = state.committees.find((c) => c.id === id);
    if (!existing) {
      return res.status(404).json({ error: 'اللجنة غير موجودة' });
    }
    const name = cleanString(req.body?.name, 100);
    const seatNumber =
      cleanString(req.body?.seatNumber, 20) || String(existing.students.length + 1).padStart(2, '0');
    const guardianPhone = cleanString(req.body?.guardianPhone, 30) || undefined;
    if (!name) {
      return res.status(400).json({ error: 'يرجى كتابة اسم الطالب' });
    }

    const newStudent: StudentRecord = {
      id: `${id}-stu-${crypto.randomUUID().slice(0, 6)}`,
      seatNumber,
      name,
      guardianPhone,
      status: AttendanceStatus.UNMARKED,
    };

    const updatedCommittee: Committee = {
      ...existing,
      students: [...existing.students, newStudent],
      studentCount: existing.students.length + 1,
    };

    state.committees = state.committees.map((c) => (c.id === id ? updatedCommittee : c));
    saveState(state);
    broadcast({ event: 'committee:updated', payload: updatedCommittee });
    return res.status(201).json(updatedCommittee);
  });

  app.delete('/api/committees/:id', (req, res) => {
    const { id } = req.params;
    const exists = state.committees.some((c) => c.id === id);
    if (!exists) {
      return res.status(404).json({ error: 'اللجنة غير موجودة' });
    }
    state.committees = state.committees.filter((c) => c.id !== id);
    state.requests = state.requests.filter((r) => r.committeeId !== id);
    saveState(state);
    broadcast({ event: 'committee:deleted', payload: { id } });
    return res.json({ ok: true, id });
  });

  app.patch('/api/session', (req, res) => {
    const {
      title,
      period,
      durationMinutes,
      timerRunning,
      remainingSeconds,
      activeDayId,
      weekStartDate,
      activeStageId,
      stages,
      morningBlocks,
      scheduleDays,
      proctorSchedule,
      simulationTime,
      simulationStartedAt,
    } = req.body ?? {};
    const nowIso = new Date().toISOString();

    let nextRemaining = state.session.remainingSeconds;
    if (typeof remainingSeconds === 'number' && Number.isFinite(remainingSeconds) && remainingSeconds >= 0) {
      nextRemaining = Math.floor(remainingSeconds);
    } else if (state.session.timerRunning && state.session.timerStartedAt && timerRunning === false) {
      const elapsed = Math.floor((Date.now() - new Date(state.session.timerStartedAt).getTime()) / 1000);
      nextRemaining = Math.max(0, state.session.remainingSeconds - elapsed);
    }

    const nextRunning = typeof timerRunning === 'boolean' ? timerRunning : state.session.timerRunning;
    const nextDuration =
      typeof durationMinutes === 'number' && Number.isFinite(durationMinutes) && durationMinutes > 0
        ? Math.min(360, Math.floor(durationMinutes))
        : state.session.durationMinutes;

    const nextSimTime =
      simulationTime === null
        ? null
        : simulationTime !== undefined
          ? cleanTime(simulationTime, '09:30:00')
          : state.session.simulationTime;

    const nextSimStart =
      simulationTime === null
        ? null
        : simulationStartedAt !== undefined
          ? typeof simulationStartedAt === 'string'
            ? simulationStartedAt
            : nowIso
          : simulationTime !== undefined
            ? nowIso
            : state.session.simulationStartedAt;

    let nextStages =
      stages !== undefined
        ? sanitizeStages(stages, state.session.stages)
        : state.session.stages;

    const requestedActiveStageId =
      activeStageId !== undefined ? cleanString(activeStageId, 48) : state.session.activeStageId;
    const resolvedActiveStage =
      nextStages.find((s) => s.id === requestedActiveStageId) ?? nextStages[0];

    // If caller updated morningBlocks or scheduleDays directly without passing full stages array,
    // reflect those updates into the active stage so both remain synchronized.
    if (stages === undefined && (morningBlocks !== undefined || scheduleDays !== undefined)) {
      nextStages = nextStages.map((st) =>
        st.id === resolvedActiveStage.id
          ? {
              ...st,
              morningBlocks:
                morningBlocks !== undefined
                  ? sanitizeMorningBlocks(morningBlocks, st.morningBlocks)
                  : st.morningBlocks,
              scheduleDays:
                scheduleDays !== undefined
                  ? sanitizeScheduleDays(scheduleDays, st.scheduleDays)
                  : st.scheduleDays,
            }
          : st
      );
    }

    const syncedActiveStage =
      nextStages.find((s) => s.id === resolvedActiveStage.id) ?? nextStages[0];

    const nextProctorSchedule =
      proctorSchedule !== undefined
        ? sanitizeProctorSchedule(proctorSchedule)
        : state.session.proctorSchedule;

    const updated: ExamSession = {
      ...state.session,
      title: title !== undefined ? cleanString(title, 120) || state.session.title : state.session.title,
      period: period !== undefined ? cleanString(period, 60) || state.session.period : state.session.period,
      durationMinutes: nextDuration,
      timerRunning: nextRunning,
      remainingSeconds: nextRemaining,
      timerStartedAt: nextRunning ? nowIso : null,
      activeDayId:
        activeDayId !== undefined
          ? cleanString(activeDayId, 30) || 'auto'
          : state.session.activeDayId,
      weekStartDate:
        weekStartDate !== undefined
          ? cleanDateIso(weekStartDate) ?? state.session.weekStartDate
          : state.session.weekStartDate,
      activeStageId: syncedActiveStage.id,
      stages: nextStages,
      morningBlocks: syncedActiveStage.morningBlocks,
      scheduleDays: syncedActiveStage.scheduleDays,
      proctorSchedule: nextProctorSchedule,
      simulationTime: nextSimTime,
      simulationStartedAt: nextSimStart,
    };

    // Reassign any committees referencing a deleted stage and sync inherited subject/proctor from schedules
    const validStageIds = new Set(nextStages.map((s) => s.id));
    const shouldSyncSubjects =
      stages !== undefined || scheduleDays !== undefined || activeDayId !== undefined;
    const activeDayForSync =
      updated.activeDayId && updated.activeDayId !== 'auto'
        ? updated.activeDayId
        : syncedActiveStage.scheduleDays.find((d) => d.weekdayIndex === new Date().getDay())?.id ??
          syncedActiveStage.scheduleDays[0]?.id ??
          'day-sun';

    let committeesChanged = false;
    state.committees = state.committees.map((c) => {
      const nextStageId = c.stageId && validStageIds.has(c.stageId) ? c.stageId : syncedActiveStage.id;
      let nextSubject = c.subject;
      let nextProctor = c.proctorName;
      let changed = nextStageId !== c.stageId;

      if (shouldSyncSubjects || changed) {
        const inheritedSubject = getStageSubjectForSession(updated, nextStageId);
        if (inheritedSubject && inheritedSubject !== c.subject) {
          nextSubject = inheritedSubject;
          changed = true;
        }
      }

      if (proctorSchedule !== undefined && nextProctorSchedule) {
        const scheduledProctor =
          nextProctorSchedule[activeDayForSync]?.[nextStageId]?.period1?.[c.id]?.proctor;
        if (scheduledProctor && scheduledProctor !== c.proctorName) {
          nextProctor = scheduledProctor;
          changed = true;
        }
      }

      if (changed) {
        committeesChanged = true;
        return { ...c, stageId: nextStageId, subject: nextSubject, proctorName: nextProctor };
      }
      return c;
    });

    state.session = updated;
    saveState(state);
    broadcast({ event: 'session:updated', payload: updated });
    if (committeesChanged) {
      broadcast({ event: 'committees:replaced', payload: state.committees });
    }
    return res.json(updated);
  });

  app.post('/api/requests/resolve-committee/:committeeId', (req, res) => {
    const { committeeId } = req.params;
    const handledBy = cleanString(req.body?.handledBy, 80) || 'الكنترول المركزي';
    const nowIso = new Date().toISOString();
    const updatedList: CommitteeRequest[] = [];

    state.requests = state.requests.map((r) => {
      if (r.committeeId === committeeId && r.status !== RequestStatus.RESOLVED) {
        const updated: CommitteeRequest = {
          ...r,
          status: RequestStatus.RESOLVED,
          acknowledgedAt: r.acknowledgedAt ?? nowIso,
          resolvedAt: nowIso,
          handledBy,
        };
        updatedList.push(updated);
        return updated;
      }
      return r;
    });

    saveState(state);
    for (const item of updatedList) {
      broadcast({ event: 'request:updated', payload: item });
    }
    return res.json({ resolvedCount: updatedList.length, requests: updatedList });
  });

  app.put('/api/paper-classes', (req, res) => {
    const stageId = cleanString(req.body?.stageId, 64);
    const rawClasses = Array.isArray(req.body?.classes) ? req.body.classes : null;
    if (!stageId || !rawClasses) {
      return res.status(400).json({ error: 'بيانات الفصول غير مكتملة' });
    }

    const cleaned: PaperClassSection[] = rawClasses
      .filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item: Record<string, unknown>, idx: number) => ({
        id: cleanString(item.id, 64) || `${stageId}-cls-${crypto.randomUUID().slice(0, 6)}`,
        stageId,
        name: formatClassSectionWordDigit(cleanString(item.name, 60)) || `فصل${idx + 1}`,
        teacherName: cleanString(item.teacherName, 80),
      }))
      .slice(0, 50);

    const nextMap: Record<string, PaperClassSection[]> = {
      ...(state.paperClasses ?? {}),
      [stageId]: cleaned,
    };

    state.paperClasses = nextMap;
    saveState(state);
    broadcast({ event: 'paper-classes:updated', payload: nextMap });
    return res.json(nextMap);
  });

  app.patch('/api/paper-tracking', (req, res) => {
    const rawRecords = Array.isArray(req.body?.records)
      ? req.body.records
      : req.body && typeof req.body === 'object'
        ? [req.body]
        : [];

    if (rawRecords.length === 0) {
      return res.status(400).json({ error: 'لا توجد سجلات لتحديثها' });
    }

    const currentMap: PaperTrackingMap =
      state.paperTracking && typeof state.paperTracking === 'object'
        ? { ...state.paperTracking }
        : {};
    const nowIso = new Date().toISOString();

    for (const raw of rawRecords) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const dayId = cleanString(item.dayId, 32);
      const stageId = cleanString(item.stageId, 64);
      const classId = cleanString(item.classId, 64);
      const periodNumber: 1 | 2 = Number(item.periodNumber) === 2 ? 2 : 1;
      if (!dayId || !stageId || !classId) continue;

      const key = `${dayId}::p${periodNumber}::${stageId}::${classId}`;
      const existing: PaperTrackingRecord = currentMap[key] ?? {
        key,
        dayId,
        periodNumber,
        stageId,
        classId,
      };

      const cleanStamp = (val: unknown, fallback?: string | null): string | null | undefined => {
        if (val === undefined) return fallback;
        if (val === null || val === '') return null;
        return cleanString(val, 40) || null;
      };

      currentMap[key] = {
        key,
        dayId,
        periodNumber,
        stageId,
        classId,
        teacherName:
          item.teacherName !== undefined
            ? cleanString(item.teacherName, 80)
            : existing.teacherName ?? '',
        questionsCopiedAt: cleanStamp(item.questionsCopiedAt, existing.questionsCopiedAt),
        receivedFromProctorsAt: cleanStamp(
          item.receivedFromProctorsAt,
          existing.receivedFromProctorsAt
        ),
        essayGradedAt: cleanStamp(item.essayGradedAt, existing.essayGradedAt),
        autoGradedAt: cleanStamp(item.autoGradedAt, existing.autoGradedAt),
        recordedAt: cleanStamp(item.recordedAt, existing.recordedAt),
        auditedAt: cleanStamp(item.auditedAt, existing.auditedAt),
        printedAt: cleanStamp(item.printedAt, existing.printedAt),
        matchedAt: cleanStamp(item.matchedAt, existing.matchedAt),
        answerSheetsReceivedAt: cleanStamp(
          item.answerSheetsReceivedAt,
          existing.answerSheetsReceivedAt
        ),
        archivedAt: cleanStamp(item.archivedAt, existing.archivedAt),
        notes:
          item.notes !== undefined
            ? cleanString(item.notes, 200)
            : existing.notes ?? '',
        updatedAt: nowIso,
      };
    }

    state.paperTracking = currentMap;
    saveState(state);
    broadcast({ event: 'paper-tracking:updated', payload: currentMap });
    return res.json(currentMap);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Exam Control Room server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
