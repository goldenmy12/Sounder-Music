/**
 * True when a touch starts inside something that owns horizontal gestures: a row that
 * scrolls sideways (pills, carousels), a horizontal drag (motion drag="x" sets touch-action
 * pan-y), a slider, or anything marked data-no-tab-swipe. The tab swipe must leave those alone.
 */
export function startsInHorizontalScroller(target: Element | null, stopAt: Element | null): boolean {
  let el: Element | null = target;
  while (el && el !== stopAt) {
    if (el instanceof HTMLElement) {
      if (el.dataset.noTabSwipe != null) return true;
      if (el instanceof HTMLInputElement && el.type === 'range') return true;
      if (el.getAttribute('role') === 'slider') return true;
      const style = getComputedStyle(el);
      if (
        (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
        el.scrollWidth > el.clientWidth + 2
      ) {
        return true;
      }
      if (style.touchAction === 'pan-y' || style.touchAction === 'none') return true;
    }
    el = el.parentElement;
  }
  return false;
}
