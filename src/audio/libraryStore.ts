const DB_NAME = 'sounder_music_audio_db_v1';
const STORE_NAME = 'audio_files';
const STATE_STORE_NAME = 'library_state';

let dbPromise: Promise<IDBDatabase> | null = null;

function getAudioDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
        if (!db.objectStoreNames.contains(STATE_STORE_NAME)) {
          db.createObjectStore(STATE_STORE_NAME);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
    });
  }
  return dbPromise;
}

export async function saveAudioBlob(trackId: string, blob: Blob): Promise<void> {
  try {
    const db = await getAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(blob, trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Graceful fallback if IndexedDB is restricted
  }
}

export async function loadAudioBlob(trackId: string): Promise<Blob | null> {
  try {
    const db = await getAudioDb();
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(trackId);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteAudioBlob(trackId: string): Promise<void> {
  try {
    const db = await getAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

/** False when the library was not saved (full storage, for example). The last saved copy stays. */
export async function saveLibraryStateToDb<T>(state: T): Promise<boolean> {
  try {
    const db = await getAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STATE_STORE_NAME, 'readwrite');
      tx.objectStore(STATE_STORE_NAME).put(state, 'main');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      // A full disk aborts the transaction without an error event
      tx.onabort = () => reject(tx.error);
    });
    return true;
  } catch {
    // The connection may be the broken part: the next save opens a new one
    dbPromise = null;
    return false;
  }
}

/**
 * Null means nothing was ever saved. When the saved library can't be read it throws instead, so it
 * is never mistaken for a new user and replaced with an empty one.
 */
export async function loadLibraryStateFromDb<T>(): Promise<T | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      const db = await getAudioDb();
      return await new Promise<T | null>((resolve, reject) => {
        const tx = db.transaction(STATE_STORE_NAME, 'readonly');
        const req = tx.objectStore(STATE_STORE_NAME).get('main');
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
        req.onerror = () => reject(req.error);
        tx.onabort = () => reject(tx.error);
      });
    } catch (error) {
      dbPromise = null;
      if (attempt === 3) throw error;
      await new Promise((r) => window.setTimeout(r, attempt * 400));
    }
  }
}

export async function saveCoverColorsToDb(
  entries: Record<string, [number, number, number]>
): Promise<void> {
  try {
    const db = await getAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STATE_STORE_NAME, 'readwrite');
      tx.objectStore(STATE_STORE_NAME).put(entries, 'cover_colors_v1');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Graceful fallback
  }
}

export async function loadCoverColorsFromDb(): Promise<Record<string, [number, number, number]> | null> {
  try {
    const db = await getAudioDb();
    return await new Promise<Record<string, [number, number, number]> | null>((resolve, reject) => {
      const tx = db.transaction(STATE_STORE_NAME, 'readonly');
      const req = tx.objectStore(STATE_STORE_NAME).get('cover_colors_v1');
      req.onsuccess = () =>
        resolve((req.result as Record<string, [number, number, number]> | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}
