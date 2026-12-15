import { memo, useEffect, useRef, useState } from 'react';
import { useIsLightTheme, type CoverAmbientPalette } from '../audio/coverPalette';
import { isCoverUrlDecoded, markCoverUrlDecoded } from './CoverArt';

interface AmbientCoverBackdropProps {
  coverUrl: string;
  palette: CoverAmbientPalette;
  intensity: 'player' | 'app';
}

interface DualGradientLayerState {
  slots: [string, string];
  frontSlot: 0 | 1;
}

/**
 * Pure, textureless multi-zone ambient gradient backdrop for Now Playing & Lyrics:
 * - Crossfades smoothly between two pure CSS multi-radial gradient layers derived from
 *   the album cover's spatial color zones (ZERO visible photo texture, ZERO shapes, 60fps GPU opacity).
 * - Only falls back to an ultra-diffused (96px blurred + 1.65x scaled) cover wash if CORS
 *   blocks pixel sampling on an external URL.
 */
export const AmbientCoverBackdrop = memo(function AmbientCoverBackdrop({
  coverUrl,
  palette,
  intensity,
}: AmbientCoverBackdropProps) {
  const isLight = useIsLightTheme();
  const activeGradient = isLight ? palette.ambientGradientLight : palette.ambientGradientDark;

  const [gradLayers, setGradLayers] = useState<DualGradientLayerState>(() => ({
    slots: [activeGradient, activeGradient],
    frontSlot: 0,
  }));
  const gradLayersRef = useRef(gradLayers);
  gradLayersRef.current = gradLayers;

  useEffect(() => {
    const cur = gradLayersRef.current;
    if (cur.slots[cur.frontSlot] === activeGradient) return;
    const nextSlot: 0 | 1 = cur.frontSlot === 0 ? 1 : 0;
    setGradLayers((prev) => {
      const nextSlots: [string, string] = [...prev.slots] as [string, string];
      nextSlots[nextSlot] = activeGradient;
      return { slots: nextSlots, frontSlot: nextSlot };
    });
  }, [activeGradient]);

  // Rare fallback: only decode cover <img> if external CORS prevented pixel sampling
  const normalized = coverUrl?.trim() ?? '';
  const needsBlurFallback = Boolean(normalized && !palette.sampledFromPixels);
  const [fallbackImgUrl, setFallbackImgUrl] = useState<string>(() =>
    needsBlurFallback && isCoverUrlDecoded(normalized) ? normalized : ''
  );

  useEffect(() => {
    if (!needsBlurFallback) {
      setFallbackImgUrl('');
      return;
    }
    if (isCoverUrlDecoded(normalized)) {
      setFallbackImgUrl(normalized);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.decoding = 'async';
    const commit = () => {
      if (cancelled) return;
      markCoverUrlDecoded(normalized);
      setFallbackImgUrl(normalized);
    };
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(commit).catch(commit);
      } else {
        commit();
      }
    };
    img.src = normalized;
    if (img.complete && img.naturalWidth > 0) commit();
    return () => {
      cancelled = true;
      img.onload = null;
      img.src = '';
    };
  }, [needsBlurFallback, normalized]);

  const isPlayer = intensity === 'player';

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
      {/* Rare CORS fallback: ultra-diffused blur wash (never rendered when pixel gradient succeeds) */}
      {needsBlurFallback && fallbackImgUrl && (
        <div className="ambient-cover-art-layer absolute inset-0 overflow-hidden">
          <img
            src={fallbackImgUrl}
            alt=""
            decoding="async"
            draggable={false}
            className="ambient-cover-img absolute inset-0 w-full h-full object-cover"
            style={{
              transform: 'scale3d(1.65, 1.65, 1)',
            }}
          />
        </div>
      )}

      {/* Dual-layer pure textureless gradient crossfade derived from album cover color zones */}
      {([0, 1] as const).map((slotIdx) => {
        const isFront = gradLayers.frontSlot === slotIdx;
        return (
          <div
            key={slotIdx}
            className="ambient-gradient-layer absolute inset-0"
            style={{
              background: gradLayers.slots[slotIdx],
              opacity: isFront ? (needsBlurFallback && fallbackImgUrl ? 0.68 : 1) : 0,
            }}
          />
        );
      })}

      {/* Cover-tinted vertical readability scrim: preserves authentic bright top while grounding lower controls */}
      <div
        className="ambient-cover-scrim absolute inset-0 transition-[background] duration-500"
        style={
          isPlayer
            ? { background: isLight ? palette.playerScrimLight : palette.playerScrim }
            : undefined
        }
      />
    </div>
  );
});
