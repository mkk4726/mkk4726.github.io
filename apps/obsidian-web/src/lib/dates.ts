import type { TimezoneMode } from '../types';

const WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토'] as const;

export function resolveTimezone(mode: TimezoneMode): string {
  if (mode === 'auto') {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul';
  }
  return mode;
}

export function getZonedParts(date: Date, mode: TimezoneMode): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekdayIndex: number;
} {
  const timeZone = resolveTimezone(mode);
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const hour = Number(parts.hour) === 24 ? 0 : Number(parts.hour);
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour,
    minute: Number(parts.minute),
    weekdayIndex: weekdayMap[parts.weekday] ?? 0,
  };
}

export function formatDateISO(date: Date, mode: TimezoneMode): string {
  const p = getZonedParts(date, mode);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function formatTimeHHMM(date: Date, mode: TimezoneMode): string {
  const p = getZonedParts(date, mode);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

export function shiftDateISO(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function getKoreanWeekday(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return WEEKDAYS_KO[dt.getUTCDay()];
}

/** ISO 8601 week year and week number (equivalent to moment's GGGG-[W]WW) */
export function getIsoWeekInfo(isoDate: string): { isoYear: number; isoWeek: number; label: string } {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const isoYear = dt.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const isoWeek = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return {
    isoYear,
    isoWeek,
    label: `${isoYear}-W${String(isoWeek).padStart(2, '0')}`,
  };
}

export function getYearMonth(isoDate: string): string {
  return isoDate.slice(0, 7);
}

export interface TripDayItem {
  date: string;
  shortLabel: string;
  weekday: string;
  noteFilename: string;
  tag: string;
}

export const UK_TRIP_DAYS: TripDayItem[] = [
  { date: '2026-12-12', shortLabel: '12/12', weekday: '토', noteFilename: '2026-12-12 (토).md', tag: '출발·도착' },
  { date: '2026-12-13', shortLabel: '12/13', weekday: '일', noteFilename: '2026-12-13 (일).md', tag: '테이트·소호' },
  { date: '2026-12-14', shortLabel: '12/14', weekday: '월', noteFilename: '2026-12-14 (월).md', tag: '해리포터' },
  { date: '2026-12-15', shortLabel: '12/15', weekday: '화', noteFilename: '2026-12-15 (화).md', tag: '박물관·하이드' },
  { date: '2026-12-16', shortLabel: '12/16', weekday: '수', noteFilename: '2026-12-16 (수).md', tag: '라이언 킹' },
  { date: '2026-12-17', shortLabel: '12/17', weekday: '목', noteFilename: '2026-12-17 (목).md', tag: '캠든·운하' },
  { date: '2026-12-18', shortLabel: '12/18', weekday: '금', noteFilename: '2026-12-18 (금).md', tag: '템스·공연' },
  { date: '2026-12-19', shortLabel: '12/19', weekday: '토', noteFilename: '2026-12-19 (토).md', tag: '기타·음악' },
  { date: '2026-12-20', shortLabel: '12/20', weekday: '일', noteFilename: '2026-12-20 (일).md', tag: '꽃시장·재즈' },
  { date: '2026-12-21', shortLabel: '12/21', weekday: '월', noteFilename: '2026-12-21 (월).md', tag: '출국' },
  { date: '2026-12-22', shortLabel: '12/22', weekday: '화', noteFilename: '2026-12-22 (화).md', tag: '귀국' },
];
