/** 1080x1920 image with the label of the tape (the end of the Rewind), drawn on a canvas. */
import { MOOD_NAMES, periodName, PERSONALITIES, tapeLength } from '../components/rewind/rewindWords';
import type { RewindData } from './rewindEngine';
import type { Tone } from './rewindPalette';
import { drawRoundedRect, loadImageSafe, shareImageDataUrl, truncateText } from './shareCardGenerator';

const W = 1080;
const H = 1920;
const M = 72;
const DISPLAY = '"Anybody Variable", Inter, sans-serif';
const TEXT = 'Inter, -apple-system, Roboto, sans-serif';

type Ctx2d = CanvasRenderingContext2D & { fontStretch?: string };

function display(ctx: Ctx2d, size: number, stretch: 'normal' | 'extra-expanded' = 'normal') {
  ctx.font = `850 ${size}px ${DISPLAY}`;
  if ('fontStretch' in ctx) ctx.fontStretch = stretch;
}

function text(ctx: Ctx2d, size: number, weight = 600) {
  if ('fontStretch' in ctx) ctx.fontStretch = 'normal';
  ctx.font = `${weight} ${size}px ${TEXT}`;
}

export async function generateRewindCardDataUrl(data: RewindData, isEn: boolean, tone: Tone): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d') as Ctx2d | null;
  if (!ctx) throw new Error('canvas unavailable');
  const tr = (pt: string, en: string) => (isEn ? en : pt);
  const locale = isEn ? 'en-US' : 'pt-BR';
  await document.fonts?.load(`850 100px "Anybody Variable"`).catch(() => undefined);

  ctx.fillStyle = tone.bg;
  ctx.fillRect(0, 0, W, H);

  // The tape
  const band = (width: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(860, -20);
    ctx.bezierCurveTo(860, 620, 120, 720, 180, 1240);
    ctx.bezierCurveTo(220, 1600, 900, 1560, 880, 1940);
    ctx.stroke();
  };
  band(200, tone.tape);
  band(4, tone.bg);

  // Covers of the top songs, side by side
  const srcs = [...new Set([...data.topTracks.map((t) => t.coverUrl), ...data.covers].filter(Boolean))].slice(0, 3);
  const images = (await Promise.all(srcs.map(loadImageSafe))).filter((i): i is HTMLImageElement => Boolean(i));
  const gap = 20;
  const size = (W - M * 2 - gap * 2) / 3;
  images.forEach((img, i) => {
    ctx.save();
    drawRoundedRect(ctx, M + i * (size + gap), 170, size, size, 18);
    ctx.clip();
    const s = Math.min(img.width, img.height);
    ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, M + i * (size + gap), 170, size, size);
    ctx.restore();
  });

  // The period, as wide as the card
  ctx.fillStyle = tone.ink;
  ctx.textBaseline = 'alphabetic';
  const name = periodName(data, isEn);
  display(ctx, 100, 'extra-expanded');
  const nameSize = Math.min(330, (100 * (W - M * 2)) / ctx.measureText(name).width);
  display(ctx, nameSize, 'extra-expanded');
  const nameY = 540 + nameSize * 0.78;
  ctx.fillText(name, M - nameSize * 0.03, nameY);
  text(ctx, 40, 600);
  ctx.fillText(
    tr(
      `${Math.round(data.totalMinutes).toLocaleString(locale)} minutos, ${tapeLength(data.totalMinutes, isEn)} de fita`,
      `${Math.round(data.totalMinutes).toLocaleString(locale)} minutes, ${tapeLength(data.totalMinutes, isEn)} of tape`
    ),
    M,
    nameY + 72
  );

  // The label
  const ly = nameY + 130;
  const lh = 740;
  ctx.fillStyle = tone.ink;
  drawRoundedRect(ctx, M, ly, W - M * 2, lh, 32);
  ctx.fill();
  ctx.fillStyle = tone.bg;
  const pad = 48;
  const colW = (W - M * 2 - pad * 3) / 2;
  [
    { side: tr('Lado A', 'Side A'), rows: data.topTracks.map((t) => t.title) },
    { side: tr('Lado B', 'Side B'), rows: data.topArtists.map((a) => a.name) },
  ].forEach((col, c) => {
    const x = M + pad + c * (colW + pad);
    display(ctx, 50);
    ctx.fillText(col.side, x, ly + 96);
    text(ctx, 38, 600);
    col.rows.slice(0, 5).forEach((row, i) => ctx.fillText(truncateText(ctx, row, colW), x, ly + 172 + i * 68));
  });
  ctx.globalAlpha = 0.3;
  ctx.fillRect(M + pad, ly + 500, W - M * 2 - pad * 2, 4);
  ctx.globalAlpha = 1;
  const facts = [tr(...PERSONALITIES[data.personality].name), data.moods[0] ? tr(...MOOD_NAMES[data.moods[0].mood]) : '', data.topGenres[0]?.name ?? '']
    .filter(Boolean);
  display(ctx, 58);
  ctx.fillText(truncateText(ctx, facts[0], W - M * 2 - pad * 2), M + pad, ly + 588);
  text(ctx, 38, 600);
  ctx.fillText(truncateText(ctx, facts.slice(1).join(', '), W - M * 2 - pad * 2), M + pad, ly + 654);

  ctx.fillStyle = tone.ink;
  text(ctx, 38, 700);
  ctx.fillText('Sounder Rewind', M, H - 96);

  return canvas.toDataURL('image/png');
}

export async function shareRewindCard(data: RewindData, isEn: boolean, tone: Tone) {
  const dataUrl = await generateRewindCardDataUrl(data, isEn, tone);
  const name = periodName(data, isEn);
  const file = data.month === null ? String(data.year) : `${data.year}-${String(data.month + 1).padStart(2, '0')}`;
  return shareImageDataUrl({
    dataUrl,
    filename: `sounder-rewind-${file}.png`,
    title: `Rewind ${name}`,
    text: isEn ? `My ${name} in music, on Sounder` : `Meu ${name} em música, no Sounder`,
  });
}
