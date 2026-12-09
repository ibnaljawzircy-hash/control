import {
  Committee,
  CommitteeRequest,
  REQUEST_STATUS_META,
  REQUEST_TYPE_META,
} from '../types/control';
import { toLatinDigits } from './digits';

export function formatClock(date: Date): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatElapsed(isoDate: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(isoDate).getTime()) / 1000));
  if (diffSec < 60) {
    return `00:${String(diffSec).padStart(2, '0')}`;
  }
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (mins < 60) {
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${String(hours).padStart(2, '0')}:${String(remMins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatTimeShort(isoDate: string): string {
  const d = new Date(isoDate);
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function formatDurationBetween(startIso: string, endIso?: string): string {
  if (!endIso) return '—';
  const diffSec = Math.max(0, Math.floor((new Date(endIso).getTime() - new Date(startIso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec} ث`;
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return secs > 0 ? `${mins} د ${secs} ث` : `${mins} د`;
}

export function exportRequestsCsv(
  requests: CommitteeRequest[],
  committees: Committee[]
): void {
  const committeeMap = new Map(committees.map((c) => [c.id, c]));
  const headers = [
    'وقت الطلب',
    'اللجنة',
    'القاعة',
    'الملاحظ',
    'نوع الطلب',
    'اسم الطالب',
    'رقم المقعد',
    'الأدوات / السبب',
    'ملاحظات',
    'الحالة',
    'تمت المعالجة بواسطة',
    'زمن الاستجابة',
  ];

  const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;

  const rows = requests.map((req) => {
    const com = committeeMap.get(req.committeeId);
    return [
      toLatinDigits(new Date(req.createdAt).toLocaleTimeString('ar-SA-u-nu-latn')),
      com?.name ?? req.committeeId,
      com?.room ?? '',
      com?.proctorName ?? '',
      REQUEST_TYPE_META[req.type].label,
      req.studentName ?? '',
      req.seatNumber ?? '',
      (req.items ?? []).join(' - '),
      req.notes ?? '',
      REQUEST_STATUS_META[req.status].label,
      req.handledBy ?? '',
      formatDurationBetween(req.createdAt, req.resolvedAt),
    ]
      .map(escapeCsv)
      .join(',');
  });

  const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `سجل-كنترول-الاختبارات-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
