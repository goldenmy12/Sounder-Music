/**
 * Sounder's voice: short, warm lines that react to the moment and to how the person listens.
 * Everything is local and deterministic per day, so a line doesn't flicker between renders.
 * Copy stays gender-neutral in Portuguese.
 */

type Tr = (pt: string, en: string) => string;

export interface DailyLineInput {
  now?: Date;
  todayPlays: number;
  streakDays: number;
  /** Title of the song played most lately, if any */
  obsessedTitle?: string | null;
}

/** Same day → same pick: a small hash of the date chooses between variants */
function daySeed(d: Date): number {
  const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return h;
}

function pick<T>(items: T[], seed: number): T {
  return items[seed % items.length];
}

/** One line for the Home, under the streak: changes with the hour, the weekday and the day's listening */
export function pickDailyLine(input: DailyLineInput, tr: Tr): string {
  const now = input.now ?? new Date();
  const h = now.getHours();
  const wd = now.getDay(); // 0 = Sunday
  const seed = daySeed(now);
  const n = input.todayPlays;
  const songs = (count: number) =>
    count === 1 ? tr('1 música', '1 song') : tr(`${count} músicas`, `${count} songs`);

  if (h < 5) {
    return n > 0
      ? tr(`Madrugada com trilha sonora: ${songs(n)} hoje.`, `Late night with a soundtrack: ${songs(n)} today.`)
      : tr('Madrugada pede uma música baixinha.', 'Late nights call for something quiet.');
  }
  if (n === 0) {
    if (h < 11) return pick([
      tr('Começa o dia com qual música?', 'Which song starts your day?'),
      tr('O dia ainda está em silêncio. Bora mudar isso?', 'The day is still quiet. Shall we change that?'),
    ], seed);
    if (wd === 5 && h >= 18) return tr('Sexta à noite e nada tocando ainda?', 'Friday night and nothing playing yet?');
    return pick([
      tr('Ainda nada hoje. Que tal a primeira?', 'Nothing yet today. How about the first one?'),
      tr('Seus fones estão esperando.', 'Your headphones are waiting.'),
    ], seed);
  }
  if (n >= 40) return tr(`${songs(n)} hoje. Que dia!`, `${songs(n)} today. What a day!`);
  if (input.streakDays >= 30 && seed % 3 === 0) {
    return tr(`${input.streakDays} dias seguidos. A música já é parte da rotina.`, `${input.streakDays} days in a row. Music is part of the routine now.`);
  }
  if (input.streakDays >= 7 && seed % 3 === 1) {
    return tr(`${input.streakDays} dias seguidos. Isso já virou hábito.`, `${input.streakDays} days in a row. That's a habit now.`);
  }
  if (input.obsessedTitle && seed % 3 === 2) {
    return tr(`${songs(n)} hoje, e "${input.obsessedTitle}" não sai da cabeça.`, `${songs(n)} today, and "${input.obsessedTitle}" is stuck in your head.`);
  }
  if (wd === 5 && h >= 18) return tr(`Sexta à noite, ${songs(n)} até agora.`, `Friday night, ${songs(n)} so far.`);
  if ((wd === 0 || wd === 6) && h < 13) return tr(`Fim de semana sem pressa: ${songs(n)} hoje.`, `Slow weekend: ${songs(n)} today.`);
  if (h >= 22) return tr(`${songs(n)} hoje. Fechando o dia em boa companhia.`, `${songs(n)} today. Ending the day in good company.`);
  return tr(`${songs(n)} hoje.`, `${songs(n)} today.`);
}

export interface ListenerProfileInput {
  totalPlays: number;
  peakHour: number | null;
  avgRepeatsPerTrack: number;
  avgPlaysPerActiveDay: number;
  newTracksLast7d: number;
  uniqueArtistsPlayed: number;
  /** Label like "1990s" or "Anos 90" */
  favoriteEra: string;
}

export interface ListenerProfile {
  id: 'night' | 'morning' | 'loyal' | 'explorer' | 'time-traveler' | 'all-day' | 'curious';
  name: string;
  line: string;
}

function eraStartYear(label: string): number | null {
  const four = label.match(/(19|20)\d0/);
  if (four) return Number(four[0]);
  const two = label.match(/\b(\d)0\b/);
  if (two) {
    const d = Number(two[1]) * 10;
    return d >= 30 ? 1900 + d : 2000 + d;
  }
  return null;
}

/** A name for how the person listens, from the strongest trait in their stats */
export function pickListenerProfile(s: ListenerProfileInput, tr: Tr): ListenerProfile | null {
  if (s.totalPlays < 10) return null;
  const era = eraStartYear(s.favoriteEra);
  const candidates: Array<{ score: number; profile: ListenerProfile }> = [];

  if (s.peakHour != null && (s.peakHour >= 22 || s.peakHour < 4)) {
    candidates.push({ score: 3, profile: {
      id: 'night',
      name: tr('Alma noturna', 'Night owl'),
      line: tr('Suas melhores músicas tocam quando o resto do mundo dorme.', 'Your best songs play while the rest of the world sleeps.'),
    } });
  }
  if (s.peakHour != null && s.peakHour >= 5 && s.peakHour < 10) {
    candidates.push({ score: 3, profile: {
      id: 'morning',
      name: tr('Ritmo da manhã', 'Morning rhythm'),
      line: tr('O dia só começa depois da primeira música.', 'The day only starts after the first song.'),
    } });
  }
  if (s.avgRepeatsPerTrack >= 4) {
    candidates.push({ score: 2 + Math.min(2, s.avgRepeatsPerTrack / 6), profile: {
      id: 'loyal',
      name: tr('Coração fiel', 'Loyal heart'),
      line: tr('Quando uma música te pega, ela toca de novo. E de novo.', 'When a song gets you, it plays again. And again.'),
    } });
  }
  if (s.newTracksLast7d >= 15 || (s.uniqueArtistsPlayed >= 40 && s.avgRepeatsPerTrack < 2.5)) {
    candidates.push({ score: 2.5 + Math.min(1.5, s.newTracksLast7d / 30), profile: {
      id: 'explorer',
      name: tr('Espírito explorador', 'Explorer spirit'),
      line: tr('Sempre tem um artista novo esperando a vez.', 'There is always a new artist waiting for a turn.'),
    } });
  }
  if (era != null && era < 1990) {
    candidates.push({ score: 2.4, profile: {
      id: 'time-traveler',
      name: tr('Viajante do tempo', 'Time traveler'),
      line: tr(`Os anos ${String(era).slice(2)} soam melhor nos seus fones.`, `The '${String(era).slice(2)}s sound best in your headphones.`),
    } });
  }
  if (s.avgPlaysPerActiveDay >= 35) {
    candidates.push({ score: 2.2 + Math.min(1.5, s.avgPlaysPerActiveDay / 60), profile: {
      id: 'all-day',
      name: tr('Trilha o dia todo', 'Soundtrack all day'),
      line: tr('Do café ao travesseiro, sempre tem algo tocando.', 'From coffee to pillow, something is always playing.'),
    } });
  }

  if (candidates.length === 0) {
    return {
      id: 'curious',
      name: tr('Ouvido curioso', 'Curious ear'),
      line: tr('Um pouco de tudo, do seu jeito.', 'A bit of everything, your way.'),
    };
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].profile;
}
