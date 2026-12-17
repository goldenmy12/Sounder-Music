import { type ReactNode, useRef } from 'react';

interface MiniPlayerSwipeCardProps {
  onOpenPlayer: () => void;
  onNext: () => void;
  onPrev: () => void;
  children: ReactNode;
}

/**
 * Horizontal swipe-to-skip gesture for the Mini-Player inspired by PixelPlayerOSS
 * `MiniPlayerSkipGestureHandler`:
 * - Writes `transform: translate3d(...)` and `opacity` directly to the DOM ref during drag
 *   (0 React re-renders per frame).
 * - Uses asymptotic `Math.tanh` rubber-band resistance.
 * - Velocity + distance commit (22% width or fast flick) with haptic threshold tick.
 * - Shared-axis exit -> track swap while transparent -> spring entrance from opposite side.
 */
export function MiniPlayerSwipeCard({
  onOpenPlayer,
  onNext,
  onPrev,
  children,
}: MiniPlayerSwipeCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const dragXRef = useRef<number>(0);
  const isHorizontalRef = useRef<boolean>(false);
  const crossedThresholdRef = useRef<boolean>(false);
  const swapInFlightRef = useRef<boolean>(false);
  const didDragRef = useRef<boolean>(false);

  const setChromeDragging = (active: boolean) => {
    const chrome = cardRef.current?.closest('.bottom-chrome-card');
    if (!chrome) return;
    if (active) {
      if (chrome.getAttribute('data-dragging') !== 'true') {
        chrome.setAttribute('data-dragging', 'true');
      }
    } else if (chrome.hasAttribute('data-dragging')) {
      chrome.removeAttribute('data-dragging');
    }
  };

  const settleHome = () => {
    setChromeDragging(false);
    const el = cardRef.current;
    if (!el) return;
    if (!el.style.transform) {
      el.style.transition = '';
      el.style.opacity = '';
      return;
    }
    el.style.transition =
      'transform 260ms cubic-bezier(0.22, 1.25, 0.36, 1), opacity 180ms ease-out';
    el.style.transform = 'translate3d(0px, 0px, 0px)';
    el.style.opacity = '1';
    window.setTimeout(() => {
      const node = cardRef.current;
      if (node && !isHorizontalRef.current && !swapInFlightRef.current) {
        node.style.transition = '';
        node.style.transform = '';
        node.style.opacity = '';
      }
    }, 270);
  };

  const commitSwap = (direction: -1 | 1) => {
    setChromeDragging(false);
    const el = cardRef.current;
    if (!el) {
      if (direction < 0) onNext();
      else onPrev();
      return;
    }

    swapInFlightRef.current = true;
    const width = Math.max(240, el.clientWidth);
    const exitX = direction * width * 0.34;
    const enterX = -direction * width * 0.24;

    // 1. Exit in swipe direction while fading out
    el.style.transition = 'transform 125ms cubic-bezier(0.4, 0, 1, 1), opacity 110ms linear';
    el.style.transform = `translate3d(${exitX}px, 0px, 0px)`;
    el.style.opacity = '0';

    window.setTimeout(() => {
      // 2. Swap track while invisible (zero metadata pop!)
      if (direction < 0) onNext();
      else onPrev();

      // 3. Snap to opposite side offscreen, then spring in
      el.style.transition = 'none';
      el.style.transform = `translate3d(${enterX}px, 0px, 0px)`;
      el.style.opacity = '0';
      void el.offsetWidth; // force style commit before entrance spring

      el.style.transition =
        'transform 260ms cubic-bezier(0.22, 1.15, 0.36, 1), opacity 180ms ease-out';
      el.style.transform = 'translate3d(0px, 0px, 0px)';
      el.style.opacity = '1';

      window.setTimeout(() => {
        swapInFlightRef.current = false;
        const node = cardRef.current;
        if (node && !isHorizontalRef.current) {
          node.style.transition = '';
          node.style.transform = '';
          node.style.opacity = '';
        }
      }, 270);
    }, 125);
  };

  return (
    <div
      ref={cardRef}
      role="button"
      tabIndex={0}
      onPointerDown={(e) => {
        if (swapInFlightRef.current) return;
        startXRef.current = e.clientX;
        startYRef.current = e.clientY;
        startTimeRef.current = performance.now();
        dragXRef.current = 0;
        isHorizontalRef.current = false;
        crossedThresholdRef.current = false;
        didDragRef.current = false;
        if (cardRef.current) {
          cardRef.current.style.transition = 'none';
        }
      }}
      onPointerMove={(e) => {
        if (swapInFlightRef.current || startXRef.current === null || startYRef.current === null) {
          return;
        }
        const dx = e.clientX - startXRef.current;
        const dy = e.clientY - startYRef.current;

        if (!isHorizontalRef.current) {
          if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.25) {
            isHorizontalRef.current = true;
            didDragRef.current = true;
            setChromeDragging(true);
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore synthetic pointer capture error
            }
          } else {
            return;
          }
        }

        dragXRef.current = dx;
        const el = cardRef.current;
        if (!el) return;
        const width = Math.max(240, el.clientWidth);
        const travel = width * 0.48;
        const visualX = travel * Math.tanh(dx / travel);
        const commitPx = width * 0.22;

        el.style.transform = `translate3d(${visualX}px, 0px, 0px)`;
        el.style.opacity = String(Math.max(0.55, 1 - Math.abs(visualX) / (width * 0.65)));

        const past = Math.abs(dx) >= commitPx;
        if (past !== crossedThresholdRef.current) {
          crossedThresholdRef.current = past;
          if (past && typeof navigator !== 'undefined' && navigator.vibrate) {
            navigator.vibrate(14);
          }
        }
      }}
      onPointerUp={() => {
        if (startXRef.current === null) return;
        const dx = dragXRef.current;
        const elapsedSec = Math.max(0.016, (performance.now() - startTimeRef.current) / 1000);
        const velocityPxPerSec = dx / elapsedSec;
        const wasHorizontal = isHorizontalRef.current;

        startXRef.current = null;
        startYRef.current = null;
        isHorizontalRef.current = false;
        dragXRef.current = 0;

        if (!wasHorizontal) {
          setChromeDragging(false);
          return;
        }

        const width = Math.max(240, cardRef.current?.clientWidth ?? 300);
        const commitPx = width * 0.22;
        const minFlingPx = width * 0.05;

        let direction: -1 | 0 | 1 = 0;
        if (Math.abs(dx) >= commitPx) {
          direction = dx < 0 ? -1 : 1;
        } else if (
          Math.abs(velocityPxPerSec) >= 560 &&
          Math.abs(dx) >= minFlingPx &&
          Math.sign(velocityPxPerSec) === Math.sign(dx)
        ) {
          direction = dx < 0 ? -1 : 1;
        }

        if (direction !== 0) {
          commitSwap(direction);
        } else {
          settleHome();
        }
      }}
      onPointerCancel={() => {
        startXRef.current = null;
        startYRef.current = null;
        isHorizontalRef.current = false;
        dragXRef.current = 0;
        settleHome();
      }}
      onClick={() => {
        if (didDragRef.current) {
          didDragRef.current = false;
          return;
        }
        onOpenPlayer();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenPlayer();
        }
      }}
      className="flex items-center gap-2.5 min-w-0 flex-1 text-left group touch-pan-y select-none cursor-pointer"
      aria-label="Abrir player ou deslizar para trocar de faixa"
    >
      {children}
    </div>
  );
}
