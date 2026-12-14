import { memo, useEffect, useRef, useState } from 'react';
import { Music } from 'lucide-react';

// Bounded in-memory set of URLs whose bitmap has already been decoded via img.decode()
const MAX_DECODED_COVERS = 180;
const decodedCoverUrls = new Map<string, true>();

export function isCoverUrlDecoded(url: string): boolean {
  if (!url) return false;
  return decodedCoverUrls.has(url);
}

export function markCoverUrlDecoded(url: string): void {
  if (!url) return;
  if (decodedCoverUrls.has(url)) {
    decodedCoverUrls.delete(url);
  } else if (decodedCoverUrls.size >= MAX_DECODED_COVERS) {
    const oldest = decodedCoverUrls.keys().next().value;
    if (oldest !== undefined) decodedCoverUrls.delete(oldest);
  }
  decodedCoverUrls.set(url, true);
}

export async function predecodeCoverUrl(url: string): Promise<boolean> {
  if (!url) return false;
  if (decodedCoverUrls.has(url)) return true;
  if (typeof Image === 'undefined') return false;

  return new Promise<boolean>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (ok) markCoverUrlDecoded(url);
      resolve(ok);
    };
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(() => finish(true)).catch(() => finish(true));
      } else {
        finish(true);
      }
    };
    img.onerror = () => finish(false);
    img.src = url;
    if (img.complete && img.naturalWidth > 0) {
      if (typeof img.decode === 'function') {
        img.decode().then(() => finish(true)).catch(() => finish(true));
      } else {
        finish(true);
      }
    }
  });
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

interface CoverArtProps {
  src?: string;
  alt: string;
  accentColor?: string;
  sizeClass?: string;
  roundedClass?: string;
  isPlaying?: boolean;
  showEqualizer?: boolean;
  eager?: boolean;
  /** GPU crossfade duration in ms when cover src changes while mounted (180-220ms recommended). */
  transitionMs?: number;
}

interface DualLayerState {
  /** Alternating buffer URLs kept on permanent <img> elements so neither element unmounts on swap */
  slots: [string, string];
  /** Which <img> slot is currently the visible front layer (0 or 1), or -1 if no cover is shown yet */
  frontSlot: 0 | 1;
  /** Whether the front slot currently has a decoded valid image visible */
  hasVisibleImage: boolean;
  /** Whether a crossfade transition is active right now */
  animateSwap: boolean;
}

export const CoverArt = memo(function CoverArt({
  src,
  alt,
  accentColor = '#A1A1AA',
  sizeClass = 'w-12 h-12',
  roundedClass = 'rounded-xl',
  isPlaying = false,
  showEqualizer = false,
  eager = false,
  transitionMs = 200,
}: CoverArtProps) {
  const normalizedSrc = src?.trim() ?? '';
  const initialCached = Boolean(normalizedSrc && isCoverUrlDecoded(normalizedSrc));

  const [layerState, setLayerState] = useState<DualLayerState>(() => ({
    slots: [initialCached ? normalizedSrc : '', ''],
    frontSlot: 0,
    hasVisibleImage: initialCached,
    animateSwap: false,
  }));

  const layerStateRef = useRef(layerState);
  layerStateRef.current = layerState;

  const loadTokenRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const inFlightImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const seq = ++loadTokenRef.current;

    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (inFlightImgRef.current) {
      inFlightImgRef.current.onload = null;
      inFlightImgRef.current.onerror = null;
      inFlightImgRef.current.src = '';
      inFlightImgRef.current = null;
    }

    if (!normalizedSrc) {
      // Never unmount <img> or wipe the previous image's src; simply hide active opacity
      setLayerState((prev) =>
        prev.hasVisibleImage ? { ...prev, hasVisibleImage: false, animateSwap: true } : prev
      );
      return;
    }

    const current = layerStateRef.current;
    const currentFrontUrl = current.slots[current.frontSlot];
    if (current.hasVisibleImage && currentFrontUrl === normalizedSrc) {
      return;
    }

    let cancelled = false;

    const commitDecodedCover = (url: string) => {
      if (cancelled || seq !== loadTokenRef.current) return;
      markCoverUrlDecoded(url);

      const snap = layerStateRef.current;
      // Pick the inactive back slot so the visible front slot's src NEVER changes during transition
      const backSlot: 0 | 1 = snap.hasVisibleImage ? (snap.frontSlot === 0 ? 1 : 0) : snap.frontSlot;
      const shouldCrossfade = snap.hasVisibleImage && !prefersReducedMotion();

      if (!shouldCrossfade) {
        const nextSlots: [string, string] = [...snap.slots] as [string, string];
        nextSlots[backSlot] = url;
        setLayerState({
          slots: nextSlots,
          frontSlot: backSlot,
          hasVisibleImage: true,
          animateSwap: false,
        });
        return;
      }

      // Step 1: Load already-decoded URL onto hidden back slot (still opacity 0, slight scale 1.03)
      setLayerState((prev) => {
        const nextSlots: [string, string] = [...prev.slots] as [string, string];
        nextSlots[backSlot] = url;
        return {
          slots: nextSlots,
          frontSlot: prev.frontSlot,
          hasVisibleImage: true,
          animateSwap: false,
        };
      });

      // Step 2: On next compositor frame, flip frontSlot -> backSlot with GPU opacity + scale transition
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        if (cancelled || seq !== loadTokenRef.current) return;
        setLayerState((prev) => ({
          ...prev,
          frontSlot: backSlot,
          hasVisibleImage: true,
          animateSwap: true,
        }));
      });
    };

    if (isCoverUrlDecoded(normalizedSrc)) {
      commitDecodedCover(normalizedSrc);
      return () => {
        cancelled = true;
        if (rafRef.current !== null) {
          window.cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      };
    }

    const loader = new Image();
    loader.decoding = 'async';
    inFlightImgRef.current = loader;

    const finalizeDecode = () => {
      if (cancelled || seq !== loadTokenRef.current) return;
      inFlightImgRef.current = null;
      if (typeof loader.decode === 'function') {
        loader
          .decode()
          .then(() => {
            if (!cancelled && seq === loadTokenRef.current) {
              commitDecodedCover(normalizedSrc);
            }
          })
          .catch(() => {
            // Even if img.decode() rejects on some SVG/data URLs, naturalWidth > 0 is ready to paint
            if (!cancelled && seq === loadTokenRef.current && loader.naturalWidth > 0) {
              commitDecodedCover(normalizedSrc);
            }
          });
      } else {
        commitDecodedCover(normalizedSrc);
      }
    };

    loader.onload = finalizeDecode;
    loader.onerror = () => {
      if (cancelled || seq !== loadTokenRef.current) return;
      inFlightImgRef.current = null;
      setLayerState((prev) =>
        prev.hasVisibleImage ? { ...prev, hasVisibleImage: false, animateSwap: false } : prev
      );
    };
    loader.src = normalizedSrc;

    if (loader.complete && loader.naturalWidth > 0) {
      finalizeDecode();
    }

    return () => {
      cancelled = true;
      loadTokenRef.current += 1;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (inFlightImgRef.current === loader) {
        loader.onload = null;
        loader.onerror = null;
        loader.src = '';
        inFlightImgRef.current = null;
      }
    };
  }, [normalizedSrc]);

  const clampedDuration = prefersReducedMotion()
    ? 0
    : Math.min(220, Math.max(160, transitionMs));

  const renderLayer = (slotIdx: 0 | 1) => {
    const slotUrl = layerState.slots[slotIdx];
    const isFront = layerState.hasVisibleImage && layerState.frontSlot === slotIdx && Boolean(slotUrl);
    const dur = layerState.animateSwap ? `${clampedDuration}ms` : '0ms';

    return (
      <img
        key={slotIdx}
        src={slotUrl || undefined}
        alt={isFront ? alt : ''}
        aria-hidden={!isFront}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        draggable={false}
        style={{
          opacity: isFront ? 1 : 0,
          transform: isFront ? 'scale3d(1, 1, 1)' : 'scale3d(1.03, 1.03, 1)',
          transitionProperty: 'opacity, transform',
          transitionDuration: dur,
          transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
          pointerEvents: 'none',
          willChange: 'opacity, transform',
        }}
        className="absolute inset-0 w-full h-full object-cover select-none"
      />
    );
  };

  return (
    <div
      className={`relative overflow-hidden shrink-0 select-none ${sizeClass} ${roundedClass} bg-[#181822] flex items-center justify-center`}
      style={{
        backgroundImage: `radial-gradient(circle at 30% 25%, ${accentColor}35, transparent 70%)`,
      }}
    >
      {/* Fallback icon stays underneath forever so there is never an empty flash */}
      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#1C1C21] to-[#111114]">
        <Music className="w-5 h-5 text-zinc-500" strokeWidth={1.6} />
      </div>

      {/* Persistent Dual Image Layers (never unmounted, GPU opacity + scale3d crossfade) */}
      {renderLayer(0)}
      {renderLayer(1)}

      {showEqualizer && isPlaying && (
        <div className="theme-keep-dark absolute inset-0 bg-black/45 flex items-end justify-center gap-[3px] pb-2 z-10 pointer-events-none">
          <span className="eq-bar-1 w-[3px] bg-white rounded-full" />
          <span className="eq-bar-2 w-[3px] bg-zinc-300 rounded-full" />
          <span className="eq-bar-3 w-[3px] bg-white rounded-full" />
        </div>
      )}
    </div>
  );
});
