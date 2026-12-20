export type SynthStyle = 'lofi' | 'synthwave' | 'house' | 'nujazz' | 'mpb' | 'ambient';

/** Timeline: this week and last week (Mon–Sun, starting over every Monday) or every week combined */
export type TimelineFilter = 'Semana' | 'SemanaPassada' | 'Tudo';

export type DiaryMood = 'Nostálgico' | 'Calmo' | 'Melancólico' | 'Energético';

export type StatsSectionTab =
  | 'Início'
  | 'Calendário'
  | 'Radar'
  | 'Coeficiente'
  | 'Horário de Pico'
  | 'Década'
  | 'Ranking'
  | 'Impressão';

export interface EqualizerState {
  enabled: boolean;
  presetId: string;
  bands: [number, number, number, number, number]; // 60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz (-12..+12 dB)
  bassBoost: number; // 0..100
  trebleBoost: number; // 0..100
  preampDb: number; // -6..+6
}

export type AppScreen =
  | { type: 'onboarding' }
  | { type: 'home' }
  | { type: 'stats-overview'; initialTab?: StatsSectionTab; initialDateKey?: string }
  | {
      type: 'library';
      initialTab?: 'Músicas' | 'Álbuns' | 'Artistas' | 'Pastas' | 'Playlist' | 'Gêneros';
      genreFilter?: string;
    }
  | { type: 'playlist-detail'; playlistId: string }
  | { type: 'dynamic-playlist-detail'; dynamicPlaylistId: string }
  | {
      type: 'smart-playlist';
      title: string;
      subtitle: string;
      trackIds: string[];
      accentGradient?: string;
    }
  | { type: 'search'; initialQuery?: string }
  | { type: 'player' }
  | { type: 'equalizer' }
  | { type: 'lyrics'; trackId: string }
  | { type: 'track-stats'; trackId: string }
  | { type: 'album-detail'; albumId: string }
  | { type: 'artist-detail'; artistId: string }
  | { type: 'profile'; initialTab?: 'Histórico' | 'Diário' | 'Memórias' }
  | { type: 'settings' };

export interface UserPlaylist {
  id: string;
  name: string;
  trackIds: string[];
  createdAtLabel: string;
  description?: string;
  coverUrl?: string;
  reasonText?: string;
  savedFromDynamicId?: string;
  savedAtIso?: string;
  isHouseSuggestion?: boolean;
}

export interface LyricWord {
  timeSec: number;
  endSec?: number;
  endTimeSec?: number;
  text: string;
}

export interface LyricLine {
  timeSec: number;
  text: string;
  translation?: string;
  words?: LyricWord[];
}

export interface AudioProfile {
  energia: number;
  alegria: number;
  melancolia: number;
  dancabilidade: number;
  atmosfera: number;
  humor?: number;
  repeticao?: number;
  descoberta?: number;
}

export interface SynthRecipe {
  style: SynthStyle;
  chords: number[][];
  bass: number[];
  melody: (number | null)[];
  cutoffHz: number;
  swing: number;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  album: string;
  albumId: string;
  genre: string;
  durationSec: number;
  bpm: number;
  formatLabel: string;
  qualityLine: string;
  sampleRateHz?: number;
  bitDepth?: number;
  channels?: number;
  bitrateKbps?: number;
  releaseYear: number;
  trackNumber?: number;
  coverUrl: string;
  accentColor: string;
  plays: number;
  /** Number of sessions listened to completion (>= 80% of duration) */
  completedPlays?: number;
  /** Number of sessions listened roughly halfway (35%–79% of duration) */
  halfPlays?: number;
  /** Number of sessions skipped early (< 35% of duration) */
  skipCount?: number;
  addedAtIso: string;
  lastPlayedIso?: string;
  liked: boolean;
  likedAtIso?: string;
  nativeUri?: string;
  audioProfile: AudioProfile;
  lyrics: LyricLine[];
  folderName?: string;
  metadataEnriched?: boolean;
  synthRecipe?: SynthRecipe;
  localObjectUrl?: string;
}

export interface ListeningEvent {
  id: string;
  trackId: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  year: number;
  durationSec: number;
  listenedSec: number;
  playedAtIso: string;
  skipped?: boolean;
}

export interface DerivedAlbum {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  year: number;
  coverUrl: string;
  trackIds: string[];
  totalPlays: number;
  totalDurationSec: number;
}

export interface DerivedArtist {
  id: string;
  name: string;
  avatarUrl: string;
  primaryGenre: string;
  trackIds: string[];
  albumIds: string[];
  totalPlays: number;
}

export interface DiaryEntry {
  id: string;
  trackId: string;
  trackTitle: string;
  timestampLabel: string;
  createdAtLabel: string;
  mood: DiaryMood;
  note: string;
  privateOnly: boolean;
}

export interface AppSettings {
  foldersCount: number;
  autoUpdate: boolean;
  /** Crossfade duration in seconds (0 = disabled, 2, 4, 6, 8) */
  fadeSeconds: 0 | 2 | 4 | 6 | 8;
  /** Seamless gapless playback between consecutive tracks (default: true) */
  gaplessPlayback?: boolean;
  /** Bypass WebView resampling/compression for Hi-Res / Lossless via native Direct PCM & USB DAC Bit-Perfect (default: true) */
  hiResDirectMode?: boolean;
  /** Automatically resume playback when Bluetooth/wired headphones connect (default: false) */
  autoPlayOnBluetoothConnect?: boolean;
  replayGain: boolean;
  theme?: 'dark' | 'light';
  /** Tactile haptic feedback across buttons, gestures, and menus (default: true) */
  hapticsEnabled?: boolean;
  /** App interface language ('pt' = Português, 'en' = English) */
  language?: 'pt' | 'en';
  /** Minimum percentage of track duration required to count as a real play (default: 90) */
  playCountThresholdPct?: number;
  /** Folder names hidden/blacklisted from the library (e.g. WhatsApp Audio, Recordings, Ringtones) */
  ignoredFolders?: string[];
  /** Optional minimum audio duration in seconds to show in library (0 = disabled, e.g. 15, 30, 60) */
  minTrackDurationSec?: number;
  /** File formats hidden from the library (e.g. ['opus']); see audio/trackFormat.ts */
  excludedFormats?: string[];
  /** Watch the imported folders and add new songs automatically (default: true) */
  autoRescanFolders?: boolean;
  /** Save edited tags into the audio files too (FLAC / MP3; default: true) */
  writeTagsToFiles?: boolean;
  /** Now Playing artwork corners: 'square' | 'soft' (default) | 'round' */
  playerCoverShape?: 'square' | 'soft' | 'round';
  /** Now Playing background: blurred 'artwork' (default), color 'gradient', or 'solid' color */
  playerBackground?: 'artwork' | 'gradient' | 'solid';
  /** Progress bar: 'thin', 'regular' (default), 'thick' or animated 'wave' */
  playerTimeline?: 'thin' | 'regular' | 'thick' | 'wave';
}
