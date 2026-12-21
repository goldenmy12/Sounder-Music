/**
 * Monthly listening archive: compact totals of every month, updated with each play.
 *
 * The play history keeps only the latest 1000 plays, which is a few weeks for someone who
 * listens a lot. The Rewind (monthly and yearly) reads this archive instead, so a whole year is
 * still counted. Months are backfilled once from the history (first run after the update).
 */
import { useSyncExternalStore } from 'react';
import { toLocalDateKey } from '../data/musicData';
import type { ListeningEvent } from '../types/music';

export interface ArchivedTrack {
  /** Library track id when the play had one */
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  plays: number;
  minutes: number;
}

export interface RewindMonthArchive {
  /** "YYYY-MM" */
  key: string;
  plays: number;
  minutes: number;
  /** Minutes per local day ("YYYY-MM-DD") */
  days: Record<string, number>;
  /** Minutes per song per day (the "mostly this song" line of the biggest day) */
  dayTracks: Record<string, Record<string, number>>;
  /** Minutes per hour of the day (0..23) */
  hours: number[];
  /** Per song; key = track id, or "title\0artist" in lowercase */
  tracks: Record<string, ArchivedTrack>;
  /** Minutes per song in each part of the day. Missing in months archived before it existed. */
  parts?: Record<DayPart, Record<string, number>>;
}

/** 0–5h, 6–11h, 12–17h, 18–23h */
export type DayPart = 'dawn' | 'morning' | 'afternoon' | 'night';
export const DAY_PARTS: DayPart[] = ['dawn', 'morning', 'afternoon', 'night'];

export function dayPartOf(hour: number): DayPart {
  return DAY_PARTS[Math.min(3, Math.floor(hour / 6))];
}

const emptyParts = (): Record<DayPart, Record<string, number>> => ({ dawn: {}, morning: {}, afternoon: {}, night: {} });

type Archive = Record<string, RewindMonthArchive>;

const STORAGE_KEY = 'sounder_rewind_archive_v1';
/** Two full years plus the current month */
const KEEP_MONTHS = 25;

let cache: Archive | null = null;
let saveTimer: number | null = null;
let version = 0;
let backfilled = false;
/** Plays recorded before the saved history was read: applied right after the backfill */
const pendingPlays: ListeningEvent[] = [];
const listeners = new Set<() => void>();

function load(): Archive {
  if (cache) return cache;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Archive) : {};
    cache = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    cache = {};
  }
  return cache;
}

function persistNow(): void {
  const archive = load();
  const keys = Object.keys(archive).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_MONTHS))) delete archive[k];
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(archive));
  } catch {
    // Storage full: the in-memory copy keeps working for this session
  }
}

function scheduleSave(): void {
  if (saveTimer !== null) return;
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    persistNow();
  }, 1500);
}

function notify(): void {
  version += 1;
  listeners.forEach((fn) => fn());
}

export function monthKeyOf(year: number, month: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}

function emptyMonth(key: string): RewindMonthArchive {
  return { key, plays: 0, minutes: 0, days: {}, dayTracks: {}, hours: new Array<number>(24).fill(0), tracks: {}, parts: emptyParts() };
}

function trackKeyOf(ev: ListeningEvent): string {
  return ev.trackId || `${ev.title}\u0000${ev.artist}`.toLowerCase();
}

function addEvent(archive: Archive, ev: ListeningEvent): void {
  const d = new Date(ev.playedAtIso);
  if (Number.isNaN(d.getTime())) return;
  const minutes = Number.isFinite(ev.listenedSec) && ev.listenedSec > 0 ? ev.listenedSec / 60 : 0;
  if (minutes <= 0) return;
  const key = monthKeyOf(d.getFullYear(), d.getMonth());
  const month = archive[key] ?? (archive[key] = emptyMonth(key));
  const dateKey = toLocalDateKey(d);
  const trackKey = trackKeyOf(ev);

  month.plays += 1;
  month.minutes += minutes;
  month.days[dateKey] = (month.days[dateKey] ?? 0) + minutes;
  const perDay = month.dayTracks[dateKey] ?? (month.dayTracks[dateKey] = {});
  perDay[trackKey] = (perDay[trackKey] ?? 0) + minutes;
  month.hours[d.getHours()] = (month.hours[d.getHours()] ?? 0) + minutes;
  const part = (month.parts ??= emptyParts())[dayPartOf(d.getHours())];
  part[trackKey] = (part[trackKey] ?? 0) + minutes;

  const entry =
    month.tracks[trackKey] ??
    (month.tracks[trackKey] = {
      id: ev.trackId || '',
      title: ev.title,
      artist: ev.artist,
      album: ev.album,
      genre: ev.genre || '',
      plays: 0,
      minutes: 0,
    });
  entry.plays += 1;
  entry.minutes += minutes;
  // Latest names win (tags may have been fixed since)
  entry.title = ev.title;
  entry.artist = ev.artist;
  entry.album = ev.album;
  if (ev.genre) entry.genre = ev.genre;
}

/** Adds one new play to its month. */
export function archivePlay(ev: ListeningEvent): void {
  if (!backfilled) {
    pendingPlays.push(ev);
    return;
  }
  addEvent(load(), ev);
  scheduleSave();
  notify();
}

/**
 * Builds the months the archive does not have yet from the saved play history. Months already
 * archived are left alone, so nothing is counted twice. Call once, with the history as saved.
 */
export function backfillRewindArchive(events: ListeningEvent[]): void {
  const archive = load();
  const fresh: Archive = {};
  // Months archived before the parts of the day were kept: read just that from the history
  const withoutParts = new Set(Object.keys(archive).filter((k) => !archive[k].parts));
  for (const ev of events) {
    const d = new Date(ev.playedAtIso);
    if (Number.isNaN(d.getTime())) continue;
    const known = archive[monthKeyOf(d.getFullYear(), d.getMonth())];
    if (known) {
      if (withoutParts.has(known.key) && ev.listenedSec > 0) {
        const part = (known.parts ??= emptyParts())[dayPartOf(d.getHours())];
        const trackKey = trackKeyOf(ev);
        part[trackKey] = (part[trackKey] ?? 0) + ev.listenedSec / 60;
      }
      continue;
    }
    addEvent(fresh, ev);
  }
  for (const key of Object.keys(fresh)) archive[key] = fresh[key];
  backfilled = true;
  for (const ev of pendingPlays.splice(0)) addEvent(archive, ev);
  scheduleSave();
  notify();
}

/** Starts over from a play history (history cleared, or restored from a backup). */
export function rebuildRewindArchive(events: ListeningEvent[]): void {
  cache = {};
  const archive = load();
  for (const ev of events) addEvent(archive, ev);
  backfilled = true;
  pendingPlays.length = 0;
  persistNow();
  notify();
}

/** The archived months of a year (month omitted) or of one month (0..11). */
export function getArchivedMonths(year: number, month?: number): RewindMonthArchive[] {
  const archive = load();
  if (month !== undefined) {
    const m = archive[monthKeyOf(year, month)];
    return m ? [m] : [];
  }
  const out: RewindMonthArchive[] = [];
  for (let i = 0; i < 12; i++) {
    const m = archive[monthKeyOf(year, i)];
    if (m) out.push(m);
  }
  return out;
}

/** Saves right away when a save is waiting (the app is going to the background). */
export function flushRewindArchive(): void {
  if (saveTimer === null) return;
  window.clearTimeout(saveTimer);
  saveTimer = null;
  persistNow();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Changes whenever the archive does (re-read the months with getArchivedMonths). */
export function useRewindArchiveVersion(): number {
  return useSyncExternalStore(subscribe, () => version, () => version);
}
