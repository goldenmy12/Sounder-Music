import { useSyncExternalStore } from 'react';

/** Same condition as the CSS `land:` variant: a phone held sideways (wide but short). */
export const LANDSCAPE_PHONE_QUERY = '(orientation: landscape) and (max-height: 600px)';

let mq: MediaQueryList | null = null;
const getMq = () => {
  if (!mq && typeof window !== 'undefined') mq = window.matchMedia(LANDSCAPE_PHONE_QUERY);
  return mq;
};

const subscribe = (cb: () => void) => {
  const m = getMq();
  if (!m) return () => {};
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};

export function useIsLandscapePhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => getMq()?.matches ?? false,
    () => false
  );
}