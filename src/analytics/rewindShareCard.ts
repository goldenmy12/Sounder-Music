/** 1080x1920 story card with the Rewind summary, drawn on a canvas and shared as PNG. */
import type { RewindData } from './rewindEngine';

const CARD_MONTHS_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const CARD_MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "Rewind 26" or "Rewind nov 26", and "Meu 2026 em música" or "Meu novembro em música" */
function cardWords(data: RewindData, isEn: boolean) {
  const yy = String(data.year).slice(-2);
  if (data.month === null) {
    return {
      badge: yy,
      line: isEn ? `My ${data.year} in music` : `Meu ${data.year} em música`,
      file: String(data.year),
    };
  }
  const name = (isEn ? CARD_MONTHS_EN : CARD_MONTHS_PT)[data.month];
  return {
    badge: `${name.slice(0, 3).toLowerCase()} ${yy}`,
    line: isEn ? `My ${name} in music` : `Meu ${name} em música`,
    file: `${data.year}-${String(data.month + 1).padStart(2, '0')}`,
  };
}
import { drawRoundedRect, loadImageSafe, shareImageDataUrl, truncateText } from './shareCardGenerator';

const W = 1080;
const H = 1920;
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const BG = '#241040';
const INK = '#ffffff';
const ACCENT = '#c6ff4a';

function blob(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function burst(ctx: CanvasRenderingContext2D, cx: number, cy: number, outer: number, inner: number, color: string) {
  const spikes = 14;
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI * i) / spikes;
    const x = cx + r * Math.cos(a);
    const y = cy + r * Math.sin(a);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

export async function generateRewindCardDataUrl(data: RewindData, isEn: boolean): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');
  const tr = (pt: string, en: string) => (isEn ? en : pt);
  const locale = isEn ? 'en-US' : 'pt-BR';

  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);
  blob(ctx, 160, 260, 620, 'rgba(255,61,110,0.75)');
  blob(ctx, 980, 620, 680, 'rgba(123,44,255,0.8)');
  blob(ctx, 300, 1620, 720, 'rgba(255,154,61,0.55)');

  // Ribbon
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(123,44,255,0.7)';
  ctx.lineWidth = 46;
  ctx.beginPath();
  ctx.moveTo(-40, 1780);
  ctx.bezierCurveTo(260, 1500, 480, 1960, 760, 1700);
  ctx.bezierCurveTo(900, 1580, 1020, 1640, 1140, 1560);
  ctx.stroke();

  // Header
  ctx.fillStyle = INK;
  ctx.textBaseline = 'alphabetic';
  ctx.font = `900 54px ${FONT}`;
  ctx.fillText('Rewind', 80, 150);
  const rw = ctx.measureText('Rewind ').width;
  ctx.font = `400 54px ${FONT}`;
  ctx.fillText(cardWords(data, isEn).badge, 80 + rw, 150);
  ctx.font = `700 38px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText('Sounder', W - 80, 146);
  ctx.textAlign = 'left';

  // Hero cover
  const heroSrc = data.topAlbums[0]?.coverUrl || data.topTracks[0]?.coverUrl || data.covers[0] || '';
  const size = 560;
  const hx = (W - size) / 2;
  const hy = 250;
  burst(ctx, W / 2, hy + size / 2, 400, 270, 'rgba(255,61,110,0.9)');
  const hero = await loadImageSafe(heroSrc);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 24;
  drawRoundedRect(ctx, hx, hy, size, size, 40);
  ctx.fillStyle = '#3a2160';
  ctx.fill();
  ctx.restore();
  if (hero) {
    ctx.save();
    drawRoundedRect(ctx, hx, hy, size, size, 40);
    ctx.clip();
    ctx.drawImage(hero, hx, hy, size, size);
    ctx.restore();
  }

  // Columns
  const colY = 960;
  const colW = (W - 160 - 50) / 2;
  const cols = [
    { t: tr('Top artistas', 'Top artists'), rows: data.topArtists.map((a) => a.name) },
    { t: tr('Top músicas', 'Top songs'), rows: data.topTracks.map((s) => s.title) },
  ];
  cols.forEach((col, ci) => {
    const x = 80 + ci * (colW + 50);
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = `700 36px ${FONT}`;
    ctx.fillText(col.t, x, colY);
    col.rows.slice(0, 5).forEach((row, i) => {
      const y = colY + 70 + i * 62;
      ctx.fillStyle = ACCENT;
      ctx.font = `900 40px ${FONT}`;
      ctx.fillText(String(i + 1), x, y);
      ctx.fillStyle = INK;
      ctx.font = `800 40px ${FONT}`;
      ctx.fillText(truncateText(ctx, row, colW - 50), x + 44, y);
    });
  });

  // Minutes + genre
  const statY = 1450;
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.font = `700 36px ${FONT}`;
  ctx.fillText(tr('Minutos ouvidos', 'Minutes listened'), 80, statY);
  ctx.fillText(tr('Top gênero', 'Top genre'), 80 + colW + 50, statY);
  ctx.fillStyle = ACCENT;
  ctx.font = `900 96px ${FONT}`;
  ctx.fillText(Math.round(data.totalMinutes).toLocaleString(locale), 80, statY + 100);
  ctx.font = `900 64px ${FONT}`;
  ctx.fillText(truncateText(ctx, data.topGenres[0]?.name ?? '—', colW), 80 + colW + 50, statY + 92);

  // Footer
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = `700 34px ${FONT}`;
  ctx.fillText(cardWords(data, isEn).line, 80, H - 90);

  return canvas.toDataURL('image/png');
}

export async function shareRewindCard(data: RewindData, isEn: boolean) {
  const dataUrl = await generateRewindCardDataUrl(data, isEn);
  return shareImageDataUrl({
    dataUrl,
    filename: `sounder-rewind-${cardWords(data, isEn).file}.png`,
    title: `Rewind ${cardWords(data, isEn).badge}`,
    text: `${cardWords(data, isEn).line} — Sounder Rewind`,
  });
}
