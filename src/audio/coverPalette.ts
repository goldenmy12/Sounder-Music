import { useEffect, useState } from 'react';

export interface CoverAmbientPalette {
  top: string;
  mid: string;
  glowBottom: string;
  accent: string;
  accentBright: string;
  accentSoftBg: string;
  accentBorder: string;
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
  return [160, 160, 175];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function buildAdaptivePalette(
  topRgb: [number, number, number],
  midRgb: [number, number, number]
): CoverAmbientPalette {
  // Choose the livelier RGB between top & mid for adaptive UI controls
  const topSpread = Math.max(...topRgb) - Math.min(...topRgb);
  const midSpread = Math.max(...midRgb) - Math.min(...midRgb);
  let [ar, ag, ab] = midSpread > topSpread ? midRgb : topRgb;

  // Lift too-dark covers gently so buttons & highlights stay vibrant and legible
  const lum = relativeLuminance([ar, ag, ab]);
  if (lum < 0.28) {
    const lift = 0.28 - lum;
    ar = clampByte(ar + (255 - ar) * (lift * 1.45));
    ag = clampByte(ag + (255 - ag) * (lift * 1.45));
    ab = clampByte(ab + (255 - ab) * (lift * 1.45));
  }

  // Bright variant (~40% mixed toward white) for highlighted lyrics, icons, and subtle borders
  const br = clampByte(ar + (255 - ar) * 0.4);
  const bg = clampByte(ag + (255 - ag) * 0.4);
  const bb = clampByte(ab + (255 - ab) * 0.4);

  const finalLum = relativeLuminance([ar, ag, ab]);
  const accentInk = finalLum > 0.6 ? '#09090B' : '#FFFFFF';

  return {
    top: `rgb(${topRgb[0]}, ${topRgb[1]}, ${topRgb[2]})`,
    mid: `rgb(${midRgb[0]}, ${midRgb[1]}, ${midRgb[2]})`,
    glowBottom: `rgb(${ar}, ${ag}, ${ab})`,
    accent: `rgb(${ar}, ${ag}, ${ab})`,
    accentBright: `rgb(${br}, ${bg}, ${bb})`,
    accentSoftBg: `rgba(${ar}, ${ag}, ${ab}, 0.22)`,
    accentBorder: `rgba(${br}, ${bg}, ${bb}, 0.44)`,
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
      const w = (0.35 + sat * 1.85) * lumWeight;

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
    const idleId = win.requestIdleCallback(fn, { timeout: 260 });
    return () => win.cancelIdleCallback?.(idleId);
  }
  const timerId = window.setTimeout(fn, 64);
  return () => window.clearTimeout(timerId);
}

export function buildFallbackCoverPalette(fallbackAccent: string): CoverAmbientPalette {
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
    return buildFallbackCoverPalette(fallbackAccent);
  });

  useEffect(() => {
    if (!coverUrl) {
      setPalette(buildFallbackCoverPalette(fallbackAccent));
      return;
    }
    const cached = coverPaletteCache.get(coverUrl);
    if (cached) {
      setPalette(cached);
      return;
    }
    setPalette(buildFallbackCoverPalette(fallbackAccent));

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
        const size = 10;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        const fallbackRgb = parseColorToRgb(fallbackAccent);
        const topRgb = sampleCoverZoneRgb(data, size, 0, 5) ?? fallbackRgb;
        const midRgb = sampleCoverZoneRgb(data, size, 5, 10) ?? topRgb;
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
