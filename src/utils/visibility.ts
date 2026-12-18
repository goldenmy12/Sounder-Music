import { useEffect, type RefObject } from 'react';

// One IntersectionObserver shared by every element that only needs "on screen or not".
let visibilityObserver: IntersectionObserver | null = null;
const visibilityCallbacks = new Map<Element, (visible: boolean) => void>();

export function observeVisibility(el: Element, cb: (visible: boolean) => void): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => undefined;
  if (!visibilityObserver) {
    visibilityObserver = new IntersectionObserver((entries) => {
      for (const e of entries) visibilityCallbacks.get(e.target)?.(e.isIntersecting);
    });
  }
  visibilityCallbacks.set(el, cb);
  visibilityObserver.observe(el);
  return () => {
    visibilityCallbacks.delete(el);
    visibilityObserver?.unobserve(el);
  };
}

/**
 * Sets `data-offscreen` on the element while it is outside the viewport (or in a hidden tab).
 * CSS pauses looping decorative animations under it, so they cost nothing while not visible.
 */
export function usePauseWhenOffscreen(ref: RefObject<Element | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return observeVisibility(el, (visible) => {
      if (visible) el.removeAttribute('data-offscreen');
      else el.setAttribute('data-offscreen', '');
    });
  }, [ref]);
}