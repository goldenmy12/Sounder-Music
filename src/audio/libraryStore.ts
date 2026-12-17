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

export async function loadAllAudioBlobs(): Promise<Map<string, Blob>> {
  const result = new Map<string, Blob>();
  try {
    const db = await getAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          result.set(String(cursor.key), cursor.value as Blob);
          cursor.continue();
        } else {
          resolve();
        }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  } catch {
    // Ignore storage error
  }
  return result;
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

export async function saveLibraryStateToDb<T>(state: T): Promise<void> {
  try {
    const db = await getAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STATE_STORE_NAME, 'readwrite');
      tx.objectStore(STATE_STORE_NAME).put(state, 'main');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Graceful fallback
  }
}

export async function loadLibraryStateFromDb<T>(): Promise<T | null> {
  try {
    const db = await getAudioDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STATE_STORE_NAME, 'readonly');
      const req = tx.objectStore(STATE_STORE_NAME).get('main');
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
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
