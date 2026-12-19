import { useEffect, useState } from 'react';

export interface CoverAmbientPalette {
  hasCover: boolean;
  sampledFromPixels: boolean;
  top: string;
  mid: string;
  glowBottom: string;
  ambientGradientDark: string;
  ambientGradientLight: string;
  partialTopGradientDark: string;
  partialTopGradientLight: string;
  accent: string;
  accentBright: string;
  accentDark: string;
  accentSoftBg: string;
  accentBorder: string;
  accentLightSoftBg: string;
  accentLightBorder: string;
  accentInk: string;
  /** Adaptive Now Playing theme tokens derived from album artwork */
  topIsLight: boolean;
  topPillBg: string;
  topPillBorder: string;
  topPillText: string;
  topHandleColor: string;
  deepBg: string;
  playerScrim: string;
  playerScrimLight: string;
  titleColor: string;
  subtitleColor: string;
  controlMuted: string;
  scrubberTrack: string;
  glassBtnBg: string;
  glassBtnBorder: string;
  glassBtnActiveBg: string;
  glassBtnActiveBorder: string;
  playerNavBg: string;
  playerNavBorder: string;
  playerNavInactive: string;
  playerModalBg: string;
  playerModalGlow: string;
  /**
   * Extra darkening (0..0.6) behind the player's text and controls, so bright artwork still
   * leaves the title, artist and buttons readable (dark theme, blurred-artwork background).
   */
  playerTextScrim: number;
}

const coverPaletteCache = new Map<string, CoverAmbientPalette>();

type Rgb = [number, number, number];

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function parseColorToRgb(color: string): Rgb {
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

function srgbChannelToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function wcagLuminance([r, g, b]: Rgb): number {
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

function contrastRatio(a: Rgb, b: Rgb): number {
  const l1 = wcagLuminance(a);
  const l2 = wcagLuminance(b);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

function relativeLuminance([r, g, b]: Rgb): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb([h, s, l]: [number, number, number]): Rgb {
  if (s <= 0.001) {
    const v = clampByte(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    clampByte(hue2rgb(p, q, h + 1 / 3) * 255),
    clampByte(hue2rgb(p, q, h) * 255),
    clampByte(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function buildNeutralMonochromePalette(): CoverAmbientPalette {
  return {
    hasCover: false,
    sampledFromPixels: true,
    top: 'rgb(42, 42, 48)',
    mid: 'rgb(28, 28, 34)',
    glowBottom: 'rgb(18, 18, 22)',
    ambientGradientDark:
      'radial-gradient(ellipse 110% 62% at 50% 10%, rgba(56, 56, 66, 0.85) 0%, transparent 74%), linear-gradient(180deg, rgb(32, 32, 38) 0%, rgb(18, 18, 22) 52%, rgb(10, 10, 13) 100%)',
    ambientGradientLight:
      'radial-gradient(ellipse 110% 62% at 50% 10%, rgba(210, 212, 222, 0.72) 0%, transparent 74%), linear-gradient(180deg, rgb(232, 234, 240) 0%, rgb(244, 244, 247) 100%)',
    partialTopGradientDark:
      'linear-gradient(180deg, rgba(56, 56, 66, 0.58) 0%, rgba(28, 28, 34, 0.28) 54%, rgba(0, 0, 0, 0) 100%)',
    partialTopGradientLight:
      'linear-gradient(180deg, rgba(206, 208, 218, 0.55) 0%, rgba(226, 228, 236, 0.24) 54%, rgba(244, 244, 247, 0) 100%)',
    accent: '#FFFFFF',
    accentBright: '#FFFFFF',
    accentDark: '#09090B',
    accentSoftBg: 'rgba(255, 255, 255, 0.14)',
    accentBorder: 'rgba(255, 255, 255, 0.24)',
    accentLightSoftBg: 'rgba(9, 9, 11, 0.09)',
    accentLightBorder: 'rgba(9, 9, 11, 0.18)',
    accentInk: '#09090B',
    topIsLight: false,
    topPillBg: 'rgba(255, 255, 255, 0.14)',
    topPillBorder: 'transparent',
    topPillText: 'rgba(255, 255, 255, 0.92)',
    topHandleColor: 'rgba(255, 255, 255, 0.34)',
    deepBg: 'rgb(10, 10, 13)',
    playerScrim:
      'linear-gradient(180deg, rgba(8, 8, 10, 0.06) 0%, rgba(10, 10, 13, 0.24) 48%, rgba(10, 10, 13, 0.56) 78%, rgba(8, 8, 10, 0.72) 100%)',
    playerScrimLight:
      'linear-gradient(180deg, rgba(245, 245, 248, 0.18) 0%, rgba(245, 245, 248, 0.50) 54%, rgba(245, 245, 248, 0.84) 84%, rgba(245, 245, 248, 0.94) 100%)',
    titleColor: '#F4F4F6',
    subtitleColor: 'rgba(212, 212, 218, 0.68)',
    controlMuted: 'rgba(228, 228, 234, 0.38)',
    scrubberTrack: 'rgba(255, 255, 255, 0.16)',
    glassBtnBg: 'rgba(255, 255, 255, 0.12)',
    glassBtnBorder: 'transparent',
    glassBtnActiveBg: 'rgba(255, 255, 255, 0.24)',
    glassBtnActiveBorder: 'transparent',
    playerNavBg: 'rgba(56, 56, 64, 0.56)',
    playerNavBorder: 'transparent',
    playerNavInactive: 'rgba(186, 186, 198, 0.52)',
    playerModalBg: 'rgba(42, 42, 50, 0.60)',
    playerModalGlow: 'rgba(255, 255, 255, 0.06)',
    playerTextScrim: 0,
  };
}

function buildAdaptivePalette(
  topRgb: Rgb,
  midRgb: Rgb,
  dominantRgb: Rgb,
  topRawAvgLum: number,
  zones?: {
    topLeft: Rgb;
    topRight: Rgb;
    bottomLeft: Rgb;
    bottomRight: Rgb;
    sampledFromPixels: boolean;
    /** Average luminance (0..1, sRGB) of the cover's lower half: what sits behind the text */
    lowerAvgLum?: number;
  }
): CoverAmbientPalette {
  const [domH, domS] = rgbToHsl(dominantRgb);
  const isNeutralCover = domS < 0.12;

  // Deep atmospheric base tinted smoothly with the cover's authentic hue
  const deepBgRgb: Rgb = isNeutralCover
    ? [10, 10, 13]
    : hslToRgb([domH, Math.min(0.62, Math.max(0.32, domS * 0.78)), 0.065]);
  const midScrimRgb: Rgb = isNeutralCover
    ? [14, 14, 18]
    : hslToRgb([domH, Math.min(0.58, Math.max(0.28, domS * 0.72)), 0.12]);
  // Lifted frosted surface tint for the bottom floating dock so it stays distinct on dark covers
  const dockSurfaceRgb: Rgb = isNeutralCover
    ? [56, 56, 64]
    : hslToRgb([domH, Math.min(0.40, Math.max(0.18, domS * 0.48)), 0.19]);
  const modalSurfaceRgb: Rgb = isNeutralCover
    ? [44, 44, 52]
    : hslToRgb([domH, Math.min(0.42, Math.max(0.18, domS * 0.50)), 0.15]);

  // Expressive foreground accent guaranteed >= 5.5:1 WCAG contrast against deepBgRgb
  let accentS = isNeutralCover ? 0 : Math.min(0.76, Math.max(0.46, domS * 0.92));
  let accentL = isNeutralCover ? 0.92 : 0.60;
  let accentRgb: Rgb = hslToRgb([domH, accentS, accentL]);
  while (contrastRatio(accentRgb, deepBgRgb) < 5.6 && accentL < 0.88) {
    accentL = clamp01(accentL + 0.035);
    accentRgb = hslToRgb([domH, accentS, accentL]);
  }

  // What actually sits behind the text: the blurred artwork (lower half) under the backdrop's
  // own scrim (~36% black there). Bright covers make that far lighter than deepBg, so lift the
  // text color first and then darken the text area just enough for 4.5:1 (WCAG AA).
  const lowerLum = clamp01(zones?.lowerAvgLum ?? 0);
  const baseScrim = 0.36;
  const bgLinear = (alpha: number) => Math.pow(lowerLum * (1 - alpha), 2.2);
  const textContrast = (rgb: Rgb, alpha: number) => (wcagLuminance(rgb) + 0.05) / (bgLinear(alpha) + 0.05);
  while (textContrast(accentRgb, baseScrim) < 4.5 && accentL < 0.93) {
    accentL = clamp01(accentL + 0.03);
    accentRgb = hslToRgb([domH, accentS * 0.92, accentL]);
  }
  let textScrimAlpha = baseScrim;
  // Subtitle is drawn at 70% opacity: aim the background a bit darker than the title needs
  while (textContrast(accentRgb, textScrimAlpha) < 5.2 && textScrimAlpha < 0.92) {
    textScrimAlpha += 0.02;
  }
  const playerTextScrim = Math.min(0.6, Math.max(0, (textScrimAlpha - baseScrim) / (1 - baseScrim)));

  // Bright highlight variant for active scrubber, bright icon highlights, and lyrics
  const brightRgb: Rgb = isNeutralCover
    ? [255, 255, 255]
    : hslToRgb([domH, Math.min(0.84, accentS + 0.06), Math.min(0.84, accentL + 0.12)]);

  // Soft legible subtitle / timestamp tone
  const subRgb: Rgb = isNeutralCover
    ? [206, 206, 214]
    : hslToRgb([domH, Math.min(0.48, accentS * 0.68), Math.min(0.76, accentL + 0.06)]);

  // Rich deeper variant for light-mode contrast on pale translucent glass
  let darkL = isNeutralCover ? 0.1 : 0.32;
  let darkRgb: Rgb = hslToRgb([domH, isNeutralCover ? 0 : Math.min(0.78, Math.max(0.45, domS)), darkL]);
  while (contrastRatio(darkRgb, [245, 245, 248]) < 5.4 && darkL > 0.12) {
    darkL = clamp01(darkL - 0.035);
    darkRgb = hslToRgb([domH, isNeutralCover ? 0 : Math.min(0.78, Math.max(0.45, domS)), darkL]);
  }

  // Determine top-strip contrast (bright top -> dark glass ink; dark top -> crisp light ink)
  const topIsLight = topRawAvgLum > 0.36;
  const topInkRgb: Rgb = isNeutralCover
    ? [20, 22, 28]
    : hslToRgb([domH, Math.min(0.42, domS * 0.55), 0.13]);

  const topPillBg = topIsLight
    ? 'rgba(255, 255, 255, 0.34)'
    : 'rgba(255, 255, 255, 0.14)';
  const topPillBorder = 'transparent';
  const topPillText = topIsLight
    ? `rgba(${topInkRgb[0]}, ${topInkRgb[1]}, ${topInkRgb[2]}, 0.88)`
    : 'rgba(255, 255, 255, 0.92)';
  const topHandleColor = topIsLight
    ? `rgba(${topInkRgb[0]}, ${topInkRgb[1]}, ${topInkRgb[2]}, 0.36)`
    : 'rgba(255, 255, 255, 0.36)';

  const [ar, ag, ab] = accentRgb;
  const [br, bg, bb] = brightRgb;
  const [dr, dg, db] = darkRgb;
  const [sr, sg, sb] = subRgb;
  const [dbr, dbg, dbb] = deepBgRgb;
  const [mr, mg, mb] = midScrimRgb;
  const [dkr, dkg, dkb] = dockSurfaceRgb;
  const [mdr, mdg, mdb] = modalSurfaceRgb;

  const tl = zones?.topLeft ?? topRgb;
  const tr = zones?.topRight ?? topRgb;
  const bl = zones?.bottomLeft ?? midScrimRgb;
  const bRight = zones?.bottomRight ?? deepBgRgb;

  // Silky, 100% textureless multi-zone ambient gradient derived directly from the album cover
  const ambientGradientDark = [
    `radial-gradient(ellipse 105% 60% at 14% 6%, rgba(${tl[0]}, ${tl[1]}, ${tl[2]}, 0.92) 0%, transparent 74%)`,
    `radial-gradient(ellipse 105% 60% at 88% 10%, rgba(${tr[0]}, ${tr[1]}, ${tr[2]}, 0.88) 0%, transparent 74%)`,
    `radial-gradient(ellipse 125% 66% at 50% 42%, rgba(${midRgb[0]}, ${midRgb[1]}, ${midRgb[2]}, 0.72) 0%, transparent 76%)`,
    `radial-gradient(ellipse 98% 58% at 18% 82%, rgba(${bl[0]}, ${bl[1]}, ${bl[2]}, 0.44) 0%, transparent 74%)`,
    `radial-gradient(ellipse 98% 58% at 84% 86%, rgba(${bRight[0]}, ${bRight[1]}, ${bRight[2]}, 0.44) 0%, transparent 74%)`,
    `linear-gradient(180deg, rgba(${topRgb[0]}, ${topRgb[1]}, ${topRgb[2]}, 0.94) 0%, rgba(${mr}, ${mg}, ${mb}, 0.96) 52%, rgb(${dbr}, ${dbg}, ${dbb}) 100%)`,
  ].join(', ');

  const ambientGradientLight = [
    `radial-gradient(ellipse 105% 60% at 14% 8%, rgba(${tl[0]}, ${tl[1]}, ${tl[2]}, 0.48) 0%, transparent 74%)`,
    `radial-gradient(ellipse 105% 60% at 88% 12%, rgba(${tr[0]}, ${tr[1]}, ${tr[2]}, 0.44) 0%, transparent 74%)`,
    `radial-gradient(ellipse 125% 66% at 50% 44%, rgba(${midRgb[0]}, ${midRgb[1]}, ${midRgb[2]}, 0.34) 0%, transparent 76%)`,
    `linear-gradient(180deg, rgba(246, 247, 250, 0.28) 0%, rgba(246, 247, 250, 0.70) 56%, rgb(246, 247, 250) 100%)`,
  ].join(', ');

  // Edge-to-edge top gradient for Artist detail page: rich, textureless diffused cover glow from top edge (0%) fading smoothly past halfway into pure black/light canvas
  const partialTopGradientDark = [
    `radial-gradient(ellipse 118% 72% at 14% 4%, rgba(${tl[0]}, ${tl[1]}, ${tl[2]}, 0.94) 0%, transparent 74%)`,
    `radial-gradient(ellipse 118% 72% at 88% 8%, rgba(${tr[0]}, ${tr[1]}, ${tr[2]}, 0.88) 0%, transparent 74%)`,
    `radial-gradient(ellipse 132% 68% at 50% 42%, rgba(${midRgb[0]}, ${midRgb[1]}, ${midRgb[2]}, 0.68) 0%, transparent 76%)`,
    `radial-gradient(ellipse 105% 48% at 50% 64%, rgba(${ar}, ${ag}, ${ab}, 0.28) 0%, transparent 72%)`,
    `linear-gradient(180deg, rgba(${topRgb[0]}, ${topRgb[1]}, ${topRgb[2]}, 0.92) 0%, rgba(${mr}, ${mg}, ${mb}, 0.68) 44%, rgba(${dbr}, ${dbg}, ${dbb}, 0.28) 76%, rgba(0, 0, 0, 0) 100%)`,
  ].join(', ');

  const partialTopGradientLight = [
    `radial-gradient(ellipse 118% 72% at 14% 4%, rgba(${tl[0]}, ${tl[1]}, ${tl[2]}, 0.56) 0%, transparent 74%)`,
    `radial-gradient(ellipse 118% 72% at 88% 8%, rgba(${tr[0]}, ${tr[1]}, ${tr[2]}, 0.50) 0%, transparent 74%)`,
    `radial-gradient(ellipse 132% 68% at 50% 44%, rgba(${midRgb[0]}, ${midRgb[1]}, ${midRgb[2]}, 0.34) 0%, transparent 76%)`,
    `linear-gradient(180deg, rgba(${topRgb[0]}, ${topRgb[1]}, ${topRgb[2]}, 0.42) 0%, rgba(244, 244, 247, 0.22) 58%, rgba(244, 244, 247, 0) 100%)`,
  ].join(', ');

  const finalLum = relativeLuminance(accentRgb);
  const accentInk = finalLum > 0.56 ? '#09090B' : '#FFFFFF';

  const playerScrim = `linear-gradient(180deg, rgba(${dbr}, ${dbg}, ${dbb}, ${
    topIsLight ? '0.02' : '0.12'
  }) 0%, rgba(${mr}, ${mg}, ${mb}, 0.20) 46%, rgba(${dbr}, ${dbg}, ${dbb}, 0.58) 76%, rgba(${dbr}, ${dbg}, ${dbb}, 0.78) 100%)`;

  const playerScrimLight = `linear-gradient(180deg, rgba(246, 247, 250, 0.16) 0%, rgba(246, 247, 250, 0.48) 54%, rgba(246, 247, 250, 0.84) 84%, rgba(246, 247, 250, 0.95) 100%)`;

  return {
    hasCover: true,
    sampledFromPixels: Boolean(zones?.sampledFromPixels),
    top: `rgb(${topRgb[0]}, ${topRgb[1]}, ${topRgb[2]})`,
    mid: `rgb(${midRgb[0]}, ${midRgb[1]}, ${midRgb[2]})`,
    glowBottom: `rgb(${ar}, ${ag}, ${ab})`,
    ambientGradientDark,
    ambientGradientLight,
    partialTopGradientDark,
    partialTopGradientLight,
    accent: `rgb(${ar}, ${ag}, ${ab})`,
    accentBright: `rgb(${br}, ${bg}, ${bb})`,
    accentDark: `rgb(${dr}, ${dg}, ${db})`,
    accentSoftBg: `rgba(${ar}, ${ag}, ${ab}, 0.20)`,
    accentBorder: `rgba(${br}, ${bg}, ${bb}, 0.34)`,
    accentLightSoftBg: `rgba(${dr}, ${dg}, ${db}, 0.14)`,
    accentLightBorder: `rgba(${dr}, ${dg}, ${db}, 0.30)`,
    accentInk,
    topIsLight,
    topPillBg,
    topPillBorder,
    topPillText,
    topHandleColor,
    deepBg: `rgb(${dbr}, ${dbg}, ${dbb})`,
    playerScrim,
    playerScrimLight,
    titleColor: `rgb(${ar}, ${ag}, ${ab})`,
    subtitleColor: `rgba(${sr}, ${sg}, ${sb}, 0.70)`,
    controlMuted: `rgba(${ar}, ${ag}, ${ab}, 0.42)`,
    scrubberTrack: `rgba(${ar}, ${ag}, ${ab}, 0.22)`,
    glassBtnBg: `rgba(${ar}, ${ag}, ${ab}, 0.16)`,
    glassBtnBorder: 'transparent',
    glassBtnActiveBg: `rgba(${ar}, ${ag}, ${ab}, 0.30)`,
    glassBtnActiveBorder: 'transparent',
    playerNavBg: `rgba(${dkr}, ${dkg}, ${dkb}, 0.54)`,
    playerNavBorder: 'transparent',
    playerNavInactive: `rgba(${ar}, ${ag}, ${ab}, 0.56)`,
    playerModalBg: `rgba(${mdr}, ${mdg}, ${mdb}, 0.58)`,
    playerModalGlow: `rgba(${ar}, ${ag}, ${ab}, 0.14)`,
    playerTextScrim,
  };
}

function sampleCoverZoneRgb(
  data: Uint8ClampedArray,
  width: number,
  yStart: number,
  yEnd: number,
  preferVivid = true,
  xStart = 0,
  xEnd = width
): { rgb: Rgb; avgLum: number } | null {
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let weightSum = 0;
  let lumSum = 0;
  let count = 0;

  for (let y = yStart; y < yEnd; y++) {
    for (let x = xStart; x < xEnd; x++) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      if (a < 40) continue;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      lumSum += lum;
      count += 1;

      const lumWeight = lum > 0.06 && lum < 0.94 ? 1.25 : 0.3;
      const w = preferVivid ? (0.25 + sat * 2.4) * lumWeight : 1;

      rSum += r * w;
      gSum += g * w;
      bSum += b * w;
      weightSum += w;
    }
  }

  if (weightSum <= 0 || count <= 0) return null;
  return {
    rgb: [clampByte(rSum / weightSum), clampByte(gSum / weightSum), clampByte(bSum / weightSum)],
    avgLum: lumSum / count,
  };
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
  return buildAdaptivePalette(rgb, rgb, rgb, relativeLuminance(rgb));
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
        const size = 16;
        const half = 8;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        const fallbackRgb = parseColorToRgb(fallbackAccent);

        const topSample = sampleCoverZoneRgb(data, size, 0, 5, false);
        const midSample = sampleCoverZoneRgb(data, size, 4, 12, true);
        const fullVivid = sampleCoverZoneRgb(data, size, 0, size, true);
        const tlSample = sampleCoverZoneRgb(data, size, 0, 7, false, 0, half);
        const trSample = sampleCoverZoneRgb(data, size, 0, 7, false, half, size);
        const blSample = sampleCoverZoneRgb(data, size, 8, size, true, 0, half);
        const brSample = sampleCoverZoneRgb(data, size, 8, size, true, half, size);
        const lowerSample = sampleCoverZoneRgb(data, size, Math.floor(size / 2), size, false);

        const topRgb = topSample?.rgb ?? fallbackRgb;
        const midRgb = midSample?.rgb ?? topRgb;
        const domRgb = fullVivid?.rgb ?? midRgb;
        const topRawLum = topSample?.avgLum ?? relativeLuminance(topRgb);

        const next = buildAdaptivePalette(topRgb, midRgb, domRgb, topRawLum, {
          topLeft: tlSample?.rgb ?? topRgb,
          topRight: trSample?.rgb ?? topRgb,
          bottomLeft: blSample?.rgb ?? midRgb,
          bottomRight: brSample?.rgb ?? domRgb,
          sampledFromPixels: true,
          lowerAvgLum: lowerSample?.avgLum,
        });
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
