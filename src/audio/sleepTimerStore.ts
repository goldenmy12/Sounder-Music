import { useSyncExternalStore } from 'react';
import { soundEngine } from './soundEngine';

export type SleepTimerState =
  | { mode: 'off' }
  | { mode: 'minutes'; minutes: number; remainingSec: number }
  | { mode: 'end-of-track' }
  | { mode: 'tracks'; remainingTracks: number };

let currentState: SleepTimerState = { mode: 'off' };
let intervalId: number | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function stopTicker() {
  if (intervalId !== null) {
    window.clearInterval(intervalId);
    intervalId = null;
  }
}

function syncTicker() {
  if (currentState.mode === 'minutes' && soundEngine.isPlaying()) {
    if (intervalId === null) {
      intervalId = window.setInterval(() => {
        if (currentState.mode !== 'minutes' || !soundEngine.isPlaying()) {
          stopTicker();
          return;
        }
        if (currentState.remainingSec <= 1) {
          stopTicker();
          currentState = { mode: 'off' };
          soundEngine.pause();
          emit();
          return;
        }
        currentState = {
          ...currentState,
          remainingSec: currentState.remainingSec - 1,
        };
        emit();
      }, 1000);
    }
  } else {
    stopTicker();
  }
}

soundEngine.subscribe('playstate', () => {
  syncTicker();
});

export function getSleepTimerState(): SleepTimerState {
  return currentState;
}

export function setSleepTimerState(next: SleepTimerState): void {
  currentState = next;
  syncTicker();
  emit();
}

/**
 * Called by App when the active track finishes playing.
 * Returns true if the sleep timer paused playback and handled the end-of-track.
 */
export function handleSleepTimerTrackEnded(): boolean {
  if (currentState.mode === 'end-of-track') {
    soundEngine.pause();
    setSleepTimerState({ mode: 'off' });
    return true;
  }
  if (currentState.mode === 'tracks') {
    if (currentState.remainingTracks <= 1) {
      soundEngine.pause();
      setSleepTimerState({ mode: 'off' });
      return true;
    }
    setSleepTimerState({
      mode: 'tracks',
      remainingTracks: currentState.remainingTracks - 1,
    });
  }
  return false;
}

export function subscribeSleepTimer(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function formatSleepTimerBadge(timer: SleepTimerState): string | null {
  if (timer.mode === 'off') return null;
  if (timer.mode === 'end-of-track') return 'Fim';
  if (timer.mode === 'tracks') return `${timer.remainingTracks}x`;
  const mins = Math.max(1, Math.ceil(timer.remainingSec / 60));
  return `${mins}m`;
}

export function useSleepTimerState(): SleepTimerState {
  return useSyncExternalStore(subscribeSleepTimer, getSleepTimerState, getSleepTimerState);
}

export function useSleepTimerBadge(): string | null {
  return useSyncExternalStore(
    subscribeSleepTimer,
    () => formatSleepTimerBadge(currentState),
    () => null
  );
}
