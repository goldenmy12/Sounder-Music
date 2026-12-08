import type { DiaryEntry, ListeningEvent, Track } from '../types/music';

function makeShowcaseCoverSvg(title: string, c1: string, c2: string): string {
  const safe = title.replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="${c2}"/>
      </linearGradient>
    </defs>
    <rect width="400" height="400" fill="url(#g)"/>
    <circle cx="310" cy="95" r="95" fill="rgba(255,255,255,0.12)"/>
    <circle cx="95" cy="315" r="110" fill="rgba(0,0,0,0.18)"/>
    <text x="28" y="348" font-family="system-ui,sans-serif" font-size="28" font-weight="700" fill="rgba(255,255,255,0.9)">${safe}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function makeDemoTrack(input: {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  releaseYear: number;
  trackNumber: number;
  durationSec: number;
  coverLabel: string;
  c1: string;
  c2: string;
  accentColor: string;
  addedAtIso: string;
  energy?: number;
  moodValence?: number;
}): Track {
  return {
    id: input.id,
    title: input.title,
    artist: input.artist,
    artistId: `demo-art-${input.artist.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    album: input.album,
    albumId: `demo-alb-${input.album.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    genre: input.genre,
    releaseYear: input.releaseYear,
    trackNumber: input.trackNumber,
    durationSec: input.durationSec,
    bpm: 112,
    formatLabel: 'FLAC',
    qualityLine: 'FLAC · 24-bit · 96kHz',
    coverUrl: makeShowcaseCoverSvg(input.coverLabel, input.c1, input.c2),
    accentColor: input.accentColor,
    plays: 0,
    liked: true,
    addedAtIso: input.addedAtIso,
    audioProfile: {
      repeticao: 78,
      humor: Math.round((input.moodValence ?? 0.65) * 100),
      energia: Math.round((input.energy ?? 0.72) * 100),
      dancabilidade: 74,
      descoberta: 66,
    },
    lyrics: [],
  };
}

const CURATED_SHOWCASE_TRACKS: Track[] = [
  makeDemoTrack({
    id: 'demo-trk-1',
    title: 'Midnight Telemetry',
    artist: 'Luna & The Echoes',
    album: 'Neon Horizons',
    genre: 'Synthpop',
    releaseYear: 2023,
    trackNumber: 1,
    durationSec: 234,
    coverLabel: 'NEON HORIZONS',
    c1: '#6D28D9',
    c2: '#EC4899',
    accentColor: '#7C6CF6',
    addedAtIso: '2026-10-01T12:00:00.000Z',
    energy: 0.84,
    moodValence: 0.72,
  }),
  makeDemoTrack({
    id: 'demo-trk-2',
    title: 'Velvet Rain',
    artist: 'Caio Nogueira',
    album: 'Cidade Submersa',
    genre: 'MPB',
    releaseYear: 2018,
    trackNumber: 3,
    durationSec: 212,
    coverLabel: 'CIDADE SUBMERSA',
    c1: '#0F766E',
    c2: '#3B82F6',
    accentColor: '#5EE0B5',
    addedAtIso: '2026-10-03T12:00:00.000Z',
    energy: 0.54,
    moodValence: 0.48,
  }),
  makeDemoTrack({
    id: 'demo-trk-3',
    title: 'Solaris Drive',
    artist: 'Klara Vance',
    album: 'Analog Dreams',
    genre: 'Dream Pop',
    releaseYear: 2014,
    trackNumber: 2,
    durationSec: 248,
    coverLabel: 'ANALOG DREAMS',
    c1: '#7C3AED',
    c2: '#2563EB',
    accentColor: '#8B7CFF',
    addedAtIso: '2026-10-05T12:00:00.000Z',
    energy: 0.66,
    moodValence: 0.61,
  }),
  makeDemoTrack({
    id: 'demo-trk-4',
    title: 'Starlight Cassette',
    artist: 'The Arcade Choir',
    album: '1984 Sessions',
    genre: 'New Wave',
    releaseYear: 1984,
    trackNumber: 4,
    durationSec: 261,
    coverLabel: '1984 SESSIONS',
    c1: '#BE185D',
    c2: '#F59E0B',
    accentColor: '#F472B6',
    addedAtIso: '2026-10-06T12:00:00.000Z',
    energy: 0.78,
    moodValence: 0.75,
  }),
  makeDemoTrack({
    id: 'demo-trk-5',
    title: 'Golden Groove',
    artist: 'Banda Atlântica',
    album: 'Maré Alta',
    genre: 'Soul',
    releaseYear: 1979,
    trackNumber: 1,
    durationSec: 229,
    coverLabel: 'MARÉ ALTA',
    c1: '#B45309',
    c2: '#DC2626',
    accentColor: '#F59E0B',
    addedAtIso: '2026-10-07T12:00:00.000Z',
    energy: 0.71,
    moodValence: 0.82,
  }),
  makeDemoTrack({
    id: 'demo-trk-6',
    title: 'Glass Corridor',
    artist: 'Moriarty Club',
    album: 'Static Youth',
    genre: 'Indie Rock',
    releaseYear: 2007,
    trackNumber: 5,
    durationSec: 198,
    coverLabel: 'STATIC YOUTH',
    c1: '#1D4ED8',
    c2: '#06B6D4',
    accentColor: '#38BDF8',
    addedAtIso: '2026-10-09T12:00:00.000Z',
    energy: 0.86,
    moodValence: 0.58,
  }),
  makeDemoTrack({
    id: 'demo-trk-7',
    title: 'Nightline Express',
    artist: 'Sora Takahashi',
    album: 'Tokyo Rain',
    genre: 'Jazz Fusion',
    releaseYear: 1996,
    trackNumber: 2,
    durationSec: 274,
    coverLabel: 'TOKYO RAIN',
    c1: '#4338CA',
    c2: '#10B981',
    accentColor: '#34D399',
    addedAtIso: '2026-10-12T12:00:00.000Z',
    energy: 0.62,
    moodValence: 0.69,
  }),
  makeDemoTrack({
    id: 'demo-trk-8',
    title: 'Afterglow Pulse',
    artist: 'Luna & The Echoes',
    album: 'Neon Horizons',
    genre: 'Eletrônica',
    releaseYear: 2024,
    trackNumber: 6,
    durationSec: 205,
    coverLabel: 'AFTERGLOW',
    c1: '#9333EA',
    c2: '#F43F5E',
    accentColor: '#A855F7',
    addedAtIso: '2026-11-28T18:00:00.000Z',
    energy: 0.89,
    moodValence: 0.74,
  }),
  makeDemoTrack({
    id: 'demo-trk-9',
    title: 'Paper Lanterns',
    artist: 'Nako & Sato',
    album: 'Quiet Hours',
    genre: 'Lo-Fi',
    releaseYear: 2021,
    trackNumber: 1,
    durationSec: 176,
    coverLabel: 'QUIET HOURS',
    c1: '#0E7490',
    c2: '#6366F1',
    accentColor: '#22D3EE',
    addedAtIso: '2026-11-30T14:00:00.000Z',
    energy: 0.39,
    moodValence: 0.55,
  }),
  makeDemoTrack({
    id: 'demo-trk-10',
    title: 'Echoes of Lisbon',
    artist: 'Caio Nogueira',
    album: 'Cidade Submersa',
    genre: 'Indie Folk',
    releaseYear: 2019,
    trackNumber: 7,
    durationSec: 221,
    coverLabel: 'LISBON ECHOES',
    c1: '#047857',
    c2: '#7C3AED',
    accentColor: '#5EE0B5',
    addedAtIso: '2026-12-01T10:00:00.000Z',
    energy: 0.51,
    moodValence: 0.63,
  }),
];

export interface DemoShowcaseBundle {
  tracks: Track[];
  events: ListeningEvent[];
  diaryEntries: DiaryEntry[];
}

export function buildDemoShowcaseData(realTracks: Track[]): DemoShowcaseBundle {
  const basePool: Track[] = [];
  const usedIds = new Set<string>();

  for (const t of realTracks.slice(0, 14)) {
    usedIds.add(t.id);
    basePool.push({ ...t });
  }

  for (const dt of CURATED_SHOWCASE_TRACKS) {
    if (!usedIds.has(dt.id)) {
      basePool.push({ ...dt });
    }
  }

  const now = new Date();
  const currentHour = now.getHours();
  const events: ListeningEvent[] = [];
  const playCounts = new Map<string, number>();
  const lastPlayedMap = new Map<string, string>();

  let seed = 42091;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const pickTrackIndex = (poolLen: number): number => {
    const r = nextRand();
    if (r < 0.22) return 0;
    if (r < 0.38 && poolLen > 1) return 1;
    if (r < 0.50 && poolLen > 2) return 2;
    if (r < 0.66 && poolLen > 5) return 3 + Math.floor(nextRand() * Math.min(3, poolLen - 3));
    return Math.floor(nextRand() * poolLen);
  };

  // 32 consecutive days ending today -> 32-day fire streak
  const TOTAL_DAYS = 32;
  const eveningPeakHours = [21, 22, 22, 22, 23, 20, 19, 15, 14, 10, 9];

  let eventIdx = 0;
  for (let dayOffset = TOTAL_DAYS - 1; dayOffset >= 0; dayOffset--) {
    const dayDate = new Date(now);
    dayDate.setDate(now.getDate() - dayOffset);

    const playsThisDay =
      dayOffset === 0
        ? 26
        : dayOffset === 1
        ? 38
        : 36 + Math.floor(nextRand() * 24);

    for (let i = 0; i < playsThisDay; i++) {
      const trk = basePool[pickTrackIndex(basePool.length)];
      let hour = eveningPeakHours[Math.floor(nextRand() * eveningPeakHours.length)];
      if (dayOffset === 0) {
        const maxH = Math.max(1, currentHour);
        hour = i < 10 ? maxH : Math.floor(nextRand() * (maxH + 1));
      }
      const minute = Math.floor(nextRand() * 58);
      const evDate = new Date(
        dayDate.getFullYear(),
        dayDate.getMonth(),
        dayDate.getDate(),
        hour,
        minute,
        Math.floor(nextRand() * 50)
      );
      if (evDate.getTime() > now.getTime()) {
        evDate.setTime(now.getTime() - (i + 1) * 180_000);
      }

      const iso = evDate.toISOString();
      events.push({
        id: `demo-ev-${dayOffset}-${eventIdx++}`,
        trackId: trk.id,
        title: trk.title,
        artist: trk.artist,
        album: trk.album,
        genre: trk.genre,
        year: trk.releaseYear || 2020,
        durationSec: trk.durationSec,
        listenedSec: trk.durationSec,
        playedAtIso: iso,
      });

      playCounts.set(trk.id, (playCounts.get(trk.id) ?? 0) + 1);
      const prevLast = lastPlayedMap.get(trk.id);
      if (!prevLast || iso > prevLast) {
        lastPlayedMap.set(trk.id, iso);
      }
    }
  }

  events.sort((a, b) => Date.parse(b.playedAtIso) - Date.parse(a.playedAtIso));

  const tracks: Track[] = basePool.map((t, idx) => ({
    ...t,
    plays: playCounts.get(t.id) ?? Math.max(4, 20 - idx),
    completedPlays: playCounts.get(t.id) ?? Math.max(4, 20 - idx),
    liked: idx < 6 ? true : t.liked,
    lastPlayedIso: lastPlayedMap.get(t.id) ?? now.toISOString(),
  }));

  const top0 = tracks[0];
  const top1 = tracks[1] ?? top0;
  const top2 = tracks[2] ?? top0;

  const diaryEntries: DiaryEntry[] = [
    {
      id: 'demo-diary-1',
      trackId: top0.id,
      trackTitle: top0.title,
      timestampLabel: '01:42 - Refrão',
      createdAtLabel: 'Hoje - 22h',
      mood: 'Energético',
      note: 'Essa virada de sintetizador no fone à noite continua imbatível.',
      privateOnly: true,
    },
    {
      id: 'demo-diary-2',
      trackId: top1.id,
      trackTitle: top1.title,
      timestampLabel: '00:55 - Ponte',
      createdAtLabel: 'Ontem - 21h',
      mood: 'Nostálgico',
      note: 'Trilha perfeita para voltar para casa olhando as luzes da cidade.',
      privateOnly: true,
    },
    {
      id: 'demo-diary-3',
      trackId: top2.id,
      trackTitle: top2.title,
      timestampLabel: '02:18 - Solo',
      createdAtLabel: 'Há 3 dias - 20h',
      mood: 'Calmo',
      note: '32 dias seguidos ouvindo todo dia sem falhar — virou ritual.',
      privateOnly: true,
    },
  ];

  return { tracks, events, diaryEntries };
}
