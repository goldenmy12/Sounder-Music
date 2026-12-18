import { useEffect, useState } from 'react';

export type BlurBackdropVariant = 'player-dark' | 'player-light' | 'artist-dark' | 'artist-light';

const MAX_CACHE_ENTRIES = 28;
const CANVAS_SIZE = 72; // 72x72 (~5,184 px) -> < 2ms CPU blur, ~3 KB JPEG, zero live GPU filter cost!

const blurCache = new Map<string, string>();
const inflight = new Map<string, Promise<string | null>>();

function makeKey(src: string, variant: BlurBackdropVariant): string {
  const len = src.length;
  let h = 2166136261;
  const step = len > 200 ? Math.floor(len / 64) : 1;
  for (let i = 0; i < len; i += step) {
    h ^= src.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${variant}:${len}:${(h >>> 0).toString(36)}`;
}

function cacheSet(key: string, val: string): void {
  if (blurCache.has(key)) {
    blurCache.delete(key);
  } else if (blurCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = blurCache.keys().next().value;
    if (oldest !== undefined) blurCache.delete(oldest);
  }
  blurCache.set(key, val);
}

/**
 * Separable 3-pass box blur + saturation/brightness tuning directly on ImageData.
 * Works identically on ALL Android WebView versions (including Android 7/8/9 where
 * CanvasRenderingContext2D.filter is unsupported) and executes in ~1.5ms on 72x72px.
 */
function boxBlurAndGrade(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  radius: number,
  saturation: number,
  brightness: number,
  contrast: number
): void {
  const size = w * h;
  const tmp = new Uint8ClampedArray(data.length);
  const div = radius * 2 + 1;

  for (let pass = 0; pass < 3; pass++) {
    // Horizontal pass: data -> tmp
    for (let y = 0; y < h; y++) {
      const rowOff = y * w;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;

      for (let dx = -radius; dx <= radius; dx++) {
        const cx = Math.min(w - 1, Math.max(0, dx));
        const p = (rowOff + cx) << 2;
        rSum += data[p];
        gSum += data[p + 1];
        bSum += data[p + 2];
      }

      for (let x = 0; x < w; x++) {
        const outP = (rowOff + x) << 2;
        tmp[outP] = (rSum / div) | 0;
        tmp[outP + 1] = (gSum / div) | 0;
        tmp[outP + 2] = (bSum / div) | 0;
        tmp[outP + 3] = 255;

        const addX = Math.min(w - 1, x + radius + 1);
        const remX = Math.max(0, x - radius);
        const pAdd = (rowOff + addX) << 2;
        const pRem = (rowOff + remX) << 2;
        rSum += data[pAdd] - data[pRem];
        gSum += data[pAdd + 1] - data[pRem + 1];
        bSum += data[pAdd + 2] - data[pRem + 2];
      }
    }

    // Vertical pass: tmp -> data
    for (let x = 0; x < w; x++) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;

      for (let dy = -radius; dy <= radius; dy++) {
        const cy = Math.min(h - 1, Math.max(0, dy));
        const p = (cy * w + x) << 2;
        rSum += tmp[p];
        gSum += tmp[p + 1];
        bSum += tmp[p + 2];
      }

      for (let y = 0; y < h; y++) {
        const outP = (y * w + x) << 2;
        data[outP] = (rSum / div) | 0;
        data[outP + 1] = (gSum / div) | 0;
        data[outP + 2] = (bSum / div) | 0;
        data[outP + 3] = 255;

        const addY = Math.min(h - 1, y + radius + 1);
        const remY = Math.max(0, y - radius);
        const pAdd = (addY * w + x) << 2;
        const pRem = (remY * w + x) << 2;
        rSum += tmp[pAdd] - tmp[pRem];
        gSum += tmp[pAdd + 1] - tmp[pRem + 1];
        bSum += tmp[pAdd + 2] - tmp[pRem + 2];
      }
    }
  }

  // Final color grade: preserve vivid saturation & tonal depth
  for (let i = 0; i < size; i++) {
    const p = i << 2;
    let r = data[p];
    let g = data[p + 1];
    let b = data[p + 2];

    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    r = luma + (r - luma) * saturation;
    g = luma + (g - luma) * saturation;
    b = luma + (b - luma) * saturation;

    r = (r - 128) * contrast + 128;
    g = (g - 128) * contrast + 128;
    b = (b - 128) * contrast + 128;

    r *= brightness;
    g *= brightness;
    b *= brightness;

    data[p] = r < 0 ? 0 : r > 255 ? 255 : r | 0;
    data[p + 1] = g < 0 ? 0 : g > 255 ? 255 : g | 0;
    data[p + 2] = b < 0 ? 0 : b > 255 ? 255 : b | 0;
    data[p + 3] = 255;
  }
}

function renderPreBlurredDataUrl(
  img: HTMLImageElement,
  variant: BlurBackdropVariant
): string | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_SIZE;
    canvas.height = CANVAS_SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    const w = CANVAS_SIZE;
    const h = CANVAS_SIZE;

    // 1. Subtle counter-rotated deep layer (same rich multi-directional ambient flow as dual-layer backdrop)
    if (variant === 'player-dark' || variant === 'player-light') {
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate(Math.PI);
      ctx.scale(1.35, 1.35);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      ctx.restore();

      // 2. Blend primary cover over counter-rotated deep layer
      ctx.save();
      ctx.globalAlpha = variant === 'player-light' ? 0.72 : 0.66;
      ctx.drawImage(img, -w * 0.08, -h * 0.08, w * 1.16, h * 1.16);
      ctx.restore();
    } else {
      // Artist backdrop: single saturated edge-to-edge spread
      ctx.drawImage(img, -w * 0.1, -h * 0.1, w * 1.2, h * 1.2);
    }

    const imageData = ctx.getImageData(0, 0, w, h);
    if (variant === 'player-dark') {
      boxBlurAndGrade(imageData.data, w, h, 8, 1.82, 0.9, 1.06);
    } else if (variant === 'player-light') {
      boxBlurAndGrade(imageData.data, w, h, 8, 1.65, 1.06, 1.02);
    } else if (variant === 'artist-dark') {
      boxBlurAndGrade(imageData.data, w, h, 11, 1.65, 0.92, 1.04);
    } else {
      boxBlurAndGrade(imageData.data, w, h, 11, 1.45, 1.05, 1.0);
    }

    ctx.putImageData(imageData, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.84);
  } catch {
    // Tainted cross-origin canvas fallback — caller will fall back to gradient cleanly
    return null;
  }
}

export function getBlurredBackdropSync(
  src: string,
  variant: BlurBackdropVariant
): string | null {
  const clean = src?.trim() ?? '';
  if (!clean) return null;
  const key = makeKey(clean, variant);
  return blurCache.get(key) ?? null;
}

export function generateBlurredBackdrop(
  src: string,
  variant: BlurBackdropVariant
): Promise<string | null> {
  const clean = src?.trim() ?? '';
  if (!clean) return Promise.resolve(null);

  const key = makeKey(clean, variant);
  const existing = blurCache.get(key);
  if (existing) return Promise.resolve(existing);

  const pending = inflight.get(key);
  if (pending) return pending;

  const promise = new Promise<string | null>((resolve) => {
    const img = new Image();
    if (!clean.startsWith('data:') && !clean.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.decoding = 'async';

    const finish = (result: string | null) => {
      inflight.delete(key);
      if (result) cacheSet(key, result);
      resolve(result);
    };

    img.onload = () => {
      const url = renderPreBlurredDataUrl(img, variant);
      finish(url);
    };
    img.onerror = () => finish(null);
    img.src = clean;
  });

  inflight.set(key, promise);
  return promise;
}

/**
 * Returns a pre-blurred ~3 KB JPEG data URL for zero-GPU-filter ambient backgrounds.
 * Renders immediately from LRU cache when already seen.
 */
export function useBlurredBackdropUrl(
  src: string,
  variant: BlurBackdropVariant
): string | null {
  const clean = src?.trim() ?? '';
  const [blurred, setBlurred] = useState<string | null>(() =>
    getBlurredBackdropSync(clean, variant)
  );

  useEffect(() => {
    if (!clean) {
      setBlurred(null);
      return;
    }
    const sync = getBlurredBackdropSync(clean, variant);
    if (sync) {
      setBlurred(sync);
      return;
    }

    let cancelled = false;
    void generateBlurredBackdrop(clean, variant).then((res) => {
      if (!cancelled && res) {
        setBlurred(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [clean, variant]);

  return blurred;
}
