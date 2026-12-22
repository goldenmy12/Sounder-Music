import { hapticNative } from '../audio/nativeBridge';

/**
 * selection: a light tick (lists, sliders, steps)
 * light: a crisp click (buttons)
 * medium: a firm click (an action was armed or confirmed)
 * success / error: two beats
 * pulse: a heartbeat (favoriting)
 */
export type HapticKind = 'selection' | 'light' | 'medium' | 'success' | 'error' | 'pulse';

const HAPTICS_STORAGE_KEY = 'sounder_haptics_enabled';

let cachedEnabled: boolean | null = null;
let lastTriggerAt = 0;

function readEnabledSetting(): boolean {
  if (cachedEnabled !== null) return cachedEnabled;
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(HAPTICS_STORAGE_KEY);
    cachedEnabled = raw === null ? true : raw !== 'false';
  } catch {
    cachedEnabled = true;
  }
  return cachedEnabled;
}

export function isHapticsEnabled(): boolean {
  return readEnabledSetting();
}

export function setHapticsEnabled(enabled: boolean): void {
  cachedEnabled = enabled;
  if (!enabled) stopHoldHaptic();
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HAPTICS_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

const WEB_PATTERNS: Record<HapticKind, number | number[]> = {
  selection: 5,
  light: 9,
  medium: 16,
  success: [8, 70, 14],
  error: [16, 90, 16],
  pulse: [16, 100, 7],
};

function webVibrate(pattern: number | number[]) {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Browsers may block it outside a gesture
  }
}

export function triggerHaptic(type: HapticKind): void {
  if (!readEnabledSetting() || typeof window === 'undefined') return;

  // Ticks may come quickly; stronger hits need a little air or they blur into a buzz
  const now = performance.now();
  const minGap = type === 'selection' ? 28 : 45;
  if (now - lastTriggerAt < minGap) return;
  lastTriggerAt = now;
  holdArmed = false;

  if (hapticNative(type)) return;
  webVibrate(WEB_PATTERNS[type]);
}

// ---- Hold: a tremor that grows while the finger stays down, then a firm click ----

let holdTimer: number | null = null;
let holdArmed = false;

/** Call on press; the tremor starts after a short pause so quick taps and scrolls stay silent. */
export function startHoldHaptic(totalMs: number): void {
  stopHoldHaptic();
  if (!readEnabledSetting() || typeof window === 'undefined') return;
  const quiet = 140;
  holdTimer = window.setTimeout(() => {
    holdTimer = null;
    holdArmed = true;
    hapticNative('rise', Math.max(120, totalMs - quiet));
  }, quiet);
}

/** Call when the press is released or moves away before it counts. */
export function stopHoldHaptic(): void {
  if (holdTimer !== null) {
    window.clearTimeout(holdTimer);
    holdTimer = null;
  }
  if (holdArmed) {
    holdArmed = false;
    hapticNative('stop');
  }
}

/** Call when the hold counts: ends the tremor with a firm click. */
export function completeHoldHaptic(): void {
  if (holdTimer !== null) {
    window.clearTimeout(holdTimer);
    holdTimer = null;
  }
  lastTriggerAt = 0;
  triggerHaptic('medium');
}
