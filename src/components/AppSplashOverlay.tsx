import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '../utils/motion';

interface AppSplashOverlayProps {
  /** The library is loaded: leaving before that would flash the empty Home */
  ready: boolean;
  /** The house playlists are there too: worth a short wait, so they don't push Home down later */
  complete: boolean;
  onFinish: () => void;
}

/** The whole entrance, from the first bar to the tagline */
const INTRO_MS = 2150;
const EXIT_MS = 520;
/** Never hold the app longer than this, whatever happens to the library */
const MAX_MS = 9000;
/** Time for Home to draw the songs behind the splash */
const SETTLE_MS = 350;
/** The most the house playlists may add once the library is loaded */
const PLAYLISTS_MS = 900;

declare global {
  interface Window {
    /** When index.html started the splash */
    __splashAt?: number;
  }
}

/**
 * Ends the launch splash. The splash itself lives in index.html, in plain HTML and CSS: it shows up
 * before the app's code loads and keeps moving smoothly while the app starts behind it.
 */
export function AppSplashOverlay({ ready, complete, onFinish }: AppSplashOverlayProps) {
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;
  const readyRef = useRef(ready);
  const completeRef = useRef(complete);
  const checkRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    const node = document.getElementById('splash');
    if (!node) {
      onFinishRef.current();
      return;
    }
    let exitTimer = 0;
    let leaving = false;
    const leave = () => {
      if (leaving) return;
      leaving = true;
      node.classList.add('sp-out');
      exitTimer = window.setTimeout(() => {
        node.remove();
        onFinishRef.current();
      }, EXIT_MS);
    };
    const startedAt = window.__splashAt ?? performance.now();
    const left = (total: number) => Math.max(0, total - (performance.now() - startedAt));
    let timer = 0;
    const leaveWhenDone = (intro: number) => {
      window.clearTimeout(timer);
      if (readyRef.current) timer = window.setTimeout(leave, Math.max(completeRef.current ? SETTLE_MS : PLAYLISTS_MS, left(intro)));
    };
    checkRef.current = () => leaveWhenDone(prefersReducedMotion() ? 600 : INTRO_MS);
    checkRef.current();
    const limit = window.setTimeout(leave, left(MAX_MS));
    // A tap skips what is left of the animation
    const skip = () => leaveWhenDone(0);
    node.addEventListener('click', skip);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(limit);
      window.clearTimeout(exitTimer);
      node.removeEventListener('click', skip);
    };
  }, []);
  useEffect(() => {
    readyRef.current = ready;
    completeRef.current = complete;
    if (ready) checkRef.current();
  }, [ready, complete]);
  return null;
}
