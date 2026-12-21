/** What the Rewind says. One voice for the page and the share card. */
import type { RewindData, RewindPersonality, RewindTraits } from '../../analytics/rewindEngine';
import type { DayPart } from '../../analytics/rewindArchive';
import type { TrackMoodTag } from '../../audio/moodAnalyzer';

export type Tr = (pt: string, en: string) => string;

const MONTHS_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const monthName = (month: number, isEn: boolean) => (isEn ? MONTHS_EN : MONTHS_PT)[month];

/** "2026" or "novembro": the name printed on the tape */
export function periodName(data: RewindData, isEn: boolean): string {
  return data.month === null ? String(data.year) : monthName(data.month, isEn);
}

export const MOOD_NAMES: Record<TrackMoodTag, [string, string]> = {
  Energético: ['energético', 'energetic'],
  Melancólico: ['melancólico', 'melancholic'],
  Calmo: ['calmo', 'calm'],
  Nostálgico: ['nostálgico', 'nostalgic'],
  Focado: ['focado', 'focused'],
};

export const MOOD_LINES: Record<TrackMoodTag, [string, string]> = {
  Energético: [
    'Volume lá em cima e pouca paciência para o silêncio.',
    'Volume up, and not much patience for silence.',
  ],
  Melancólico: [
    'Você não foge de música triste. Puxa uma cadeira e senta do lado dela.',
    'You don’t run from a sad song. You pull up a chair next to it.',
  ],
  Calmo: [
    'Enquanto tudo corria, o seu fone andava devagar.',
    'While everything rushed, your headphones took it slow.',
  ],
  Nostálgico: ['Metade era play, metade era lembrança.', 'Half of it was play, half was memory.'],
  Focado: [
    'Música que faz companhia sem pedir licença nem atenção.',
    'Music that keeps you company without asking for attention.',
  ],
};

export const PART_NAMES: Record<DayPart, { name: [string, string]; hours: [string, string] }> = {
  dawn: { name: ['madrugada', 'late night'], hours: ['0h às 6h', '12 to 6 am'] },
  morning: { name: ['manhã', 'morning'], hours: ['6h às 12h', '6 am to 12'] },
  afternoon: { name: ['tarde', 'afternoon'], hours: ['12h às 18h', '12 to 6 pm'] },
  night: { name: ['noite', 'evening'], hours: ['18h à meia-noite', '6 pm to 12'] },
};

const PART_LINES: Record<DayPart, Record<TrackMoodTag, [string, string]>> = {
  dawn: {
    Energético: ['Todo mundo dormindo e você no refrão.', 'Everyone asleep, and you at the chorus.'],
    Melancólico: ['Hora em que as tristes soam mais verdadeiras.', 'The hour when sad songs sound truest.'],
    Calmo: ['Baixinho, para não acordar a casa.', 'Low, so the house stays asleep.'],
    Nostálgico: ['Insônia com gosto de outra época.', 'Sleepless, somewhere in another decade.'],
    Focado: ['Só você, a tela e a música.', 'Just you, a screen and the music.'],
  },
  morning: {
    Energético: ['Seu café vinha com bateria.', 'Your coffee came with drums.'],
    Melancólico: ['Você acordava sem pressa de ficar feliz.', 'You woke up in no rush to be cheerful.'],
    Calmo: ['O dia começava em volume baixo.', 'The day started at low volume.'],
    Nostálgico: ['Você acordava alguns anos atrás.', 'You woke up a few years back.'],
    Focado: ['Fone no ouvido, dia em ordem.', 'Headphones on, day in order.'],
  },
  afternoon: {
    Energético: ['O empurrão que faltava depois do almoço.', 'The push you needed after lunch.'],
    Melancólico: ['Janela, luz de tarde e um pouco de drama.', 'A window, afternoon light, a little drama.'],
    Calmo: ['Uma pausa no meio do barulho.', 'A pause in the middle of the noise.'],
    Nostálgico: ['Tarde de sol com som de antigamente.', 'Sunny afternoons that sounded like back then.'],
    Focado: ['Trilha de quem tinha coisa para terminar.', 'A soundtrack for getting things done.'],
  },
  night: {
    Energético: ['A noite pedia volume, e você dava.', 'The night asked for volume, and got it.'],
    Melancólico: ['Era quando as letras faziam mais sentido.', 'That’s when the lyrics made the most sense.'],
    Calmo: ['O dia ia baixando junto com a música.', 'The day faded out along with the music.'],
    Nostálgico: ['Luz apagada, memória acesa.', 'Lights off, memory on.'],
    Focado: ['A última faixa ficava sempre para depois.', 'The last song was never really the last.'],
  },
};

export function partLine(part: DayPart, mood: TrackMoodTag | null, tr: Tr): string {
  const [pt, en] = PART_LINES[part][mood ?? 'Focado'];
  return tr(pt, en);
}

export const PERSONALITIES: Record<RewindPersonality, { name: [string, string]; line: [string, string] }> = {
  devoted: {
    name: ['Presença fiel', 'The loyal one'],
    line: [
      'Quando você gosta, fica. O mundo lança música toda sexta e você volta para quem já conhece o seu gosto.',
      'When you like someone, you stay. New music comes out every Friday and you go back to who already gets you.',
    ],
  },
  explorer: {
    name: ['Faro para o novo', 'The scout'],
    line: [
      'Repetir é exceção. Você entra numa música sem saber o final, e gosta assim.',
      'Repeats are the exception. You walk into songs without knowing how they end, and that’s the point.',
    ],
  },
  nightOwl: {
    name: ['Turno da noite', 'The night shift'],
    line: [
      'A sua melhor hora começa quando os outros apagam a luz.',
      'Your best hour starts when everyone else turns off the light.',
    ],
  },
  replay: {
    name: ['Só mais uma vez', 'One more time'],
    line: [
      'Você não ouve uma música. Você mora nela até decorar a respiração de quem canta.',
      'You don’t listen to a song. You move in until you know where the singer breathes.',
    ],
  },
  eclectic: {
    name: ['Sem prateleira', 'No fixed shelf'],
    line: [
      'Quem tentar adivinhar a sua próxima música vai errar. Ainda bem.',
      'Anyone trying to guess your next song will get it wrong. Good.',
    ],
  },
};

export const TRAIT_NAMES: Record<keyof RewindTraits, [string, string]> = {
  consistencia: ['constância', 'consistency'],
  repeticao: ['repetição', 'repetition'],
  exploracao: ['exploração', 'exploration'],
  diversidade: ['diversidade', 'diversity'],
  imersao: ['imersão', 'immersion'],
};

/** How much of the library the period went through */
export function coefficientLine(value: number, tr: Tr): string {
  if (value >= 66)
    return tr('Você passou por quase tudo que tem guardado.', 'You went through nearly everything you keep.');
  if (value >= 30)
    return tr(
      'Metade curiosidade, metade porto seguro: você sai para explorar e sabe voltar.',
      'Half curiosity, half safe harbor: you wander off and know the way back.'
    );
  return tr(
    'Tem muita música sua aí esperando a primeira chance.',
    'Plenty of your music is still waiting for its first chance.'
  );
}

/** Length of cassette tape that much music takes, at the standard 4.76 cm per second */
export function tapeLength(minutes: number, isEn: boolean): string {
  const meters = minutes * 60 * 0.0476;
  const locale = isEn ? 'en-US' : 'pt-BR';
  return meters >= 1000
    ? `${(meters / 1000).toLocaleString(locale, { maximumFractionDigits: 1 })} km`
    : `${Math.round(meters).toLocaleString(locale)} m`;
}
