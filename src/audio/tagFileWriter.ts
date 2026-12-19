import type { Track } from '../types/music';
import { writeAudioTagsNative, type WriteAudioTagsResult } from './nativeBridge';

/**
 * Queue that saves edited tags into the audio files (native, FLAC + MP3). Edits always live in
 * the app (tagOverridesStore); this makes them permanent in the file too.
 *
 * The song that is playing is written only once playback moves on: rewriting a file can shift
 * its audio (when the new tag is bigger) under the decoder that is reading it.
 */

interface PendingWrite {
  trackId: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  year: number;
  coverDataUrl?: string;
  quiet?: boolean;
}

export interface TagWriteCallbacks {
  /** Id of the track being played right now (its write waits). */
  getPlayingTrackId: () => string | null;
  onResult: (trackId: string, result: WriteAudioTagsResult | null, quiet: boolean) => void;
}

const pending = new Map<string, PendingWrite>();
let running = false;
let callbacks: TagWriteCallbacks | null = null;

export function configureTagFileWriter(cb: TagWriteCallbacks) {
  callbacks = cb;
}

/** Queues a file write with the track's current tags (a later edit replaces an earlier one). */
export function queueTagFileWrite(track: Track, opts: { coverDataUrl?: string; quiet?: boolean } = {}) {
  if (!track.nativeUri) return;
  const prev = pending.get(track.id);
  pending.set(track.id, {
    trackId: track.id,
    uri: track.nativeUri,
    title: track.title,
    artist: track.artist,
    album: track.album,
    genre: track.genre,
    year: track.releaseYear >= 1000 ? track.releaseYear : 0,
    coverDataUrl: opts.coverDataUrl ?? prev?.coverDataUrl,
    quiet: Boolean(opts.quiet) && (prev ? Boolean(prev.quiet) : true),
  });
  void drain();
}

/** Call when the playing track changes: writes that were waiting on it can go now. */
export function flushTagFileWrites() {
  void drain();
}

async function drain() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const playing = callbacks?.getPlayingTrackId() ?? null;
      const next = [...pending.values()].find((p) => p.trackId !== playing);
      if (!next) break;
      pending.delete(next.trackId);
      let result: WriteAudioTagsResult | null = null;
      try {
        result = await writeAudioTagsNative({
          uri: next.uri,
          title: next.title,
          artist: next.artist,
          album: next.album,
          genre: next.genre,
          year: next.year,
          coverDataUrl: next.coverDataUrl,
        });
      } catch {
        result = null;
      }
      callbacks?.onResult(next.trackId, result, Boolean(next.quiet));
    }
  } finally {
    running = false;
  }
}
