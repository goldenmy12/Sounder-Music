import React, { memo, useEffect, useRef, useState } from 'react';
import { observeVisibility } from '../utils/visibility';

interface MarqueeTextProps {
  text: string;
  className?: string;
  style?: React.CSSProperties;
  as?: 'p' | 'span' | 'h1' | 'h2' | 'h3' | 'h4';
}

interface MeasureJob {
  box: HTMLElement;
  span: HTMLSpanElement;
  onResult: (overflowPx: number) => void;
}

/**
 * Single global rAF-batched measurement queue so scrolling through 3,000+ track rows
 * never creates per-row ResizeObservers or causes forced synchronous layout thrashing.
 */
const pendingJobs = new Map<HTMLElement, MeasureJob>();
const activeJobs = new Map<HTMLElement, MeasureJob>();
let flushRafId = 0;
let resizeListenerAttached = false;
let resizeDebounceTimer = 0;

function flushMeasurements() {
  flushRafId = 0;
  if (pendingJobs.size === 0) return;

  // Phase 1: batch all DOM geometry reads together (single layout pass)
  const results: Array<{ onResult: (px: number) => void; overflow: number }> = [];
  pendingJobs.forEach((job) => {
    const diff = Math.ceil(job.span.scrollWidth - job.box.clientWidth);
    results.push({ onResult: job.onResult, overflow: diff > 4 ? diff : 0 });
  });
  pendingJobs.clear();

  // Phase 2: dispatch React state updates after all reads complete
  for (let i = 0; i < results.length; i++) {
    results[i].onResult(results[i].overflow);
  }
}

function scheduleMeasure(job: MeasureJob) {
  pendingJobs.set(job.box, job);
  if (!flushRafId && typeof window !== 'undefined') {
    flushRafId = window.requestAnimationFrame(flushMeasurements);
  }
}

function ensureResizeListener() {
  if (resizeListenerAttached || typeof window === 'undefined') return;
  resizeListenerAttached = true;
  window.addEventListener(
    'resize',
    () => {
      if (resizeDebounceTimer) window.clearTimeout(resizeDebounceTimer);
      resizeDebounceTimer = window.setTimeout(() => {
        resizeDebounceTimer = 0;
        activeJobs.forEach((job) => scheduleMeasure(job));
      }, 140);
    },
    { passive: true }
  );
}

/**
 * Smooth 60fps horizontal marquee engineered for low-end Android devices:
 * - Zero per-row ResizeObservers & zero synchronous reflows during scroll.
 * - Short strings (< 16 chars) skip DOM measurement completely.
 * - Batches all width measurements into a single rAF read pass.
 */
export const MarqueeText: React.FC<MarqueeTextProps> = memo(function MarqueeText({
  text,
  className = '',
  style,
  as: Tag = 'span',
}) {
  const containerRef = useRef<HTMLElement | null>(null);
  const measureRef = useRef<HTMLSpanElement | null>(null);
  const [overflowPx, setOverflowPx] = useState(0);

  useEffect(() => {
    // Fast path: short labels virtually never overflow container widths
    if (!text || text.length < 15) {
      setOverflowPx((prev) => (prev === 0 ? prev : 0));
      return;
    }

    const box = containerRef.current;
    const span = measureRef.current;
    if (!box || !span) return;

    ensureResizeListener();

    const job: MeasureJob = {
      box,
      span,
      onResult: (nextOverflow) => {
        setOverflowPx((prev) => (prev === nextOverflow ? prev : nextOverflow));
      },
    };

    activeJobs.set(box, job);
    scheduleMeasure(job);

    return () => {
      activeJobs.delete(box);
      pendingJobs.delete(box);
    };
  }, [text]);

  const isOverflowing = overflowPx > 0;
  const durationSec = Math.min(18, Math.max(6, overflowPx / 26 + 4));

  // Web Animation with concrete px values: it runs on the compositor. The old CSS keyframes read
  // var(--marquee-shift), which Chrome can't composite, so every marquee (even off-screen ones)
  // restyled on the main thread every frame. Off-screen marquees are paused.
  useEffect(() => {
    const span = measureRef.current;
    if (!span || !isOverflowing || typeof span.animate !== 'function') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const shift = `translate3d(-${overflowPx + 12}px, 0, 0)`;
    const rest = 'translate3d(0, 0, 0)';
    const anim = span.animate(
      [
        { transform: rest, offset: 0 },
        { transform: rest, offset: 0.18, easing: 'ease-in-out' },
        { transform: shift, offset: 0.52 },
        { transform: shift, offset: 0.68, easing: 'ease-in-out' },
        { transform: rest, offset: 1 },
      ],
      { duration: durationSec * 1000, iterations: Infinity }
    );
    const unobserve = observeVisibility(span, (visible) => {
      if (visible) anim.play();
      else anim.pause();
    });
    return () => {
      unobserve();
      anim.cancel();
    };
  }, [isOverflowing, overflowPx, durationSec]);

  return (
    <Tag
      ref={containerRef as React.RefObject<never>}
      className={`block overflow-hidden whitespace-nowrap ${className}`}
      style={style}
      title={text}
    >
      <span
        ref={measureRef}
        className="inline-block whitespace-nowrap"
        style={isOverflowing ? { willChange: 'transform' } : undefined}
      >
        {text}
      </span>
    </Tag>
  );
});
