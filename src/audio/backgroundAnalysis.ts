import type { Track } from '../types/music';
import { analyzeTrackAudioSlice, getCachedAudioAnalysis } from './moodAnalyzer';

/**
 * Analyzes the library's audio in the background, one track at a time, so the Musical Radar
 * and the mood reflect each song's real sound instead of a per-genre guess.
 *
 * Gentle by design: waits for idle time, pauses between tracks (longer on low-end devices),
 * stops when the tab is hidden, caps each session, and goes most-played first.
 */

export interface BackgroundAnalysisOptions {
  getTracks: () => Track[];
  /** Returns a fetchable URL for the track's audio and a cleanup, or null to skip it */
  resolveUrl: (track: Track) => Promise<{ url: string; release?: () => void } | null>;
}

function isLiteDevice(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.perf === 'lite';
}

function waitIdle(ms: number, signal: { cancelled: boolean }): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(() => {
      if (signal.cancelled) return resolve();
      const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
        .requestIdleCallback;
      if (ric) ric(() => resolve(), { timeout: 4000 });
      else resolve();
    }, ms);
  });
}

export function startBackgroundAudioAnalysis({ getTracks, resolveUrl }: BackgroundAnalysisOptions): () => void {
  const signal = { cancelled: false };
  const lite = isLiteDevice();
  const gapMs = lite ? 9000 : 2500;
  const maxPerSession = lite ? 25 : 120;
  const failed = new Set<string>();

  const run = async () => {
    await waitIdle(lite ? 20000 : 8000, signal);
    let done = 0;
    while (!signal.cancelled && done < maxPerSession) {
      if (document.visibilityState === 'hidden') {
        await waitIdle(5000, signal);
        continue;
      }
      const next = getTracks()
        .filter((t) => !failed.has(t.id) && !getCachedAudioAnalysis(t.id))
        .sort((a, b) => b.plays - a.plays)[0];
      if (!next) return;

      let resolved: Awaited<ReturnType<typeof resolveUrl>> = null;
      try {
        resolved = await resolveUrl(next);
        const result = resolved ? await analyzeTrackAudioSlice(next.id, resolved.url) : null;
        if (!result) failed.add(next.id);
      } catch {
        failed.add(next.id);
      } finally {
        resolved?.release?.();
      }
      done += 1;
      await waitIdle(gapMs, signal);
    }
  };

  void run();
  return () => {
    signal.cancelled = true;
  };
}
