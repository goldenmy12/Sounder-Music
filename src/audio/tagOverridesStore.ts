/**
 * Offline IndexedDB store for manual Track Tag & Cover overrides.
 *
 * Ensures user-edited metadata (Title, Artist, Album, Year, Genre, Cover)
 * persists permanently in IndexedDB (`sounder_tag_overrides_v1`) and automatically
 * re-applies on startup and even after re-scanning folders.
 */

import type { Track } from '../types/music';
import { slugifyId } from '../data/musicData';

export interface ManualTagOverride {
  overrideKey: string;
  trackId: string;
  nativeUri?: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  releaseYear: number;
  coverUrl?: string;
  updatedAtIso: string;
}

const DB_NAME = 'sounder_tag_overrides_v1';
const DB_VERSION = 1;
const STORE_NAME = 'overrides';

let dbPromise: Promise<IDBDatabase> | null = null;
const memoryOverrides = new Map<string, ManualTagOverride>();

export function getOverrideKeyForTrack(track: { id: string; nativeUri?: string }): string {
  return track.nativeUri ? `uri::${track.nativeUri}` : `id::${track.id}`;
}

function openOverridesDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'overrideKey' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

export async function saveManualTagOverride(override: ManualTagOverride): Promise<void> {
  memoryOverrides.set(override.overrideKey, override);
  try {
    const db = await openOverridesDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(override);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Keep in-memory override even if IDB quota is restricted
  }
}

export async function loadAllManualTagOverrides(): Promise<Map<string, ManualTagOverride>> {
  try {
    const db = await openOverridesDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          const rec = cursor.value as ManualTagOverride;
          if (rec?.overrideKey) {
            memoryOverrides.set(rec.overrideKey, rec);
          }
          cursor.continue();
        } else {
          resolve();
        }
      };
      req.onerror = () => resolve();
    });
  } catch {
    // Graceful offline fallback
  }
  return memoryOverrides;
}

export function applyManualOverrideIfPresent(track: Track): Track {
  const byUri = track.nativeUri ? memoryOverrides.get(`uri::${track.nativeUri}`) : undefined;
  const byId = memoryOverrides.get(`id::${track.id}`);
  const ov = byUri ?? byId;
  if (!ov) return track;

  return {
    ...track,
    title: ov.title || track.title,
    artist: ov.artist || track.artist,
    artistId: slugifyId('art', ov.artist || track.artist),
    album: ov.album || track.album,
    albumId: slugifyId('alb', `${ov.artist || track.artist}-${ov.album || track.album}`),
    genre: ov.genre || track.genre,
    releaseYear: ov.releaseYear >= 1900 ? ov.releaseYear : track.releaseYear,
    coverUrl: ov.coverUrl !== undefined ? ov.coverUrl : track.coverUrl,
  };
}
