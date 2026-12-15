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
  visible: boolean;
}

/**
 * Full-screen diffused blurred album cover backdrop for Now Playing & Lyrics:
 * - Pre-decodes new cover images cleanly via `img.decode()` and crossfades via GPU opacity.
 * - Uses cover-derived vertical gradient scrim so top luminance stays faithful and bottom deepens cleanly for contrast.
 * - Omits `contain: strict` so sibling Liquid Glass pills, pop-ups, and the bottom island genuinely blur the backdrop on Android WebView.
 */
export const AmbientCoverBackdrop = memo(function AmbientCoverBackdrop({
  coverUrl,
  palette,
  intensity,
}: AmbientCoverBackdropProps) {
  const isLight = useIsLightTheme();
  const normalized = coverUrl?.trim() ?? '';
  const cached = Boolean(normalized && isCoverUrlDecoded(normalized));

  const [layers, setLayers] = useState<DualCoverLayerState>(() => ({
    slots: [cached ? normalized : '', ''],
    frontSlot: 0,
    visible: cached,
  }));
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const tokenRef = useRef(0);

  useEffect(() => {
    const seq = ++tokenRef.current;
    if (!normalized) {
      setLayers((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const snap = layersRef.current;
    if (snap.visible && snap.slots[snap.frontSlot] === normalized) {
      return;
    }

    let cancelled = false;
    const commit = (url: string) => {
      if (cancelled || seq !== tokenRef.current) return;
      markCoverUrlDecoded(url);
      const cur = layersRef.current;
      const nextSlot: 0 | 1 = cur.visible ? (cur.frontSlot === 0 ? 1 : 0) : cur.frontSlot;
      setLayers((prev) => {
        const nextSlots: [string, string] = [...prev.slots] as [string, string];
        nextSlots[nextSlot] = url;
        return { slots: nextSlots, frontSlot: nextSlot, visible: true };
      });
    };

    if (isCoverUrlDecoded(normalized)) {
      commit(normalized);
      return () => {
        cancelled = true;
      };
    }

    const img = new Image();
    img.decoding = 'async';
    const done = () => {
      if (cancelled || seq !== tokenRef.current) return;
      if (typeof img.decode === 'function') {
        img.decode().then(() => commit(normalized)).catch(() => commit(normalized));
      } else {
        commit(normalized);
      }
    };
    img.onload = done;
    img.onerror = () => {
      if (!cancelled && seq === tokenRef.current) {
        setLayers((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      }
    };
    img.src = normalized;
    if (img.complete && img.naturalWidth > 0) done();

    return () => {
      cancelled = true;
      tokenRef.current += 1;
      img.onload = null;
      img.onerror = null;
      img.src = '';
    };
  }, [normalized]);

  const isPlayer = intensity === 'player';

  return (
    <div
      className={`ambient-cover-backdrop absolute inset-0 pointer-events-none overflow-hidden select-none ${
        isPlayer ? 'ambient-mode-player' : 'ambient-mode-app'
      }`}
      style={{
        backgroundColor: isPlayer && !isLight ? palette.deepBg : undefined,
      }}
      aria-hidden="true"
    >
      {/* Persistent dual-layer softly blurred album artwork filling entire viewport */}
      <div className="ambient-cover-art-layer absolute inset-0 overflow-hidden">
        {([0, 1] as const).map((slotIdx) => {
          const url = layers.slots[slotIdx];
          const isFront = layers.visible && layers.frontSlot === slotIdx && Boolean(url);
          return (
            <img
              key={slotIdx}
              src={url || undefined}
              alt=""
              decoding="async"
              draggable={false}
              className="ambient-cover-img absolute inset-0 w-full h-full object-cover will-change-[opacity,transform]"
              style={{
                opacity: isFront ? 1 : 0,
                transform: isFront ? 'scale3d(1.18, 1.18, 1)' : 'scale3d(1.24, 1.24, 1)',
              }}
            />
          );
        })}
      </div>

      {/* Subtle atmospheric color reinforcement extracted from cover art */}
      <div
        className="ambient-glow-blob-mid absolute top-[18%] inset-x-[-24%] h-[58%]"
        style={{
          background: `radial-gradient(ellipse 92% 76% at 50% 45%, ${palette.mid} 0%, transparent 78%)`,
        }}
      />

      {/* Cover-tinted vertical readability scrim: preserves authentic cover top while grounding lower controls */}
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
