import { memo, useEffect, useRef } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { formatDuration } from '../data/musicData';

interface WavyPlayerScrubberProps {
  trackId: string;
  duration: number;
  isPlaying: boolean;
  /** Dynamic accent color extracted from album cover */
  accentColor?: string;
  /** Runtime occlusion gating (inspired by PixelPlayerOSS FullPlayerRuntimePolicy): pauses rAF wave when island covers player */
  isOccluded?: boolean;
  onSeek: (sec: number) => void;
}

/**
 * Expressive Wavy Music Scrubber inspired by PixelPlayerOSS `WavyMusicSlider`:
 * - Zero React re-renders during playback (100% canvas + direct DOM elapsed readout inside rAF).
 * - Active portion flows as a gentle animated sine wave while playing and visible.
 * - Smoothly flattens to a clean straight line when paused or while dragging.
 * - Thumb morphs from a crisp dot into a sleek vertical pill during scrubbing with subtle haptic ticks.
 * - Halts rAF completely when paused or occluded (0% idle CPU).
 */
export const WavyPlayerScrubber = memo(function WavyPlayerScrubber({
  trackId,
  duration,
  isPlaying,
  accentColor,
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

  // Smoothly interpolated visual parameters (animated purely inside rAF)
  const waveAmpRef = useRef(0); // 0..1 normalized amplitude
  const thumbMorphRef = useRef(0); // 0 (circle) .. 1 (vertical pill)
  const phaseRef = useRef(0);
  const lastFrameMsRef = useRef(0);

  const ratioFromClientX = (clientX: number): number => {
    const el = trackWrapRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
  };

  useEffect(() => {
    lastFormattedSecRef.current = -1;
    lastFrameMsRef.current = performance.now();
    let rafId = 0;

    const readThemeColors = () => {
      const style = window.getComputedStyle(document.documentElement);
      const isLight = document.documentElement.dataset.theme === 'light';
      const fallbackFill = style.getPropertyValue('--scrubber-fill').trim() || '#FFFFFF';
      const fill = !isLight && accentColor ? accentColor : fallbackFill;
      const track = style.getPropertyValue('--scrubber-track').trim() || 'rgba(255,255,255,0.16)';
      return { fill, track };
    };

    const drawFrame = (nowMs: number): boolean => {
      const canvas = canvasRef.current;
      const wrap = trackWrapRef.current;
      if (!canvas || !wrap) return false;

      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMsRef.current) / 1000));
      lastFrameMsRef.current = nowMs;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cssW = Math.max(1, wrap.clientWidth);
      const cssH = 34;
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return false;

      const dur = Math.max(1, soundEngine.getDuration() || safeDuration);
      const liveTime = isDraggingRef.current
        ? dragRatioRef.current * dur
        : Math.min(dur, Math.max(0, soundEngine.getCurrentTime()));
      const ratio = Math.min(1, Math.max(0, liveTime / dur));

      // Update elapsed text without React re-render
      const wholeSec = Math.floor(liveTime);
      if (elapsedRef.current && lastFormattedSecRef.current !== wholeSec) {
        lastFormattedSecRef.current = wholeSec;
        elapsedRef.current.textContent = formatDuration(wholeSec);
      }

      const wantWave = isPlaying && !isDraggingRef.current && !isOccluded;
      const targetAmp = wantWave ? 1 : 0;
      const targetMorph = isDraggingRef.current ? 1 : 0;

      // Exponential smoothing toward target states (~160ms settle)
      const smooth = 1 - Math.exp(-dt * 12);
      waveAmpRef.current += (targetAmp - waveAmpRef.current) * smooth;
      thumbMorphRef.current += (targetMorph - thumbMorphRef.current) * smooth;
      if (Math.abs(targetAmp - waveAmpRef.current) < 0.004) waveAmpRef.current = targetAmp;
      if (Math.abs(targetMorph - thumbMorphRef.current) < 0.004) thumbMorphRef.current = targetMorph;

      if (waveAmpRef.current > 0.005) {
        phaseRef.current = (phaseRef.current + dt * 3.1) % (Math.PI * 2);
      }

      const { fill, track } = readThemeColors();

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssW, cssH);

      const midY = cssH / 2;
      const padX = 9;
      const usableW = Math.max(1, cssW - padX * 2);
      const thumbX = padX + usableW * ratio;
      const gap = 6 + thumbMorphRef.current * 2.5;
      const lineW = 6.2;

      // 1. Inactive track portion (right of thumb)
      const inactiveStart = Math.min(cssW - padX, thumbX + gap);
      if (inactiveStart < cssW - padX) {
        ctx.beginPath();
        ctx.strokeStyle = track;
        ctx.lineWidth = lineW;
        ctx.lineCap = 'round';
        ctx.moveTo(inactiveStart, midY);
        ctx.lineTo(cssW - padX, midY);
        ctx.stroke();
      }

      // 2. Active portion (left of thumb): gentle animated sine wave when playing, flat when paused/dragging
      const activeEnd = Math.max(padX, thumbX - gap);
      if (activeEnd > padX + 0.5) {
        ctx.beginPath();
        ctx.strokeStyle = fill;
        ctx.lineWidth = lineW;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const ampPx = waveAmpRef.current * 2.8;
        if (ampPx <= 0.06) {
          ctx.moveTo(padX, midY);
          ctx.lineTo(activeEnd, midY);
        } else {
          const waveLen = 36;
          const freq = (Math.PI * 2) / waveLen;
          const step = 2.5;
          const span = activeEnd - padX;
          for (let dx = 0; dx <= span; dx += step) {
            // Smoothly taper wave amplitude near start & thumb so endpoints join cleanly
            const edgeTaper = Math.min(1, dx / 12, (span - dx) / 12);
            const y = midY + Math.sin(dx * freq - phaseRef.current) * ampPx * edgeTaper;
            if (dx === 0) ctx.moveTo(padX + dx, y);
            else ctx.lineTo(padX + dx, y);
          }
          ctx.lineTo(activeEnd, midY);
        }
        ctx.stroke();
      }

      // 3. Morphing thumb: bold 14px circle at rest -> sleek vertical pill while scrubbing
      const m = thumbMorphRef.current;
      const thumbW = 14 - m * 8; // 14px -> 6px
      const thumbH = 14 + m * 11; // 14px -> 25px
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
        Math.abs(targetAmp - waveAmpRef.current) > 0.004 ||
        Math.abs(targetMorph - thumbMorphRef.current) > 0.004;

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
      drawFrame(performance.now());
    });

    const onResize = () => drawFrame(performance.now());
    window.addEventListener('resize', onResize, { passive: true });

    return () => {
      unsubTime();
      window.removeEventListener('resize', onResize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [trackId, safeDuration, isPlaying, isOccluded, accentColor]);

  const handlePointerSeek = (clientX: number, commit: boolean) => {
    const ratio = ratioFromClientX(clientX);
    dragRatioRef.current = ratio;
    const step = Math.round(ratio * 40);
    if (step !== lastHapticStepRef.current) {
      lastHapticStepRef.current = step;
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(6);
      }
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

  return (
    <div className="mt-1.5 space-y-1" data-no-swipe="true">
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
          handlePointerSeek(e.clientX, true);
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
        className="relative h-[34px] w-full flex items-center cursor-pointer touch-none select-none"
      >
        <canvas ref={canvasRef} className="w-full h-[34px] block" />
      </div>
      <div className="flex items-center justify-between font-mono text-[11px] text-white/55 tabular-nums">
        <span ref={elapsedRef}>0:00</span>
        <span>{formatDuration(safeDuration)}</span>
      </div>
    </div>
  );
});
