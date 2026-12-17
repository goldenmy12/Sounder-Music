import { type ReactNode, useRef } from 'react';
import { ListEnd } from 'lucide-react';

interface SwipeToQueueRowProps {
  onQueueNext?: () => void;
  children: ReactNode;
}

const THRESHOLD_PX = 68;

/**
 * Swipe-right-to-queue song row wrapper inspired by PixelPlayerOSS `SwipeToQueueBox`:
 * - Zero React re-renders during drag (direct DOM `translate3d` + icon scale/opacity).
 * - Strict horizontal lock (`dx > 14 && dx > dy * 1.65`) so vertical scrolling never stutters.
 * - Fires subtle haptic pulse upon reaching the threshold and queues the song as "A seguir".
 */
export function SwipeToQueueRow({ onQueueNext, children }: SwipeToQueueRowProps) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const iconRef = useRef<HTMLDivElement | null>(null);
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const draggingRef = useRef(false);
  const armedRef = useRef(false);
  const dragXRef = useRef(0);
  const suppressNextClickRef = useRef(false);

  if (!onQueueNext) {
    return <>{children}</>;
  }

  const settle = () => {
    if (rowRef.current) {
      rowRef.current.classList.remove('swipe-row-dragging');
      rowRef.current.style.transition = 'transform 220ms cubic-bezier(0.22, 1.2, 0.36, 1)';
      rowRef.current.style.transform = 'translate3d(0px, 0px, 0px)';
    }
    if (iconRef.current) {
      iconRef.current.style.transition = 'transform 180ms ease-out, opacity 160ms ease-out';
      iconRef.current.style.opacity = '0';
      iconRef.current.style.transform = 'scale3d(0.6, 0.6, 1)';
    }
  };

  return (
    <div className="relative overflow-hidden rounded-2xl">
      {/* Revealed "A seguir" queue pill behind the swiped row */}
      <div
        ref={iconRef}
        aria-hidden="true"
        style={{ opacity: 0, transform: 'scale3d(0.6, 0.6, 1)' }}
        className="pointer-events-none absolute inset-y-0 left-3 flex items-center gap-1.5 text-white will-change-transform"
      >
        <span className="w-8 h-8 rounded-full liquid-glass-surface flex items-center justify-center cover-accent-icon">
          <ListEnd className="w-4 h-4" />
        </span>
        <span className="text-[11px] font-semibold tracking-tight">A seguir</span>
      </div>

      <div
        ref={rowRef}
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (!t) return;
          startXRef.current = t.clientX;
          startYRef.current = t.clientY;
          draggingRef.current = false;
          armedRef.current = false;
          dragXRef.current = 0;
          if (rowRef.current) rowRef.current.style.transition = 'none';
          if (iconRef.current) iconRef.current.style.transition = 'none';
        }}
        onTouchMove={(e) => {
          const t = e.touches[0];
          if (!t || startXRef.current === null || startYRef.current === null) return;
          const dx = t.clientX - startXRef.current;
          const dy = Math.abs(t.clientY - startYRef.current);

          if (!draggingRef.current) {
            if (dx > 14 && dx > dy * 1.65) {
              draggingRef.current = true;
              suppressNextClickRef.current = true;
              rowRef.current?.classList.add('swipe-row-dragging');
            } else if (dy > 10 || dx < -10) {
              startXRef.current = null;
              startYRef.current = null;
              return;
            } else {
              return;
            }
          }

          const clamped = Math.max(0, Math.min(THRESHOLD_PX * 1.45, dx));
          dragXRef.current = clamped;
          const progress = Math.min(1, clamped / THRESHOLD_PX);

          if (rowRef.current) {
            rowRef.current.style.transform = `translate3d(${clamped}px, 0px, 0px)`;
          }
          if (iconRef.current) {
            const s = 0.6 + 0.4 * progress;
            iconRef.current.style.opacity = String(progress);
            iconRef.current.style.transform = `scale3d(${s}, ${s}, 1)`;
          }

          const nowArmed = clamped >= THRESHOLD_PX;
          if (nowArmed && !armedRef.current) {
            armedRef.current = true;
            if (typeof navigator !== 'undefined' && navigator.vibrate) {
              navigator.vibrate(14);
            }
          } else if (!nowArmed && armedRef.current) {
            armedRef.current = false;
          }
        }}
        onTouchEnd={() => {
          const shouldCommit = draggingRef.current && dragXRef.current >= THRESHOLD_PX;
          startXRef.current = null;
          startYRef.current = null;
          draggingRef.current = false;
          armedRef.current = false;
          dragXRef.current = 0;
          settle();
          if (shouldCommit) {
            onQueueNext();
          }
          if (suppressNextClickRef.current) {
            window.setTimeout(() => {
              suppressNextClickRef.current = false;
            }, 220);
          }
        }}
        onTouchCancel={() => {
          startXRef.current = null;
          startYRef.current = null;
          draggingRef.current = false;
          armedRef.current = false;
          dragXRef.current = 0;
          settle();
        }}
        onClickCapture={(e) => {
          if (suppressNextClickRef.current) {
            e.preventDefault();
            e.stopPropagation();
            suppressNextClickRef.current = false;
          }
        }}
        className="relative bg-transparent will-change-transform"
      >
        {children}
      </div>
    </div>
  );
}
