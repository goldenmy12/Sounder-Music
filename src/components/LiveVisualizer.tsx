import { useEffect, useRef } from 'react';
import { soundEngine } from '../audio/soundEngine';

interface LiveVisualizerProps {
  isPlaying: boolean;
  accentColor?: string;
  barCount?: number;
  height?: number;
  className?: string;
}

export function LiveVisualizer({
  isPlaying,
  accentColor = '#FF5A36',
  barCount = 40,
  height = 72,
  className = '',
}: LiveVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const smoothedRef = useRef<Float32Array>(new Float32Array(barCount));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const freqData = new Uint8Array(128);
    if (smoothedRef.current.length !== barCount) {
      smoothedRef.current = new Float32Array(barCount);
    }

    let rafId = 0;
    let phase = 0;

    const syncCanvasSize = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(1, Math.floor(rect.width * dpr));
      const targetH = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    syncCanvasSize();
    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncCanvasSize) : null;
    ro?.observe(canvas);

    const drawFrame = () => {
      const dpr = window.devicePixelRatio || 1;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const hasLiveSignal = soundEngine.getFrequencyData(freqData);
      phase += isPlaying ? 0.06 : 0.02;

      const gap = Math.max(2 * dpr, (canvas.width / barCount) * 0.32);
      const barWidth = Math.max(2 * dpr, (canvas.width - gap * (barCount - 1)) / barCount);
      const maxBarHeight = canvas.height * 0.88;
      const minBarHeight = Math.max(3 * dpr, canvas.height * 0.08);

      const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
      if (isPlaying) {
        grad.addColorStop(0, accentColor);
        grad.addColorStop(1, `${accentColor}40`);
      } else {
        grad.addColorStop(0, 'rgba(255,255,255,0.28)');
        grad.addColorStop(1, 'rgba(255,255,255,0.06)');
      }
      ctx.fillStyle = grad;

      for (let i = 0; i < barCount; i++) {
        let targetNorm = 0.08;
        if (hasLiveSignal && isPlaying) {
          const binIndex = Math.min(freqData.length - 1, Math.floor(1 + (i / barCount) * 52));
          const raw = freqData[binIndex] / 255;
          const contour = 0.72 + 0.28 * Math.sin((i / (barCount - 1)) * Math.PI);
          targetNorm = Math.max(0.08, Math.pow(raw, 1.12) * contour);
        } else {
          const wave = Math.sin(phase + i * 0.24) * 0.5 + 0.5;
          targetNorm = 0.08 + wave * 0.07;
        }

        const prev = smoothedRef.current[i];
        const next = targetNorm > prev ? prev + (targetNorm - prev) * 0.36 : prev + (targetNorm - prev) * 0.14;
        smoothedRef.current[i] = next;

        const barH = Math.max(minBarHeight, next * maxBarHeight);
        const x = i * (barWidth + gap);
        const y = canvas.height - barH;
        const radius = Math.min(barWidth / 2, 3 * dpr);

        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barH, [radius, radius, 0, 0]);
        ctx.fill();
      }
    };

    const render = () => {
      drawFrame();
      rafId = window.requestAnimationFrame(render);
    };

    drawFrame();
    if (isPlaying) {
      rafId = window.requestAnimationFrame(render);
    }

    return () => {
      ro?.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, accentColor, barCount]);

  return (
    <canvas
      ref={canvasRef}
      style={{ height: `${height}px` }}
      className={`w-full block ${className}`}
      aria-label="Visualizador de espectro de áudio em tempo real"
    />
  );
}
