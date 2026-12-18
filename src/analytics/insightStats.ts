import { toLocalDateKey } from '../data/musicData';
import type { ListeningEvent } from '../types/music';

/**
 * Listening calendar for the Stats screen (heatmap + record streak), derived from the
 * listening events the app already records.
 */

const DAY_MS = 86_400_000;

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

function eventTime(ev: ListeningEvent): number {
  const t = Date.parse(ev.playedAtIso);
  return Number.isNaN(t) ? NaN : t;
}

/* ---------------------------------------------------------------------------
 * 1. Listening calendar (heatmap) + record streak
 * ------------------------------------------------------------------------- */

export interface CalendarDay {
  key: string;
  date: Date;
  plays: number;
  /** 0 = no plays, 1..4 = intensity relative to the busiest day */
  level: 0 | 1 | 2 | 3 | 4;
  /** Day after today (padding of the current week) */
  future: boolean;
}

export interface ListeningCalendar {
  /** Columns of 7 days (Monday first), oldest week first */
  weeks: CalendarDay[][];
  activeDays: number;
  bestStreak: number;
  busiestDay: { key: string; date: Date; plays: number } | null;
}

export function computeListeningCalendar(events: ListeningEvent[], weeksBack = 26): ListeningCalendar {
  const playsByDay = new Map<string, number>();
  for (const ev of events) {
    const t = eventTime(ev);
    if (Number.isNaN(t)) continue;
    const key = toLocalDateKey(new Date(t));
    playsByDay.set(key, (playsByDay.get(key) ?? 0) + 1);
  }

  // Record streak over the whole history (not only the visible weeks)
  const sortedKeys = [...playsByDay.keys()].sort();
  let bestStreak = 0;
  let run = 0;
  let prev: Date | null = null;
  for (const key of sortedKeys) {
    const [y, m, d] = key.split('-').map(Number);
    const day = new Date(y, m - 1, d);
    run = prev && Math.round((day.getTime() - prev.getTime()) / DAY_MS) === 1 ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
    prev = day;
  }

  let busiestDay: ListeningCalendar['busiestDay'] = null;
  for (const [key, plays] of playsByDay) {
    if (!busiestDay || plays > busiestDay.plays) {
      const [y, m, d] = key.split('-').map(Number);
      busiestDay = { key, date: new Date(y, m - 1, d), plays };
    }
  }

  const today = startOfLocalDay(new Date());
  const mondayOffset = (today.getDay() + 6) % 7; // 0 = Monday
  const firstMonday = addDays(today, -mondayOffset - (weeksBack - 1) * 7);

  // Intensity is relative to the busiest visible day, in four even steps
  let visibleMax = 0;
  for (let i = 0; i < weeksBack * 7; i += 1) {
    visibleMax = Math.max(visibleMax, playsByDay.get(toLocalDateKey(addDays(firstMonday, i))) ?? 0);
  }

  const weeks: CalendarDay[][] = [];
  for (let w = 0; w < weeksBack; w += 1) {
    const col: CalendarDay[] = [];
    for (let d = 0; d < 7; d += 1) {
      const date = addDays(firstMonday, w * 7 + d);
      const key = toLocalDateKey(date);
      const plays = playsByDay.get(key) ?? 0;
      const level =
        plays === 0 || visibleMax === 0
          ? 0
          : (Math.min(4, Math.max(1, Math.ceil((plays / visibleMax) * 4))) as 1 | 2 | 3 | 4);
      col.push({ key, date, plays, level, future: date.getTime() > today.getTime() });
    }
    weeks.push(col);
  }

  return { weeks, activeDays: playsByDay.size, bestStreak, busiestDay };
}
