import { jsPDF } from 'jspdf';
import {
  AttendanceStatus,
  Committee,
  CommitteeDayArchiveMap,
  ExamSession,
  StageSchedule,
} from '../types/control';
import { getActiveArabicFontFamily } from './brandFont';
import { resolveControlProfile } from './controlProfile';
import { resolveUnifiedGradeForStage } from './questionEnvelopePdf';
import { drawRcjyFormBranding, drawRcjyLogoInBox, loadRcjyLogoImage } from './rcjyBrand';
import { ExamDayOption, getExamDaysList } from './schedule';

const SCHOOL_LINE = 'بمدرسة ابن الجوزي للموهوبين';

export interface StageReportCommitteeRow {
  name: string;
  total: number;
  present: number;
  absent: number;
  late: number;
  submitted: boolean;
}

export interface StageReportData {
  stageName: string;
  dayName: string;
  dateText: string;
  termText: string;
  closed: boolean;
  committees: StageReportCommitteeRow[];
  totals: StageReportCommitteeRow;
  unmarked: number;
  examChair: string;
  principal: string;
}

export interface StageReportSource {
  session: ExamSession;
  committees: Committee[];
  dayArchives: CommitteeDayArchiveMap;
}

/** Late students are kept per calendar date, so a new exam week starts empty. */
export function getLateDayKey(day: Pick<ExamDayOption, 'id' | 'gregorianIso'>): string {
  return day.gregorianIso || day.id;
}

/** Committees can seat both stages together, so the student's own grade decides the stage. */
function studentStageId(grade: string | undefined, committeeStageId: string): string {
  if (committeeStageId !== 'stage-elementary' && committeeStageId !== 'stage-middle') {
    return committeeStageId;
  }
  const rank = resolveUnifiedGradeForStage(grade, committeeStageId)?.rank;
  if (!rank || rank === 9) return committeeStageId;
  return rank > 10 ? 'stage-middle' : 'stage-elementary';
}

export function buildStageReport(
  source: StageReportSource,
  stage: StageSchedule,
  dayId: string
): StageReportData {
  const { session, committees, dayArchives } = source;
  const dayOption = getExamDaysList(session, stage.id).find((d) => d.id === dayId);
  const day = stage.scheduleDays.find((d) => d.id === dayId);
  const late = new Set(dayOption ? session.lateStudents?.[getLateDayKey(dayOption)] ?? [] : []);
  const profile = resolveControlProfile(session);

  const archives = new Map(
    Object.values(dayArchives)
      .filter((a) => a.dayId === dayId)
      .map((a) => [a.committeeId, a])
  );

  let unmarked = 0;
  const rows: StageReportCommitteeRow[] = [];
  for (const c of [...committees].sort((a, b) => a.number - b.number)) {
    const committeeStage = c.stageId || session.activeStageId;
    const archive = archives.get(c.id);
    const byId = new Map((archive?.students ?? []).map((s) => [s.id, s]));
    const bySeat = new Map(
      (archive?.students ?? []).map((s) => [`${s.seatNumber}::${s.name}`, s])
    );
    const students = (c.students ?? []).filter(
      (s) => studentStageId(s.grade, committeeStage) === stage.id
    );
    const listed = (c.students ?? []).length > 0;
    if (listed ? students.length === 0 : committeeStage !== stage.id) continue;

    const row: StageReportCommitteeRow = {
      name: c.name || `لجنة ${c.number}`,
      total: listed ? students.length : c.studentCount || 0,
      present: 0,
      absent: 0,
      late: 0,
      submitted: Boolean(archive?.attendanceSubmittedAt),
    };
    for (const s of students) {
      const status = (byId.get(s.id) ?? bySeat.get(`${s.seatNumber}::${s.name}`))?.status;
      if (status === AttendanceStatus.PRESENT) row.present += 1;
      else if (status === AttendanceStatus.ABSENT) row.absent += 1;
      if (late.has(`${c.id}::${s.id}`)) row.late += 1;
    }
    unmarked += row.total - row.present - row.absent;
    rows.push(row);
  }

  const sum = (key: 'total' | 'present' | 'absent' | 'late') =>
    rows.reduce((acc, r) => acc + r[key], 0);

  return {
    stageName: stage.name,
    dayName: dayOption?.dayName || day?.dayName || '',
    dateText: dayOption?.dateText || '',
    termText: `الفصل الدراسي ${profile.semester ?? ''} ${profile.academicYear ?? ''}`.trim(),
    closed: !day || Boolean(day.closed),
    committees: rows,
    totals: {
      name: 'الإجمالي',
      total: sum('total'),
      present: sum('present'),
      absent: sum('absent'),
      late: sum('late'),
      submitted: rows.length > 0 && rows.every((r) => r.submitted),
    },
    unmarked,
    examChair: profile.examCommitteeChair,
    principal: profile.schoolPrincipal,
  };
}

const NAVY = '#0A2A66';
const TEXT = '#0F172A';
const MUTED = '#475569';
const LINE = '#CBD5E1';
const GREEN = '#047857';
const RED = '#B91C1C';
const AMBER = '#B45309';

/** Draws one A4 portrait report page. All positions below are in millimetres. */
export async function renderStageReportCanvas(
  canvas: HTMLCanvasElement,
  data: StageReportData,
  targetWidthPx = 1654
): Promise<void> {
  try {
    await document.fonts?.ready;
  } catch {
    // ignore font errors
  }
  const logo = await loadRcjyLogoImage();
  const width = Math.round(targetWidthPx);
  const height = Math.round((width * 297) / 210);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const u = width / 210;
  const font = getActiveArabicFontFamily();
  const L = 10;
  const R = 200;
  const W = R - L;

  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x * u, y * u, w * u, h * u);
  };
  const box = (x: number, y: number, w: number, h: number, color = LINE, lw = 0.25) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lw * u;
    ctx.strokeRect(x * u, y * u, w * u, h * u);
  };
  const text = (
    value: string | number,
    x: number,
    y: number,
    size: number,
    color = TEXT,
    align: CanvasTextAlign = 'center',
    maxW = 0,
    weight = 700
  ) => {
    const str = String(value);
    let s = size;
    ctx.font = `${weight} ${s * u}px ${font}`;
    while (maxW > 0 && s > 1.8 && ctx.measureText(str).width > maxW * u) {
      s -= 0.1;
      ctx.font = `${weight} ${s * u}px ${font}`;
    }
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(str, x * u, y * u);
  };

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';

  // Visual identity rule: the logo stands alone, every text starts below the line
  drawRcjyLogoInBox(ctx, logo, 152 * u, 10 * u, 48 * u, 17 * u, 'right');
  rect(L, 30, W, 0.6, NAVY);
  text('التقرير اليومي لسير الاختبارات', 105, 37.5, 5.2, NAVY, 'center', W);
  text(SCHOOL_LINE, 105, 45.5, 4.8, NAVY, 'center', W);
  text(data.stageName, R, 53, 4.2, '#7030A0', 'right', 62);
  text(`${data.dayName} ${data.dateText}`, 105, 53, 3.4, TEXT, 'center', 60);
  text(data.termText, L, 53, 3.4, TEXT, 'left', 62);

  // Four headline counts, right to left
  const t = data.totals;
  const tiles: Array<[string, number, string]> = [
    ['عدد اللجان', data.committees.length, NAVY],
    ['عدد الحاضرين', t.present, GREEN],
    ['عدد الغائبين', t.absent, RED],
    ['عدد المتأخرين', t.late, AMBER],
  ];
  const tileW = (W - 12) / 4;
  tiles.forEach(([label, value, color], i) => {
    const x = R - tileW - i * (tileW + 4);
    rect(x, 58, tileW, 24, '#F8FAFC');
    rect(x, 58, tileW, 1, color);
    box(x, 58, tileW, 24);
    text(label, x + tileW / 2, 64.5, 3.7, MUTED);
    text(value, x + tileW / 2, 74.5, 9.5, color);
  });
  const submitted = data.committees.filter((c) => c.submitted).length;
  text(
    `إجمالي الطلاب: ${t.total}   |   لم يُرصد حضورهم: ${data.unmarked}   |   لجان اعتمدت كشف الحضور: ${submitted} من ${data.committees.length}`,
    105, 87.5, 3.3, TEXT, 'center', W, 600
  );

  // Rows share the free height so the report always stays on one page
  const cH = Math.min(12, 140 / (Math.max(1, data.committees.length) + 1));

  // Attendance table
  text('الحضور حسب اللجان', R, 95, 4.2, NAVY, 'right');
  let y = 99;
  const cols = [44, 28, 28, 28, 28, 34];
  const drawRow = (cells: Array<string | number>, h: number, bg: string, colors: string[], size: number) => {
    rect(L, y, W, h, bg);
    let right = R;
    cells.forEach((cell, i) => {
      box(right - cols[i], y, cols[i], h);
      text(cell, right - cols[i] / 2, y + h * 0.53, size, colors[i] ?? TEXT, 'center', cols[i] - 3);
      right -= cols[i];
    });
    y += h;
  };
  const white = cols.map(() => '#FFFFFF');
  drawRow(['اللجنة', 'الطلاب', 'الحاضرون', 'الغائبون', 'المتأخرون', 'كشف الحضور'], 8, NAVY, white, 3.4);
  const cSize = Math.min(4, cH * 0.5);
  data.committees.forEach((c, i) =>
    drawRow(
      [c.name, c.total, c.present, c.absent, c.late, c.submitted ? 'معتمد' : 'لم يعتمد'],
      cH,
      i % 2 ? '#F8FAFC' : '#FFFFFF',
      [TEXT, TEXT, GREEN, c.absent ? RED : TEXT, c.late ? AMBER : TEXT, c.submitted ? GREEN : MUTED],
      cSize
    )
  );
  if (data.committees.length === 0) {
    box(L, y, W, cH);
    text('لا توجد لجان مسجلة لهذه المرحلة', 105, y + cH / 2, 3.4, MUTED);
    y += cH;
  }
  drawRow(
    [t.name, t.total, t.present, t.absent, t.late, `${submitted} من ${data.committees.length}`],
    cH, '#E8EEF8', cols.map(() => NAVY), cSize
  );
  box(L, 99, W, y - 99, NAVY, 0.4);

  if (data.closed) {
    text('لا يوجد اختبار لهذه المرحلة في هذا اليوم', 105, y + 7, 3.6, MUTED);
  }

  // Signatures
  const sign = (role: string, name: string, x: number) => {
    text(role, x, 264, 3.5, '#7030A0');
    text(name, x, 270, 3.6, NAVY, 'center', 80);
    rect(x - 25, 279.5, 50, 0.25, '#94A3B8');
  };
  sign('رئيس لجنة الاختبارات', data.examChair, 152);
  sign('مدير المدرسة', data.principal, 58);
  drawRcjyFormBranding(ctx, width, height, { marginX: L * u, fontFamily: font });
}

/** Saves the given reports as one PDF, one page for each stage. */
export async function exportStageReportsPdf(reports: StageReportData[], fileName: string): Promise<void> {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const canvas = document.createElement('canvas');
  for (let i = 0; i < reports.length; i++) {
    await renderStageReportCanvas(canvas, reports[i], 1860);
    if (i > 0) pdf.addPage('a4', 'portrait');
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
  }
  pdf.save(fileName);
}
