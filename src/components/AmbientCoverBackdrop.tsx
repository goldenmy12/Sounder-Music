import { memo, useEffect, useRef, useState } from 'react';
import type { CoverAmbientPalette } from '../audio/coverPalette';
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
 * Full-screen & app-wide subtle diffused blurred album cover backdrop:
 * - Pre-decodes new cover images cleanly via `img.decode()` and crossfades via GPU opacity.
 * - Rendered once inside an isolated `contain: strict` container behind scrollable pages & Liquid Glass UI.
 * - Provides richer diffused blur on Now Playing (`intensity="player"`) and subtle atmospheric presence across the whole app & Stats (`intensity="app"`).
 */
export const AmbientCoverBackdrop = memo(function AmbientCoverBackdrop({
  coverUrl,
  palette,
  intensity,
}: AmbientCoverBackdropProps) {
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
      style={{ contain: 'strict' }}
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
                transform: isFront ? 'scale3d(1.24, 1.24, 1)' : 'scale3d(1.3, 1.3, 1)',
              }}
            />
          );
        })}
      </div>

      {/* Diffused color aura extracted from cover art */}
      <div
        className="ambient-glow-blob-top absolute -top-24 inset-x-[-28%] h-[62%]"
        style={{
          background: `radial-gradient(ellipse 96% 84% at 45% 12%, ${palette.top} 0%, transparent 78%)`,
        }}
      />
      <div
        className="ambient-glow-blob-mid absolute top-[20%] inset-x-[-26%] h-[64%]"
        style={{
          background: `radial-gradient(ellipse 95% 80% at 55% 48%, ${palette.mid} 0%, transparent 78%)`,
        }}
      />
      <div
        className="ambient-glow-blob-bottom absolute -bottom-24 inset-x-[-28%] h-[58%]"
        style={{
          background: `radial-gradient(ellipse 94% 82% at 50% 84%, ${palette.glowBottom} 0%, transparent 78%)`,
        }}
      />

      {/* Adaptive contrast scrim for crisp readability in Dark & Light modes */}
      <div className="ambient-cover-scrim absolute inset-0" />
    </div>
  );
});
