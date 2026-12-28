import {
  Committee,
  CommitteeProctorDuty,
  CommitteeRequest,
  CountdownStage,
  DEFAULT_EXAM_DAYS,
  DEFAULT_MIDDLE_EXAM_DAYS,
  DEFAULT_MORNING_BLOCKS,
  DEFAULT_STAGE_SCHEDULES,
  ExamDaySchedule,
  ExamSession,
  MorningBlock,
  ProctorScheduleTable,
  StageSchedule,
  TeacherRecord,
} from '../types/control';
import { toLatinDigits } from './digits';

export interface LiveScheduleState {
  stageId: string;
  stageName: string;
  day: ExamDaySchedule;
  dateText: string; // Auto-calculated Hijri date label for active exam day
  gregorianDateText: string; // Auto-calculated Gregorian date label (YYYY/MM/DD)
  effectiveClockHHMMSS: string;
  isSimulated: boolean;
  stage: CountdownStage;
  periodNumber: 1 | 2 | null;
  periodLabel: string; // e.g. "الفترة الأولى", "الفترة الثانية", "الاستراحة", "الطابور الصباحي"
  statusLabel: string; // e.g. "جاري الاختبار", "منتصف الوقت", "انتهى الوقت"
  subject: string;
  startTime: string;
  endTime: string;
  midpointTime: string | null;
  totalSeconds: number;
  elapsedSeconds: number;
  remainingSeconds: number;
  progressRatio: number; // 0 to 1 elapsed
  remainingRatio: number; // 1 to 0 remaining
  isMidpointOrPast: boolean;
  isFinished: boolean;
  cueKey: string | null; // unique key for triggering midpoint / finish audio once
}

export function getSessionStages(session: ExamSession): StageSchedule[] {
  if (Array.isArray(session.stages) && session.stages.length > 0) {
    return session.stages;
  }
  return DEFAULT_STAGE_SCHEDULES.map((st, idx) =>
    idx === 0
      ? {
          ...st,
          morningBlocks:
            Array.isArray(session.morningBlocks) && session.morningBlocks.length > 0
              ? session.morningBlocks
              : st.morningBlocks,
          scheduleDays:
            Array.isArray(session.scheduleDays) && session.scheduleDays.length > 0
              ? session.scheduleDays
              : st.scheduleDays,
        }
      : st
  );
}

export function resolveStage(session: ExamSession, stageId?: string): StageSchedule {
  const stages = getSessionStages(session);
  if (stageId) {
    const matched = stages.find((s) => s.id === stageId);
    if (matched) return matched;
  }
  if (session.activeStageId) {
    const active = stages.find((s) => s.id === session.activeStageId);
    if (active) return active;
  }
  return stages[0];
}

export interface ComputedExamDate {
  iso: string; // YYYY-MM-DD
  hijri: string; // e.g. 26/6/1448هـ
  gregorian: string; // e.g. 2026/12/06
}

export function getDefaultSundayISO(referenceDate: Date = new Date()): string {
  const d = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const diffToSun = d.getDay(); // 0=Sun .. 6=Sat
  d.setDate(d.getDate() - diffToSun);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const SCHOOL_WEEKDAY_NAMES = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
] as const;

/**
 * Computes the calendar day offset from Week-1 Sunday for any 0-based school day index,
 * automatically skipping Friday (+5) and Saturday (+6) weekends:
 * 0..4 => 0..4 (Week 1 Sun..Thu), 5..9 => 7..11 (Week 2 Sun..Thu), etc.
 */
export function getSchoolDayOffset(schoolDayIndex: number): number {
  const safeIdx = Math.max(0, Math.floor(schoolDayIndex));
  return Math.floor(safeIdx / 5) * 7 + (safeIdx % 5);
}

export function getSchoolDayName(schoolDayIndex: number): string {
  const safeIdx = Math.max(0, Math.floor(schoolDayIndex));
  return SCHOOL_WEEKDAY_NAMES[safeIdx % 5];
}

export function computeDateFromSunday(
  sundayIso: string | undefined,
  dayOffset: number
): ComputedExamDate | null {
  if (!sundayIso || !/^\d{4}-\d{2}-\d{2}$/.test(sundayIso)) return null;
  const [yStr, mStr, dStr] = sundayIso.split('-');
  const baseUtc = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr), 12, 0, 0));
  if (Number.isNaN(baseUtc.getTime())) return null;

  baseUtc.setUTCDate(baseUtc.getUTCDate() + dayOffset);

  const gy = baseUtc.getUTCFullYear();
  const gm = String(baseUtc.getUTCMonth() + 1).padStart(2, '0');
  const gd = String(baseUtc.getUTCDate()).padStart(2, '0');
  const iso = `${gy}-${gm}-${gd}`;
  const gregorian = `${gy}/${gm}/${gd}`;

  let hijri = '';
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }).formatToParts(baseUtc);
    const hDay = toLatinDigits(parts.find((p) => p.type === 'day')?.value);
    const hMonth = toLatinDigits(parts.find((p) => p.type === 'month')?.value);
    const hYear = toLatinDigits(parts.find((p) => p.type === 'year')?.value);
    if (hDay && hMonth && hYear) {
      hijri = toLatinDigits(`${hDay}/${hMonth}/${hYear}هـ`);
    }
  } catch {
    hijri = gregorian;
  }

  return {
    iso,
    hijri: hijri || gregorian,
    gregorian,
  };
}

export function parseTimeToSeconds(hhmm: string): number {
  const parts = toLatinDigits(hhmm).trim().split(':').map((p) => Number(p));
  const h = Number.isFinite(parts[0]) ? parts[0] : 0;
  const m = Number.isFinite(parts[1]) ? parts[1] : 0;
  const s = Number.isFinite(parts[2]) ? parts[2] : 0;
  return Math.max(0, Math.min(86399, h * 3600 + m * 60 + s));
}

export function formatSecondsToHHMM(totalSec: number): string {
  const clamped = ((Math.floor(totalSec) % 86400) + 86400) % 86400;
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatSecondsToHHMMSS(totalSec: number): string {
  const clamped = ((Math.floor(totalSec) % 86400) + 86400) % 86400;
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatCompactRemaining(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function getMidpointHHMM(startTime: string, endTime: string): string {
  const startSec = parseTimeToSeconds(startTime);
  const endSec = parseTimeToSeconds(endTime);
  if (endSec <= startSec) return startTime;
  return formatSecondsToHHMM(Math.floor((startSec + endSec) / 2));
}

export function getDurationMinutes(startTime: string, endTime: string): number {
  const diff = parseTimeToSeconds(endTime) - parseTimeToSeconds(startTime);
  return diff > 0 ? Math.round(diff / 60) : 0;
}

export interface ExamDayOption {
  id: string;
  index: number;
  dayName: string;
  dateText: string;
  gregorianIso: string;
  gregorianDateText: string;
  closed: boolean;
  subject: string;
}

export function getExamDaysList(session: ExamSession, stageId?: string): ExamDayOption[] {
  const stage = resolveStage(session, stageId);
  const days =
    Array.isArray(stage.scheduleDays) && stage.scheduleDays.length > 0
      ? stage.scheduleDays
      : Array.isArray(session.scheduleDays) && session.scheduleDays.length > 0
        ? session.scheduleDays
        : DEFAULT_EXAM_DAYS;

  return days.map((d, idx) => {
    const offset = Number.isFinite(d.weekdayIndex) ? d.weekdayIndex : getSchoolDayOffset(idx);
    const computed = computeDateFromSunday(session.weekStartDate, offset);
    return {
      id: d.id,
      index: idx,
      dayName: d.dayName,
      dateText: computed?.hijri || '',
      gregorianIso: computed?.iso || '',
      gregorianDateText: computed?.gregorian || '',
      closed: Boolean(d.closed),
      subject: d.period1?.subject || '',
    };
  });
}

export function inferRequestExamDayId(
  req: CommitteeRequest,
  session: ExamSession,
  fallbackDayId: string
): string {
  if (req.examDayId && req.examDayId.trim()) {
    return req.examDayId.trim();
  }
  const days = getExamDaysList(session);
  if (req.createdAt) {
    const dt = new Date(req.createdAt);
    if (!Number.isNaN(dt.getTime())) {
      const localIso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
        dt.getDate()
      ).padStart(2, '0')}`;
      const byDate = days.find((d) => d.gregorianIso && d.gregorianIso === localIso);
      if (byDate) return byDate.id;
    }
  }
  return fallbackDayId;
}

export function resolveActiveDay(
  session: ExamSession,
  nowDate: Date,
  stageId?: string,
  overrideDayId?: string | null
): ExamDaySchedule {
  const stage = resolveStage(session, stageId);
  const days =
    Array.isArray(stage.scheduleDays) && stage.scheduleDays.length > 0
      ? stage.scheduleDays
      : Array.isArray(session.scheduleDays) && session.scheduleDays.length > 0
        ? session.scheduleDays
        : DEFAULT_EXAM_DAYS;

  if (overrideDayId && overrideDayId !== 'auto') {
    const overridden = days.find((d) => d.id === overrideDayId);
    if (overridden) return overridden;
  }

  if (session.activeDayId && session.activeDayId !== 'auto') {
    const exact = days.find((d) => d.id === session.activeDayId);
    if (exact) return exact;
  }

  // First match by exact calendar date (YYYY-MM-DD) computed from weekStartDate
  if (session.weekStartDate) {
    const todayIso = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(
      nowDate.getDate()
    ).padStart(2, '0')}`;
    const exactDateMatch = days.find((d, idx) => {
      const offset = Number.isFinite(d.weekdayIndex) ? d.weekdayIndex : getSchoolDayOffset(idx);
      return computeDateFromSunday(session.weekStartDate, offset)?.iso === todayIso;
    });
    if (exactDateMatch) return exactDateMatch;
  }

  // Fallback to matching weekday (Sun=0 .. Thu=4)
  const todayIdx = nowDate.getDay(); // 0=Sun..6=Sat
  const matched = days.find((d) => d.weekdayIndex % 7 === todayIdx);
  return matched ?? days[0];
}

export function getEffectiveSecondsOfDay(
  session: ExamSession,
  nowMs: number
): { secondsOfDay: number; isSimulated: boolean; date: Date } {
  const nowDate = new Date(nowMs);
  if (session.simulationTime && session.simulationStartedAt) {
    const baseSec = parseTimeToSeconds(session.simulationTime);
    const startedMs = new Date(session.simulationStartedAt).getTime();
    const deltaSec = Number.isFinite(startedMs) ? Math.max(0, Math.floor((nowMs - startedMs) / 1000)) : 0;
    const secondsOfDay = (baseSec + deltaSec) % 86400;
    return { secondsOfDay, isSimulated: true, date: nowDate };
  }
  const secondsOfDay =
    nowDate.getHours() * 3600 + nowDate.getMinutes() * 60 + nowDate.getSeconds();
  return { secondsOfDay, isSimulated: false, date: nowDate };
}

export function computeLiveScheduleState(
  session: ExamSession,
  nowMs: number,
  stageId?: string,
  overrideDayId?: string | null
): LiveScheduleState {
  const { secondsOfDay, isSimulated, date } = getEffectiveSecondsOfDay(session, nowMs);
  const targetStage = resolveStage(session, stageId);
  const day = resolveActiveDay(session, date, targetStage.id, overrideDayId);
  const effectiveClockHHMMSS = formatSecondsToHHMMSS(secondsOfDay);

  const morningBlocks: MorningBlock[] =
    Array.isArray(targetStage.morningBlocks) && targetStage.morningBlocks.length > 0
      ? targetStage.morningBlocks
      : Array.isArray(session.morningBlocks) && session.morningBlocks.length > 0
        ? session.morningBlocks
        : DEFAULT_MORNING_BLOCKS;

  const p1Start = parseTimeToSeconds(day.period1.startTime);
  const p1End = Math.max(p1Start + 60, parseTimeToSeconds(day.period1.endTime));
  const p1Total = p1End - p1Start;
  const p1Mid = p1Start + Math.floor(p1Total / 2);

  const p2Enabled = Boolean(day.period2?.enabled);
  const p2Start = parseTimeToSeconds(day.period2?.startTime || day.breakEnd || '11:50');
  const p2End = Math.max(p2Start + 60, parseTimeToSeconds(day.period2?.endTime || '13:20'));
  const p2Total = p2End - p2Start;
  const p2Mid = p2Start + Math.floor(p2Total / 2);

  const breakStart = parseTimeToSeconds(day.breakStart || day.period1.endTime);
  const breakEnd = parseTimeToSeconds(day.breakEnd || day.period2?.startTime || day.period1.endTime);

  const dayIdxInStage = targetStage.scheduleDays.findIndex((d) => d.id === day.id);
  const dateOffset = Number.isFinite(day.weekdayIndex)
    ? day.weekdayIndex
    : getSchoolDayOffset(Math.max(0, dayIdxInStage));
  const computedDate = computeDateFromSunday(session.weekStartDate, dateOffset);
  const stageMeta = {
    stageId: targetStage.id,
    stageName: targetStage.name,
    dateText: computedDate ? computedDate.hijri : '',
    gregorianDateText: computedDate ? computedDate.gregorian : '',
  };

  // 0. Closed day (يوم مغلق — بدون اختبار)
  if (day.closed) {
    return {
      ...stageMeta,
      day,
      effectiveClockHHMMSS,
      isSimulated,
      stage: CountdownStage.IDLE,
      periodNumber: null,
      periodLabel: 'بدون اختبار',
      statusLabel: 'يوم مغلق',
      subject: 'بدون اختبار',
      startTime: '',
      endTime: '',
      midpointTime: null,
      totalSeconds: 0,
      elapsedSeconds: 0,
      remainingSeconds: 0,
      progressRatio: 0,
      remainingRatio: 0,
      isMidpointOrPast: false,
      isFinished: false,
      cueKey: null,
    };
  }

  // 1. Inside Period 1
  if (day.period1.enabled && secondsOfDay >= p1Start && secondsOfDay < p1End) {
    const elapsed = secondsOfDay - p1Start;
    const remaining = p1End - secondsOfDay;
    const isMid = secondsOfDay >= p1Mid;
    return {
      ...stageMeta,
      day,
      effectiveClockHHMMSS,
      isSimulated,
      stage: isMid ? CountdownStage.MIDPOINT : CountdownStage.RUNNING,
      periodNumber: 1,
      periodLabel: 'الفترة الأولى',
      statusLabel: isMid ? 'منتصف الوقت' : 'بدأ الاختبار',
      subject: day.period1.subject || 'الفترة الأولى',
      startTime: day.period1.startTime,
      endTime: day.period1.endTime,
      midpointTime: formatSecondsToHHMM(p1Mid),
      totalSeconds: p1Total,
      elapsedSeconds: elapsed,
      remainingSeconds: remaining,
      progressRatio: Math.min(1, Math.max(0, elapsed / p1Total)),
      remainingRatio: Math.min(1, Math.max(0, remaining / p1Total)),
      isMidpointOrPast: isMid,
      isFinished: false,
      cueKey: isMid ? `${targetStage.id}:${day.id}:p1:midpoint` : null,
    };
  }

  // 2. Inside Period 2
  if (p2Enabled && secondsOfDay >= p2Start && secondsOfDay < p2End) {
    const elapsed = secondsOfDay - p2Start;
    const remaining = p2End - secondsOfDay;
    const isMid = secondsOfDay >= p2Mid;
    return {
      ...stageMeta,
      day,
      effectiveClockHHMMSS,
      isSimulated,
      stage: isMid ? CountdownStage.MIDPOINT : CountdownStage.RUNNING,
      periodNumber: 2,
      periodLabel: 'الفترة الثانية',
      statusLabel: isMid ? 'منتصف الوقت' : 'بدأت الفترة الثانية',
      subject: day.period2.subject || 'الفترة الثانية',
      startTime: day.period2.startTime,
      endTime: day.period2.endTime,
      midpointTime: formatSecondsToHHMM(p2Mid),
      totalSeconds: p2Total,
      elapsedSeconds: elapsed,
      remainingSeconds: remaining,
      progressRatio: Math.min(1, Math.max(0, elapsed / p2Total)),
      remainingRatio: Math.min(1, Math.max(0, remaining / p2Total)),
      isMidpointOrPast: isMid,
      isFinished: false,
      cueKey: isMid ? `${targetStage.id}:${day.id}:p2:midpoint` : null,
    };
  }

  // 3. Between Period 1 end and Period 2 start (End-of-Period-1 signal & Break)
  if (p2Enabled && secondsOfDay >= p1End && secondsOfDay < p2Start) {
    // First 2 minutes after P1 ends show crisp "انتهى الوقت" finish indicator for Period 1
    const secondsSinceP1End = secondsOfDay - p1End;
    const showP1FinishGrace = secondsSinceP1End < 120;
    const totalBreak = Math.max(60, p2Start - Math.max(p1End, breakStart));
    const remainingBreak = Math.max(0, p2Start - secondsOfDay);
    const elapsedBreak = Math.max(0, totalBreak - remainingBreak);

    if (showP1FinishGrace) {
      return {
        ...stageMeta,
        day,
        effectiveClockHHMMSS,
        isSimulated,
        stage: CountdownStage.FINISHED,
        periodNumber: 1,
        periodLabel: 'الفترة الأولى',
        statusLabel: 'انتهى الوقت',
        subject: day.period1.subject || 'الفترة الأولى',
        startTime: day.period1.startTime,
        endTime: day.period1.endTime,
        midpointTime: formatSecondsToHHMM(p1Mid),
        totalSeconds: p1Total,
        elapsedSeconds: p1Total,
        remainingSeconds: 0,
        progressRatio: 1,
        remainingRatio: 0,
        isMidpointOrPast: true,
        isFinished: true,
        cueKey: `${targetStage.id}:${day.id}:p1:finished`,
      };
    }

    return {
      ...stageMeta,
      day,
      effectiveClockHHMMSS,
      isSimulated,
      stage: CountdownStage.BREAK,
      periodNumber: null,
      periodLabel: 'وقت الاستراحة',
      statusLabel: `الفترة الثانية ${day.period2.startTime}`,
      subject: `الاستراحة قبل ${day.period2.subject || 'الفترة الثانية'}`,
      startTime: formatSecondsToHHMM(breakStart),
      endTime: formatSecondsToHHMM(Math.max(breakEnd, p2Start)),
      midpointTime: null,
      totalSeconds: totalBreak,
      elapsedSeconds: elapsedBreak,
      remainingSeconds: remainingBreak,
      progressRatio: Math.min(1, Math.max(0, elapsedBreak / totalBreak)),
      remainingRatio: Math.min(1, Math.max(0, remainingBreak / totalBreak)),
      isMidpointOrPast: false,
      isFinished: false,
      cueKey: null,
    };
  }

  // 4. Inside one of the morning blocks (الطابور الصباحي، الحصة الأولى، الحصة الثانية، الفسحة)
  for (const block of morningBlocks) {
    const bStart = parseTimeToSeconds(block.startTime);
    const bEnd = parseTimeToSeconds(block.endTime);
    if (bEnd > bStart && secondsOfDay >= bStart && secondsOfDay < bEnd) {
      const total = bEnd - bStart;
      const elapsed = secondsOfDay - bStart;
      const remaining = bEnd - secondsOfDay;
      return {
        ...stageMeta,
        day,
        effectiveClockHHMMSS,
        isSimulated,
        stage: CountdownStage.MORNING,
        periodNumber: null,
        periodLabel: block.label,
        statusLabel: `الفترة الأولى ${day.period1.startTime}`,
        subject: block.label,
        startTime: block.startTime,
        endTime: block.endTime,
        midpointTime: null,
        totalSeconds: total,
        elapsedSeconds: elapsed,
        remainingSeconds: remaining,
        progressRatio: Math.min(1, Math.max(0, elapsed / total)),
        remainingRatio: Math.min(1, Math.max(0, remaining / total)),
        isMidpointOrPast: false,
        isFinished: false,
        cueKey: null,
      };
    }
  }

  const earliestMorningStart = morningBlocks.reduce((min, b) => {
    const s = parseTimeToSeconds(b.startTime);
    return s < min ? s : min;
  }, p1Start);

  // 5. Before morning schedule starts (outside school/exam hours -> calm idle state)
  if (secondsOfDay < earliestMorningStart) {
    return {
      ...stageMeta,
      day,
      effectiveClockHHMMSS,
      isSimulated,
      stage: CountdownStage.IDLE,
      periodNumber: null,
      periodLabel: 'خارج الوقت',
      statusLabel: 'خاملة',
      subject: day.period1.subject || 'الفترة الأولى',
      startTime: day.period1.startTime,
      endTime: day.period1.endTime,
      midpointTime: formatSecondsToHHMM(p1Mid),
      totalSeconds: p1Total,
      elapsedSeconds: 0,
      remainingSeconds: 0,
      progressRatio: 0,
      remainingRatio: 0,
      isMidpointOrPast: false,
      isFinished: false,
      cueKey: null,
    };
  }

  // 6. Between recess and Period 1 start (e.g. 09:20 - 09:30 التهيئة ودخول اللجان)
  if (secondsOfDay < p1Start) {
    const remainingToStart = p1Start - secondsOfDay;
    return {
      ...stageMeta,
      day,
      effectiveClockHHMMSS,
      isSimulated,
      stage: CountdownStage.WAITING,
      periodNumber: 1,
      periodLabel: 'الفترة الأولى',
      statusLabel: `دخول اللجان (${day.period1.startTime})`,
      subject: day.period1.subject || 'الفترة الأولى',
      startTime: day.period1.startTime,
      endTime: day.period1.endTime,
      midpointTime: formatSecondsToHHMM(p1Mid),
      totalSeconds: p1Total,
      elapsedSeconds: 0,
      remainingSeconds: remainingToStart,
      progressRatio: 0,
      remainingRatio: 1,
      isMidpointOrPast: false,
      isFinished: false,
      cueKey: null,
    };
  }

  // 7. After final exam period ends:
  // Show "انتهى الوقت" for 1 hour (3600s), then switch to calm IDLE state with no alarm/action
  const FINISHED_WINDOW_SECONDS = 3600;
  const lastPeriodNum: 1 | 2 = p2Enabled ? 2 : 1;
  const lastPeriod = p2Enabled ? day.period2 : day.period1;
  const lastEnd = p2Enabled ? p2End : p1End;
  const lastTotal = p2Enabled ? p2Total : p1Total;
  const lastMid = p2Enabled ? p2Mid : p1Mid;
  const secondsSinceFinalEnd = Math.max(0, secondsOfDay - lastEnd);

  if (secondsSinceFinalEnd < FINISHED_WINDOW_SECONDS) {
    return {
      ...stageMeta,
      day,
      effectiveClockHHMMSS,
      isSimulated,
      stage: CountdownStage.FINISHED,
      periodNumber: lastPeriodNum,
      periodLabel: lastPeriodNum === 2 ? 'الفترة الثانية' : 'الفترة الأولى',
      statusLabel: 'انتهى الوقت',
      subject: lastPeriod.subject || (lastPeriodNum === 2 ? 'الفترة الثانية' : 'الفترة الأولى'),
      startTime: lastPeriod.startTime,
      endTime: lastPeriod.endTime,
      midpointTime: formatSecondsToHHMM(lastMid),
      totalSeconds: lastTotal,
      elapsedSeconds: lastTotal,
      remainingSeconds: 0,
      progressRatio: 1,
      remainingRatio: 0,
      isMidpointOrPast: true,
      isFinished: true,
      cueKey: `${targetStage.id}:${day.id}:p${lastPeriodNum}:finished`,
    };
  }

  return {
    ...stageMeta,
    day,
    effectiveClockHHMMSS,
    isSimulated,
    stage: CountdownStage.IDLE,
    periodNumber: null,
    periodLabel: 'خارج الوقت',
    statusLabel: 'خاملة',
    subject: lastPeriod.subject || (lastPeriodNum === 2 ? 'الفترة الثانية' : 'الفترة الأولى'),
    startTime: lastPeriod.startTime,
    endTime: lastPeriod.endTime,
    midpointTime: formatSecondsToHHMM(lastMid),
    totalSeconds: lastTotal,
    elapsedSeconds: 0,
    remainingSeconds: 0,
    progressRatio: 0,
    remainingRatio: 0,
    isMidpointOrPast: false,
    isFinished: false,
    cueKey: null,
  };
}

export interface ResolvedScheduledPeriodDisplay {
  stageName: string;
  dayName: string;
  dateText: string;
  gregorianDateText: string;
  periodNumber: 1 | 2 | null;
  periodLabel: string;
  subject: string;
  timeRange: string;
  statusTag: string;
  tone: 'running' | 'midpoint' | 'waiting' | 'break' | 'finished' | 'idle' | 'closed';
  secondaryPeriodSummary: string | null;
}

/**
 * Resolves the exact subject, period label, time range, and live status for a committee's
 * stage schedule based on the current date, time, and active exam period.
 */
export function resolveScheduledPeriodForDisplay(
  schedule: LiveScheduleState
): ResolvedScheduledPeriodDisplay {
  const { day, stageName, dateText, gregorianDateText } = schedule;
  const p1 = day.period1;
  const p2 = day.period2;
  const p1Enabled = Boolean(p1?.enabled);
  const p2Enabled = Boolean(p2?.enabled);

  if (day.closed || (!p1Enabled && !p2Enabled)) {
    return {
      stageName,
      dayName: day.dayName,
      dateText,
      gregorianDateText,
      periodNumber: null,
      periodLabel: 'يوم مغلق',
      subject: 'بدون اختبار',
      timeRange: '',
      statusTag: 'بدون اختبار',
      tone: 'closed',
      secondaryPeriodSummary: null,
    };
  }

  // Active Period 1 or Period 2 (running / midpoint / finished / waiting)
  if (schedule.periodNumber === 1 || schedule.periodNumber === 2) {
    const isP1 = schedule.periodNumber === 1;
    const tone: ResolvedScheduledPeriodDisplay['tone'] =
      schedule.stage === CountdownStage.MIDPOINT
        ? 'midpoint'
        : schedule.stage === CountdownStage.FINISHED
          ? 'finished'
          : schedule.stage === CountdownStage.WAITING
            ? 'waiting'
            : 'running';

    const statusTag =
      schedule.stage === CountdownStage.MIDPOINT
        ? 'منتصف الوقت'
        : schedule.stage === CountdownStage.FINISHED
          ? 'انتهى الوقت'
          : schedule.stage === CountdownStage.WAITING
            ? 'دخول اللجان'
            : 'جاري الآن';

    const secondaryPeriodSummary =
      isP1 && p2Enabled
        ? `الفترة الثانية: ${p2.subject} (${p2.startTime} – ${p2.endTime})`
        : !isP1 && p1Enabled
          ? `الفترة الأولى: ${p1.subject} (${p1.startTime} – ${p1.endTime})`
          : null;

    return {
      stageName,
      dayName: day.dayName,
      dateText,
      gregorianDateText,
      periodNumber: schedule.periodNumber,
      periodLabel: isP1 ? 'الفترة الأولى' : 'الفترة الثانية',
      subject: schedule.subject,
      timeRange: `${schedule.startTime} – ${schedule.endTime}`,
      statusTag,
      tone,
      secondaryPeriodSummary,
    };
  }

  // Break between Period 1 and Period 2 -> smoothly show Period 2 as upcoming next
  if (schedule.stage === CountdownStage.BREAK && p2Enabled) {
    return {
      stageName,
      dayName: day.dayName,
      dateText,
      gregorianDateText,
      periodNumber: 2,
      periodLabel: 'الفترة الثانية',
      subject: p2.subject || 'الفترة الثانية',
      timeRange: `${p2.startTime} – ${p2.endTime}`,
      statusTag: 'بعد الفسحة',
      tone: 'break',
      secondaryPeriodSummary: p1Enabled
        ? `انتهت الأولى: ${p1.subject} (${p1.startTime} – ${p1.endTime})`
        : null,
    };
  }

  // Morning blocks or IDLE (before first period or after last period)
  const nowSec = parseTimeToSeconds(schedule.effectiveClockHHMMSS);
  const p1EndSec = parseTimeToSeconds(p1.endTime);
  const p2StartSec = parseTimeToSeconds(p2.startTime);

  // If Period 2 is enabled and we're past Period 1 end, show Period 2
  if (p2Enabled && nowSec >= p1EndSec) {
    const isAfterP2 = nowSec >= parseTimeToSeconds(p2.endTime);
    return {
      stageName,
      dayName: day.dayName,
      dateText,
      gregorianDateText,
      periodNumber: 2,
      periodLabel: 'الفترة الثانية',
      subject: p2.subject || 'الفترة الثانية',
      timeRange: `${p2.startTime} – ${p2.endTime}`,
      statusTag: isAfterP2 ? 'انتهت' : nowSec < p2StartSec ? 'قادمة' : 'جاري الآن',
      tone: isAfterP2 ? 'idle' : 'waiting',
      secondaryPeriodSummary: p1Enabled
        ? `الفترة الأولى: ${p1.subject} (${p1.startTime} – ${p1.endTime})`
        : null,
    };
  }

  // Otherwise show Period 1 (upcoming in morning, or ended after single-period exam)
  const chosenPeriod = p1Enabled ? p1 : p2;
  const chosenNum: 1 | 2 = p1Enabled ? 1 : 2;
  const isAfterChosen = nowSec >= parseTimeToSeconds(chosenPeriod.endTime);

  return {
    stageName,
    dayName: day.dayName,
    dateText,
    gregorianDateText,
    periodNumber: chosenNum,
    periodLabel: chosenNum === 1 ? 'الفترة الأولى' : 'الفترة الثانية',
    subject: chosenPeriod.subject || (chosenNum === 1 ? 'الفترة الأولى' : 'الفترة الثانية'),
    timeRange: `${chosenPeriod.startTime} – ${chosenPeriod.endTime}`,
    statusTag: isAfterChosen ? 'انتهت اليوم' : 'قادمة اليوم',
    tone: isAfterChosen ? 'idle' : 'waiting',
    secondaryPeriodSummary:
      chosenNum === 1 && p2Enabled
        ? `الفترة الثانية: ${p2.subject} (${p2.startTime} – ${p2.endTime})`
        : null,
  };
}

export interface ResolvedProctorDuty {
  proctorName: string;
  reserve1: string;
  reserve2: string;
  fromSchedule: boolean;
}

const GENERIC_PROCTOR_PLACEHOLDERS = new Set([
  '',
  'مشرف اللجنة',
  'المراقب',
  'مراقب اللجنة',
  'غير محدد',
]);

export function isRealProctorName(name?: string | null): boolean {
  const cleaned = (name ?? '').trim();
  return cleaned.length > 0 && !GENERIC_PROCTOR_PLACEHOLDERS.has(cleaned);
}

function findCommitteeSlotInDay(
  dayMap: Record<string, { period1?: Record<string, CommitteeProctorDuty>; period2?: Record<string, CommitteeProctorDuty> }> | undefined,
  preferredStageId: string,
  committee: Committee,
  primaryPeriod: 'period1' | 'period2'
): CommitteeProctorDuty | null {
  if (!dayMap) return null;

  const stageKeys = [
    preferredStageId,
    ...Object.keys(dayMap).filter((k) => k !== preferredStageId),
  ];
  const periodKeys: Array<'period1' | 'period2'> =
    primaryPeriod === 'period2' ? ['period2', 'period1'] : ['period1', 'period2'];
  const committeeKeys = Array.from(
    new Set([committee.id, `com-${committee.number}`].filter(Boolean))
  );

  for (const stKey of stageKeys) {
    const stageEntry = dayMap[stKey];
    if (!stageEntry) continue;
    for (const pKey of periodKeys) {
      const periodMap = stageEntry[pKey];
      if (!periodMap) continue;
      for (const cKey of committeeKeys) {
        const slot = periodMap[cKey];
        if (slot && isRealProctorName(slot.proctor)) {
          return slot;
        }
      }
    }
  }
  return null;
}

export function resolveCommitteeProctorDuty(
  session: ExamSession,
  committee: Committee,
  schedule: LiveScheduleState,
  teachers: TeacherRecord[] = [],
  allCommittees: Committee[] = []
): ResolvedProctorDuty {
  const stageId = committee.stageId || session.activeStageId || schedule.stageId;
  const displayPeriod = resolveScheduledPeriodForDisplay(schedule);
  const primaryPeriod: 'period1' | 'period2' =
    displayPeriod.periodNumber === 2 ? 'period2' : 'period1';

  // 1. Exact active day in weekly proctor schedule (preferred stage -> any stage -> fallback period)
  const todayMap = session.proctorSchedule?.[schedule.day.id];
  const todaySlot = findCommitteeSlotInDay(todayMap, stageId, committee, primaryPeriod);
  if (todaySlot && isRealProctorName(todaySlot.proctor)) {
    return {
      proctorName: todaySlot.proctor.trim(),
      reserve1: todaySlot.reserve1?.trim() || '',
      reserve2: todaySlot.reserve2?.trim() || '',
      fromSchedule: true,
    };
  }

  // Collect teachers already explicitly assigned on today's schedule so fallbacks avoid duplicates
  const usedNamesToday = new Set<string>();
  if (todayMap) {
    for (const stEntry of Object.values(todayMap)) {
      const pMap = stEntry?.[primaryPeriod] ?? stEntry?.period1;
      if (!pMap) continue;
      for (const duty of Object.values(pMap)) {
        if (isRealProctorName(duty?.proctor)) {
          usedNamesToday.add(duty.proctor.trim());
        }
      }
    }
  }

  // 2. Explicit non-placeholder proctorName saved directly on the committee
  if (isRealProctorName(committee.proctorName)) {
    return {
      proctorName: committee.proctorName.trim(),
      reserve1: '',
      reserve2: '',
      fromSchedule: false,
    };
  }

  // 3. Teacher explicitly linked to this committee in the teachers table (assignedCommitteeId)
  const linkedTeacher = teachers.find(
    (t) =>
      (t.assignedCommitteeId === committee.id ||
        t.assignedCommitteeId === `com-${committee.number}`) &&
      isRealProctorName(t.name)
  );
  if (linkedTeacher) {
    return {
      proctorName: linkedTeacher.name.trim(),
      reserve1: '',
      reserve2: '',
      fromSchedule: false,
    };
  }

  // 4. Nearest populated day in proctorSchedule for this committee (e.g. newly unlocked/added day)
  if (session.proctorSchedule) {
    const orderedDayIds = Array.from(
      new Set([
        ...(session.stages?.[0]?.scheduleDays?.map((d) => d.id) ?? []),
        ...Object.keys(session.proctorSchedule),
      ])
    ).filter((id) => id !== schedule.day.id);

    for (const otherDayId of orderedDayIds) {
      const otherSlot = findCommitteeSlotInDay(
        session.proctorSchedule[otherDayId],
        stageId,
        committee,
        primaryPeriod
      );
      if (otherSlot && isRealProctorName(otherSlot.proctor)) {
        const candidate = otherSlot.proctor.trim();
        if (!usedNamesToday.has(candidate)) {
          return {
            proctorName: candidate,
            reserve1: otherSlot.reserve1?.trim() || '',
            reserve2: otherSlot.reserve2?.trim() || '',
            fromSchedule: true,
          };
        }
      }
    }
  }

  // 5. Direct deterministic 1-to-1 reading from teachers table (جدول المعلمين)
  const uniqueTeachers = Array.from(
    new Set(teachers.map((t) => t.name.trim()).filter(isRealProctorName))
  );
  if (uniqueTeachers.length > 0) {
    const availablePool = uniqueTeachers.filter((name) => !usedNamesToday.has(name));
    const pool = availablePool.length > 0 ? availablePool : uniqueTeachers;
    const sorted = [...allCommittees].sort((a, b) => a.number - b.number);
    const orderIdx = sorted.findIndex((c) => c.id === committee.id);
    const slotIdx = orderIdx >= 0 ? orderIdx : Math.max(0, committee.number - 1);
    return {
      proctorName: pool[slotIdx % pool.length],
      reserve1: '',
      reserve2: '',
      fromSchedule: false,
    };
  }

  // 6. Final fallback only when no teachers or proctor assignments exist yet
  return {
    proctorName: (committee.proctorName || 'مشرف اللجنة').trim() || 'مشرف اللجنة',
    reserve1: '',
    reserve2: '',
    fromSchedule: false,
  };
}

export function buildAutoProctorSchedule(
  stages: StageSchedule[],
  committees: Committee[],
  teachers: TeacherRecord[],
  defaultStageId: string
): ProctorScheduleTable {
  const uniqueTeacherNames = Array.from(
    new Set(teachers.map((t) => t.name.trim()).filter(Boolean))
  );
  const result: ProctorScheduleTable = {};
  if (uniqueTeacherNames.length === 0 || stages.length === 0) return result;

  const baseDays = stages[0]?.scheduleDays ?? DEFAULT_EXAM_DAYS;
  const sortedCommittees = [...committees].sort((a, b) => a.number - b.number);

  const rotatePool = (offset: number): string[] => {
    const len = uniqueTeacherNames.length;
    const shift = ((offset % len) + len) % len;
    return [...uniqueTeacherNames.slice(shift), ...uniqueTeacherNames.slice(0, shift)];
  };

  baseDays.forEach((baseDay, dayIdx) => {
    const dayEntry: Record<
      string,
      {
        period1: Record<string, CommitteeProctorDuty>;
        breakSupervisors: string[];
        period2: Record<string, CommitteeProctorDuty>;
      }
    > = {};

    // Initialize empty entries per stage
    for (const stage of stages) {
      dayEntry[stage.id] = {
        period1: {},
        breakSupervisors: ['', '', '', '', ''],
        period2: {},
      };
    }

    // Helper to fill a period (period1 or period2) across ALL stages without ANY duplicate teacher
    const fillPeriodWithoutDuplicates = (periodKey: 'period1' | 'period2', offset: number) => {
      const pool = rotatePool(offset);
      let cursor = 0;

      const activeStageCommittees: Array<{ stageId: string; committeeId: string }> = [];
      for (const stage of stages) {
        const stageDay =
          stage.scheduleDays.find((d) => d.id === baseDay.id) ?? stage.scheduleDays[dayIdx];
        if (stageDay?.closed) continue;
        if (periodKey === 'period2' && stageDay?.period2?.enabled === false) continue;

        const stCommittees = sortedCommittees.filter(
          (c) => (c.stageId || defaultStageId) === stage.id
        );
        for (const c of stCommittees) {
          activeStageCommittees.push({ stageId: stage.id, committeeId: c.id });
          dayEntry[stage.id][periodKey][c.id] = { proctor: '', reserve1: '', reserve2: '' };
        }
      }

      // Pass 1: Primary Proctor (المراقب)
      for (const item of activeStageCommittees) {
        if (cursor >= pool.length) break;
        dayEntry[item.stageId][periodKey][item.committeeId].proctor = pool[cursor++];
      }
      // Pass 2: 1st Standby (منتظر أول)
      for (const item of activeStageCommittees) {
        if (cursor >= pool.length) break;
        dayEntry[item.stageId][periodKey][item.committeeId].reserve1 = pool[cursor++];
      }
      // Pass 3: 2nd Standby (منتظر ثاني)
      for (const item of activeStageCommittees) {
        if (cursor >= pool.length) break;
        dayEntry[item.stageId][periodKey][item.committeeId].reserve2 = pool[cursor++];
      }
    };

    fillPeriodWithoutDuplicates('period1', dayIdx * 3);
    fillPeriodWithoutDuplicates(
      'period2',
      dayIdx * 3 + Math.max(1, Math.floor(uniqueTeacherNames.length / 2))
    );

    // Break Supervision (إشراف الفسحة): 5 unique slots per stage without duplicates on the same day
    const breakPool = rotatePool(dayIdx * 5 + 2);
    let breakCursor = 0;
    for (const stage of stages) {
      const stageDay =
        stage.scheduleDays.find((d) => d.id === baseDay.id) ?? stage.scheduleDays[dayIdx];
      if (stageDay?.closed) continue;
      const slots = ['', '', '', '', ''];
      for (let i = 0; i < 5; i++) {
        if (breakCursor >= breakPool.length) break;
        slots[i] = breakPool[breakCursor++];
      }
      dayEntry[stage.id].breakSupervisors = slots;
    }

    result[baseDay.id] = dayEntry;
  });

  return result;
}

export const CURRENT_SCHEDULE_DEFAULT_VERSION = 2;

/**
 * One-time idempotent migration for existing workspaces still storing the legacy
 * 09:30 exam timetable. Upgrades timings to the official 07:00 attendance / 07:30 exam
 * defaults (Sunday & Wednesday 07:30–10:00, Monday & Tuesday 07:30–09:30) and stamps
 * `scheduleDefaultVersion = 2` so subsequent manual edits by the user are never overwritten.
 */
export function migrateLegacyScheduleDefaults(
  session: ExamSession
): { session: ExamSession; migrated: boolean } {
  if ((session.scheduleDefaultVersion ?? 0) >= CURRENT_SCHEDULE_DEFAULT_VERSION) {
    return { session, migrated: false };
  }

  const currentStages = getSessionStages(session);
  const hasLegacy0930 = currentStages.some((st) =>
    st.scheduleDays.some(
      (d) => !d.closed && d.period1?.enabled && d.period1?.startTime === '09:30'
    )
  );

  if (!hasLegacy0930) {
    return {
      session: { ...session, scheduleDefaultVersion: CURRENT_SCHEDULE_DEFAULT_VERSION },
      migrated: false,
    };
  }

  const migratedStages: StageSchedule[] = currentStages.map((st) => {
    const isMiddle = st.id === 'stage-middle' || st.name.includes('متوسط');
    const defaultsById = new Map(
      (isMiddle ? DEFAULT_MIDDLE_EXAM_DAYS : DEFAULT_EXAM_DAYS).map((d) => [d.id, d])
    );

    const monDay = st.scheduleDays.find((d) => d.id === 'day-mon');
    const tueDay = st.scheduleDays.find((d) => d.id === 'day-tue');
    const hasLegacyMonTueSwap =
      monDay?.period1?.subject?.trim() === 'العلوم' &&
      tueDay?.period1?.subject?.trim() === 'اللغة الإنجليزية';

    const nextDays = st.scheduleDays.map((day) => {
      const def = defaultsById.get(day.id);
      if (!def) {
        return {
          ...day,
          period1: {
            ...day.period1,
            startTime: day.period1.startTime === '09:30' ? '07:30' : day.period1.startTime,
            endTime: day.period1.startTime === '09:30' ? '09:30' : day.period1.endTime,
          },
        };
      }

      let nextSubject = day.period1.subject;
      if (hasLegacyMonTueSwap && (day.id === 'day-mon' || day.id === 'day-tue')) {
        nextSubject = def.period1.subject;
      } else if (
        isMiddle &&
        day.id === 'day-wed' &&
        day.period1.subject?.trim() === 'اللغة العربية'
      ) {
        nextSubject = 'لغتي';
      }

      return {
        ...day,
        period1: {
          ...day.period1,
          subject: nextSubject,
          startTime: def.period1.startTime,
          endTime: def.period1.endTime,
        },
        breakStart: def.breakStart,
        breakEnd: def.breakEnd,
        period2: {
          ...day.period2,
          startTime: def.period2.startTime,
          endTime: def.period2.endTime,
        },
      };
    });

    return {
      ...st,
      morningBlocks: DEFAULT_MORNING_BLOCKS.map((b) => ({ ...b })),
      scheduleDays: nextDays,
    };
  });

  const activeStage =
    migratedStages.find((s) => s.id === session.activeStageId) ?? migratedStages[0];

  return {
    migrated: true,
    session: {
      ...session,
      scheduleDefaultVersion: CURRENT_SCHEDULE_DEFAULT_VERSION,
      stages: migratedStages,
      morningBlocks: activeStage
        ? activeStage.morningBlocks.map((b) => ({ ...b }))
        : DEFAULT_MORNING_BLOCKS.map((b) => ({ ...b })),
      scheduleDays: activeStage
        ? activeStage.scheduleDays.map((d) => ({
            ...d,
            period1: { ...d.period1 },
            period2: { ...d.period2 },
          }))
        : DEFAULT_EXAM_DAYS.map((d) => ({
            ...d,
            period1: { ...d.period1 },
            period2: { ...d.period2 },
          })),
    },
  };
}


