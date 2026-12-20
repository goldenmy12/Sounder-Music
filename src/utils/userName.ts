import { useSyncExternalStore } from 'react';

/** The name the user asked to be called (optional; the app only greets with it) */
const KEY = 'sounder_user_name_v1';
const listeners = new Set<() => void>();

function read(): string {
  try {
    return (window.localStorage.getItem(KEY) || '').trim();
  } catch {
    return '';
  }
}

let current = typeof window === 'undefined' ? '' : read();

export function setUserName(name: string): void {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 24);
  current = clean;
  try {
    if (clean) window.localStorage.setItem(KEY, clean);
    else window.localStorage.removeItem(KEY);
  } catch {
    // the greeting just stays generic
  }
  listeners.forEach((l) => l());
}

export function getUserName(): string {
  return current;
}

export function useUserName(): string {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => ''
  );
}
