/**
 * 9:16 (1080x1920) Social Share Card Generator for Sounder Music Statistics.
 *
 * Renders high-resolution story-ready PNG cards (Instagram Stories / WhatsApp Status)
 * directly via Canvas 2D with visual parity to the Sounder dark theme and a discreet
 * "Sounder Music" footer signature.
 */

import { isNativeAndroidApp, shareImageNative } from '../audio/nativeBridge';

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out.trimEnd()}…`;
}

export function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 2500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/** Shares a PNG data URL: Android share sheet, then Web Share, then a plain download. */
export async function shareImageDataUrl({
  dataUrl,
  filename,
  title,
  text,
}: {
  dataUrl: string;
  filename: string;
  title: string;
  text: string;
}): Promise<{ shared: boolean; method: 'native' | 'webshare' | 'download'; filename: string }> {
  // 1. Native Android Share Sheet (via FileProvider in SounderNativePlugin)
  if (isNativeAndroidApp()) {
    const ok = await shareImageNative({ dataUrl, filename, title, text });
    if (ok) {
      return { shared: true, method: 'native', filename };
    }
  }

  const blob = dataUrlToBlob(dataUrl);

  // 2. Web Share API Level 2 (mobile browsers supporting file sharing)
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title, text });
        return { shared: true, method: 'webshare', filename };
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return { shared: false, method: 'webshare', filename };
      }
    }
  }

  // 3. Direct PNG image download fallback
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1800);
  return { shared: true, method: 'download', filename };
}
