/**
 * Extended M3U (.m3u / .m3u8) Playlist Exporter & Importer.
 *
 * Exports any Sounder Music playlist into a portable #EXTM3U file (using native Android SAF
 * "Save As" on Capacitor Android or browser download on web), and imports existing .m3u/.m3u8
 * playlists by intelligently matching file paths, filenames, and #EXTINF metadata against
 * tracks already present in the local library.
 */

import type { Track, UserPlaylist } from '../types/music';
import { isNativeAndroidApp, saveTextFileNative } from './nativeBridge';

function normalizeMatchText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\.(mp3|flac|wav|m4a|ogg|opus|aac|alac|wma)$/i, '')
    .replace(/^\s*\d{1,3}\s*[-._)]\s*/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractFilenameFromPathOrUri(pathOrUri: string): string {
  let decoded = pathOrUri.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep original if malformed percent-encoding
  }
  // Android SAF document URIs often contain ":" or "/" separators
  const normalized = decoded.replace(/\\/g, '/');
  const slashPart = normalized.slice(normalized.lastIndexOf('/') + 1);
  const colonPart = slashPart.includes(':')
    ? slashPart.slice(slashPart.lastIndexOf(':') + 1)
    : slashPart;
  return colonPart.trim();
}

function sanitizePlaylistFilename(name: string): string {
  const safe = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._ -]/g, '')
    .trim()
    .replace(/\s+/g, '_');
  return `${safe || 'sounder_playlist'}.m3u`;
}

export function serializePlaylistToM3u(playlist: UserPlaylist, tracks: Track[]): string {
  const lines: string[] = ['#EXTM3U', `#PLAYLIST:${playlist.name}`];

  for (const track of tracks) {
    const dur = Math.max(0, Math.round(track.durationSec || 0));
    const display = `${track.artist || 'Artista desconhecido'} - ${track.title || 'Faixa'}`;
    lines.push(`#EXTINF:${dur},${display}`);

    const ext = (track.formatLabel || 'mp3').toLowerCase();
    let pathLine = '';
    if (track.nativeUri) {
      const filePart = extractFilenameFromPathOrUri(track.nativeUri);
      if (filePart) {
        pathLine = track.folderName ? `${track.folderName}/${filePart}` : filePart;
      } else {
        pathLine = track.nativeUri;
      }
    } else {
      const cleanFile = `${track.artist} - ${track.title}.${ext}`.replace(/[<>:"|?*]/g, '');
      pathLine = track.folderName ? `${track.folderName}/${cleanFile}` : cleanFile;
    }
    lines.push(pathLine);
  }

  return `${lines.join('\n')}\n`;
}

export async function exportPlaylistAsM3u(
  playlist: UserPlaylist,
  tracks: Track[]
): Promise<{ saved: boolean; cancelled?: boolean; filename: string }> {
  const filename = sanitizePlaylistFilename(playlist.name);
  const content = serializePlaylistToM3u(playlist, tracks);

  if (isNativeAndroidApp()) {
    const nativeRes = await saveTextFileNative(filename, content, 'audio/x-mpegurl');
    if (nativeRes) {
      return {
        saved: nativeRes.saved,
        cancelled: nativeRes.cancelled,
        filename: nativeRes.filename || filename,
      };
    }
  }

  try {
    const blob = new Blob([content], { type: 'audio/x-mpegurl;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return { saved: true, filename };
  } catch {
    return { saved: false, filename };
  }
}

export interface M3uImportResult {
  playlistName: string;
  matchedTrackIds: string[];
  totalEntries: number;
  matchedCount: number;
  unmatchedCount: number;
}

interface ParsedM3uEntry {
  rawPath: string;
  extinfTitle?: string;
}

export function parseM3uAndMatchTracks(
  rawText: string,
  sourceFilename: string,
  libraryTracks: Track[]
): M3uImportResult {
  const cleanedText = rawText.replace(/^\uFEFF/, '');
  const rawLines = cleanedText.split(/\r?\n/);

  let playlistName = sourceFilename.replace(/\.(m3u8?|txt)$/i, '').trim() || 'Playlist Importada';
  const entries: ParsedM3uEntry[] = [];
  let pendingExtInf: string | undefined;

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#')) {
      if (line.toUpperCase().startsWith('#PLAYLIST:')) {
        const parsedName = line.slice('#PLAYLIST:'.length).trim();
        if (parsedName) playlistName = parsedName;
      } else if (line.toUpperCase().startsWith('#EXTINF:')) {
        const commaIdx = line.indexOf(',');
        if (commaIdx >= 0) {
          pendingExtInf = line.slice(commaIdx + 1).trim();
        }
      }
      continue;
    }

    entries.push({
      rawPath: line,
      extinfTitle: pendingExtInf,
    });
    pendingExtInf = undefined;
  }

  // Build fast lookup indexes over the user's current library
  const byExactUri = new Map<string, Track>();
  const byFileNameNorm = new Map<string, Track>();
  const byArtistTitleNorm = new Map<string, Track>();
  const byTitleNorm = new Map<string, Track[]>();

  for (const t of libraryTracks) {
    if (t.nativeUri) {
      byExactUri.set(t.nativeUri.trim(), t);
      const fname = extractFilenameFromPathOrUri(t.nativeUri);
      const normFname = normalizeMatchText(fname);
      if (normFname && !byFileNameNorm.has(normFname)) {
        byFileNameNorm.set(normFname, t);
      }
    }

    const normTitle = normalizeMatchText(t.title);
    const normArtist = normalizeMatchText(t.artist);
    if (normArtist && normTitle) {
      const pairKey = `${normArtist} ${normTitle}`;
      if (!byArtistTitleNorm.has(pairKey)) {
        byArtistTitleNorm.set(pairKey, t);
      }
    }
    if (normTitle) {
      const bucket = byTitleNorm.get(normTitle) ?? [];
      bucket.push(t);
      byTitleNorm.set(normTitle, bucket);
    }
  }

  const matchedTrackIds: string[] = [];
  const seenIds = new Set<string>();

  const pickMatch = (entry: ParsedM3uEntry): Track | undefined => {
    // 1. Exact native URI match
    const exact = byExactUri.get(entry.rawPath);
    if (exact) return exact;

    const entryFile = extractFilenameFromPathOrUri(entry.rawPath);
    const entryFileNorm = normalizeMatchText(entryFile);

    // 2. Exact filename match
    if (entryFileNorm) {
      const byFile = byFileNameNorm.get(entryFileNorm);
      if (byFile) return byFile;
      const byPairFromFile = byArtistTitleNorm.get(entryFileNorm);
      if (byPairFromFile) return byPairFromFile;
    }

    // 3. #EXTINF "Artist - Title" or "Title" match
    if (entry.extinfTitle) {
      const normInf = normalizeMatchText(entry.extinfTitle);
      if (normInf) {
        const byPair = byArtistTitleNorm.get(normInf);
        if (byPair) return byPair;
        const byFile = byFileNameNorm.get(normInf);
        if (byFile) return byFile;
      }

      const dashSplit = entry.extinfTitle.split(/\s+[-–—]\s+/);
      if (dashSplit.length >= 2) {
        const aNorm = normalizeMatchText(dashSplit[0]);
        const tNorm = normalizeMatchText(dashSplit.slice(1).join(' - '));
        if (aNorm && tNorm) {
          const direct = byArtistTitleNorm.get(`${aNorm} ${tNorm}`);
          if (direct) return direct;
          // Reverse order ("Title - Artist") fallback
          const reversed = byArtistTitleNorm.get(`${tNorm} ${aNorm}`);
          if (reversed) return reversed;
        }
        if (tNorm) {
          const candidates = byTitleNorm.get(tNorm);
          if (candidates && candidates.length > 0) {
            const artistMatch = candidates.find((c) =>
              normalizeMatchText(c.artist).includes(aNorm) || aNorm.includes(normalizeMatchText(c.artist))
            );
            return artistMatch ?? candidates[0];
          }
        }
      } else if (normInf) {
        const candidates = byTitleNorm.get(normInf);
        if (candidates && candidates.length > 0) return candidates[0];
      }
    }

    // 4. Filename split "Artist - Title" or title-only match
    if (entryFile) {
      const stem = entryFile.replace(/\.[^/.]+$/, '');
      const dashSplit = stem.split(/\s+[-–—]\s+/);
      if (dashSplit.length >= 2) {
        const aNorm = normalizeMatchText(dashSplit[0]);
        const tNorm = normalizeMatchText(dashSplit.slice(1).join(' - '));
        const direct = byArtistTitleNorm.get(`${aNorm} ${tNorm}`);
        if (direct) return direct;
        const candidates = byTitleNorm.get(tNorm);
        if (candidates && candidates.length > 0) return candidates[0];
      }
      if (entryFileNorm) {
        const candidates = byTitleNorm.get(entryFileNorm);
        if (candidates && candidates.length > 0) return candidates[0];
      }
    }

    return undefined;
  };

  for (const entry of entries) {
    const match = pickMatch(entry);
    if (match && !seenIds.has(match.id)) {
      seenIds.add(match.id);
      matchedTrackIds.push(match.id);
    }
  }

  return {
    playlistName,
    matchedTrackIds,
    totalEntries: entries.length,
    matchedCount: matchedTrackIds.length,
    unmatchedCount: Math.max(0, entries.length - matchedTrackIds.length),
  };
}
