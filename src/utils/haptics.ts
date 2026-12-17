import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

export type HapticKind = 'selection' | 'light' | 'medium' | 'success' | 'error';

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
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HAPTICS_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'ontouchstart' in window ||
    (typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0)
  );
}

/**
 * Triggers short, tasteful tactile feedback optimized for Android motors.
 * Uses @capacitor/haptics on native platforms with safe Vibration API fallback
 * on mobile browsers, respecting the user's "Feedback tátil" setting.
 */
export function triggerHaptic(type: HapticKind): void {
  if (!readEnabledSetting()) return;
  if (typeof window === 'undefined') return;

  // Throttle bursts slightly to avoid buzzy vibration on Android motors
  const now = performance.now();
  const minGap = type === 'selection' ? 24 : 38;
  if (now - lastTriggerAt < minGap) return;
  lastTriggerAt = now;

  const isNative = Capacitor.isNativePlatform();

  if (isNative) {
    try {
      switch (type) {
        case 'selection':
          void Haptics.selectionChanged().catch(() =>
            Haptics.impact({ style: ImpactStyle.Light }).catch(() => undefined)
          );
          return;
        case 'light':
          void Haptics.impact({ style: ImpactStyle.Light }).catch(() => undefined);
          return;
        case 'medium':
          void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => undefined);
          return;
        case 'success':
          void Haptics.notification({ type: NotificationType.Success }).catch(() => undefined);
          return;
        case 'error':
          void Haptics.notification({ type: NotificationType.Error }).catch(() => undefined);
          return;
      }
    } catch {
      // Fall through to safe fallback
    }
  }

  // Gentle fallback for mobile Web/PWA where Vibration API is supported
  if (
    isTouchDevice() &&
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  ) {
    try {
      switch (type) {
        case 'selection':
          navigator.vibrate(6);
          break;
        case 'light':
          navigator.vibrate(10);
          break;
        case 'medium':
          navigator.vibrate(18);
          break;
        case 'success':
          navigator.vibrate([10, 35, 16]);
          break;
        case 'error':
          navigator.vibrate([18, 30, 18]);
          break;
      }
    } catch {
      // Ignore browser autoplay/gesture restrictions
    }
  }
}
