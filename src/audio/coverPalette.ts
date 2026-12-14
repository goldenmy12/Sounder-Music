import { useEffect, useState } from 'react';

export interface CoverAmbientPalette {
  hasCover: boolean;
  top: string;
  mid: string;
  glowBottom: string;
  accent: string;
  accentBright: string;
  accentDark: string;
  accentSoftBg: string;
  accentBorder: string;
  accentLightSoftBg: string;
  accentLightBorder: string;
  accentInk: string;
}

const coverPaletteCache = new Map<string, CoverAmbientPalette>();

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function parseColorToRgb(color: string): [number, number, number] {
  const trimmed = (color || '').trim();
  const rgbMatch = trimmed.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return [clampByte(Number(rgbMatch[1])), clampByte(Number(rgbMatch[2])), clampByte(Number(rgbMatch[3]))];
  }
  const hex = trimmed.replace('#', '');
  if (hex.length === 6) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  return [180, 180, 192];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function buildNeutralMonochromePalette(): CoverAmbientPalette {
  return {
    hasCover: false,
    top: 'rgb(38, 38, 44)',
    mid: 'rgb(28, 28, 34)',
    glowBottom: 'rgb(20, 20, 26)',
    accent: '#FFFFFF',
    accentBright: '#FFFFFF',
    accentDark: '#09090B',
    accentSoftBg: 'rgba(255, 255, 255, 0.14)',
    accentBorder: 'rgba(255, 255, 255, 0.24)',
    accentLightSoftBg: 'rgba(9, 9, 11, 0.09)',
    accentLightBorder: 'rgba(9, 9, 11, 0.18)',
    accentInk: '#09090B',
  };
}

function buildAdaptivePalette(
  topRgb: [number, number, number],
  midRgb: [number, number, number]
): CoverAmbientPalette {
  const topSpread = Math.max(...topRgb) - Math.min(...topRgb);
  const midSpread = Math.max(...midRgb) - Math.min(...midRgb);
  let [ar, ag, ab] = midSpread > topSpread ? midRgb : topRgb;

  // Lift too-dark covers gently so dark-mode icons & controls stay vibrant and legible
  const lum = relativeLuminance([ar, ag, ab]);
  if (lum < 0.34) {
    const lift = 0.34 - lum;
    ar = clampByte(ar + (255 - ar) * (lift * 1.48));
    ag = clampByte(ag + (255 - ag) * (lift * 1.48));
    ab = clampByte(ab + (255 - ab) * (lift * 1.48));
  }

  // Bright variant for dark backgrounds
  const br = clampByte(ar + (255 - ar) * 0.38);
  const bg = clampByte(ag + (255 - ag) * 0.38);
  const bb = clampByte(ab + (255 - ab) * 0.38);

  // Rich deeper variant for light-mode contrast on translucent pale glass
  const rawBase = midSpread > topSpread ? midRgb : topRgb;
  let [dr, dg, db] = rawBase;
  const darkLum = relativeLuminance([dr, dg, db]);
  if (darkLum > 0.38) {
    const scale = 0.36 / Math.max(0.08, darkLum);
    dr = clampByte(dr * scale);
    dg = clampByte(dg * scale);
    db = clampByte(db * scale);
  } else if (darkLum < 0.06) {
    dr = 24;
    dg = 24;
    db = 28;
  }

  const finalLum = relativeLuminance([ar, ag, ab]);
  const accentInk = finalLum > 0.58 ? '#09090B' : '#FFFFFF';

  return {
    hasCover: true,
    top: `rgb(${topRgb[0]}, ${topRgb[1]}, ${topRgb[2]})`,
    mid: `rgb(${midRgb[0]}, ${midRgb[1]}, ${midRgb[2]})`,
    glowBottom: `rgb(${ar}, ${ag}, ${ab})`,
    accent: `rgb(${ar}, ${ag}, ${ab})`,
    accentBright: `rgb(${br}, ${bg}, ${bb})`,
    accentDark: `rgb(${dr}, ${dg}, ${db})`,
    accentSoftBg: `rgba(${ar}, ${ag}, ${ab}, 0.22)`,
    accentBorder: `rgba(${br}, ${bg}, ${bb}, 0.42)`,
    accentLightSoftBg: `rgba(${dr}, ${dg}, ${db}, 0.14)`,
    accentLightBorder: `rgba(${dr}, ${dg}, ${db}, 0.32)`,
    accentInk,
  };
}

function sampleCoverZoneRgb(
  data: Uint8ClampedArray,
  width: number,
  yStart: number,
  yEnd: number
): [number, number, number] | null {
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let weightSum = 0;

  for (let y = yStart; y < yEnd; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      if (a < 40) continue;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      const lum = (r + g + b) / (3 * 255);
      const lumWeight = lum > 0.08 && lum < 0.92 ? 1.2 : 0.35;
      const w = (0.35 + sat * 1.95) * lumWeight;

      rSum += r * w;
      gSum += g * w;
      bSum += b * w;
      weightSum += w;
    }
  }

  if (weightSum <= 0) return null;
  return [
    clampByte(rSum / weightSum),
    clampByte(gSum / weightSum),
    clampByte(bSum / weightSum),
  ];
}

function schedulePaletteIdle(fn: () => void): () => void {
  const win = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof win.requestIdleCallback === 'function') {
    const idleId = win.requestIdleCallback(fn, { timeout: 220 });
    return () => win.cancelIdleCallback?.(idleId);
  }
  const timerId = window.setTimeout(fn, 48);
  return () => window.clearTimeout(timerId);
}

export function buildFallbackCoverPalette(fallbackAccent: string, hasCover = false): CoverAmbientPalette {
  if (!hasCover) {
    return buildNeutralMonochromePalette();
  }
  const rgb = parseColorToRgb(fallbackAccent || '#A1A1AA');
  return buildAdaptivePalette(rgb, rgb);
}

export function useCoverAmbientPalette(
  coverUrl: string,
  fallbackAccent: string
): CoverAmbientPalette {
  const [palette, setPalette] = useState<CoverAmbientPalette>(() => {
    if (coverUrl && coverPaletteCache.has(coverUrl)) {
      return coverPaletteCache.get(coverUrl)!;
    }
    return buildFallbackCoverPalette(fallbackAccent, Boolean(coverUrl));
  });

  useEffect(() => {
    if (!coverUrl) {
      setPalette(buildFallbackCoverPalette(fallbackAccent, false));
      return;
    }
    const cached = coverPaletteCache.get(coverUrl);
    if (cached) {
      setPalette(cached);
      return;
    }
    setPalette(buildFallbackCoverPalette(fallbackAccent, true));

    let cancelled = false;
    let cancelIdle: (() => void) | null = null;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    const extractPalette = async () => {
      if (cancelled) return;
      try {
        if (typeof img.decode === 'function') {
          await img.decode().catch(() => undefined);
        }
        if (cancelled) return;
        const size = 12;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        const fallbackRgb = parseColorToRgb(fallbackAccent);
        const topRgb = sampleCoverZoneRgb(data, size, 0, 6) ?? fallbackRgb;
        const midRgb = sampleCoverZoneRgb(data, size, 6, 12) ?? topRgb;
        const next = buildAdaptivePalette(topRgb, midRgb);
        if (coverPaletteCache.size >= 200) {
          const oldest = coverPaletteCache.keys().next().value;
          if (oldest !== undefined) coverPaletteCache.delete(oldest);
        }
        coverPaletteCache.set(coverUrl, next);
        if (!cancelled) {
          setPalette(next);
        }
      } catch {
        // CORS-tainted external image fallback
      }
    };

    cancelIdle = schedulePaletteIdle(() => {
      if (cancelled) return;
      img.onload = () => {
        if (!cancelled) void extractPalette();
      };
      img.src = coverUrl;
      if (img.complete && img.naturalWidth > 0) {
        void extractPalette();
      }
    });

    return () => {
      cancelled = true;
      cancelIdle?.();
      img.onload = null;
      img.src = '';
    };
  }, [coverUrl, fallbackAccent]);

  return palette;
}

export function useIsLightTheme(): boolean {
  const [isLight, setIsLight] = useState<boolean>(() =>
    typeof document !== 'undefined' &&
    document.documentElement.dataset.theme === 'light'
  );

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const sync = () => {
      setIsLight(document.documentElement.dataset.theme === 'light');
    };
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => obs.disconnect();
  }, []);

  return isLight;
}
