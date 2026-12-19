import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { animate, motionValue, type AnimationPlaybackControls, type MotionValue } from 'motion/react';
import type { CoverAmbientPalette } from '../audio/coverPalette';
import { playerCoverRadiusPx } from '../utils/playerAppearance';
import { prefersReducedMotion } from '../utils/motion';
import { AmbientCoverBackdrop } from './AmbientCoverBackdrop';
import { CoverArt } from './CoverArt';

/**
 * Now Playing morph layer (iOS / One UI style).
 *
 * The full player is a layer that is always on top of the current screen instead of a
 * route that replaces it. A single motion value `progress` (0 = mini-player, 1 = full player)
 * drives everything, written straight to the DOM with no React re-render per frame:
 *  - the sheet slides up from the dock;
 *  - a cover clone flies from the mini-player thumbnail to the hero artwork (translate + scale);
 *  - the player content fades in, and the screen underneath dims and recedes.
 * The finger drives `progress` 1:1 while dragging, and a spring takes over on release with the
 * gesture velocity. That makes the morph interruptible: you can catch it mid-flight.
 */

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface MorphGeometry {
  /** Sheet translateY at progress 0 (top of the dock), relative to the app shell. */
  startOffset: number;
  mini: Rect;
  hero: Rect;
  /**
   * Non-square origin (e.g. a 5:4 card): `mini` is the square that covers it, and the clone
   * starts cropped to the origin's shape (fraction of the clone cut from each side), opening up
   * to the full square as it flies.
   */
  cropX: number;
  cropY: number;
}

export interface PlayerMorphDrag {
  begin: () => void;
  /** Finger offset in px since the drag started (positive = down). */
  move: (dy: number) => void;
  end: () => void;
}

const PlayerMorphDragContext = createContext<PlayerMorphDrag | null>(null);

/**
 * True while the player is parked: closed but kept mounted (hidden) so the next open is only
 * an animation, not a full mount + style + raster. Content can stop its own per-frame work.
 */
const PlayerMorphParkedContext = createContext(false);
export function usePlayerMorphParked(): boolean {
  return useContext(PlayerMorphParkedContext);
}

export function usePlayerMorphDrag(): PlayerMorphDrag | null {
  return useContext(PlayerMorphDragContext);
}

/**
 * Shared morph progress (0 = mini-player, 1 = full player). The dock (mini-player row height,
 * player tint) subscribes to the same value, so the sheet and the dock move as one surface.
 */
export const playerMorphProgress: MotionValue<number> = motionValue(0);

/** Gesture velocity (progress units per second) for the next open/close spring. */
let pendingVelocity = 0;
export function setPendingPlayerMorphVelocity(pxPerSec: number, travelPx = 640) {
  pendingVelocity = pxPerSec / Math.max(1, travelPx);
}

/**
 * Optional origin for the next open: any cover on screen (e.g. a stats card) instead of the
 * mini-player thumbnail. Call it right before navigating to the player. It is used only if the
 * player opens within ORIGIN_TTL_MS; the close always returns to the mini-player.
 */
let pendingOrigin: { el: HTMLElement; at: number } | null = null;
const ORIGIN_TTL_MS = 600;
export function setPendingPlayerMorphOrigin(el: HTMLElement | null) {
  pendingOrigin = el ? { el, at: performance.now() } : null;
}
function takePendingOrigin(): HTMLElement | null {
  const o = pendingOrigin;
  pendingOrigin = null;
  if (!o || performance.now() - o.at > ORIGIN_TTL_MS || !o.el.isConnected) return null;
  return o.el;
}

// iOS sheet-like spring: ~0.45s response, ~0.86 damping ratio (tiny, soft overshoot)
const SPRING_OPEN = { type: 'spring' as const, stiffness: 230, damping: 26, mass: 1 };
// Close is near-critically damped and a bit stiffer: no long tail hanging behind the dock
const SPRING_CLOSE = { type: 'spring' as const, stiffness: 320, damping: 35, mass: 1 };
const REST = { restDelta: 0.001, restSpeed: 0.02 };

const MINI_RADIUS = 12;
/** Now Playing artwork radius: follows Settings > Player (square / soft / round) */
const heroRadius = () => playerCoverRadiusPx();

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function isLitePerf(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.perf === 'lite';
}

/**
 * Mini-player row in the dock, collapsed by the morph progress: it shrinks while the player
 * opens and grows back while it closes, so the dock and the sheet move as one piece.
 * Its content fades out early on open (first 35%) and back in only at the end of close.
 */
export function MiniPlayerMorphCollapse({ children }: { children: ReactNode }) {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    // Portrait: the row sits above the tabs and collapses in height. Landscape phone: it sits
    // beside the tabs and collapses in width (its flex item, the parent), so the dock narrows
    // to the tabs alone while the player is open.
    const landMq = window.matchMedia('(orientation: landscape) and (max-height: 600px)');
    // Natural size, read once per morph: reading it every frame forced a second layout per frame
    let cachedH = 0;
    let cachedW = 0;
    const reset = () => {
      const outer = outerRef.current;
      const inner = innerRef.current;
      cachedH = 0;
      cachedW = 0;
      if (outer) {
        outer.style.height = '';
        outer.style.pointerEvents = '';
        if (outer.parentElement) outer.parentElement.style.maxWidth = '';
      }
      if (inner) inner.style.opacity = '';
    };
    const apply = (raw: number) => {
      const outer = outerRef.current;
      const inner = innerRef.current;
      if (!outer || !inner) return;
      const t = clamp01(raw);
      if (t <= 0.0005) {
        reset();
        return;
      }
      if (landMq.matches) {
        const host = outer.parentElement;
        if (host) {
          if (!cachedW) cachedW = host.offsetWidth;
          host.style.maxWidth = `${(cachedW * (1 - t)).toFixed(2)}px`;
        }
      } else {
        if (!cachedH) cachedH = inner.offsetHeight;
        outer.style.height = `${(cachedH * (1 - t)).toFixed(2)}px`;
      }
      outer.style.pointerEvents = t > 0.4 ? 'none' : '';
      inner.style.opacity = String(clamp01(1 - t / 0.35));
    };
    const onRotate = () => {
      reset();
      apply(playerMorphProgress.get());
    };
    apply(playerMorphProgress.get());
    landMq.addEventListener('change', onRotate);
    const off = playerMorphProgress.on('change', apply);
    return () => {
      off();
      landMq.removeEventListener('change', onRotate);
    };
  }, []);

  return (
    <div ref={outerRef} className="overflow-hidden" style={{ contain: 'layout paint' }}>
      <div ref={innerRef} style={{ willChange: 'opacity' }}>
        {children}
      </div>
    </div>
  );
}

/** Player tint over the dock glass, cross-faded by the morph progress instead of switching. */
export function DockPlayerTint({ color }: { color: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const apply = (raw: number) => {
      if (ref.current) ref.current.style.opacity = String(clamp01(raw));
    };
    apply(playerMorphProgress.get());
    return playerMorphProgress.on('change', apply);
  }, []);
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="absolute inset-0 -z-10 pointer-events-none"
      style={{ backgroundColor: color, borderRadius: 'inherit', opacity: 0, willChange: 'opacity' }}
    />
  );
}

interface PlayerMorphLayerProps {
  open: boolean;
  coverUrl: string;
  accentColor?: string;
  palette: CoverAmbientPalette;
  /** Called when a drag gesture commits to closing the player. */
  onDismiss: () => void;
  children: ReactNode;
}

export function PlayerMorphLayer({
  open,
  coverUrl,
  accentColor,
  palette,
  onDismiss,
  children,
}: PlayerMorphLayerProps) {
  const [mounted, setMounted] = useState(open);
  // Closed but kept mounted and hidden (content-visibility), instead of unmounting
  const [parked, setParked] = useState(false);
  const progress = playerMorphProgress;

  // Pre-mount (parked) once the app is idle, so even the first open skips the mount cost
  useEffect(() => {
    if (mounted) return;
    let idleId = 0;
    const timer = window.setTimeout(() => {
      const ric =
        window.requestIdleCallback ?? ((cb: () => void, _opts?: IdleRequestOptions) => window.setTimeout(cb, 1));
      idleId = ric(
        () => {
          setParked(true);
          setMounted(true);
        },
        { timeout: 2500 }
      ) as number;
    }, 3500);
    return () => {
      window.clearTimeout(timer);
      if (idleId) window.cancelIdleCallback?.(idleId);
    };
  }, [mounted]);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const scrimRef = useRef<HTMLDivElement | null>(null);
  const cloneRef = useRef<HTMLDivElement | null>(null);
  // Two copies of the artwork with fixed corner radii (one right for the mini-player size, one
  // for the hero size), cross-faded by opacity. Changing border-radius every frame repainted the
  // whole artwork texture each frame; opacity runs on the compositor with no repaint.
  const cloneHeroLayerRef = useRef<HTMLDivElement | null>(null);
  const cloneMiniLayerRef = useRef<HTMLDivElement | null>(null);

  const geometryRef = useRef<MorphGeometry | null>(null);
  const lastMiniRef = useRef<Rect | null>(null);
  /** Cover the current open started from, when it is not the mini-player (hidden while flying) */
  const originElRef = useRef<HTMLElement | null>(null);
  const animRef = useRef<AnimationPlaybackControls | null>(null);
  const settledOpenRef = useRef(false);
  const openRef = useRef(open);
  openRef.current = open;
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const liteRef = useRef(isLitePerf());

  // Kept after unmount so cleanup can still reach the app shell (the wrapper ref is gone by then)
  const shellRef = useRef<HTMLElement | null>(null);
  const getShell = () => {
    const shell = wrapperRef.current?.parentElement ?? null;
    if (shell) shellRef.current = shell;
    return shellRef.current;
  };
  const getBase = () => getShell()?.querySelector<HTMLElement>('[data-morph-base]') ?? null;
  const getHero = () => sheetRef.current?.querySelector<HTMLElement>('[data-morph-hero]') ?? null;

  /**
   * Closed: the clone rests exactly over the mini-player thumbnail, so it looked fine on Home, but
   * stayed floating where the thumbnail was once the mini-player left (e.g. opening Settings).
   */
  const hideClone = () => {
    const clone = cloneRef.current;
    if (clone && clone.style.visibility !== 'hidden') clone.style.visibility = 'hidden';
    const hero = getHero();
    if (hero && hero.style.visibility) hero.style.visibility = '';
  };

  /** Writes every visual derived from `progress` straight to the DOM. */
  const render = useCallback((raw: number) => {
    const geo = geometryRef.current;
    const sheet = sheetRef.current;
    if (!geo || !sheet) return;
    const p = Math.max(-0.05, Math.min(1.03, raw));
    const t = clamp01(p);

    const sheetY = Math.max(-10, (1 - p) * geo.startOffset);
    sheet.style.transform = `translate3d(0px, ${sheetY.toFixed(2)}px, 0px)`;

    const content = contentRef.current;
    if (content) content.style.opacity = String(clamp01((t - 0.32) / 0.5));

    const scrim = scrimRef.current;
    if (scrim) scrim.style.opacity = String(t * 0.5);

    const base = getBase();
    if (base && !liteRef.current) {
      base.style.transform = t > 0.001 ? `scale3d(${1 - 0.06 * t}, ${1 - 0.06 * t}, 1)` : '';
    }

    const settled = settledOpenRef.current && openRef.current && raw >= 0.999;
    // Write attributes only when they change: data-covered is used in selectors, and rewriting it
    // every frame made the browser restyle the whole app behind the sheet on each frame
    const covered = settled ? 'true' : 'false';
    if (base && base.dataset.covered !== covered) base.dataset.covered = covered;

    // Cover clone: flies between the mini thumbnail and the hero artwork rect
    const clone = cloneRef.current;
    const hero = getHero();
    if (clone) {
      if (settled) {
        if (clone.style.visibility !== 'hidden') clone.style.visibility = 'hidden';
        if (hero && hero.style.visibility) hero.style.visibility = '';
      } else {
        const s = lerp(geo.mini.w / geo.hero.w, 1, p);
        const x = lerp(geo.mini.x, geo.hero.x, p);
        const y = lerp(geo.mini.y, geo.hero.y, p);
        if (clone.style.visibility !== 'visible') clone.style.visibility = 'visible';
        clone.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0px) scale(${s.toFixed(4)})`;
        const heroLayer = cloneHeroLayerRef.current;
        const miniLayer = cloneMiniLayerRef.current;
        if (geo.cropX > 0 || geo.cropY > 0) {
          // Opening from another cover (rare): crop + radius per frame on the clone itself
          const radius = (lerp(MINI_RADIUS, heroRadius(), t) / Math.max(0.05, s)).toFixed(2);
          const cx = (lerp(geo.cropX, 0, t) * 100).toFixed(3);
          const cy = (lerp(geo.cropY, 0, t) * 100).toFixed(3);
          clone.style.clipPath = `inset(${cy}% ${cx}% ${cy}% ${cx}% round ${radius}px)`;
          if (heroLayer) heroLayer.style.opacity = '1';
          if (miniLayer) miniLayer.style.opacity = '0';
        } else {
          if (clone.style.clipPath) clone.style.clipPath = '';
          // At least one layer is always fully opaque, so the artwork never turns see-through;
          // only the corner pixels blend from the round mini corners to the hero corners.
          const heroOpacity = clamp01(t * 2).toFixed(3);
          const miniOpacity = clamp01(2 - t * 2).toFixed(3);
          if (heroLayer && heroLayer.style.opacity !== heroOpacity) heroLayer.style.opacity = heroOpacity;
          if (miniLayer && miniLayer.style.opacity !== miniOpacity) miniLayer.style.opacity = miniOpacity;
        }
        if (hero && hero.style.visibility !== 'hidden') hero.style.visibility = 'hidden';
      }
    }
  }, []);

  useEffect(() => progress.on('change', render), [progress, render]);

  /** Measures the mini thumbnail, the dock and the hero artwork, relative to the app shell. */
  const measure = useCallback((originEl: HTMLElement | null = null) => {
    const shell = getShell();
    const sheet = sheetRef.current;
    if (!shell || !sheet) return;
    const shellRect = shell.getBoundingClientRect();
    const shellH = shellRect.height || window.innerHeight;
    const rel = (r: DOMRect): Rect => ({
      x: r.left - shellRect.left,
      y: r.top - shellRect.top,
      w: r.width,
      h: r.height,
    });

    // Mini-player + dock are only measured at the start of a morph. If the morph is interrupted
    // (reopened mid-close), the mini-player row is mid-collapse, so keep the previous geometry.
    const prevGeo = geometryRef.current;
    let mini: Rect;
    let startOffset: number;
    let cropX = 0;
    let cropY = 0;
    if (prevGeo) {
      mini = prevGeo.mini;
      startOffset = prevGeo.startOffset;
      cropX = prevGeo.cropX;
      cropY = prevGeo.cropY;
    } else {
      const miniEl = shell.querySelector<HTMLElement>('[data-morph-mini]');
      const miniRect = miniEl ? miniEl.getBoundingClientRect() : null;
      if (miniRect && miniRect.width > 0) lastMiniRef.current = rel(miniRect);
      mini = lastMiniRef.current ?? { x: 26, y: shellH - 150, w: 52, h: 52 };

      // Opened from another cover on screen: fly from there instead of the mini-player
      const originRect = originEl ? originEl.getBoundingClientRect() : null;
      if (originEl && originRect && originRect.width > 0) {
        const o = rel(originRect);
        // The clone is square (the hero is): cover the origin with a square, crop the overflow
        const side = Math.max(o.w, o.h);
        mini = { x: o.x - (side - o.w) / 2, y: o.y - (side - o.h) / 2, w: side, h: side };
        cropX = (side - o.w) / 2 / side;
        cropY = (side - o.h) / 2 / side;
        originElRef.current = originEl;
        originEl.dataset.morphSource = 'true';
      }

      // The sheet travels the full height: it slides in from behind the dock and leaves the
      // screen completely on close (nothing lingers around the dock at the end).
      startOffset = shellH;
    }

    // Hero rect relative to the sheet: the sheet fills the shell at progress 1 (inset-0),
    // so this is the hero's shell position when fully open, wherever the sheet is right now.
    const heroEl = getHero();
    const sheetRect = sheet.getBoundingClientRect();
    let hero: Rect;
    if (heroEl) {
      const r = heroEl.getBoundingClientRect();
      hero = { x: r.left - sheetRect.left, y: r.top - sheetRect.top, w: r.width, h: r.height };
    } else {
      const w = shellRect.width - 30;
      hero = { x: 15, y: shellH * 0.16, w, h: w };
    }
    if (hero.w < 1) hero = { ...hero, w: mini.w, h: mini.h };

    geometryRef.current = { startOffset, mini, hero, cropX, cropY };
    const clone = cloneRef.current;
    if (clone) {
      clone.style.width = `${hero.w}px`;
      clone.style.height = `${hero.h}px`;
    }
    // Corner radii in the clone's own (hero-sized) space, set once per morph: the mini layer
    // looks like MINI_RADIUS once scaled down to the thumbnail, the hero layer like heroRadius()
    const sMini = Math.max(0.05, mini.w / Math.max(1, hero.w));
    const cropped = cropX > 0 || cropY > 0;
    if (cloneHeroLayerRef.current) cloneHeroLayerRef.current.style.borderRadius = cropped ? '0px' : `${heroRadius()}px`;
    if (cloneMiniLayerRef.current) cloneMiniLayerRef.current.style.borderRadius = `${(MINI_RADIUS / sMini).toFixed(2)}px`;
  }, []);

  const runTo = useCallback(
    (target: 0 | 1, onDone?: () => void) => {
      animRef.current?.stop();
      const velocity = pendingVelocity;
      pendingVelocity = 0;
      const reduced = prefersReducedMotion();
      const sheet = sheetRef.current;
      if (sheet) sheet.dataset.morphing = 'true';
      const base = getBase();
      if (base && !liteRef.current) base.style.willChange = 'transform';

      let controls: AnimationPlaybackControls | null = null;
      const finish = () => {
        // Ignore animations that were stopped or replaced (finger caught it, or direction flipped)
        if (controls && animRef.current !== controls) return;
        animRef.current = null;
        const s = sheetRef.current;
        if (s) delete s.dataset.morphing;
        const b = getBase();
        if (b) b.style.willChange = '';
        // A cover-origin open is done: show that cover again, and close back to the mini-player
        const originEl = originElRef.current;
        if (originEl) {
          delete originEl.dataset.morphSource;
          originElRef.current = null;
          const geo = geometryRef.current;
          if (target === 1 && geo && lastMiniRef.current) {
            geometryRef.current = { ...geo, mini: lastMiniRef.current, cropX: 0, cropY: 0 };
          }
        }
        if (target === 1) {
          settledOpenRef.current = true;
          render(progress.get());
        } else {
          hideClone();
        }
        onDone?.();
      };

      settledOpenRef.current = false;
      if (reduced) {
        progress.set(target);
        finish();
        return;
      }
      controls = animate(progress, target, {
        ...(target === 1 ? SPRING_OPEN : SPRING_CLOSE),
        ...REST,
        velocity,
      });
      animRef.current = controls;
      controls.finished.then(finish, () => undefined);
    },
    [progress, render]
  );

  // Open: mount at progress 0 at the mini-player, measure, then spring to 1.
  // Close: spring back to 0 from wherever the finger or animation left it, then unmount.
  // Mount in the same commit the route opens, while the mini-player is still in its place.
  if (open && !mounted) setMounted(true);
  if (open && parked) setParked(false);

  useLayoutEffect(() => {
    if (!mounted || parked) return;
    const shell = getShell();
    shell?.setAttribute('data-player-morphing', 'true');
    if (open) {
      measure(takePendingOrigin());
      render(progress.get());
      runTo(1);
    } else {
      if (!geometryRef.current) measure();
      settledOpenRef.current = false;
      render(progress.get());
      runTo(0, () => {
        if (!openRef.current) setParked(true);
      });
    }
    // runTo/measure/render are stable; re-run only when the open state flips
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mounted, parked]);

  // Cleanup when parked/unmounted: restore the screen underneath and the mini-player cover
  useEffect(() => {
    if (mounted && !parked) return;
    const shell = getShell();
    shell?.removeAttribute('data-player-morphing');
    const base = getBase();
    if (base) {
      base.style.transform = '';
      base.style.willChange = '';
      base.dataset.covered = 'false';
    }
    if (originElRef.current) {
      delete originElRef.current.dataset.morphSource;
      originElRef.current = null;
    }
    geometryRef.current = null;
    progress.jump(0);
    hideClone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, parked, progress]);

  useEffect(() => () => animRef.current?.stop(), []);

  // Re-measure the hero when the viewport resizes while the player is open
  useEffect(() => {
    if (!mounted) return;
    const onResize = () => {
      if (!openRef.current) return;
      measure();
      render(progress.get());
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [mounted, measure, render, progress]);

  // Swipe-down-to-close controller used by the player screen (1:1 finger tracking + velocity)
  const samplesRef = useRef<Array<{ t: number; dy: number }>>([]);
  const drag = useMemo<PlayerMorphDrag>(
    () => ({
      begin: () => {
        animRef.current?.stop();
        animRef.current = null;
        settledOpenRef.current = false;
        samplesRef.current = [];
        if (sheetRef.current) sheetRef.current.dataset.morphing = 'true';
        const base = getBase();
        if (base && !liteRef.current) base.style.willChange = 'transform';
      },
      move: (dy: number) => {
        const geo = geometryRef.current;
        if (!geo) return;
        const now = performance.now();
        const samples = samplesRef.current;
        samples.push({ t: now, dy });
        while (samples.length > 2 && now - samples[0].t > 100) samples.shift();
        // 1:1 tracking downward, rubber-band when pulling up past the top
        const p = dy >= 0 ? 1 - dy / geo.startOffset : 1 + 0.03 * Math.tanh(-dy / 120);
        progress.set(p);
      },
      end: () => {
        const geo = geometryRef.current;
        const samples = samplesRef.current;
        let vPx = 0;
        if (samples.length >= 2) {
          const a = samples[0];
          const b = samples[samples.length - 1];
          const dt = (b.t - a.t) / 1000;
          if (dt > 0) vPx = (b.dy - a.dy) / dt;
        }
        samplesRef.current = [];
        const travel = geo?.startOffset ?? 640;
        const dragged = (1 - progress.get()) * travel;
        const shouldClose = vPx > 650 || (dragged > travel * 0.28 && vPx > -250);
        pendingVelocity = -vPx / travel;
        if (shouldClose) {
          onDismissRef.current();
        } else {
          runTo(1);
        }
      },
    }),
    [progress, runTo]
  );

  if (!mounted) return null;

  return (
    <>
      <div
        ref={wrapperRef}
        className="player-morph-layer absolute inset-0 z-[15] pointer-events-none"
        // Parked: the sheet just sits off-screen (translated 100% down), so it is not painted but
        // its styles stay computed. content-visibility/visibility would make the next open restyle
        // the whole player (60ms+ on slow phones), which is exactly what parking avoids.
        data-parked={parked ? 'true' : undefined}
        aria-hidden={parked || undefined}
      >
        <div ref={scrimRef} className="absolute inset-0 bg-black" style={{ opacity: 0, willChange: 'opacity' }} />
        <div
          ref={sheetRef}
          // Always pointer-events-auto: toggling it (an inherited property) restyled the whole
          // player on every open/close. Closed, the sheet is off screen; while it animates
          // closed, clicks are swallowed here instead.
          className="player-morph-sheet absolute inset-0 overflow-hidden pointer-events-auto"
          onClickCapture={(e) => {
            if (!open) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          style={{ transform: 'translate3d(0px, 100%, 0px)' }}
        >
          <AmbientCoverBackdrop coverUrl={coverUrl} palette={palette} intensity="player" />
          <div
            ref={contentRef}
            className="absolute inset-0 overflow-y-auto no-scrollbar"
            style={{ opacity: 0, willChange: 'opacity' }}
          >
            <PlayerMorphParkedContext.Provider value={parked}>
              <PlayerMorphDragContext.Provider value={drag}>{children}</PlayerMorphDragContext.Provider>
            </PlayerMorphParkedContext.Provider>
          </div>
        </div>
      </div>

      {/* Flying artwork clone: sits above the dock so it can land exactly on the mini-player thumbnail */}
      <div
        ref={cloneRef}
        aria-hidden="true"
        className="player-morph-clone absolute left-0 top-0 z-[35] pointer-events-none overflow-hidden"
        style={{
          transformOrigin: '0 0',
          visibility: 'hidden',
          willChange: 'transform',
        }}
      >
        <div
          ref={cloneHeroLayerRef}
          className="absolute inset-0 overflow-hidden"
          style={{ willChange: 'opacity', borderRadius: 'var(--player-cover-radius, 24px)' }}
        >
          <CoverArt
            src={coverUrl}
            alt=""
            accentColor={accentColor}
            sizeClass="w-full h-full"
            roundedClass="rounded-none"
            eager
          />
        </div>
        <div
          ref={cloneMiniLayerRef}
          className="absolute inset-0 overflow-hidden"
          style={{ willChange: 'opacity', opacity: 0 }}
        >
          <CoverArt
            src={coverUrl}
            alt=""
            accentColor={accentColor}
            sizeClass="w-full h-full"
            roundedClass="rounded-none"
            eager
          />
        </div>
      </div>
    </>
  );
}
