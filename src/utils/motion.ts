import type { Transition } from 'motion/react';

/**
 * Unified iOS-inspired spring physics presets for Sounder Music.
 * Calibrated for crisp 60fps response on Android WebView without excessive bounce.
 */
export const springSnappy: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 32,
  mass: 0.8,
};

export const springSheet: Transition = {
  type: 'spring',
  stiffness: 320,
  damping: 34,
  mass: 0.9,
};

export const springGentle: Transition = {
  type: 'spring',
  stiffness: 220,
  damping: 28,
  mass: 1,
};

export const EASE_IOS: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const tabContentTransition: Transition = {
  duration: 0.2,
  ease: EASE_IOS,
};

export const popoverSpring: Transition = {
  type: 'spring',
  stiffness: 460,
  damping: 32,
  mass: 0.72,
};

export const iconPopKeyframes = [1, 1.25, 0.94, 1];

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
