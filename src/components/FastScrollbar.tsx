import { useEffect, useRef } from 'react';

interface FastScrollbarProps {
  /** Ref to the scrollable element (e.g., Library tab scroll container) */
  scrollElRef: React.RefObject<HTMLDivElement | null>;
  /** Only listen/render while the owning screen is active */
  active: boolean;
}

const THUMB_HEIGHT = 48;

/**
 * Ultra-lightweight 60fps draggable fast-scrollbar overlay.
 * Uses 100% direct DOM `translate3d` + passive scroll listeners (ZERO React re-renders).
 */
export function FastScrollbar({ scrollElRef, active }: FastScrollbarProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const hideTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!active) return;
    const scroller = scrollElRef.current;
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (!scroller || !track || !thumb) return;

    const showThumb = () => {
      thumb.style.opacity = '1';
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
      if (!draggingRef.current) {
        hideTimerRef.current = window.setTimeout(() => {
          if (!draggingRef.current && thumbRef.current) {
            thumbRef.current.style.opacity = '0';
          }
          hideTimerRef.current = null;
        }, 1150);
      }
    };

    const syncThumb = () => {
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      if (maxScroll <= 60) {
        track.style.pointerEvents = 'none';
        thumb.style.opacity = '0';
        return;
      }
      track.style.pointerEvents = 'auto';
      const trackH = track.clientHeight;
      const travel = Math.max(1, trackH - THUMB_HEIGHT);
      const ratio = Math.max(0, Math.min(1, scroller.scrollTop / maxScroll));
      thumb.style.transform = `translate3d(0, ${(ratio * travel).toFixed(1)}px, 0)`;
    };

    const onScroll = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        syncThumb();
        showThumb();
      });
    };

    const scrubToClientY = (clientY: number) => {
      const rect = track.getBoundingClientRect();
      const travel = Math.max(1, rect.height - THUMB_HEIGHT);
      const localY = Math.max(0, Math.min(travel, clientY - rect.top - THUMB_HEIGHT / 2));
      const ratio = localY / travel;
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = ratio * maxScroll;
      thumb.style.transform = `translate3d(0, ${localY.toFixed(1)}px, 0)`;
    };

    const onPointerDown = (e: PointerEvent) => {
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      if (maxScroll <= 60) return;
      e.stopPropagation();
      draggingRef.current = true;
      thumb.style.width = '7px';
      thumb.style.backgroundColor = '#7C6CF6';
      showThumb();
      try {
        track.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      scrubToClientY(e.clientY);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      e.stopPropagation();
      scrubToClientY(e.clientY);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      e.stopPropagation();
      draggingRef.current = false;
      thumb.style.width = '4.5px';
      thumb.style.backgroundColor = '';
      try {
        track.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      showThumb();
    };

    syncThumb();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    track.addEventListener('pointerdown', onPointerDown);
    track.addEventListener('pointermove', onPointerMove);
    track.addEventListener('pointerup', onPointerUp);
    track.addEventListener('pointercancel', onPointerUp);

    return () => {
      scroller.removeEventListener('scroll', onScroll);
      track.removeEventListener('pointerdown', onPointerDown);
      track.removeEventListener('pointermove', onPointerMove);
      track.removeEventListener('pointerup', onPointerUp);
      track.removeEventListener('pointercancel', onPointerUp);
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, [scrollElRef, active]);

  if (!active) return null;

  return (
    <div
      ref={trackRef}
      style={{ touchAction: 'none' }}
      aria-hidden="true"
      className="absolute right-0.5 top-[calc(4.25rem+env(safe-area-inset-top,0px))] bottom-[calc(8.75rem+env(safe-area-inset-bottom,0px))] w-5 z-20 flex justify-end pr-0.5 select-none"
    >
      <div
        ref={thumbRef}
        style={{
          height: `${THUMB_HEIGHT}px`,
          width: '4.5px',
          opacity: 0,
          transition: 'opacity 220ms ease, width 140ms ease',
        }}
        className="rounded-full bg-[#7C6CF6]/80 shadow-md will-change-transform"
      />
    </div>
  );
}
