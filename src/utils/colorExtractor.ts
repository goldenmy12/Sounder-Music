import { useEffect, useState } from 'react';
import { loadCoverColorsFromDb, saveCoverColorsToDb } from '../audio/libraryStore';

export type RGB = [number, number, number];

export interface DominantColorStyle {
  rgb: RGB;
  baseHex: string;
  gradientCss: string;
  solidCss: string;
  badgeTintCss: string;
}

const memoryCache = new Map<string, RGB>();
const inflightRequests = new Map<string, Promise<RGB>>();
let hydratedFromDb = false;
let persistTimer: number | null = null;

function hashCoverKey(url: string): string {
  // Fast fingerprint for data URLs & regular URLs (avoids storing huge base64 keys)
  let h = 2166136261;
  const step = url.length > 240 ? Math.floor(url.length / 80) : 1;
  for (let i = 0; i < url.length; i += step) {
    h ^= url.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `cov_${url.length}_${(h >>> 0).toString(36)}`;
}

function parseHexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 42,
      parseInt(clean[1] + clean[1], 16) || 38,
      parseInt(clean[2] + clean[2], 16) || 68,
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 42,
      parseInt(clean.slice(2, 4), 16) || 38,
      parseInt(clean.slice(4, 6), 16) || 68,
    ];
  }
  return [42, 38, 68];
}

function rgbToHex([r, g, b]: RGB): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Computes relative perceptual luminance (0..255) and automatically darkens
 * bright extracted tones so crisp white Inter typography always maintains
 * high contrast on editorial playlist cards.
 */
function ensureReadableDarkTone([r, g, b]: RGB): RGB {
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;

  // If cover is too light/bright, scale luminance down smoothly while keeping richness
  if (luminance > 112) {
    const factor = 96 / luminance;
    return [
      Math.max(18, Math.round(r * factor)),
      Math.max(18, Math.round(g * factor)),
      Math.max(20, Math.round(b * factor)),
    ];
  }

  // If cover is near-pure black, lift gently so the gradient still has editorial depth
  if (luminance < 22) {
    return [
      Math.min(48, Math.round(r + 18)),
      Math.min(48, Math.round(g + 18)),
      Math.min(56, Math.round(b + 24)),
    ];
  }

  return [Math.round(r), Math.round(g), Math.round(b)];
}

export function buildDominantColorStyle(rgb: RGB): DominantColorStyle {
  const [r, g, b] = ensureReadableDarkTone(rgb);
  const deepR = Math.max(10, Math.round(r * 0.72));
  const deepG = Math.max(10, Math.round(g * 0.72));
  const deepB = Math.max(12, Math.round(b * 0.76));

  return {
    rgb: [r, g, b],
    baseHex: rgbToHex([r, g, b]),
    solidCss: `rgb(${r}, ${g}, ${b})`,
    badgeTintCss: `rgba(${deepR}, ${deepG}, ${deepB}, 0.56)`,
    gradientCss: `linear-gradient(180deg, rgba(${r}, ${g}, ${b}, 0) 0%, rgba(${r}, ${g}, ${b}, 0.14) 36%, rgba(${r}, ${g}, ${b}, 0.76) 56%, rgba(${r}, ${g}, ${b}, 0.96) 72%, rgb(${deepR}, ${deepG}, ${deepB}) 100%)`,
  };
}

async function ensureDbHydrated(): Promise<void> {
  if (hydratedFromDb) return;
  hydratedFromDb = true;
  const stored = await loadCoverColorsFromDb();
  if (!stored) return;
  Object.entries(stored).forEach(([k, rgb]) => {
    if (Array.isArray(rgb) && rgb.length === 3 && !memoryCache.has(k)) {
      memoryCache.set(k, rgb as RGB);
    }
  });
}

function schedulePersistCache(): void {
  if (typeof window === 'undefined') return;
  if (persistTimer !== null) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    const entries: Record<string, RGB> = {};
    // Keep latest 180 entries bounded
    const keys = Array.from(memoryCache.keys()).slice(-180);
    for (const k of keys) {
      const val = memoryCache.get(k);
      if (val) entries[k] = val;
    }
    void saveCoverColorsToDb(entries);
  }, 1200);
}

/**
 * Samples a downscaled 24x24 canvas offscreen to extract the dominant
 * album artwork color without dropping frames.
 */
export async function extractDominantColorFromUrl(
  coverUrl: string,
  fallbackHex = '#3D3578'
): Promise<RGB> {
  const fallbackRgb = ensureReadableDarkTone(parseHexToRgb(fallbackHex));
  if (!coverUrl || typeof document === 'undefined') {
    return fallbackRgb;
  }

  await ensureDbHydrated();
  const key = hashCoverKey(coverUrl);
  const cached = memoryCache.get(key);
  if (cached) return cached;

  const existing = inflightRequests.get(key);
  if (existing) return existing;

  const task = new Promise<RGB>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    const finish = (rgb: RGB) => {
      const safeRgb = ensureReadableDarkTone(rgb);
      memoryCache.set(key, safeRgb);
      inflightRequests.delete(key);
      schedulePersistCache();
      resolve(safeRgb);
    };

    img.onload = () => {
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          finish(fallbackRgb);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Weighted bucket sampling favoring vibrant mid-tones & lower-half editorial tones
        let bestScore = -1;
        let weightedR = 0;
        let weightedG = 0;
        let weightedB = 0;
        let totalWeight = 0;

        const buckets = new Map<string, { r: number; g: number; b: number; weight: number }>();

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 180) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];

          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
          const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

          // Downweight near-white highlights and pitch-black borders
          const midBonus = lum > 0.12 && lum < 0.84 ? 1.4 : 0.45;
          const weight = (0.45 + sat * 2.4) * midBonus;

          weightedR += r * weight;
          weightedG += g * weight;
          weightedB += b * weight;
          totalWeight += weight;

          // Quantize into 24-step color buckets to find coherent dominant hue
          const qr = Math.floor(r / 28);
          const qg = Math.floor(g / 28);
          const qb = Math.floor(b / 28);
          const bKey = `${qr}-${qg}-${qb}`;
          const prev = buckets.get(bKey);
          if (prev) {
            prev.r += r * weight;
            prev.g += g * weight;
            prev.b += b * weight;
            prev.weight += weight;
          } else {
            buckets.set(bKey, { r: r * weight, g: g * weight, b: b * weight, weight });
          }
        }

        let topBucket: { r: number; g: number; b: number; weight: number } | null = null;
        buckets.forEach((bucket) => {
          if (bucket.weight > bestScore) {
            bestScore = bucket.weight;
            topBucket = bucket;
          }
        });

        if (topBucket && (topBucket as { weight: number }).weight > 0) {
          const tb = topBucket as { r: number; g: number; b: number; weight: number };
          finish([tb.r / tb.weight, tb.g / tb.weight, tb.b / tb.weight]);
          return;
        }

        if (totalWeight > 0) {
          finish([weightedR / totalWeight, weightedG / totalWeight, weightedB / totalWeight]);
          return;
        }
        finish(fallbackRgb);
      } catch {
        // SecurityError on tainted cross-origin images falls back gracefully
        finish(fallbackRgb);
      }
    };

    img.onerror = () => {
      inflightRequests.delete(key);
      resolve(fallbackRgb);
    };

    img.src = coverUrl;
  });

  inflightRequests.set(key, task);
  return task;
}

export function useDominantColor(
  coverUrl: string | undefined,
  fallbackHex = '#3D3578'
): DominantColorStyle {
  const initialRgb = (() => {
    if (coverUrl) {
      const cached = memoryCache.get(hashCoverKey(coverUrl));
      if (cached) return cached;
    }
    return parseHexToRgb(fallbackHex);
  })();

  const [style, setStyle] = useState<DominantColorStyle>(() =>
    buildDominantColorStyle(initialRgb)
  );

  useEffect(() => {
    let cancelled = false;
    const fallbackStyle = buildDominantColorStyle(parseHexToRgb(fallbackHex));
    if (!coverUrl) {
      setStyle(fallbackStyle);
      return;
    }

    const cached = memoryCache.get(hashCoverKey(coverUrl));
    if (cached) {
      setStyle(buildDominantColorStyle(cached));
      return;
    }

    setStyle(fallbackStyle);
    void extractDominantColorFromUrl(coverUrl, fallbackHex).then((rgb) => {
      if (!cancelled) {
        setStyle(buildDominantColorStyle(rgb));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [coverUrl, fallbackHex]);

  return style;
}
