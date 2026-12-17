import { memo, useEffect, useRef, useState } from 'react';
import { useIsLightTheme, type CoverAmbientPalette } from '../audio/coverPalette';
import { isCoverUrlDecoded, markCoverUrlDecoded } from './CoverArt';

interface AmbientCoverBackdropProps {
  coverUrl: string;
  palette: CoverAmbientPalette;
  intensity: 'player' | 'app';
}

interface DualCoverLayerState {
  slots: [string, string];
  frontSlot: 0 | 1;
}

/**
 * Dynamic, detailed heavy-blur album artwork backdrop for Now Playing & Lyrics:
 * - Renders the actual album artwork across dual GPU-crossfaded heavy-blur layers
 *   with preserved saturation and counter-rotated ambient corner depth, matching
 *   rich Apple Music-style tonal movement while staying 100% GPU-composited at 60fps.
 * - Falls back cleanly to the cover-derived radial gradient when a track has no artwork.
 */
export const AmbientCoverBackdrop = memo(function AmbientCoverBackdrop({
  coverUrl,
  palette,
  intensity,
}: AmbientCoverBackdropProps) {
  const isLight = useIsLightTheme();
  const normalized = coverUrl?.trim() ?? '';

  const [imgLayers, setImgLayers] = useState<DualCoverLayerState>(() => ({
    slots: [normalized, normalized],
    frontSlot: 0,
  }));
  const imgLayersRef = useRef(imgLayers);
  imgLayersRef.current = imgLayers;

  useEffect(() => {
    const cur = imgLayersRef.current;
    if (cur.slots[cur.frontSlot] === normalized) return;

    const commitUrl = (url: string) => {
      const latest = imgLayersRef.current;
      if (latest.slots[latest.frontSlot] === url) return;
      const nextSlot: 0 | 1 = latest.frontSlot === 0 ? 1 : 0;
      setImgLayers((prev) => {
        const nextSlots: [string, string] = [...prev.slots] as [string, string];
        nextSlots[nextSlot] = url;
        return { slots: nextSlots, frontSlot: nextSlot };
      });
    };

    if (!normalized || isCoverUrlDecoded(normalized)) {
      commitUrl(normalized);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.decoding = 'async';
    const done = () => {
      if (cancelled) return;
      markCoverUrlDecoded(normalized);
      commitUrl(normalized);
    };
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(done).catch(done);
      } else {
        done();
      }
    };
    img.onerror = () => {
      if (!cancelled) commitUrl('');
    };
    img.src = normalized;
    if (img.complete && img.naturalWidth > 0) done();

    return () => {
      cancelled = true;
      img.onload = null;
      img.onerror = null;
      img.src = '';
    };
  }, [normalized]);

  const isPlayer = intensity === 'player';
  const fallbackGradient = isLight ? palette.ambientGradientLight : palette.ambientGradientDark;
  const hasActiveArt = Boolean(imgLayers.slots[imgLayers.frontSlot]);

  return (
    <div
      className={`ambient-cover-backdrop absolute inset-0 pointer-events-none overflow-hidden select-none ${
        isPlayer ? 'ambient-mode-player' : 'ambient-mode-app'
      }`}
      style={{
        backgroundColor: isLight ? '#f4f4f7' : palette.deepBg,
      }}
      aria-hidden="true"
    >
      {/* Base color-matched gradient foundation (also serves tracks without artwork) */}
      <div
        className="ambient-gradient-layer absolute inset-0"
        style={{
          background: fallbackGradient,
          opacity: hasActiveArt ? 0.55 : 1,
        }}
      />

      {/* Dual-slot pre-decoded dynamic heavy-blur album cover layers (GPU opacity crossfade only) */}
      {([0, 1] as const).map((slotIdx) => {
        const src = imgLayers.slots[slotIdx];
        const isFront = imgLayers.frontSlot === slotIdx;
        if (!src) return null;
        return (
          <div
            key={slotIdx}
            className="ambient-cover-art-layer absolute inset-0 overflow-hidden will-change-[opacity]"
            style={{
              opacity: isFront ? 1 : 0,
            }}
          >
            {/* Secondary deeper counter-rotated glow layer for rich multi-directional color flow */}
            <img
              src={src}
              alt=""
              decoding="async"
              draggable={false}
              className="ambient-cover-img-deep absolute inset-0 w-full h-full object-cover"
              style={{
                transform: 'scale3d(1.62, 1.62, 1) rotate(180deg)',
                opacity: isLight ? 0.35 : 0.52,
              }}
            />
            {/* Primary detailed heavy-blur album art layer preserving vivid color regions & tonal depth */}
            <img
              src={src}
              alt=""
              decoding="async"
              draggable={false}
              className="ambient-cover-img absolute inset-0 w-full h-full object-cover"
              style={{
                transform: 'scale3d(1.36, 1.36, 1)',
              }}
            />
          </div>
        );
      })}

      {/* Subtle dark/light readability overlay: keeps blurred cover vibrant while ensuring crisp contrast */}
      <div
        className="ambient-cover-scrim absolute inset-0 transition-[background] duration-500"
        style={
          isPlayer
            ? {
                background: isLight
                  ? 'linear-gradient(180deg, rgba(250,250,253,0.44) 0%, rgba(246,246,250,0.52) 48%, rgba(242,242,247,0.74) 100%)'
                  : 'linear-gradient(180deg, rgba(0,0,0,0.22) 0%, rgba(0,0,0,0.28) 44%, rgba(0,0,0,0.52) 78%, rgba(0,0,0,0.68) 100%)',
              }
            : undefined
        }
      />
    </div>
  );
});
