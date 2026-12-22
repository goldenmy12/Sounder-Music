import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { completeHoldHaptic, startHoldHaptic, stopHoldHaptic } from '../utils/haptics';

/**
 * Shared long-press controller for a list of items (zero extra hooks per row).
 * Cancels automatically if the finger moves >10px while scrolling and suppresses the trailing click.
 */
export function useListLongPress<T>(onLongPress?: (item: T) => void, delayMs = 430) {
  const timerRef = useRef<number | null>(null);
  const triggeredRef = useRef(false);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const cbRef = useRef(onLongPress);
  cbRef.current = onLongPress;

  const cancel = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
      stopHoldHaptic();
    }
    originRef.current = null;
  };

  useEffect(() => cancel, []);

  return {
    bindRow(item: T, onClick: () => void) {
      return {
        onPointerDown: (e: ReactPointerEvent) => {
          if (!cbRef.current) return;
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          triggeredRef.current = false;
          cancel();
          originRef.current = { x: e.clientX, y: e.clientY };
          startHoldHaptic(delayMs);
          timerRef.current = window.setTimeout(() => {
            timerRef.current = null;
            triggeredRef.current = true;
            completeHoldHaptic();
            cbRef.current?.(item);
          }, delayMs);
        },
        onPointerMove: (e: ReactPointerEvent) => {
          if (!originRef.current) return;
          const dx = Math.abs(e.clientX - originRef.current.x);
          const dy = Math.abs(e.clientY - originRef.current.y);
          if (dx > 10 || dy > 10) cancel();
        },
        onPointerUp: cancel,
        onPointerCancel: cancel,
        onContextMenu: (e: React.MouseEvent) => {
          if (!cbRef.current) return;
          e.preventDefault();
          cancel();
          cbRef.current(item);
        },
        onClick: () => {
          if (triggeredRef.current) {
            triggeredRef.current = false;
            return;
          }
          onClick();
        },
      };
    },
  };
}
