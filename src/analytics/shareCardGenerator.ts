/**
 * 9:16 (1080x1920) Social Share Card Generator for Sounder Music Statistics.
 *
 * Renders high-resolution story-ready PNG cards (Instagram Stories / WhatsApp Status)
 * directly via Canvas 2D with visual parity to the Sounder dark theme and a discreet
 * "Sounder Music" footer signature.
 */

import type { FullListeningStats } from './statsEngine';
import { isNativeAndroidApp, shareImageNative } from '../audio/nativeBridge';
import { getBillingState } from '../audio/billingService';

export type ShareCardKind = 'mood' | 'era' | 'ranking' | 'streak';
export type ShareRankingTab = 'Músicas' | 'Artistas' | 'Álbum';

const CARD_W = 1080;
const CARD_H = 1920;

const FONT_SANS =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const FONT_MONO =
  '"SFMono-Regular", ui-monospace, Menlo, Monaco, Consolas, "Liberation Mono", monospace';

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

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) {
          lines[maxLines - 1] = truncateText(ctx, `${lines[maxLines - 1]} ${word}`, maxWidth);
          return lines;
        }
      }
      current = word;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(truncateText(ctx, current, maxWidth));
  }
  return lines;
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

function drawAmbientBackdrop(
  ctx: CanvasRenderingContext2D,
  primaryGlow: string,
  secondaryGlow: string
) {
  // Obsidian base
  const baseGrad = ctx.createLinearGradient(0, 0, 0, CARD_H);
  baseGrad.addColorStop(0, '#0C0C16');
  baseGrad.addColorStop(0.5, '#090910');
  baseGrad.addColorStop(1, '#07070C');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Top-left primary glow orb
  const orb1 = ctx.createRadialGradient(200, 320, 40, 200, 320, 740);
  orb1.addColorStop(0, primaryGlow);
  orb1.addColorStop(1, 'rgba(9, 9, 16, 0)');
  ctx.fillStyle = orb1;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Bottom-right secondary glow orb
  const orb2 = ctx.createRadialGradient(880, 1520, 40, 880, 1520, 680);
  orb2.addColorStop(0, secondaryGlow);
  orb2.addColorStop(1, 'rgba(9, 9, 16, 0)');
  ctx.fillStyle = orb2;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Subtle geometric dot texture
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  for (let gx = 48; gx < CARD_W; gx += 44) {
    for (let gy = 48; gy < CARD_H; gy += 44) {
      ctx.fillRect(gx, gy, 2, 2);
    }
  }
}

function drawHeaderAndFooter(
  ctx: CanvasRenderingContext2D,
  categoryPill: string,
  accentHex: string
) {
  // Top pill badge
  ctx.save();
  ctx.font = `600 24px ${FONT_SANS}`;
  const pillText = categoryPill.toUpperCase();
  const textW = ctx.measureText(pillText).width;
  const pillW = textW + 64;
  const pillX = (CARD_W - pillW) / 2;
  const pillY = 128;

  drawRoundedRect(ctx, pillX, pillY, pillW, 56, 28);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fill();
  ctx.strokeStyle = `${accentHex}55`;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#E4E5F5';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(pillText, CARD_W / 2, pillY + 29);
  ctx.restore();

  // Discreet footer signature: wave emblem + "Sounder Music"
  ctx.save();
  const footerY = 1796;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(220, footerY - 56);
  ctx.lineTo(CARD_W - 220, footerY - 56);
  ctx.stroke();

  // Mini soundwave bars emblem
  const isUnlimited = getBillingState().isUnlimited;
  const bars = [14, 26, 36, 22, 30, 16];
  const barW = 5;
  const barGap = 5;
  const iconW = bars.length * barW + (bars.length - 1) * barGap;
  ctx.font = `600 30px ${FONT_SANS}`;
  const label = isUnlimited ? 'Sounder Unlimited' : 'Sounder Music';
  const labelW = ctx.measureText(label).width;
  const totalW = iconW + 18 + labelW;
  const startX = (CARD_W - totalW) / 2;

  bars.forEach((h, idx) => {
    const bx = startX + idx * (barW + barGap);
    const by = footerY - h / 2;
    drawRoundedRect(ctx, bx, by, barW, h, 3);
    ctx.fillStyle = isUnlimited
      ? idx % 2 === 0
        ? '#F6C453'
        : '#E4E4E7'
      : idx % 2 === 0
      ? '#FFFFFF'
      : '#A1A1AA';
    ctx.fill();
  });

  ctx.fillStyle = isUnlimited ? 'rgba(248, 233, 195, 0.92)' : 'rgba(228, 229, 245, 0.72)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, startX + iconW + 18, footerY + 1);
  ctx.restore();
}

function drawGlassPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  borderTint = 'rgba(255,255,255,0.09)'
) {
  drawRoundedRect(ctx, x, y, w, h, 42);
  ctx.fillStyle = 'rgba(21, 21, 24, 0.88)';
  ctx.fill();
  ctx.strokeStyle = borderTint;
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawMoodCard(ctx: CanvasRenderingContext2D, stats: FullListeningStats) {
  drawAmbientBackdrop(ctx, 'rgba(255, 255, 255, 0.14)', 'rgba(94, 224, 255, 0.16)');
  drawHeaderAndFooter(ctx, 'Humor musical', '#E4E4E7');

  // Main Hero Panel
  drawGlassPanel(ctx, 84, 254, CARD_W - 168, 520, 'rgba(255, 255, 255, 0.14)');

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#A1A1AA';
  ctx.font = `500 32px ${FONT_SANS}`;
  ctx.fillText('SEU CLIMA SONORO ATUAL', CARD_W / 2, 344);

  // Gradient Mood Title
  ctx.font = `800 84px ${FONT_SANS}`;
  const moodGrad = ctx.createLinearGradient(180, 420, CARD_W - 180, 500);
  moodGrad.addColorStop(0, '#FFFFFF');
  moodGrad.addColorStop(0.5, '#E4E4E7');
  moodGrad.addColorStop(1, '#A1A1AA');
  ctx.fillStyle = moodGrad;
  const moodLines = wrapTextLines(ctx, stats.dominantMood || 'Descoberta', CARD_W - 240, 2);
  moodLines.forEach((line, idx) => {
    ctx.fillText(line, CARD_W / 2, 466 + idx * 96);
  });

  // Traits chips
  const traits = stats.radarTraits.slice(0, 3);
  if (traits.length > 0) {
    ctx.font = `600 26px ${FONT_SANS}`;
    const chipWidths = traits.map((t) => ctx.measureText(t).width + 52);
    const gap = 18;
    const totalChipW = chipWidths.reduce((a, b) => a + b, 0) + gap * (traits.length - 1);
    let cx = (CARD_W - totalChipW) / 2;
    const cy = 650;
    traits.forEach((trait, idx) => {
      const cw = chipWidths[idx];
      drawRoundedRect(ctx, cx, cy, cw, 54, 27);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#F4F4F5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(trait, cx + cw / 2, cy + 28);
      cx += cw + gap;
    });
  }

  // Radar Attributes Panel
  drawGlassPanel(ctx, 84, 822, CARD_W - 168, 700, 'rgba(255, 255, 255, 0.08)');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#9A9BB2';
  ctx.font = `600 26px ${FONT_SANS}`;
  ctx.fillText('DNA DO SEU PERFIL', 142, 902);

  const metrics = [
    { label: 'Energia', value: stats.radarProfile.energia, color: '#FFFFFF' },
    { label: 'Alegria', value: stats.radarProfile.alegria, color: '#5EE0B5' },
    { label: 'Melancolia', value: stats.radarProfile.melancolia, color: '#D4D4D8' },
    { label: 'Dançabilidade', value: stats.radarProfile.dancabilidade, color: '#5EE0FF' },
    { label: 'Atmosfera', value: stats.radarProfile.atmosfera, color: '#E87564' },
  ];

  const barX = 142;
  const barW = CARD_W - 284;
  metrics.forEach((m, idx) => {
    const rowY = 984 + idx * 104;
    ctx.fillStyle = '#EDEEF8';
    ctx.font = `600 30px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.fillText(m.label, barX, rowY);

    ctx.fillStyle = m.color;
    ctx.font = `700 30px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(m.value)}%`, barX + barW, rowY);

    // Track
    drawRoundedRect(ctx, barX, rowY + 18, barW, 18, 9);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.fill();

    // Fill
    const fillW = Math.max(24, (barW * Math.min(100, Math.max(0, m.value))) / 100);
    drawRoundedRect(ctx, barX, rowY + 18, fillW, 18, 9);
    ctx.fillStyle = m.color;
    ctx.fill();
  });

  // Summary line below panel
  ctx.textAlign = 'center';
  ctx.fillStyle = '#8E8FA6';
  ctx.font = `500 28px ${FONT_MONO}`;
  ctx.fillText(
    `${stats.totalPlays} reproduções  ·  ${stats.totalListenedMinutes} min ouvidos`,
    CARD_W / 2,
    1608
  );
}

function drawEraCard(ctx: CanvasRenderingContext2D, stats: FullListeningStats) {
  drawAmbientBackdrop(ctx, 'rgba(232, 117, 100, 0.34)', 'rgba(244, 93, 155, 0.24)');
  drawHeaderAndFooter(ctx, 'Era Favorita', '#E87564');

  // Hero Era Card
  drawGlassPanel(ctx, 84, 254, CARD_W - 168, 490, 'rgba(232, 117, 100, 0.38)');
  ctx.textAlign = 'center';
  ctx.fillStyle = '#CFA5A0';
  ctx.font = `500 32px ${FONT_SANS}`;
  ctx.fillText('A DÉCADA QUE MAIS DEFINE VOCÊ', CARD_W / 2, 348);

  const eraGrad = ctx.createLinearGradient(180, 420, CARD_W - 180, 520);
  eraGrad.addColorStop(0, '#FFD4A3');
  eraGrad.addColorStop(0.5, '#E87564');
  eraGrad.addColorStop(1, '#F45D9B');
  ctx.fillStyle = eraGrad;
  ctx.font = `800 92px ${FONT_SANS}`;
  const eraLines = wrapTextLines(ctx, stats.favoriteEra || 'Sem era definida', CARD_W - 240, 2);
  eraLines.forEach((line, idx) => {
    ctx.fillText(line, CARD_W / 2, 492 + idx * 104);
  });

  ctx.fillStyle = '#B89A99';
  ctx.font = `500 28px ${FONT_SANS}`;
  const insightLines = wrapTextLines(ctx, stats.decadeInsight, CARD_W - 260, 2);
  insightLines.forEach((line, idx) => {
    ctx.fillText(line, CARD_W / 2, 650 + idx * 40);
  });

  // Decade Breakdown Panel
  drawGlassPanel(ctx, 84, 796, CARD_W - 168, 720, 'rgba(255, 255, 255, 0.08)');
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9A9BB2';
  ctx.font = `600 26px ${FONT_SANS}`;
  ctx.fillText('DISTRIBUIÇÃO POR DÉCADA', 142, 878);

  const topDecades = [...stats.decadeBars]
    .filter((d) => d.pct > 0 || d.count > 0)
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 5);
  const maxVal = Math.max(1, ...topDecades.map((d) => d.pct));

  const barX = 142;
  const barW = CARD_W - 284;

  if (topDecades.length === 0) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7E7F96';
    ctx.font = `500 32px ${FONT_SANS}`;
    ctx.fillText('Ouça músicas com ano nos metadados', CARD_W / 2, 1140);
  } else {
    topDecades.forEach((dec, idx) => {
      const rowY = 964 + idx * 108;
      ctx.textAlign = 'left';
      ctx.fillStyle = idx === 0 ? '#FFFFFF' : '#D4D5E2';
      ctx.font = `700 34px ${FONT_MONO}`;
      ctx.fillText(dec.label, barX, rowY);

      ctx.textAlign = 'right';
      ctx.fillStyle = idx === 0 ? '#FFC28A' : '#9A9BB2';
      ctx.font = `600 30px ${FONT_MONO}`;
      ctx.fillText(`${Math.round(dec.pct)}%`, barX + barW, rowY);

      drawRoundedRect(ctx, barX, rowY + 20, barW, 20, 10);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.fill();

      const fillW = Math.max(26, (barW * dec.pct) / maxVal);
      drawRoundedRect(ctx, barX, rowY + 20, fillW, 20, 10);
      const barGrad = ctx.createLinearGradient(barX, 0, barX + fillW, 0);
      barGrad.addColorStop(0, idx === 0 ? '#FFC28A' : '#E87564');
      barGrad.addColorStop(1, idx === 0 ? '#F45D9B' : '#9B4874');
      ctx.fillStyle = barGrad;
      ctx.fill();
    });
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#8E8FA6';
  ctx.font = `500 28px ${FONT_MONO}`;
  ctx.fillText(
    `${stats.uniqueTracksPlayed} faixas · ${stats.uniqueArtistsPlayed} artistas explorados`,
    CARD_W / 2,
    1608
  );
}

async function drawRankingCard(
  ctx: CanvasRenderingContext2D,
  stats: FullListeningStats,
  rankingTab: ShareRankingTab
) {
  drawAmbientBackdrop(ctx, 'rgba(255, 255, 255, 0.14)', 'rgba(94, 224, 181, 0.20)');

  const heading =
    rankingTab === 'Artistas'
      ? 'Top Artistas'
      : rankingTab === 'Álbum'
        ? 'Top Álbuns'
        : 'Top Músicas';

  drawHeaderAndFooter(ctx, heading, '#5EE0B5');

  interface RankItem {
    title: string;
    subtitle: string;
    plays: number;
    coverUrl: string;
    accentColor: string;
  }

  let items: RankItem[] = [];
  if (rankingTab === 'Artistas') {
    const played = stats.derivedArtists.filter((a) => a.totalPlays > 0);
    const src = played.length > 0 ? played : stats.derivedArtists;
    items = src.slice(0, 5).map((a) => ({
      title: a.name,
      subtitle: `${a.primaryGenre} · ${a.trackIds.length} ${a.trackIds.length === 1 ? 'faixa' : 'faixas'}`,
      plays: a.totalPlays,
      coverUrl: a.avatarUrl,
      accentColor: '#E4E4E7',
    }));
  } else if (rankingTab === 'Álbum') {
    const played = stats.derivedAlbums.filter((a) => a.totalPlays > 0);
    const src = played.length > 0 ? played : stats.derivedAlbums;
    items = src.slice(0, 5).map((a) => ({
      title: a.title,
      subtitle: a.artist,
      plays: a.totalPlays,
      coverUrl: a.coverUrl,
      accentColor: '#5EE0B5',
    }));
  } else {
    const played = stats.topTracks.filter((t) => t.plays > 0);
    const src = played.length > 0 ? played : stats.topTracks;
    items = src.slice(0, 5).map((t) => ({
      title: t.title,
      subtitle: t.artist,
      plays: t.plays,
      coverUrl: t.coverUrl,
      accentColor: t.accentColor || '#E4E4E7',
    }));
  }

  const leader = items[0];

  // Leader Hero Panel
  drawGlassPanel(ctx, 84, 246, CARD_W - 168, 610, 'rgba(94, 224, 181, 0.32)');

  const artSize = 360;
  const artX = (CARD_W - artSize) / 2;
  const artY = 294;

  // Cover Art with rounded clip
  const img = leader ? await loadImageSafe(leader.coverUrl) : null;
  ctx.save();
  drawRoundedRect(ctx, artX, artY, artSize, artSize, 36);
  ctx.clip();
  if (img) {
    // Center-crop cover image
    const scale = Math.max(artSize / img.width, artSize / img.height);
    const sw = artSize / scale;
    const sh = artSize / scale;
    const sx = (img.width - sw) / 2;
    const sy = (img.height - sh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh, artX, artY, artSize, artSize);
  } else {
    const ph = ctx.createLinearGradient(artX, artY, artX + artSize, artY + artSize);
    ph.addColorStop(0, leader?.accentColor || '#E4E4E7');
    ph.addColorStop(1, '#1A1A2E');
    ctx.fillStyle = ph;
    ctx.fillRect(artX, artY, artSize, artSize);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = `800 130px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((leader?.title?.[0] || '♪').toUpperCase(), artX + artSize / 2, artY + artSize / 2 + 6);
  }
  ctx.restore();

  // Cover border
  drawRoundedRect(ctx, artX, artY, artSize, artSize, 36);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 3;
  ctx.stroke();

  if (leader) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#5EE0B5';
    ctx.font = `700 28px ${FONT_MONO}`;
    ctx.fillText(
      `#1  ·  ${leader.plays} ${leader.plays === 1 ? 'PLAY' : 'PLAYS'}`,
      CARD_W / 2,
      714
    );

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 48px ${FONT_SANS}`;
    ctx.fillText(truncateText(ctx, leader.title, CARD_W - 240), CARD_W / 2, 774);

    ctx.fillStyle = '#A9ABC0';
    ctx.font = `500 30px ${FONT_SANS}`;
    ctx.fillText(truncateText(ctx, leader.subtitle, CARD_W - 240), CARD_W / 2, 822);
  } else {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8E8FA6';
    ctx.font = `600 34px ${FONT_SANS}`;
    ctx.fillText('Nenhuma faixa reproduzida ainda', CARD_W / 2, 748);
  }

  // Top 5 Ranking List Panel
  drawGlassPanel(ctx, 84, 898, CARD_W - 168, 650, 'rgba(255, 255, 255, 0.08)');
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9A9BB2';
  ctx.font = `600 24px ${FONT_SANS}`;
  ctx.fillText(`RANKING COMPLETO · ${heading.toUpperCase()}`, 142, 970);

  items.forEach((item, idx) => {
    const rowY = 1046 + idx * 102;
    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(142, rowY - 54);
      ctx.lineTo(CARD_W - 142, rowY - 54);
      ctx.stroke();
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = idx === 0 ? '#5EE0B5' : '#7E7F96';
    ctx.font = `700 32px ${FONT_MONO}`;
    ctx.fillText(`#${idx + 1}`, 142, rowY);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 32px ${FONT_SANS}`;
    ctx.fillText(truncateText(ctx, item.title, 580), 220, rowY - 8);

    ctx.fillStyle = '#8E8FA6';
    ctx.font = `500 24px ${FONT_SANS}`;
    ctx.fillText(truncateText(ctx, item.subtitle, 580), 220, rowY + 26);

    ctx.textAlign = 'right';
    ctx.fillStyle = idx === 0 ? '#5EE0B5' : '#D4D5E2';
    ctx.font = `700 32px ${FONT_MONO}`;
    ctx.fillText(String(item.plays), CARD_W - 142, rowY + 4);
  });
}

function drawStreakCard(ctx: CanvasRenderingContext2D, stats: FullListeningStats) {
  drawAmbientBackdrop(ctx, 'rgba(94, 224, 181, 0.30)', 'rgba(255, 255, 255, 0.14)');
  drawHeaderAndFooter(ctx, 'Sequência Musical', '#5EE0B5');

  // Giant Hero Streak Panel
  drawGlassPanel(ctx, 84, 254, CARD_W - 168, 630, 'rgba(94, 224, 181, 0.36)');

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#8CE8CB';
  ctx.font = `600 30px ${FONT_SANS}`;
  ctx.fillText('SEQUÊNCIA ATIVA', CARD_W / 2, 348);

  const numGrad = ctx.createLinearGradient(260, 420, CARD_W - 260, 620);
  numGrad.addColorStop(0, '#FFFFFF');
  numGrad.addColorStop(0.55, '#8FF5D4');
  numGrad.addColorStop(1, '#E4E4E7');
  ctx.fillStyle = numGrad;
  ctx.font = `800 230px ${FONT_MONO}`;
  ctx.fillText(String(stats.streakDays), CARD_W / 2, 608);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 44px ${FONT_SANS}`;
  ctx.fillText(
    stats.streakDays === 1 ? 'DIA CONSECUTIVO' : 'DIAS CONSECUTIVOS',
    CARD_W / 2,
    696
  );

  ctx.fillStyle = '#9A9BB2';
  ctx.font = `500 30px ${FONT_SANS}`;
  ctx.fillText('Ouvindo música sem parar', CARD_W / 2, 756);

  // Recent Activity Days Strip
  const days = stats.recordedDays.slice(-7);
  if (days.length > 0) {
    const pillW = 104;
    const gap = 14;
    const totalW = days.length * pillW + (days.length - 1) * gap;
    let dx = (CARD_W - totalW) / 2;
    const dy = 794;
    days.forEach((d) => {
      drawRoundedRect(ctx, dx, dy, pillW, 50, 25);
      ctx.fillStyle = d.isToday ? '#FFFFFF' : 'rgba(94, 224, 181, 0.16)';
      ctx.fill();
      ctx.strokeStyle = d.isToday ? 'rgba(255, 255, 255, 0.45)' : 'rgba(94, 224, 181, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = d.isToday ? '#09090B' : '#FFFFFF';
      ctx.font = `600 22px ${FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(d.shortLabel, dx + pillW / 2, dy + 26);
      dx += pillW + gap;
    });
  }

  // 2x2 Summary Metrics Grid
  const boxes = [
    {
      label: 'Total de reproduções',
      val: String(stats.totalPlays),
      accent: '#E4E4E7',
    },
    {
      label: 'Média por dia ativo',
      val: `${stats.avgPlaysPerActiveDay}/dia`,
      accent: '#5EE0B5',
    },
    {
      label: 'Tempo ouvido',
      val: `${stats.totalListenedMinutes} min`,
      accent: '#5EE0FF',
    },
    {
      label: 'Humor predominante',
      val: stats.dominantMood || 'Descoberta',
      accent: '#E87564',
    },
  ];

  const cardGap = 24;
  const boxW = (CARD_W - 168 - cardGap) / 2;
  const boxH = 264;
  boxes.forEach((b, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const bx = 84 + col * (boxW + cardGap);
    const by = 936 + row * (boxH + cardGap);
    drawGlassPanel(ctx, bx, by, boxW, boxH, `${b.accent}40`);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#9A9BB2';
    ctx.font = `500 26px ${FONT_SANS}`;
    ctx.fillText(b.label, bx + 36, by + 76);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${b.val.length > 10 ? 38 : 54}px ${FONT_MONO}`;
    ctx.fillText(truncateText(ctx, b.val, boxW - 72), bx + 36, by + 178);

    drawRoundedRect(ctx, bx + 36, by + 216, 72, 8, 4);
    ctx.fillStyle = b.accent;
    ctx.fill();
  });
}

export async function generateStatsShareCardDataUrl(
  kind: ShareCardKind,
  stats: FullListeningStats,
  rankingTab: ShareRankingTab = 'Músicas'
): Promise<{ dataUrl: string; filename: string; title: string; text: string }> {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  if (kind === 'mood') {
    drawMoodCard(ctx, stats);
  } else if (kind === 'era') {
    drawEraCard(ctx, stats);
  } else if (kind === 'ranking') {
    await drawRankingCard(ctx, stats, rankingTab);
  } else {
    drawStreakCard(ctx, stats);
  }

  const dataUrl = canvas.toDataURL('image/png', 0.96);
  const stamp = new Date().toISOString().slice(0, 10);
  const slug =
    kind === 'ranking'
      ? `top-${rankingTab.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()}`
      : kind;
  const filename = `sounder-${slug}-${stamp}.png`;

  const titleMap: Record<ShareCardKind, string> = {
    mood: 'Meu humor musical · Sounder Music',
    era: 'Minha Era Favorita · Sounder Music',
    ranking: `Meu Top ${rankingTab} · Sounder Music`,
    streak: `Minha Sequência (${stats.streakDays}d) · Sounder Music`,
  };

  return {
    dataUrl,
    filename,
    title: titleMap[kind],
    text: `${titleMap[kind]}`,
  };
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

export async function shareStatsCard(
  kind: ShareCardKind,
  stats: FullListeningStats,
  rankingTab: ShareRankingTab = 'Músicas'
): Promise<{ shared: boolean; method: 'native' | 'webshare' | 'download'; filename: string }> {
  const { dataUrl, filename, title, text } = await generateStatsShareCardDataUrl(
    kind,
    stats,
    rankingTab
  );
  return shareImageDataUrl({ dataUrl, filename, title, text });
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
