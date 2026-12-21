import { memo, useEffect, useRef } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { formatDuration } from '../data/musicData';
import { isLowEndDevice } from '../utils/devicePerformance';
import { triggerHaptic } from '../utils/haptics';
import { getPlayerAppearance, subscribePlayerAppearance } from '../utils/playerAppearance';

interface WavyPlayerScrubberProps {
  trackId: string;
  duration: number;
  isPlaying: boolean;
  /** Dynamic accent color extracted from album cover */
  accentColor?: string;
  /** Cover-tinted inactive track color */
  trackColor?: string;
  /** Adaptive legible timestamp color */
  timeColor?: string;
  /** Runtime occlusion gating: halts rAF when island covers player */
  isOccluded?: boolean;
  onSeek: (sec: number) => void;
}

const CANVAS_H = 26;
/** Transparent margin around the drawing, so soft edges are never cut */
const BLEED = 4;

/** Dot size at rest, per style */
function restingThumb(): number {
  const style = getPlayerAppearance().timeline;
  return style === 'thin' ? 10 : style === 'thick' ? 15 : style === 'wave' ? 12.5 : 11.5;
}

/**
 * Clean 60fps Adaptive Music Scrubber:
 * - Zero React re-renders during playback (100% canvas + direct DOM elapsed readout).
 * - Draws at the real density of the screen: the bar is small, so sharpness costs almost nothing.
 * - Caches computed theme colors outside the rAF loop & adapts the idle cadence for weak Android GPUs.
 * - Halts rAF completely when paused or occluded (0% idle CPU).
 */
export const WavyPlayerScrubber = memo(function WavyPlayerScrubber({
  trackId,
  duration,
  isPlaying,
  accentColor,
  trackColor,
  timeColor,
  isOccluded = false,
  onSeek,
}: WavyPlayerScrubberProps) {
  const safeDuration = Math.max(1, duration);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const trackWrapRef = useRef<HTMLDivElement | null>(null);
  const elapsedRef = useRef<HTMLSpanElement | null>(null);

  const isDraggingRef = useRef(false);
  const dragRatioRef = useRef(0);
  const lastFormattedSecRef = useRef(-1);
  const lastHapticStepRef = useRef(-1);

  const thumbMorphRef = useRef(0); // 0 (circle) .. 1 (vertical pill)
  // Wave style: amplitude eases in while playing and flattens when paused or dragging
  const waveAmpRef = useRef(0);
  const wavePhaseRef = useRef(0);
  const lastFrameMsRef = useRef(0);

  const ratioFromClientX = (clientX: number): number => {
    const el = trackWrapRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    // The dot travels inside the bar: its center goes from one radius to the other
    const r = restingThumb() / 2;
    return Math.min(1, Math.max(0, (clientX - rect.left - r) / Math.max(1, rect.width - r * 2)));
  };

  useEffect(() => {
    lastFormattedSecRef.current = -1;
    lastFrameMsRef.current = performance.now();
    let rafId = 0;
    const lowEnd = isLowEndDevice();
    const minIdleFrameMs = lowEnd ? 32 : 0; // ~30fps idle on weak phones, instant 60fps when dragging
    let lastDrawMs = 0;

    // Resolve theme colors ONCE per effect instead of calling getComputedStyle 60x/sec
    const readThemeColors = () => {
      const style = window.getComputedStyle(document.documentElement);
      const isLight = document.documentElement.dataset.theme === 'light';
      const fallbackFill = style.getPropertyValue('--scrubber-fill').trim() || '#FFFFFF';
      const fill = accentColor || fallbackFill;
      const track =
        !isLight && trackColor
          ? trackColor
          : style.getPropertyValue('--scrubber-track').trim() || 'rgba(255,255,255,0.16)';
      return { fill, track };
    };
    let cachedColors = readThemeColors();

    const drawFrame = (nowMs: number, force = false): boolean => {
      const canvas = canvasRef.current;
      const wrap = trackWrapRef.current;
      if (!canvas || !wrap) return false;

      if (!force && minIdleFrameMs > 0 && !isDraggingRef.current && thumbMorphRef.current === 0) {
        if (nowMs - lastDrawMs < minIdleFrameMs) {
          return isPlaying && !isOccluded;
        }
      }
      lastDrawMs = nowMs;

      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMsRef.current) / 1000));
      lastFrameMsRef.current = nowMs;

      const dpr = Math.min(4, window.devicePixelRatio || 1);
      const cssW = Math.max(1, wrap.clientWidth);
      const cssH = CANVAS_H;
      const targetW = Math.round((cssW + BLEED * 2) * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        // One canvas pixel is exactly one screen pixel: no stretching, no blur
        canvas.style.width = `${targetW / dpr}px`;
        canvas.style.height = `${targetH / dpr}px`;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return false;

      const dur = Math.max(1, soundEngine.getDuration() || safeDuration);
      const liveTime = isDraggingRef.current
        ? dragRatioRef.current * dur
        : Math.min(dur, Math.max(0, soundEngine.getPreciseCurrentTime()));
      const ratio = Math.min(1, Math.max(0, liveTime / dur));

      // Update elapsed text without React re-render
      const wholeSec = Math.floor(liveTime);
      if (elapsedRef.current && lastFormattedSecRef.current !== wholeSec) {
        lastFormattedSecRef.current = wholeSec;
        elapsedRef.current.textContent = formatDuration(wholeSec);
      }

      const targetMorph = isDraggingRef.current ? 1 : 0;
      const smooth = 1 - Math.exp(-dt * 14);
      thumbMorphRef.current += (targetMorph - thumbMorphRef.current) * smooth;
      if (Math.abs(targetMorph - thumbMorphRef.current) < 0.004) thumbMorphRef.current = targetMorph;

      const { fill, track } = cachedColors;

      ctx.save();
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.scale(dpr, dpr);
      ctx.translate(BLEED, 0);

      const midY = cssH / 2;
      // The line and the dot stay inside the bar: at 0:00 the edge of the dot touches its start
      const thumbBase = restingThumb();
      const thumbX = thumbBase / 2 + Math.max(1, cssW - thumbBase) * ratio;
      const style = getPlayerAppearance().timeline;
      const baseLineW = style === 'thin' ? 3 : style === 'thick' ? 7.5 : style === 'wave' ? 4 : 4.6;
      const lineW = baseLineW + thumbMorphRef.current * 0.8;
      const padX = lineW / 2;

      const waveTarget = style === 'wave' && isPlaying && !isDraggingRef.current ? 1 : 0;
      waveAmpRef.current += (waveTarget - waveAmpRef.current) * (1 - Math.exp(-dt * 6));
      if (Math.abs(waveTarget - waveAmpRef.current) < 0.003) waveAmpRef.current = waveTarget;
      if (style === 'wave' && isPlaying) wavePhaseRef.current = (wavePhaseRef.current + dt * 5.2) % (Math.PI * 2);
      const amp = 3.1 * waveAmpRef.current;

      // 1. Remaining track (straight line from the thumb to the end)
      ctx.beginPath();
      ctx.strokeStyle = track;
      ctx.lineWidth = lineW;
      ctx.lineCap = 'round';
      ctx.moveTo(amp > 0.05 ? thumbX : padX, midY);
      ctx.lineTo(cssW - padX, midY);
      ctx.stroke();

      // 2. Played part up to the thumb: straight, or a travelling wave
      if (thumbX > padX + 0.5) {
        ctx.beginPath();
        ctx.strokeStyle = fill;
        ctx.lineWidth = lineW;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (amp > 0.05) {
          const k = (Math.PI * 2) / 22; // one wave every 22px
          const phase = wavePhaseRef.current;
          ctx.moveTo(padX, midY + Math.sin(padX * k - phase) * amp);
          for (let x = padX + 2; x < thumbX; x += 2) {
            // Ease the wave to flat right before the thumb so it meets the dot cleanly
            const edge = Math.min(1, (thumbX - x) / 10);
            ctx.lineTo(x, midY + Math.sin(x * k - phase) * amp * edge);
          }
          ctx.lineTo(thumbX, midY);
        } else {
          ctx.moveTo(padX, midY);
          ctx.lineTo(thumbX, midY);
        }
        ctx.stroke();
      }

      // 3. Crisp circular thumb (morphs gently while dragging)
      const m = thumbMorphRef.current;
      const thumbW = thumbBase - m * 4.5;
      const thumbH = thumbBase + m * 7.5;
      const radius = thumbW / 2;
      const tx = thumbX - thumbW / 2;
      const ty = midY - thumbH / 2;

      ctx.fillStyle = fill;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(tx, ty, thumbW, thumbH, radius);
      } else {
        ctx.arc(thumbX, midY, radius, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.restore();

      const stillSettling =
        Math.abs(targetMorph - thumbMorphRef.current) > 0.004 ||
        (waveAmpRef.current > 0 && waveAmpRef.current < 1);
      return (isPlaying && !isOccluded) || isDraggingRef.current || stillSettling;
    };

    const scheduleLoop = () => {
      if (rafId) return;
      lastFrameMsRef.current = performance.now();
      const tick = (now: number) => {
        rafId = 0;
        const keepGoing = drawFrame(now);
        if (keepGoing) {
          rafId = window.requestAnimationFrame(tick);
        }
      };
      rafId = window.requestAnimationFrame(tick);
    };

    scheduleLoop();

    const unsubTime = soundEngine.subscribe('timeupdate', () => {
      drawFrame(performance.now(), true);
    });

    const onResize = () => {
      cachedColors = readThemeColors();
      drawFrame(performance.now(), true);
    };
    window.addEventListener('resize', onResize, { passive: true });
    const unsubAppearance = subscribePlayerAppearance(() => {
      drawFrame(performance.now(), true);
      scheduleLoop();
    });

    return () => {
      unsubTime();
      unsubAppearance();
      window.removeEventListener('resize', onResize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [trackId, safeDuration, isPlaying, isOccluded, accentColor, trackColor]);

  const handlePointerSeek = (clientX: number, commit: boolean) => {
    const ratio = ratioFromClientX(clientX);
    dragRatioRef.current = ratio;
    const step = Math.round(ratio * 40);
    if (step !== lastHapticStepRef.current) {
      lastHapticStepRef.current = step;
      triggerHaptic('selection');
    }
    const dur = Math.max(1, soundEngine.getDuration() || safeDuration);
    const targetSec = ratio * dur;
    if (elapsedRef.current) {
      const whole = Math.floor(targetSec);
      lastFormattedSecRef.current = whole;
      elapsedRef.current.textContent = formatDuration(whole);
    }
    if (commit) {
      onSeek(targetSec);
    }
  };

  // Durante o arrasto só atualiza a UI; o seek real é limitado (~7/s) e confirmado no pointerup
  const lastLiveSeekMsRef = useRef(0);
  const handleDragMove = (clientX: number) => {
    const now = performance.now();
    const commit = now - lastLiveSeekMsRef.current >= 140;
    if (commit) lastLiveSeekMsRef.current = now;
    handlePointerSeek(clientX, commit);
  };

  return (
    <div className="mt-1 space-y-0.5" data-no-swipe="true">
      <div
        ref={trackWrapRef}
        role="slider"
        tabIndex={0}
        aria-label="Progresso da música"
        aria-valuemin={0}
        aria-valuemax={Math.round(safeDuration)}
        onPointerDown={(e) => {
          e.stopPropagation();
          isDraggingRef.current = true;
          lastHapticStepRef.current = -1;
          e.currentTarget.setPointerCapture(e.pointerId);
          handlePointerSeek(e.clientX, true);
        }}
        onPointerMove={(e) => {
          if (!isDraggingRef.current) return;
          e.stopPropagation();
          handleDragMove(e.clientX);
        }}
        onPointerUp={(e) => {
          if (!isDraggingRef.current) return;
          e.stopPropagation();
          isDraggingRef.current = false;
          handlePointerSeek(e.clientX, true);
        }}
        onPointerCancel={() => {
          isDraggingRef.current = false;
        }}
        className="relative h-[26px] w-full flex items-center cursor-pointer touch-none select-none"
      >
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="absolute top-0 block max-w-none"
          style={{ left: -BLEED, height: CANVAS_H }}
        />
      </div>
      <div
        className="flex items-center justify-between font-mono text-[11px] tabular-nums transition-colors duration-300"
        style={{ color: timeColor || 'rgba(255,255,255,0.55)' }}
      >
        <span ref={elapsedRef}>0:00</span>
        <span>{formatDuration(safeDuration)}</span>
      </div>
    </div>
  );
});
