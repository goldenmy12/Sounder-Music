import type { AppSettings } from '../types/music';

/** Now Playing look, chosen in Settings > Player. Applied as attributes on <html> (CSS) and read
 *  by the canvas scrubber, so no player component needs the settings object. */
export type PlayerCoverShape = 'square' | 'soft' | 'round';
export type PlayerBackgroundStyle = 'artwork' | 'gradient' | 'solid';
export type PlayerTimelineStyle = 'thin' | 'regular' | 'thick' | 'wave';

export interface PlayerAppearance {
  cover: PlayerCoverShape;
  background: PlayerBackgroundStyle;
  timeline: PlayerTimelineStyle;
}

export const DEFAULT_PLAYER_APPEARANCE: PlayerAppearance = {
  cover: 'soft',
  background: 'artwork',
  timeline: 'regular',
};

/** Corner radius of the Now Playing artwork, in CSS px. */
export const PLAYER_COVER_RADIUS_PX: Record<PlayerCoverShape, number> = {
  square: 6,
  soft: 24,
  round: 44,
};

let current: PlayerAppearance = DEFAULT_PLAYER_APPEARANCE;
const listeners = new Set<() => void>();

export function playerAppearanceFromSettings(s: AppSettings): PlayerAppearance {
  return {
    cover: s.playerCoverShape ?? DEFAULT_PLAYER_APPEARANCE.cover,
    background: s.playerBackground ?? DEFAULT_PLAYER_APPEARANCE.background,
    timeline: s.playerTimeline ?? DEFAULT_PLAYER_APPEARANCE.timeline,
  };
}

export function getPlayerAppearance(): PlayerAppearance {
  return current;
}

export function applyPlayerAppearance(next: PlayerAppearance): void {
  const root = document.documentElement;
  root.dataset.playerCover = next.cover;
  root.dataset.playerBg = next.background;
  root.dataset.playerTimeline = next.timeline;
  root.style.setProperty('--player-cover-radius', `${PLAYER_COVER_RADIUS_PX[next.cover]}px`);
  if (
    current.cover === next.cover &&
    current.background === next.background &&
    current.timeline === next.timeline
  ) {
    return;
  }
  current = next;
  listeners.forEach((fn) => fn());
}

export function subscribePlayerAppearance(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Current artwork radius in px (for the open/close morph, which animates it). */
export function playerCoverRadiusPx(): number {
  return PLAYER_COVER_RADIUS_PX[current.cover];
}
