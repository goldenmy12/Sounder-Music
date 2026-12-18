/**
 * Automatic hardware tier detection for older & low-end Android devices
 * (e.g., 2–4 GB RAM, <= 4 CPU cores, or reduced-motion preference).
 * Runs once on boot and exposes `html[data-perf="lite"]` for CSS + canvas adaptation.
 */

let cachedLowEnd: boolean | null = null;

export function isLowEndDevice(): boolean {
  if (cachedLowEnd !== null) return cachedLowEnd;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    cachedLowEnd = false;
    return false;
  }

  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const cores = typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : 8;
    const memGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : 8;
    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Treat <= 4 logical cores, <= 4 GB RAM, or reduced-motion as lite-perf tier.
    // On older Android phones, navigator.deviceMemory is often 2, 3, or 4 GB.
    const ua = nav.userAgent || '';
    const isAndroid = /Android/i.test(ua);
    const androidVerMatch = ua.match(/Android\s+(\d+)/i);
    const androidMajor = androidVerMatch ? Number(androidVerMatch[1]) : 99;
    const isOlderAndroid = isAndroid && androidMajor <= 10;

    cachedLowEnd = cores <= 4 || memGb <= 4 || isOlderAndroid || reducedMotion;
  } catch {
    cachedLowEnd = false;
  }

  return cachedLowEnd;
}

export function applyDevicePerfAttribute(): 'lite' | 'full' {
  const tier = isLowEndDevice() ? 'lite' : 'full';
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.perf = tier;
  }
  return tier;
}
