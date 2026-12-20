/**
 * One small, personal moment on the Home at a time: a welcome back after some days away,
 * a milestone, the library's anniversary, a song from a month ago, or asking the user's name.
 */
import type { ListeningEvent, Track } from '../types/music';

const STORAGE_KEY = 'sounder_home_moments_v1';
const MS_DAY = 86_400_000;
const PLAY_MILESTONES = [100, 250, 500, 1000, 2000, 3000, 5000, 7500, 10000, 15000, 20000, 30000, 50000, 75000, 100000];

export type HomeMoment =
  | { kind: 'welcome-back'; id: string; days: number; track: Track | null }
  | { kind: 'milestone'; id: string; plays: number }
  | { kind: 'anniversary'; id: string; years: number }
  | { kind: 'memory'; id: string; track: Track; plays: number }
  | { kind: 'ask-name'; id: string };

interface MomentState {
  dismissed: string[];
  /** Highest play milestone already celebrated (or already passed when this feature arrived) */
  milestoneBaseline: number | null;
}

export function loadMomentState(): MomentState {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}') as Partial<MomentState>;
    return {
      dismissed: Array.isArray(parsed.dismissed) ? parsed.dismissed.map(String) : [],
      milestoneBaseline: typeof parsed.milestoneBaseline === 'number' ? parsed.milestoneBaseline : null,
    };
  } catch {
    return { dismissed: [], milestoneBaseline: null };
  }
}

export function saveMomentState(state: MomentState): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...state, dismissed: state.dismissed.slice(-80) })
    );
  } catch {
    // a dismissed card may come back once; nothing else depends on this
  }
}

export function lifetimePlays(tracks: Track[]): number {
  let sum = 0;
  for (const t of tracks) sum += Math.max(0, t.plays || 0);
  return sum;
}

function highestMilestone(plays: number): number {
  let best = 0;
  for (const m of PLAY_MILESTONES) if (plays >= m) best = m;
  return best;
}

/**
 * The milestone baseline is set the first time this runs with a loaded library, so people
 * who already had 3,400 plays don't get a late "you reached 2,500!".
 */
export function ensureMilestoneBaseline(state: MomentState, tracks: Track[]): MomentState {
  if (state.milestoneBaseline !== null || tracks.length === 0) return state;
  const next = { ...state, milestoneBaseline: highestMilestone(lifetimePlays(tracks)) };
  saveMomentState(next);
  return next;
}

export function pickHomeMoment(
  tracks: Track[],
  events: ListeningEvent[],
  state: MomentState,
  hasName: boolean,
  now = new Date()
): HomeMoment | null {
  if (tracks.length === 0) return null;
  const nowMs = now.getTime();
  const dismissed = new Set(state.dismissed);
  const byId = new Map(tracks.map((t) => [t.id, t]));

  // Last real play
  let lastMs = 0;
  for (const ev of events) {
    const ts = Date.parse(ev.playedAtIso);
    if (Number.isFinite(ts) && ts > lastMs) lastMs = ts;
  }

  // 1. Welcome back after 3+ days away (it leaves by itself with the first new play)
  if (lastMs > 0) {
    const days = Math.floor((nowMs - lastMs) / MS_DAY);
    const id = `welcome-${new Date(lastMs).toDateString()}`;
    if (days >= 3 && !dismissed.has(id)) {
      const counts = new Map<string, number>();
      for (const ev of events) {
        const ts = Date.parse(ev.playedAtIso);
        if (ev.skipped || !Number.isFinite(ts) || ts < lastMs - 30 * MS_DAY) continue;
        counts.set(ev.trackId, (counts.get(ev.trackId) ?? 0) + 1);
      }
      const topId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      return { kind: 'welcome-back', id, days, track: (topId && byId.get(topId)) || null };
    }
  }

  // 2. A play milestone crossed since the last one celebrated
  if (state.milestoneBaseline !== null) {
    const reached = highestMilestone(lifetimePlays(tracks));
    const id = `milestone-${reached}`;
    if (reached > state.milestoneBaseline && !dismissed.has(id)) {
      return { kind: 'milestone', id, plays: reached };
    }
  }

  // 3. The library's birthday (the oldest song added)
  let firstAdded = Infinity;
  for (const t of tracks) {
    const ts = Date.parse(t.addedAtIso);
    if (Number.isFinite(ts) && ts < firstAdded) firstAdded = ts;
  }
  if (Number.isFinite(firstAdded)) {
    const d = new Date(firstAdded);
    const years = now.getFullYear() - d.getFullYear();
    const id = `anniversary-${now.getFullYear()}`;
    if (years >= 1 && d.getMonth() === now.getMonth() && d.getDate() === now.getDate() && !dismissed.has(id)) {
      return { kind: 'anniversary', id, years };
    }
  }

  // 4. A song from about a month ago that went quiet
  const windowStart = nowMs - 40 * MS_DAY;
  const windowEnd = nowMs - 24 * MS_DAY;
  const quietSince = nowMs - 14 * MS_DAY;
  const oldCounts = new Map<string, number>();
  const recentlyPlayed = new Set<string>();
  for (const ev of events) {
    if (ev.skipped) continue;
    const ts = Date.parse(ev.playedAtIso);
    if (!Number.isFinite(ts)) continue;
    if (ts >= quietSince) recentlyPlayed.add(ev.trackId);
    else if (ts >= windowStart && ts <= windowEnd) oldCounts.set(ev.trackId, (oldCounts.get(ev.trackId) ?? 0) + 1);
  }
  const memory = [...oldCounts.entries()]
    .filter(([id, n]) => n >= 3 && !recentlyPlayed.has(id) && byId.has(id))
    .sort((a, b) => b[1] - a[1])[0];
  if (memory) {
    const monthKey = `${now.getFullYear()}-${now.getMonth()}`;
    const id = `memory-${memory[0]}-${monthKey}`;
    if (!dismissed.has(id)) return { kind: 'memory', id, track: byId.get(memory[0])!, plays: memory[1] };
  }

  // 5. Ask how to call the user (after the first few songs, never on the very first screen)
  if (!hasName && events.length >= 5 && !dismissed.has('ask-name')) {
    return { kind: 'ask-name', id: 'ask-name' };
  }
  return null;
}
