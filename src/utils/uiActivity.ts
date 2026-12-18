/**
 * Tracks when the user last touched/scrolled the app, so background work (audio analysis)
 * can wait for a quiet moment instead of competing with gestures and animations for the
 * main thread.
 */
let lastActivityMs = 0;
let installed = false;

function mark() {
  lastActivityMs = performance.now();
}

/**
 * `html[data-scrolling]` is set while any scroller is moving (cleared ~200ms after the last
 * scroll event). CSS uses it to hold slow decorative loops that repaint every frame, so a
 * scroll only has to move already-painted layers.
 */
let scrollIdleTimer = 0;
function markScroll() {
  mark();
  const root = document.documentElement;
  if (!root.hasAttribute('data-scrolling')) root.setAttribute('data-scrolling', '');
  window.clearTimeout(scrollIdleTimer);
  scrollIdleTimer = window.setTimeout(() => root.removeAttribute('data-scrolling'), 200);
}

function install() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const opts: AddEventListenerOptions = { passive: true, capture: true };
  for (const type of ['pointerdown', 'pointermove', 'touchstart', 'touchmove', 'wheel', 'keydown']) {
    window.addEventListener(type, mark, opts);
  }
  window.addEventListener('scroll', markScroll, opts);
}

/** True while the user interacted recently or the player morph is running. */
export function isUiBusy(quietMs = 1200): boolean {
  install();
  if (typeof document !== 'undefined' && document.querySelector('[data-player-morphing]')) return true;
  return performance.now() - lastActivityMs < quietMs;
}

/** Resolves once the UI has been quiet for `quietMs` (or after `maxWaitMs`). */
export async function waitForUiQuiet(quietMs = 1200, maxWaitMs = 30000): Promise<void> {
  install();
  const start = performance.now();
  while (isUiBusy(quietMs) && performance.now() - start < maxWaitMs) {
    await new Promise((r) => setTimeout(r, 250));
  }
}

/** Yields to the browser so a long loop never blocks a frame; waits if the user is interacting. */
export async function yieldToUi(): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  if (isUiBusy(600)) await waitForUiQuiet(600, 15000);
}

install();
