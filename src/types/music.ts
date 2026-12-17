export type SynthStyle = 'lofi' | 'synthwave' | 'house' | 'nujazz' | 'mpb' | 'ambient';

export type TimelineFilter = 'Hoje' | 'Ontem' | 'Tudo';

export type DiaryMood = 'Nostálgico' | 'Calmo' | 'Melancólico' | 'Energético';

export type StatsSectionTab =
  | 'Início'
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
  | { type: 'stats-overview'; initialTab?: StatsSectionTab }
  | {
      type: 'library';
      initialTab?: 'Músicas' | 'Álbuns' | 'Artistas' | 'Playlist' | 'Gêneros';
      genreFilter?: string;
    }
  | { type: 'playlist-detail'; playlistId: string }
  | { type: 'dynamic-playlist-detail'; dynamicPlaylistId: string }
  | { type: 'search'; initialQuery?: string }
  | { type: 'player' }
  | { type: 'equalizer' }
  | { type: 'lyrics'; trackId: string }
  | { type: 'track-stats'; trackId: string }
  | { type: 'album-detail'; albumId: string }
  | { type: 'artist-detail'; artistId: string }
  | { type: 'compatibility' }
  | { type: 'compatibility-result'; comparisonId: string }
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
  repeticao: number;
  humor: number;
  energia: number;
  dancabilidade: number;
  descoberta: number;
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
  releaseYear: number;
  coverUrl: string;
  accentColor: string;
  plays: number;
  addedAtIso: string;
  lastPlayedIso?: string;
  liked: boolean;
  likedAtIso?: string;
  skipCount?: number;
  nativeUri?: string;
  audioProfile: AudioProfile;
  lyrics: LyricLine[];
  folderName?: string;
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

export interface CompatibilityRecord {
  id: string;
  userInitial: string;
  peerInitial: string;
  label: string;
  peerName: string;
  methodLabel: string;
  scorePct: number;
  verdict: string;
  categories: Array<{ label: string; pct: number; color: string }>;
  sharedTags: string[];
  insights: string[];
}

export interface AppSettings {
  foldersCount: number;
  autoUpdate: boolean;
  fadeSeconds: 0 | 3 | 6;
  replayGain: boolean;
  theme?: 'dark' | 'light';
  hapticsEnabled?: boolean;
}
