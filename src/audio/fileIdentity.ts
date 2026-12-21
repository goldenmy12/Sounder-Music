import type { Track } from '../types/music';

const FOLDER_PICKER_AUTHORITY = 'com.android.externalstorage.documents';

/**
 * The same file has two addresses on Android: content://… when it came from the folder picker and
 * file:///storage/… when it came from a folder path. Both give the same key here ("primary:Music/x.flac").
 * SounderNativePlugin.scanKey does the same on the native side.
 */
export function fileKey(uri: string): string {
  try {
    if (uri.startsWith('file://')) {
      const path = decodeURIComponent(uri.slice('file://'.length));
      const internal = path.match(/^\/storage\/emulated\/0\/(.+)$/);
      if (internal) return `primary:${internal[1]}`;
      const card = path.match(/^\/storage\/([^/]+)\/(.+)$/);
      return card ? `${card[1]}:${card[2]}` : uri;
    }
    if (uri.startsWith(`content://${FOLDER_PICKER_AUTHORITY}/`)) {
      const at = uri.lastIndexOf('/document/');
      if (at >= 0) return decodeURIComponent(uri.slice(at + '/document/'.length));
    }
  } catch {
    // Badly encoded address: compare it as it is
  }
  return uri;
}

/**
 * Removes file:// copies of songs the library already has through the folder picker (that one can
 * also save tags). Copies that were played, liked or put in a playlist stay.
 */
export function dropRepeatedFiles(tracks: Track[], usedIds: ReadonlySet<string>): Track[] {
  const picked = new Set<string>();
  for (const t of tracks) if (t.nativeUri?.startsWith('content://')) picked.add(fileKey(t.nativeUri));
  if (picked.size === 0) return tracks;
  const kept = tracks.filter(
    (t) =>
      !t.nativeUri?.startsWith('file://') ||
      t.liked ||
      t.plays > 0 ||
      usedIds.has(t.id) ||
      !picked.has(fileKey(t.nativeUri))
  );
  return kept.length === tracks.length ? tracks : kept;
}
