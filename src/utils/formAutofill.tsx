import { AttendanceStatus, Committee, ExamSession, TeacherRecord } from '../types/control';
import { matchTeachersForSubjectGrade } from './envelopeStickerPdf';
import { QuestionEnvelopeItem, resolveUnifiedGradeForStage } from './questionEnvelopePdf';
import {
  computeDateFromSunday,
  getSessionStages,
  isRealProctorName,
  resolveActiveDay,
} from './schedule';

/** Shared helpers that fill every official form from the live schedule, committees and teachers. */

export interface StudentOption {
  key: string;
  name: string;
  gradeLabel: string;
  gradeRank: number;
  section: string;
  seatNumber: string;
  phone: string;
  absent: boolean;
  committee: Committee;
}

export interface ExamDayChoice {
  id: string;
  dayName: string;
  dateText: string;
}

export function buildStudentOptions(session: ExamSession, committees: Committee[]): StudentOption[] {
  const fallbackStage = session.activeStageId || getSessionStages(session)[0]?.id || '';
  const list: StudentOption[] = [];
  for (const c of committees) {
    for (const s of c.students ?? []) {
      const name = s.name?.trim();
      if (!name) continue;
      const grade = resolveUnifiedGradeForStage(s.grade, c.stageId || fallbackStage);
      list.push({
        key: `${c.id}::${s.id}`,
        name,
        gradeLabel: grade?.label || s.grade?.trim() || 'غير محدد',
        gradeRank: grade?.rank ?? 99,
        section: s.section?.trim() || '',
        seatNumber: s.seatNumber?.trim() || '',
        phone: s.guardianPhone?.trim() || '',
        absent: s.status === AttendanceStatus.ABSENT,
        committee: c,
      });
    }
  }
  return list.sort((a, b) => a.gradeRank - b.gradeRank || a.name.localeCompare(b.name, 'ar'));
}

export function listGrades(students: StudentOption[]): string[] {
  return Array.from(new Set(students.map((s) => s.gradeLabel)));
}

export function listExamDays(items: QuestionEnvelopeItem[]): ExamDayChoice[] {
  const map = new Map<string, ExamDayChoice>();
  for (const it of items) {
    if (!map.has(it.dayId)) {
      map.set(it.dayId, { id: it.dayId, dayName: it.dayName, dateText: it.dateText });
    }
  }
  return Array.from(map.values());
}

export function isActiveExamDay(session: ExamSession, dayId: string): boolean {
  return resolveActiveDay(session, new Date()).id === dayId;
}

/** Today's exam day when it exists in the schedule, otherwise the first scheduled day. */
export function defaultExamDayId(session: ExamSession, days: ExamDayChoice[]): string {
  const active = resolveActiveDay(session, new Date()).id;
  return days.find((d) => d.id === active)?.id || days[0]?.id || '';
}

export function getExamSlot(session: ExamSession, item: QuestionEnvelopeItem) {
  const day = getSessionStages(session)
    .find((s) => s.id === item.stageId)
    ?.scheduleDays.find((d) => d.id === item.dayId);
  return { day, slot: item.periodNumber === 2 ? day?.period2 : day?.period1 };
}

/** True once the scheduled end time of this exam has passed, so its papers can start moving. */
export function isExamFinished(session: ExamSession, item: QuestionEnvelopeItem): boolean {
  const { day, slot } = getExamSlot(session, item);
  const iso = computeDateFromSunday(session.weekStartDate, day?.weekdayIndex ?? 0)?.iso;
  if (!iso || !slot?.endTime) return false;
  return Date.now() >= new Date(`${iso}T${slot.endTime}:00`).getTime();
}

export function getTeachersForItem(teachers: TeacherRecord[], item: QuestionEnvelopeItem): string[] {
  return matchTeachersForSubjectGrade(teachers, item.subject, item.gradeLabel, item.stageId);
}

/** One entry per teacher sharing the subject; a single blank-teacher entry when none is matched. */
export function expandItemsByTeacher(
  items: QuestionEnvelopeItem[],
  teachers: TeacherRecord[]
): QuestionEnvelopeItem[] {
  return items.flatMap((it) => {
    const names = getTeachersForItem(teachers, it);
    return names.length === 0
      ? [it]
      : names.map((teacherName) => ({ ...it, id: `${it.id}::${teacherName}`, teacherName }));
  });
}

export function getScheduledProctor(
  session: ExamSession,
  committee: Committee,
  dayId: string,
  periodNumber: 1 | 2
): string {
  const stageId = committee.stageId || session.activeStageId;
  const slots = session.proctorSchedule?.[dayId]?.[stageId]?.[periodNumber === 2 ? 'period2' : 'period1'];
  const name = slots?.[committee.id]?.proctor || slots?.[`com-${committee.number}`]?.proctor;
  if (isRealProctorName(name)) return String(name).trim();
  return isRealProctorName(committee.proctorName) ? committee.proctorName.trim() : '';
}
