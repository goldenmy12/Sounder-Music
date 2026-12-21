/**
 * Colors of a Rewind. Every chapter is painted with the hue of the cover that soundtracks it, so
 * two people never get the same page. Only the hue comes from the cover: lightness and chroma are
 * fixed per tone, which keeps the text readable whatever the artwork looks like.
 */
import { loadImageSafe } from './shareCardGenerator';

export type ToneName = 'deep' | 'mid' | 'hot' | 'pale';

export interface Tone {
  name: ToneName;
  bg: string;
  ink: string;
  /** Secondary text */
  soft: string;
  /** The tape, a step away from the background */
  tape: string;
  /** Highlight, from another cover */
  pop: string;
  /** Text on top of `pop` */
  popInk: string;
}

/** OKLCH → hex, giving up chroma (never lightness) when the color doesn't fit sRGB */
export function oklch(l: number, c: number, h: number): string {
  const rad = (h * Math.PI) / 180;
  for (let chroma = c; ; chroma -= 0.008) {
    const cc = Math.max(0, chroma);
    const a = cc * Math.cos(rad);
    const b = cc * Math.sin(rad);
    const l3 = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m3 = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s3 = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const lin = [
      4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
      -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
      -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
    ];
    if (cc === 0 || lin.every((v) => v >= -0.0005 && v <= 1.0005)) {
      return `#${lin
        .map((v) => {
          const x = Math.max(0, Math.min(1, v));
          const srgb = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
          return Math.round(srgb * 255)
            .toString(16)
            .padStart(2, '0');
        })
        .join('')}`;
    }
  }
}

function rgbToHueChroma(r: number, g: number, b: number): [number, number] {
  const lin = (v: number) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const [lr, lg, lb] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360, Math.hypot(a, bb)];
}

const hueCache = new Map<string, number | null>();

/** The hue a cover is remembered by, or null for black-and-white artwork */
export async function coverHue(url: string): Promise<number | null> {
  if (!url) return null;
  const hit = hueCache.get(url);
  if (hit !== undefined) return hit;
  let hue: number | null = null;
  const img = await loadImageSafe(url);
  if (img) {
    try {
      const size = 28;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(img, 0, 0, size, size);
        const px = ctx.getImageData(0, 0, size, size).data;
        const bins = Array.from({ length: 24 }, () => ({ w: 0, x: 0, y: 0 }));
        for (let i = 0; i < px.length; i += 4) {
          const [h, c] = rgbToHueChroma(px[i], px[i + 1], px[i + 2]);
          if (c < 0.045) continue;
          const bin = bins[Math.min(23, Math.floor(h / 15))];
          bin.w += c;
          bin.x += c * Math.cos((h * Math.PI) / 180);
          bin.y += c * Math.sin((h * Math.PI) / 180);
        }
        const best = bins.reduce((a, b) => (b.w > a.w ? b : a));
        // A few colored pixels in a gray cover are not its color
        if (best.w > 2.4) hue = ((Math.atan2(best.y, best.x) * 180) / Math.PI + 360) % 360;
      }
    } catch {
      // A cover the canvas can't read keeps the neutral path
    }
  }
  hueCache.set(url, hue);
  return hue;
}

export function makeTone(name: ToneName, hue: number, popHue: number): Tone {
  switch (name) {
    case 'deep':
      return {
        name,
        bg: oklch(0.23, 0.075, hue),
        ink: oklch(0.96, 0.02, hue),
        soft: oklch(0.8, 0.045, hue),
        tape: oklch(0.34, 0.1, hue),
        pop: oklch(0.8, 0.15, popHue),
        popInk: oklch(0.2, 0.05, popHue),
      };
    case 'mid':
      return {
        name,
        bg: oklch(0.43, 0.13, hue),
        ink: oklch(0.97, 0.02, hue),
        soft: oklch(0.88, 0.05, hue),
        tape: oklch(0.34, 0.11, hue),
        pop: oklch(0.86, 0.13, popHue),
        popInk: oklch(0.2, 0.05, popHue),
      };
    case 'hot':
      return {
        name,
        bg: oklch(0.74, 0.16, hue),
        ink: oklch(0.18, 0.045, hue),
        soft: oklch(0.32, 0.07, hue),
        tape: oklch(0.65, 0.16, hue),
        pop: oklch(0.27, 0.09, popHue),
        popInk: oklch(0.95, 0.04, popHue),
      };
    case 'pale':
      return {
        name,
        bg: oklch(0.91, 0.05, hue),
        ink: oklch(0.21, 0.06, hue),
        soft: oklch(0.42, 0.06, hue),
        tape: oklch(0.82, 0.085, hue),
        pop: oklch(0.55, 0.18, popHue),
        popInk: oklch(0.98, 0.01, popHue),
      };
  }
}

const hueGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/**
 * One hue per chapter, never close to the chapter before: a chapter whose cover repeats the color
 * (or has none) borrows the least used hue of the other covers, or turns the wheel when all of
 * them look alike.
 */
export function fillHues(found: Array<number | null>): number[] {
  const pool: Array<{ hue: number; used: number }> = [];
  for (const h of found) if (h !== null && !pool.some((p) => hueGap(p.hue, h) < 30)) pool.push({ hue: h, used: 0 });
  const base = pool[0]?.hue ?? 262;
  for (let turn = 1; pool.length < 3; turn++) {
    const hue = (base + turn * 137) % 360;
    if (!pool.some((p) => hueGap(p.hue, hue) < 30)) pool.push({ hue, used: 0 });
  }
  let previous: number | null = null;
  return found.map((h) => {
    let hue = h;
    if (hue === null || (previous !== null && hueGap(hue, previous) < 30)) {
      const last = previous;
      const pick = pool.filter((p) => last === null || hueGap(p.hue, last) >= 30).sort((a, b) => a.used - b.used)[0];
      hue = pick.hue;
    }
    const entry = pool.find((p) => hueGap(p.hue, hue as number) < 30);
    if (entry) entry.used += 1;
    previous = hue;
    return hue;
  });
}
