import { useEffect, useRef } from 'react';

type BackHandler = () => boolean;

const backHandlerStack: BackHandler[] = [];

export function registerBackHandler(handler: BackHandler): () => void {
  backHandlerStack.push(handler);
  return () => {
    const idx = backHandlerStack.lastIndexOf(handler);
    if (idx !== -1) {
      backHandlerStack.splice(idx, 1);
    }
  };
}

/**
 * Invokes the top-most registered overlay/modal back handler (LIFO).
 * Returns true if an overlay consumed the back gesture.
 */
export function dispatchBackHandler(): boolean {
  for (let i = backHandlerStack.length - 1; i >= 0; i--) {
    if (backHandlerStack[i]()) {
      return true;
    }
  }
  return false;
}

/**
 * Registers an active overlay/popup/modal so Android back button & swipe-back
 * close it before navigating back in the screen stack.
 */
export function useBackHandler(active: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!active) return;
    return registerBackHandler(() => {
      onCloseRef.current();
      return true;
    });
  }, [active]);
}
