import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { animate, AnimatePresence, motion, useInView } from 'motion/react';
import { Calendar, Info, X } from 'lucide-react';
import type {
  DecadeBarItem,
  ImpressionLevel,
  TagCloudItem,
} from '../analytics/statsEngine';
import { classifyTrackMoodAndProfile } from '../audio/moodAnalyzer';
import { MarqueeText } from './MarqueeText';
import { ActiveIndicator } from './ui/SounderUi';
import { triggerHaptic } from '../utils/haptics';
import { toLocalDateKey } from '../data/musicData';
import { startOfWeekMonday, weekdayCountsForWeek } from '../analytics/statsEngine';
import { useBackHandler } from '../hooks/useBackHandler';
import { useI18n } from '../i18n/translations';
import type { AudioProfile, ListeningEvent, TimelineFilter, Track } from '../types/music';

const STAT_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
const STAT_VIEWPORT = { once: true, amount: 0.22 } as const;

type ChartExplainKey =
  | 'timeline'
  | 'coefficient'
  | 'peakHour'
  | 'radar'
  | 'decade'
  | 'tagCloud'
  | 'impression'
  | 'distribution';

interface ChartExplainCopy {
  titlePt: string;
  titleEn: string;
  meaningPt: string;
  meaningEn: string;
  howPt: string;
  howEn: string;
}

const CHART_EXPLANATIONS: Record<ChartExplainKey, ChartExplainCopy> = {
  timeline: {
    titlePt: 'Linha do Tempo',
    titleEn: 'Timeline',
    meaningPt:
      'Mostra o ritmo de reproduções ao longo dos dias da semana, ajudando a identificar seus dias mais musicais.',
    meaningEn:
      'Shows your playback volume across the days of the week so you can spot your most musical days.',
    howPt:
      'Cada barra soma as reproduções de um dia (Seg a Dom). Esta semana e Semana passada recomeçam toda segunda-feira, então uma semana nunca soma na seguinte; Desde sempre junta todas as semanas. Em Datas você vê a semana de qualquer dia, e tocar numa barra mostra o total exato.',
    howEn:
      'Each bar counts the plays of one day (Mon–Sun). This week and Last week start over every Monday, so a week never adds into the next; All time combines every week. Dates shows the week of any day, and tapping a bar shows the exact count.',
  },
  coefficient: {
    titlePt: 'Coeficiente Musical',
    titleEn: 'Musical Coefficient',
    meaningPt:
      'Resume a amplitude da sua escuta em um índice de 0 a 100, medindo o quanto da sua biblioteca você realmente explora.',
    meaningEn:
      'Summarizes your listening breadth from 0 to 100, measuring how much of your library you actively explore.',
    howPt:
      'Os 3 anéis concêntricos representam a proporção de faixas (coral), álbuns (verde) e artistas (prata) únicos ouvidos frente ao total da sua biblioteca. Quanto mais completos os anéis, maior o coeficiente.',
    howEn:
      'The 3 concentric rings track unique songs (coral), albums (teal), and artists (silver) played relative to your library size. Fuller rings produce a higher score.',
  },
  peakHour: {
    titlePt: 'Horário de Pico',
    titleEn: 'Peak Hour',
    meaningPt:
      'Revela em quais horas do dia (00h–23h) você mais escuta música e qual é o seu turno dominante.',
    meaningEn:
      'Reveals which hours of the day (00h–23h) you listen the most and your dominant listening window.',
    howPt:
      'Cada raio no relógio 24h cresce conforme o volume de plays naquela hora e muda de cor do prata (calmo) ao coral/vermelho (pico). Toque em qualquer hora para inspecionar os detalhes.',
    howEn:
      'Each spoke on the 24-hour clock grows with play volume and shifts from silver (calm) to coral/red (peak). Tap any hour to inspect exact counts.',
  },
  radar: {
    titlePt: 'Radar Musical',
    titleEn: 'Musical Radar',
    meaningPt:
      'Mapeia a identidade sonora e emocional do som em cinco dimensões: Energia, Alegria, Melancolia, Dançabilidade e Atmosfera.',
    meaningEn:
      'Maps the sonic and emotional signature across five dimensions: Energy, Joy, Melancholy, Danceability, and Atmosphere.',
    howPt:
      'Combina gênero, análise de áudio (BPM e brilho), ano e letras para revelar na hora se uma faixa, álbum ou artista pende para um clima alegre, energético ou melancólico.',
    howEn:
      'Combines genre, audio analysis (BPM and brightness), era, and lyrics to show right away whether a song, album, or artist leans upbeat, energetic, or melancholic.',
  },
  decade: {
    titlePt: 'Música por Década',
    titleEn: 'Music by Decade',
    meaningPt:
      'Mostra quais décadas musicais dominam suas sessões — dos clássicos aos lançamentos recentes.',
    meaningEn:
      'Shows which musical decades dominate your listening sessions — from classics to modern releases.',
    howPt:
      'Agrupa as faixas reproduzidas pelo ano de lançamento nos metadados (ex: 80s, 90s, 2000s, 2010s, 2020s) e calcula a participação de cada época. Toque em uma barra para ver as músicas mais tocadas dessa década.',
    howEn:
      'Groups played tracks by release year metadata (e.g., 80s, 90s, 2000s, 2010s, 2020s) and plots each era’s share. Tap any bar to view top played songs from that decade.',
  },
  tagCloud: {
    titlePt: 'Nuvem de Etiquetas',
    titleEn: 'Genre Cloud',
    meaningPt:
      'Destaca visualmente os gêneros musicais mais presentes na sua biblioteca e nas suas escutas.',
    meaningEn:
      'Visually highlights the music genres most prominent across your library and listening history.',
    howPt:
      'Gêneros equivalentes (independente de maiúsculas/minúsculas) são unificados automaticamente. O tamanho e o destaque da palavra crescem com a frequência; toque em qualquer gênero para filtrar sua biblioteca.',
    howEn:
      'Equivalent genres (case-insensitive) are merged automatically. Larger, brighter labels reflect higher listening frequency; tap any genre to filter your library.',
  },
  impression: {
    titlePt: 'Impressão Musical',
    titleEn: 'Musical Impression',
    meaningPt:
      'Traduz seus hábitos reais de escuta em cinco comportamentos: Consistência, Exploração, Diversidade, Imersão e Repetição.',
    meaningEn:
      'Translates your real listening habits into five behaviors: Consistency, Exploration, Diversity, Immersion, and Replay Rate.',
    howPt:
      'Mede sua frequência de dias ativos, quantas faixas novas explora, variedade de artistas e gêneros, taxa de faixas ouvidas até o fim e o quanto repete suas favoritas.',
    howEn:
      'Measures your active-day consistency, new-track exploration, artist and genre variety, full-track completion rate, and how often you replay favorites.',
  },
  distribution: {
    titlePt: 'Distribuição de Escuta',
    titleEn: 'Listening Distribution',
    meaningPt:
      'Mostra como suas reproduções se dividem proporcionalmente entre as faixas mais ouvidas deste álbum ou artista.',
    meaningEn:
      'Shows how your plays are proportionally split among the most-played tracks of this album or artist.',
    howPt:
      'Cada segmento do anel corresponde à fatia percentual de plays de uma faixa ou grupo. Toque em qualquer fatia ou linha abaixo para isolar a porcentagem exata e o número estimado de plays.',
    howEn:
      'Each arc represents the percentage share of plays for a track or group. Tap any arc or row below to inspect its exact share and play count.',
  },
};

function ChartExplainModal({
  open,
  chartKey,
  customTitle,
  onClose,
}: {
  open: boolean;
  chartKey: ChartExplainKey;
  customTitle?: string;
  onClose: () => void;
}) {
  const { tr } = useI18n();
  useBackHandler(open, onClose);
  const copy = CHART_EXPLANATIONS[chartKey];
  const heading = customTitle || tr(copy.titlePt, copy.titleEn);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          key="stat-info-modal"
          className="fixed inset-0 z-[90] flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="modal-backdrop-blur absolute inset-0"
          />
          <motion.div
            initial={{ scale: 0.96, y: 10 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: STAT_EASE }}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 liquid-glass liquid-glass-modal w-full max-w-[360px] rounded-3xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span className="liquid-glass-surface w-8 h-8 rounded-full flex items-center justify-center cover-accent-icon shrink-0">
                  <Info className="w-4 h-4" />
                </span>
                <MarqueeText
                  as="h4"
                  text={heading}
                  className="text-base font-semibold text-white min-w-0 flex-1"
                />
              </div>
              <button
                type="button"
                onClick={onClose}
                className="liquid-glass-surface w-8 h-8 rounded-full flex items-center justify-center cover-accent-icon shrink-0"
                aria-label={tr('Fechar explicação', 'Close explanation')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="liquid-glass-surface rounded-2xl p-3.5 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-200">
                  {tr('O que significa', 'What it means')}
                </p>
                <p className="text-xs text-[#D8D9E8] leading-relaxed">
                  {tr(copy.meaningPt, copy.meaningEn)}
                </p>
              </div>

              <div className="liquid-glass-surface rounded-2xl p-3.5 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5EE0B5]">
                  {tr('Como funciona', 'How it works')}
                </p>
                <p className="text-xs text-[#D8D9E8] leading-relaxed">
                  {tr(copy.howPt, copy.howEn)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 rounded-full mono-cta text-xs font-semibold transition-colors"
            >
              {tr('Entendi', 'Got it')}
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

function ChartExplainTitle({
  title,
  chartKey,
  onOpen,
}: {
  title: string;
  chartKey: ChartExplainKey;
  onOpen: () => void;
}) {
  const { tr } = useI18n();
  const copy = CHART_EXPLANATIONS[chartKey];
  return (
    <button
      type="button"
      onClick={onOpen}
      className="inline-flex items-center gap-1.5 text-left group focus:outline-none"
      aria-label={tr(
        `Explicar gráfico ${copy.titlePt}`,
        `Explain ${copy.titleEn} chart`
      )}
    >
      <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2] group-hover:text-white transition-colors">
        {title}
      </h3>
      <span className="liquid-glass-surface w-4 h-4 rounded-full flex items-center justify-center cover-accent-icon transition-colors shrink-0">
        <Info className="w-2.5 h-2.5" />
      </span>
    </button>
  );
}

/**
 * Haptics for the stats animations: one soft tap when a chart finishes drawing. Shared throttle,
 * so scrolling through several charts never turns into a continuous buzz.
 */
let lastStatHapticAt = 0;
export function statRevealHaptic(kind: 'light' | 'selection' = 'light') {
  const now = performance.now();
  if (now - lastStatHapticAt < 420) return;
  lastStatHapticAt = now;
  triggerHaptic(kind);
}

/** Soft tap once a chart's entrance animation has played (after it scrolls into view). */
function useRevealHaptic(inView: boolean, delayMs = 780) {
  useEffect(() => {
    if (!inView) return;
    const id = window.setTimeout(() => statRevealHaptic('light'), delayMs);
    return () => window.clearTimeout(id);
  }, [inView, delayMs]);
}

export function AnimatedNumber({
  value,
  decimals = 0,
  duration = 0.72,
  padZero = 0,
  haptic = false,
}: {
  value: number;
  decimals?: number;
  duration?: number;
  padZero?: number;
  /** Tick while counting (a few light pulses) and tap when it lands: for hero numbers */
  haptic?: boolean;
}) {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(spanRef, { once: true, amount: 0.3 });
  const prevValueRef = useRef(0);

  const formatNum = (n: number) =>
    decimals > 0
      ? n.toFixed(decimals)
      : padZero > 0
        ? String(Math.round(n)).padStart(padZero, '0')
        : String(Math.round(n));

  useEffect(() => {
    if (!inView) return;
    const el = spanRef.current;
    if (!el) return;
    const from = prevValueRef.current;
    const span = Math.abs(value - from);
    // Up to 7 ticks spread over the count, only when the number really moves
    const tickEvery = haptic && span >= 3 ? span / Math.min(7, span) : 0;
    let lastTick = from;
    const controls = animate(from, value, {
      duration,
      ease: STAT_EASE,
      onUpdate: (latest) => {
        el.textContent = formatNum(latest);
        if (tickEvery > 0 && Math.abs(latest - lastTick) >= tickEvery) {
          lastTick = latest;
          triggerHaptic('selection');
        }
      },
      onComplete: () => {
        if (haptic && span > 0) statRevealHaptic('light');
      },
    });
    prevValueRef.current = value;
    return () => controls.stop();
  }, [inView, value, duration, decimals, padZero, haptic]);

  return <span ref={spanRef}>{formatNum(0)}</span>;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function lerpRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): string {
  const k = clamp01(t);
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `rgb(${r}, ${g}, ${bl})`;
}

/**
 * Quantity-responsive monochrome silver/white intensity scale (theme-aware):
 * Dark mode: subtle graphite silver -> bright crisp white
 * Light mode: soft slate -> deep charcoal ink
 */
export function getPurpleShadeByIntensity(intensity: number): string {
  const t = clamp01(intensity);
  const isLight =
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light';
  const stops: Array<[number, [number, number, number]]> = isLight
    ? [
        [0, [156, 160, 172]], // cool mid-silver
        [0.45, [104, 108, 120]], // slate graphite
        [0.75, [56, 58, 68]], // deep graphite
        [1, [18, 18, 24]], // crisp charcoal black
      ]
    : [
        [0, [118, 122, 134]], // subtle neutral silver
        [0.45, [168, 172, 184]], // clean brushed silver
        [0.75, [216, 218, 226]], // bright silver
        [1, [246, 246, 250]], // crisp pure white
      ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [p0, c0] = stops[i];
    const [p1, c1] = stops[i + 1];
    if (t >= p0 && t <= p1) {
      return lerpRgb(c0, c1, (t - p0) / (p1 - p0));
    }
  }
  return lerpRgb(stops[stops.length - 1][1], stops[stops.length - 1][1], 1);
}

/**
 * Thermal peak-hour gradient (zero purple):
 * Low listening (0) -> cool silver
 * Growing intensity -> bright silver -> warm amber -> warm coral -> hot red (#E5353B)
 */
function getPeakThermalColor(heat: number): string {
  const t = clamp01(heat);
  const stops: Array<[number, [number, number, number]]> = [
    [0, [138, 142, 154]], // cool silver
    [0.28, [202, 206, 216]], // bright silver
    [0.54, [244, 168, 114]], // warm amber
    [0.78, [242, 107, 86]], // warm coral-orange
    [1, [229, 53, 59]], // #E5353B hot red
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [p0, c0] = stops[i];
    const [p1, c1] = stops[i + 1];
    if (t >= p0 && t <= p1) {
      return lerpRgb(c0, c1, (t - p0) / (p1 - p0));
    }
  }
  return 'rgb(229, 53, 59)';
}

type InsightTone =
  | 'curiosity'
  | 'energy'
  | 'night'
  | 'morning'
  | 'afternoon'
  | 'nostalgia'
  | 'focus'
  | 'modern';

function resolveMomentTone(phrase: string): InsightTone {
  const norm = phrase
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (/(curiosidade|descoberta|explorac|passeio|novidade|viajante)/.test(norm)) {
    return 'curiosity';
  }
  if (/(pulsa|energi|aquecimento|intens|batida|acelerad|viciante)/.test(norm)) {
    return 'energy';
  }
  if (/(madrugada|noturn|noite|silencios)/.test(norm)) {
    return 'night';
  }
  if (/(cafe|matinal|manha)/.test(norm)) {
    return 'morning';
  }
  if (/(tarde|produtiv|vespertin)/.test(norm)) {
    return 'afternoon';
  }
  if (/(apego|retorno|contemplativ|nostalgi|vintage|memoria|mergulho|afetiv|classicos)/.test(norm)) {
    return 'nostalgia';
  }
  if (/(sintonizado|agora|contemporan|modern|2020|linha do tempo|relogio)/.test(norm)) {
    return 'modern';
  }
  return 'focus';
}

function formatInsightBody(body: string, keyPrefix: string) {
  const tokenRegex =
    /("[^"]+"|\bAnos\s+(?:60|70|80|90|2000|2010|2020)\b|\b(?:Nostálgico|Noturno|Introspectivo|Explorador|Energético|Calmo|Focado|Matinal|Vespertino|Melancólico)\b|\b\d+(?:[.,]\d+)?(?:%|x|h\b|min\b)?|\b(?:músicas?|faixas?|álbu(?:m|ns)|artistas?)\b)/gi;
  const parts = body.split(tokenRegex);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('"') && part.endsWith('"')) {
      return (
        <strong key={`${keyPrefix}-${idx}`} className="font-semibold text-white">
          {part}
        </strong>
      );
    }
    if (/^Anos\s+/i.test(part)) {
      return (
        <strong key={`${keyPrefix}-${idx}`} className="font-bold insight-tone-modern">
          {part}
        </strong>
      );
    }
    if (
      /^(?:Nostálgico|Noturno|Introspectivo|Explorador|Energético|Calmo|Focado|Matinal|Vespertino|Melancólico)$/i.test(
        part
      )
    ) {
      const inlineTone = resolveMomentTone(part);
      return (
        <strong key={`${keyPrefix}-${idx}`} className={`font-bold insight-tone-${inlineTone}`}>
          {part}
        </strong>
      );
    }
    if (/^\d/.test(part)) {
      return (
        <strong key={`${keyPrefix}-${idx}`} className="font-semibold text-white">
          {part}
        </strong>
      );
    }
    if (/^(?:músicas?|faixas?|álbu(?:m|ns)|artistas?)$/i.test(part)) {
      return (
        <strong key={`${keyPrefix}-${idx}`} className="font-semibold text-zinc-200">
          {part}
        </strong>
      );
    }
    return <span key={`${keyPrefix}-${idx}`}>{part}</span>;
  });
}

function splitInsightLead(text: string): {
  lead: string | null;
  rest: string;
  tone: InsightTone | null;
} {
  const colonIdx = text.indexOf(':');
  if (colonIdx > 2 && colonIdx <= 60) {
    const lead = text.slice(0, colonIdx + 1);
    const rest = text.slice(colonIdx + 1);
    return { lead, rest, tone: resolveMomentTone(lead) };
  }
  const dashIdx = text.indexOf(' — ');
  if (dashIdx > 3 && dashIdx <= 54) {
    const lead = text.slice(0, dashIdx);
    const rest = text.slice(dashIdx);
    return { lead, rest, tone: resolveMomentTone(lead) };
  }
  return { lead: null, rest: text, tone: null };
}

export function InsightCallout({ text }: { text: string }) {
  const { lead, rest, tone } = splitInsightLead(text);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.985 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={STAT_VIEWPORT}
      transition={{ duration: 0.42, delay: 0.08, ease: STAT_EASE }}
      className="ui-card rounded-[22px] px-4 py-3.5 overflow-hidden will-change-transform"
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={text}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -5 }}
          transition={{ duration: 0.24, ease: STAT_EASE }}
          className="flex items-start gap-3 will-change-transform"
        >
          <motion.span
            initial={{ scale: 0.82, opacity: 0.6 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.28, ease: STAT_EASE }}
            className="shrink-0 mt-0.5 inline-flex"
          >
            <Info
              className={`w-4 h-4 ${tone ? `insight-tone-${tone}` : 'text-white'}`}
            />
          </motion.span>
          <p className="text-xs leading-relaxed text-[#A6A7BD]">
            {lead && tone ? (
              <>
                <strong className={`font-bold insight-tone-${tone}`}>{lead}</strong>
                {formatInsightBody(rest, 'body')}
              </>
            ) : (
              formatInsightBody(text, 'full')
            )}
          </p>
        </motion.div>
      </AnimatePresence>
    </motion.div>
  );
}

/* ============================================================================
 * 1. TIMELINE BAR CHART (Seg..Dom: esta semana, semana passada, a semana de uma data ou
 *    desde sempre). The weekly views start over every Monday, so a week never adds into the next.
 * ============================================================================ */
interface TimelineBarChartProps {
  timelineByFilter: Record<TimelineFilter, Array<{ day: string; value: number }>>;
  externalFilter?: TimelineFilter;
  events?: ListeningEvent[];
}

const TIMELINE_TABS: TimelineFilter[] = ['Semana', 'SemanaPassada', 'Tudo'];
const TIMELINE_MONTHS_PT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const TIMELINE_MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function mondayIndex(d: Date): number {
  const jsDay = d.getDay();
  return jsDay === 0 ? 6 : jsDay - 1;
}

/** Smallest round step (1, 2, 2.5, 4, 5 × 10ⁿ, whole numbers only) that is at least `raw` */
function niceTickStep(raw: number): number {
  const target = Math.max(1, raw);
  const pow = Math.pow(10, Math.floor(Math.log10(target)));
  for (const m of [1, 2, 2.5, 4, 5, 10]) {
    const step = m * pow;
    if (step >= target && Number.isInteger(step)) return step;
  }
  return 10 * pow;
}

export function TimelineBarChart({
  timelineByFilter,
  externalFilter,
  events = [],
}: TimelineBarChartProps) {
  const { tr, isEn } = useI18n();
  const pillScope = useId();
  const [filter, setFilter] = useState<TimelineFilter>(externalFilter ?? 'Semana');
  const [customDateKey, setCustomDateKey] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [explainOpen, setExplainOpen] = useState(false);

  useEffect(() => {
    if (externalFilter) {
      setFilter(externalFilter);
      setCustomDateKey(null);
      setSelectedDay(null);
    }
  }, [externalFilter]);

  const todayKey = toLocalDateKey(new Date());
  const baseLabels = useMemo(() => timelineByFilter.Semana.map((d) => d.day), [timelineByFilter]);

  // Week on screen: this one, the previous one or the week of the picked date (null = all weeks)
  const weekStart = useMemo(() => {
    if (customDateKey) {
      const picked = new Date(`${customDateKey}T12:00:00`);
      if (!Number.isNaN(picked.getTime())) return startOfWeekMonday(picked);
    }
    if (filter === 'Tudo') return null;
    const start = startOfWeekMonday(new Date());
    if (filter === 'SemanaPassada') start.setDate(start.getDate() - 7);
    return start;
    // todayKey: a new week starts on Monday without the component remounting
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customDateKey, filter, todayKey]);

  const data = useMemo(() => {
    if (customDateKey && weekStart) {
      return weekdayCountsForWeek(events, weekStart).map((d, idx) => ({
        day: baseLabels[idx] ?? d.day,
        value: d.value,
      }));
    }
    return timelineByFilter[filter] ?? timelineByFilter.Tudo;
  }, [customDateKey, weekStart, events, baseLabels, timelineByFilter, filter]);

  // Today (and the days still to come) when the current week is on screen
  const currentWeekStartMs = startOfWeekMonday(new Date()).getTime();
  const showsCurrentWeek = weekStart !== null && weekStart.getTime() === currentWeekStartMs;
  const todayIdx = mondayIndex(new Date());

  const rangeLabel = useMemo(() => {
    if (!weekStart) return tr('Todas as semanas somadas', 'Every week combined');
    const end = new Date(weekStart);
    end.setDate(end.getDate() + 6);
    const months = isEn ? TIMELINE_MONTHS_EN : TIMELINE_MONTHS_PT;
    const startText =
      weekStart.getMonth() === end.getMonth()
        ? `${weekStart.getDate()}`
        : `${weekStart.getDate()} ${months[weekStart.getMonth()]}`;
    return `${startText} – ${end.getDate()} ${months[end.getMonth()]}`;
  }, [weekStart, isEn, tr]);

  const totalPlays = data.reduce((sum, d) => sum + d.value, 0);

  const rawMax = Math.max(...data.map((d) => d.value), 0);
  // Five evenly spaced lines, so each label sits on its own line: 0, s, 2s, 3s, 4s with a round step
  const tickStep = niceTickStep(Math.max(rawMax, 8) / 4);
  const scaleMax = tickStep * 4;
  const yTicks = [4, 3, 2, 1, 0].map((i) => i * tickStep);

  const sectionRef = useRef<HTMLElement | null>(null);
  const inView = useInView(sectionRef, { once: true, amount: 0.22 });
  useRevealHaptic(inView);

  return (
    <motion.section
      ref={sectionRef}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={STAT_VIEWPORT}
      transition={{ duration: 0.48, ease: STAT_EASE }}
      className="space-y-4"
    >
      <div className="flex items-center justify-between">
        <ChartExplainTitle
          title={tr('LINHA DO TEMPO', 'TIMELINE')}
          chartKey="timeline"
          onOpen={() => setExplainOpen(true)}
        />
        <ChartExplainModal
          open={explainOpen}
          chartKey="timeline"
          onClose={() => setExplainOpen(false)}
        />
        <AnimatePresence mode="wait">
          {selectedDay && (
            <motion.span
              key={selectedDay}
              initial={{ opacity: 0, y: -4, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.96 }}
              transition={{ duration: 0.2, ease: STAT_EASE }}
              className="font-mono text-xs text-white tabular-nums"
            >
              {selectedDay}: {data.find((d) => d.day === selectedDay)?.value ?? 0}{' '}
              {tr('reprod.', 'plays')}
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
        {TIMELINE_TABS.map((tab) => {
          const active = !customDateKey && filter === tab;
          const label =
            tab === 'Semana'
              ? tr('Esta semana', 'This week')
              : tab === 'SemanaPassada'
                ? tr('Semana passada', 'Last week')
                : tr('Desde sempre', 'All time');
          return (
            <motion.button
              key={tab}
              type="button"
              whileTap={{ scale: 0.93 }}
              onClick={() => {
                setCustomDateKey(null);
                setFilter(tab);
                setSelectedDay(null);
              }}
              className={`relative isolate px-4 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active ? 'ui-seg-on' : 'ui-seg-off'
              }`}
            >
              {active && <ActiveIndicator layoutId={`timeline-filter-${pillScope}`} />}
              {label}
            </motion.button>
          );
        })}

        <label
          className={`relative isolate inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            customDateKey ? 'ui-seg-on' : 'ui-seg-off'
          }`}
        >
          {customDateKey && <ActiveIndicator layoutId={`timeline-filter-${pillScope}`} />}
          <Calendar className="w-3.5 h-3.5 cover-accent-icon shrink-0" />
          <span>
            {customDateKey
              ? customDateKey.slice(5).split('-').reverse().join('/')
              : tr('Datas', 'Dates')}
          </span>
          <input
            type="date"
            value={customDateKey ?? ''}
            max={todayKey}
            onChange={(e) => {
              const val = e.target.value;
              if (!val) return;
              setCustomDateKey(val);
              const dt = new Date(`${val}T12:00:00`);
              setSelectedDay(Number.isNaN(dt.getTime()) ? null : baseLabels[mondayIndex(dt)] ?? null);
            }}
            aria-label={tr('Ver a semana de uma data', 'Show the week of a date')}
            className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
          />
        </label>
      </div>

      <div className="flex items-baseline justify-between gap-3 -mt-1">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={rangeLabel}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: STAT_EASE }}
            className="text-[11px] ui-muted"
          >
            {rangeLabel}
          </motion.span>
        </AnimatePresence>
        <span className="text-[11px] ui-muted tabular-nums">
          {totalPlays} {totalPlays === 1 ? tr('reprodução', 'play') : tr('reproduções', 'plays')}
        </span>
      </div>

      <div className="pt-1">
        <div className="relative h-[168px] flex">
          <div className="flex flex-col justify-between pr-3 pb-6 text-[11px] font-mono text-[#6F7085] tabular-nums select-none">
            {yTicks.map((t, idx) => (
              <span key={`${t}-${idx}`}>{t}</span>
            ))}
          </div>

          <div className="relative flex-1 flex flex-col">
            <div className="relative flex-1 flex items-end justify-between gap-2.5 px-1">
              <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
                {yTicks.map((t, idx) => (
                  <div
                    key={`grid-${t}-${idx}`}
                    className="w-full border-b border-dashed border-white/[0.06]"
                  />
                ))}
              </div>

              {data.map((item, idx) => {
                const heightPct =
                  item.value === 0 ? 4 : Math.max(12, Math.min(100, (item.value / scaleMax) * 100));
                const isZero = item.value === 0;
                const isSelected = selectedDay === item.day;
                const isFuture = showsCurrentWeek && idx > todayIdx;
                const intensity =
                  item.value <= 1
                    ? 0
                    : rawMax <= 1
                      ? 0
                      : Math.min(1, (item.value - 1) / Math.max(1, rawMax - 1));
                const barFill = isZero
                  ? 'var(--chart-bar-zero)'
                  : getPurpleShadeByIntensity(intensity);

                return (
                  <motion.button
                    key={item.day}
                    type="button"
                    whileTap={{ scaleY: 0.94, scaleX: 1.04 }}
                    onClick={() => setSelectedDay(isSelected ? null : item.day)}
                    className="relative z-10 flex-1 h-full flex items-end justify-center group"
                    aria-label={`${item.day}: ${item.value} ${tr('reproduções', 'plays')}`}
                  >
                    <motion.div
                      initial={{ scaleY: 0, opacity: 0.35 }}
                      animate={{
                        scaleY: inView ? 1 : 0,
                        opacity: inView ? (isFuture ? 0.4 : 1) : 0.35,
                      }}
                      transition={{
                        duration: 0.52,
                        delay: idx * 0.04,
                        ease: STAT_EASE,
                      }}
                      style={{
                        height: `${heightPct}%`,
                        backgroundColor: barFill,
                      }}
                      className={`w-full max-w-[34px] rounded-t-xl rounded-b-sm origin-bottom will-change-transform ${
                        isSelected
                          ? 'ring-2 ring-white/75 brightness-110'
                          : 'group-hover:brightness-110'
                      }`}
                    />
                  </motion.button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2.5 px-1 pt-2.5">
              {data.map((item, idx) => {
                const isToday = showsCurrentWeek && idx === todayIdx;
                const isFuture = showsCurrentWeek && idx > todayIdx;
                return (
                  <span
                    key={item.day}
                    className={`flex-1 text-center text-[11px] transition-colors ${
                      selectedDay === item.day || (isToday && !selectedDay)
                        ? 'text-white font-medium'
                        : isFuture
                          ? 'text-[#6F7085]/50'
                          : 'text-[#6F7085]'
                    }`}
                  >
                    {item.day}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </motion.section>
  );
}
/* ============================================================================
 * 2. COEFICIENTE MUSICAL (3 Concentric Thick Rings with Cap Icons)
 * ============================================================================ */
interface MusicalCoefficientChartProps {
  score: number;
  tracksCount: number;
  artistsCount: number;
  albumsCount: number;
  rings: {
    tracksPct: number;
    albumsPct: number;
    artistsPct: number;
  };
  insight: string;
  filterControls?: React.ReactNode;
}

export function MusicalCoefficientChart({
  score,
  tracksCount,
  artistsCount,
  albumsCount,
  rings,
  insight,
  filterControls,
}: MusicalCoefficientChartProps) {
  const { tr } = useI18n();
  const [explainOpen, setExplainOpen] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);
  const inView = useInView(sectionRef, { once: true, amount: 0.2 });
  const cx = 120;
  const cy = 120;

  const ringDefs = [
    { key: 'tracks', r: 96, pct: rings.tracksPct, color: '#E86A65', icon: 'disc' as const },
    { key: 'albums', r: 74, pct: rings.albumsPct, color: '#56CEB2', icon: 'note' as const },
    {
      key: 'artists',
      r: 52,
      pct: rings.artistsPct,
      color: getPurpleShadeByIntensity(rings.artistsPct / 100),
      icon: 'mic' as const,
    },
  ];

  return (
    <motion.section
      ref={sectionRef}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={STAT_VIEWPORT}
      transition={{ duration: 0.5, ease: STAT_EASE }}
      className="space-y-5"
    >
      <ChartExplainTitle
        title={tr('COEFICIENTE MUSICAL', 'MUSICAL COEFFICIENT')}
        chartKey="coefficient"
        onOpen={() => setExplainOpen(true)}
      />
      <ChartExplainModal
        open={explainOpen}
        chartKey="coefficient"
        onClose={() => setExplainOpen(false)}
      />
      {filterControls}

      <div
        className="flex justify-center cursor-pointer"
        onClick={() => setExplainOpen(true)}
      >
        <div className="relative w-full aspect-square flex items-center justify-center">
          <svg viewBox="12 12 216 216" className="w-full h-full">
            {ringDefs.map((ring, idx) => {
              const circ = 2 * Math.PI * ring.r;
              const visiblePct = ring.pct > 0 ? Math.max(8, ring.pct) : 0;
              const dashOffset = circ * (1 - visiblePct / 100);
              return (
                <g key={ring.key}>
                  {/* Background ring track */}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={ring.r}
                    fill="none"
                    stroke="var(--chart-track)"
                    strokeWidth="17"
                  />
                  {/* Active progress arc rotated so 0% starts at 12 o'clock */}
                  {visiblePct > 0 && (
                    <motion.circle
                      cx={cx}
                      cy={cy}
                      r={ring.r}
                      fill="none"
                      stroke={ring.color}
                      strokeWidth="17"
                      strokeLinecap="round"
                      strokeDasharray={circ}
                      initial={{ strokeDashoffset: circ }}
                      animate={{ strokeDashoffset: inView ? dashOffset : circ }}
                      transition={{
                        duration: 0.72,
                        delay: 0.04 + idx * 0.08,
                        ease: STAT_EASE,
                      }}
                      onAnimationComplete={() => {
                        if (inView && idx === ringDefs.length - 1) statRevealHaptic('light');
                      }}
                      transform={`rotate(-90 ${cx} ${cy})`}
                    />
                  )}
                </g>
              );
            })}

            {/* Crisp miniature dark icons centered inside the 12-o'clock start cap of each ring */}
            {/* Outer cap: vinyl disc icon */}
            <g transform="translate(120, 24)" opacity={rings.tracksPct > 0 ? 0.85 : 0.35}>
              <circle cx="0" cy="0" r="4.2" fill="none" stroke="var(--chart-cap-icon)" strokeWidth="1.4" />
              <circle cx="0" cy="0" r="1.2" fill="var(--chart-cap-icon)" />
            </g>
            {/* Middle cap: music note icon */}
            <g transform="translate(120, 46)" opacity={rings.albumsPct > 0 ? 0.85 : 0.35}>
              <path
                d="M-2.5 2.5V-3L3-4V1.8M-2.5 2.5A1.5 1.5 0 1 1-4 1A1.5 1.5 0 0 1-2.5 2.5ZM3 1.8A1.5 1.5 0 1 1 1.5 0.3A1.5 1.5 0 0 1 3 1.8Z"
                fill="none"
                stroke="var(--chart-cap-icon)"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
            {/* Inner cap: microphone icon */}
            <g transform="translate(120, 68)" opacity={rings.artistsPct > 0 ? 0.85 : 0.35}>
              <line x1="-2.8" y1="2.8" x2="2.2" y2="-2.2" stroke="var(--chart-cap-icon)" strokeWidth="1.5" strokeLinecap="round" />
              <circle cx="2.5" cy="-2.5" r="1.8" fill="var(--chart-cap-icon)" />
            </g>
          </svg>

          {/* Center Score Number */}
          <motion.span
            initial={{ opacity: 0, scale: 0.84 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={STAT_VIEWPORT}
            transition={{ duration: 0.55, delay: 0.12, ease: STAT_EASE }}
            className="absolute font-mono text-5xl font-medium text-white tabular-nums"
          >
            <AnimatedNumber value={score} duration={0.9} haptic />
          </motion.span>
        </div>
      </div>

      {/* 3-Column Real Counts */}
      <div className="grid grid-cols-3 gap-3 text-center">
        {[
          { label: tr('Faixas', 'Songs'), val: tracksCount },
          { label: tr('Artistas', 'Artists'), val: artistsCount },
          { label: tr('Álbuns', 'Albums'), val: albumsCount },
        ].map((item, idx) => (
          <motion.div
            key={item.label}
            initial={{ opacity: 0, y: 10 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={STAT_VIEWPORT}
            transition={{ duration: 0.42, delay: 0.14 + idx * 0.06, ease: STAT_EASE }}
          >
            <p className="font-mono text-2xl font-medium text-white tabular-nums">
              <AnimatedNumber value={item.val} duration={0.75} />
            </p>
            <p className="text-xs text-[#7E7F96] mt-0.5">{item.label}</p>
          </motion.div>
        ))}
      </div>

      <InsightCallout text={insight} />
    </motion.section>
  );
}

/* ============================================================================
 * 3. HORÁRIO DE PICO (24h Circular Polar Clock with Period Filters & Hour Inspector)
 * ============================================================================ */
export type PeakHourPeriod = 'Hoje' | 'Ontem' | 'Desde o início';

const PEAK_PERIOD_TABS: PeakHourPeriod[] = ['Hoje', 'Ontem', 'Desde o início'];

interface PeakHourClockChartProps {
  hourlyValues: number[];
  peakHour: number | null;
  avgPerDay: number;
  insight: string;
  events?: ListeningEvent[];
  subjectName?: string;
  externalPeriod?: PeakHourPeriod;
}

export function PeakHourClockChart({
  hourlyValues,
  peakHour,
  avgPerDay,
  insight,
  events,
  subjectName,
  externalPeriod,
}: PeakHourClockChartProps) {
  const { tr } = useI18n();
  const pillScope = useId();
  const [period, setPeriod] = useState<PeakHourPeriod>(externalPeriod ?? 'Hoje');
  const [customDateKey, setCustomDateKey] = useState<string | null>(null);
  const [activeHour, setActiveHour] = useState<number | null>(null);
  const [explainOpen, setExplainOpen] = useState(false);
  const gradScope = useId().replace(/:/g, '');
  const todayKey = toLocalDateKey(new Date());

  useEffect(() => {
    if (externalPeriod) {
      setPeriod(externalPeriod);
      setCustomDateKey(null);
      setActiveHour(null);
    }
  }, [externalPeriod]);

  const computed = useMemo(() => {
    if (!events) {
      const total = hourlyValues.reduce((sum, n) => sum + n, 0);
      return {
        hourlyCounts: hourlyValues,
        peakHour,
        avgMetric: avgPerDay,
        avgLabel: 'Você ouve em média',
        insightText: insight,
        totalPlays: total,
        eventsByHour: null as ListeningEvent[][] | null,
      };
    }

    const now = new Date();
    const curTodayKey = toLocalDateKey(now);
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const yesterdayKey = toLocalDateKey(yesterday);

    const filteredEvents = customDateKey
      ? events.filter((ev) => toLocalDateKey(new Date(ev.playedAtIso)) === customDateKey)
      : period === 'Desde o início'
        ? events
        : events.filter((ev) => {
            const key = toLocalDateKey(new Date(ev.playedAtIso));
            return period === 'Hoje' ? key === curTodayKey : key === yesterdayKey;
          });

    const buckets: ListeningEvent[][] = Array.from({ length: 24 }, () => []);
    const counts = new Array<number>(24).fill(0);
    const activeDates = new Set<string>();

    filteredEvents.forEach((ev) => {
      const dt = new Date(ev.playedAtIso);
      const h = dt.getHours();
      if (h >= 0 && h < 24) {
        counts[h] += 1;
        buckets[h].push(ev);
      }
      activeDates.add(toLocalDateKey(dt));
    });

    const maxCount = Math.max(...counts);
    const localPeak = maxCount > 0 ? counts.indexOf(maxCount) : null;
    const totalPlays = filteredEvents.length;

    const avgMetric =
      !customDateKey && period === 'Desde o início'
        ? totalPlays > 0
          ? Math.max(1, Math.round(totalPlays / Math.max(1, activeDates.size)))
          : 0
        : totalPlays;

    const formattedCustomDate = customDateKey
      ? customDateKey.slice(5).split('-').reverse().join('/')
      : '';

    const avgLabel = customDateKey
      ? tr(`Plays em ${formattedCustomDate}`, `Plays on ${formattedCustomDate}`)
      : period === 'Hoje'
        ? tr('Plays hoje', 'Plays today')
        : period === 'Ontem'
          ? tr('Plays ontem', 'Plays yesterday')
          : tr('Você ouve em média', 'Daily average');

    let periodInsight = insight;
    if (customDateKey || period !== 'Desde o início') {
      const periodWord = customDateKey
        ? tr(`em ${formattedCustomDate}`, `on ${formattedCustomDate}`)
        : period === 'Hoje'
          ? tr('hoje', 'today')
          : tr('ontem', 'yesterday');
      const target = subjectName ? ` · ${subjectName}` : '';
      if (localPeak === null) {
        periodInsight = tr(
          `Sem registros ${periodWord}: nenhuma reprodução${target} foi contabilizada nesse período.`,
          `No plays ${periodWord}: zero plays${target} logged for this period.`
        );
      } else {
        const hFmt = `${String(localPeak).padStart(2, '0')}h`;
        const peakPlays = counts[localPeak];
        const peakBucket = buckets[localPeak] ?? [];
        const melInPeak = peakBucket.filter((ev) => {
          const m = classifyTrackMoodAndProfile({
            id: ev.trackId,
            title: ev.title,
            artist: ev.artist,
            genre: ev.genre,
            releaseYear: ev.year,
          });
          return m.moodTag === 'Melancólico' || m.melancholyScore >= 58;
        }).length;
        const isMelPeak = peakBucket.length > 0 && melInPeak / peakBucket.length >= 0.4;

        if (localPeak >= 0 && localPeak <= 5) {
          periodInsight = isMelPeak
            ? tr(
                `Madrugada introspectiva ${periodWord}: às ${hFmt} predominaram músicas melancólicas (${peakPlays}×${target}).`,
                `Introspective late night ${periodWord}: at ${hFmt}, melancholic tracks led (${peakPlays}×${target}).`
              )
            : tr(
                `Madrugada sonora: ${periodWord}, seu pico às ${hFmt} somou ${peakPlays} ${peakPlays === 1 ? 'reprodução' : 'reproduções'}${target}.`,
                `Late-night session: ${periodWord}, peaking at ${hFmt} with ${peakPlays} ${peakPlays === 1 ? 'play' : 'plays'}${target}.`
              );
        } else if (isMelPeak) {
          periodInsight = tr(
            `Às ${hFmt} (${periodWord}) você ouviu muita música melancólica (${peakPlays}×${target}).`,
            `At ${hFmt} (${periodWord}) you listened to mostly melancholic music (${peakPlays}×${target}).`
          );
        } else if (localPeak >= 6 && localPeak <= 11) {
          periodInsight = tr(
            `Café e fones de ouvido: ${periodWord}, o auge às ${hFmt} registrou ${peakPlays} ${peakPlays === 1 ? 'reprodução' : 'reproduções'}${target}.`,
            `Morning groove: ${periodWord}, peaking at ${hFmt} with ${peakPlays} ${peakPlays === 1 ? 'play' : 'plays'}${target}.`
          );
        } else if (localPeak >= 12 && localPeak <= 17) {
          periodInsight = tr(
            `Ritmo de tarde produtiva: ${periodWord}, às ${hFmt} você atingiu ${peakPlays} ${peakPlays === 1 ? 'reprodução' : 'reproduções'}${target}.`,
            `Afternoon flow: ${periodWord}, peaking at ${hFmt} with ${peakPlays} ${peakPlays === 1 ? 'play' : 'plays'}${target}.`
          );
        } else {
          periodInsight = tr(
            `Ritual noturno confirmado: ${periodWord}, o pico às ${hFmt} concentrou ${peakPlays} ${peakPlays === 1 ? 'reprodução' : 'reproduções'}${target}.`,
            `Night ritual: ${periodWord}, peaking at ${hFmt} with ${peakPlays} ${peakPlays === 1 ? 'play' : 'plays'}${target}.`
          );
        }
      }
    }

    return {
      hourlyCounts: counts,
      peakHour: localPeak,
      avgMetric,
      avgLabel,
      insightText: periodInsight,
      totalPlays,
      eventsByHour: buckets,
    };
  }, [events, period, customDateKey, hourlyValues, peakHour, avgPerDay, insight, subjectName, tr]);

  const effectiveHourly = computed.hourlyCounts;
  const maxVal = Math.max(...effectiveHourly, 0);

  const selectedHourDetails = useMemo(() => {
    if (activeHour === null) return null;
    const count = effectiveHourly[activeHour] ?? 0;
    const sharePct =
      computed.totalPlays > 0 ? Math.round((count / computed.totalPlays) * 100) : 0;
    const hourEvents = computed.eventsByHour?.[activeHour] ?? [];
    const totalMinutes = Math.round(
      hourEvents.reduce((sum, ev) => sum + (ev.durationSec || 0), 0) / 60
    );

    const trackMap = new Map<
      string,
      { title: string; artist: string; count: number }
    >();
    hourEvents.forEach((ev) => {
      const key = `${ev.trackId}::${ev.title}`;
      const existing = trackMap.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        trackMap.set(key, { title: ev.title, artist: ev.artist, count: 1 });
      }
    });
    const topTracks = Array.from(trackMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 3);

    return {
      hour: activeHour,
      nextHour: (activeHour + 1) % 24,
      count,
      sharePct,
      totalMinutes,
      uniqueTracks: trackMap.size,
      topTracks,
      hourEvents,
    };
  }, [activeHour, effectiveHourly, computed.totalPlays, computed.eventsByHour]);

  const cx = 130;
  const cy = 130;
  const rInner = 46;
  const rOuterBg = 114;

  const createWedgePath = (index: number, innerR: number, outerR: number): string => {
    const startAngle = ((index * 15 - 90) * Math.PI) / 180;
    const endAngle = (((index + 1) * 15 - 90) * Math.PI) / 180;
    const x1 = cx + innerR * Math.cos(startAngle);
    const y1 = cy + innerR * Math.sin(startAngle);
    const x2 = cx + outerR * Math.cos(startAngle);
    const y2 = cy + outerR * Math.sin(startAngle);
    const x3 = cx + outerR * Math.cos(endAngle);
    const y3 = cy + outerR * Math.sin(endAngle);
    const x4 = cx + innerR * Math.cos(endAngle);
    const y4 = cy + innerR * Math.sin(endAngle);
    return `M ${x1} ${y1} L ${x2} ${y2} A ${outerR} ${outerR} 0 0 1 ${x3} ${y3} L ${x4} ${y4} A ${innerR} ${innerR} 0 0 0 ${x1} ${y1} Z`;
  };

  const displayHour = activeHour !== null ? activeHour : computed.peakHour;
  const displayCount =
    activeHour !== null ? effectiveHourly[activeHour] ?? 0 : computed.avgMetric;

  return (
    <motion.section
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={STAT_VIEWPORT}
      transition={{ duration: 0.5, ease: STAT_EASE }}
      className="space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <ChartExplainTitle
          title={tr('HORÁRIO DE PICO', 'PEAK HOUR')}
          chartKey="peakHour"
          onOpen={() => setExplainOpen(true)}
        />
        <span className="text-[11px] text-[#6F7085]">
          {activeHour !== null
            ? `${String(activeHour).padStart(2, '0')}h – ${String((activeHour + 1) % 24).padStart(2, '0')}h`
            : tr('Toque em uma hora', 'Tap an hour')}
        </span>
      </div>
      <ChartExplainModal
        open={explainOpen}
        chartKey="peakHour"
        onClose={() => setExplainOpen(false)}
      />

      {/* Period Filters: Hoje | Ontem | Desde o início | Datas */}
      {events && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {PEAK_PERIOD_TABS.map((tab) => {
            const active = !customDateKey && period === tab;
            const tabLabel =
              tab === 'Hoje'
                ? tr('Hoje', 'Today')
                : tab === 'Ontem'
                  ? tr('Ontem', 'Yesterday')
                  : tr('Desde o início', 'All time');
            return (
              <motion.button
                key={tab}
                type="button"
                whileTap={{ scale: 0.93 }}
                onClick={() => {
                  setCustomDateKey(null);
                  setPeriod(tab);
                  setActiveHour(null);
                }}
                  className={`relative isolate px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'ui-seg-on' : 'ui-seg-off'
                  }`}
                >
                  {active && <ActiveIndicator layoutId={`peak-period-${pillScope}`} />}
                  {tabLabel}
                </motion.button>
              );
            })}

            <label
              className={`relative isolate inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                customDateKey ? 'ui-seg-on' : 'ui-seg-off'
              }`}
            >
              {customDateKey && <ActiveIndicator layoutId={`peak-period-${pillScope}`} />}
              <Calendar className="w-3.5 h-3.5 cover-accent-icon shrink-0" />
            <span>
              {customDateKey
                ? customDateKey.slice(5).split('-').reverse().join('/')
                : tr('Datas', 'Dates')}
            </span>
            <input
              type="date"
              value={customDateKey ?? ''}
              max={todayKey}
              onChange={(e) => {
                if (e.target.value) {
                  setCustomDateKey(e.target.value);
                  setActiveHour(null);
                }
              }}
              aria-label={tr('Selecionar data', 'Select date')}
              className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
            />
          </label>
        </div>
      )}

      <div className="flex justify-center pt-1">
        <svg
          viewBox="12 12 236 236"
          className="w-full aspect-square overflow-visible select-none"
          role="img"
          aria-label="Relógio polar de horário de pico de audição"
        >
          <defs>
            {maxVal > 0 &&
              effectiveHourly.map((val, hourIdx) => {
                if (val <= 0) return null;
                const midAngle = (((hourIdx + 0.5) * 15 - 90) * Math.PI) / 180;
                const norm = val / maxVal;
                const outerR = rInner + Math.max(16, norm * (rOuterBg - rInner));
                const volumeHeat = Math.min(1, (val - 1) / 7);
                const relativeHeat = maxVal > 1 ? (val - 1) / (maxVal - 1) : 0;
                const heat =
                  maxVal >= 5 ? relativeHeat * 0.65 + volumeHeat * 0.35 : volumeHeat;

                const x1 = cx + rInner * Math.cos(midAngle);
                const y1 = cy + rInner * Math.sin(midAngle);
                const x2 = cx + outerR * Math.cos(midAngle);
                const y2 = cy + outerR * Math.sin(midAngle);

                return (
                  <linearGradient
                    key={`peak-grad-${hourIdx}`}
                    id={`peakSliceGrad-${gradScope}-${hourIdx}`}
                    gradientUnits="userSpaceOnUse"
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                  >
                    <stop offset="0%" stopColor={getPeakThermalColor(heat * 0.35)} />
                    <stop offset="55%" stopColor={getPeakThermalColor(heat * 0.78)} />
                    <stop offset="100%" stopColor={getPeakThermalColor(heat)} />
                  </linearGradient>
                );
              })}
          </defs>

          {effectiveHourly.map((val, hourIdx) => {
            const isSelectedEmpty = activeHour === hourIdx && val === 0;
            return (
              <path
                key={`bg-${hourIdx}`}
                d={createWedgePath(hourIdx, rInner, rOuterBg)}
                fill="var(--chart-wedge-bg)"
                stroke={isSelectedEmpty ? 'var(--chart-selected-stroke)' : 'var(--chart-stroke)'}
                strokeWidth={isSelectedEmpty ? '1.8' : '1.2'}
                className="cursor-pointer transition-opacity hover:opacity-90"
                onClick={() => setActiveHour(activeHour === hourIdx ? null : hourIdx)}
              />
            );
          })}

          {maxVal > 0 &&
            effectiveHourly.map((val, hourIdx) => {
              if (val <= 0) return null;
              const norm = val / maxVal;
              const outerR = rInner + Math.max(16, norm * (rOuterBg - rInner));
              const isSelected = activeHour === hourIdx;
              return (
                <motion.path
                  key={`val-${period}-${hourIdx}`}
                  initial={{ opacity: 0, scale: 0.48 }}
                  animate={{
                    opacity: activeHour !== null && !isSelected ? 0.45 : isSelected ? 1 : 0.94,
                    scale: isSelected ? 1.03 : 1,
                  }}
                  transition={{
                    duration: 0.4,
                    delay: 0.02 + hourIdx * 0.012,
                    ease: STAT_EASE,
                  }}
                  d={createWedgePath(hourIdx, rInner, outerR)}
                  fill={`url(#peakSliceGrad-${gradScope}-${hourIdx})`}
                  stroke={isSelected ? 'var(--chart-selected-stroke)' : 'var(--chart-stroke)'}
                  strokeWidth={isSelected ? '1.8' : '1.2'}
                  style={{ transformOrigin: `${cx}px ${cy}px` }}
                  className="cursor-pointer"
                  onClick={() => setActiveHour(activeHour === hourIdx ? null : hourIdx)}
                />
              );
            })}

          <circle cx={cx} cy={cy} r={rInner} fill="var(--chart-center)" />
          <circle cx={cx} cy={cy} r={20} fill="var(--chart-center-inner)" />

          <text
            x={cx}
            y={cy - 28}
            textAnchor="middle"
            dominantBaseline="middle"
            className="fill-[#9A9BB2] font-mono text-[11px] pointer-events-none"
          >
            00
          </text>
          <text
            x={cx + 31}
            y={cy + 1}
            textAnchor="middle"
            dominantBaseline="middle"
            className="fill-[#9A9BB2] font-mono text-[11px] pointer-events-none"
          >
            06
          </text>
          <text
            x={cx}
            y={cy + 31}
            textAnchor="middle"
            dominantBaseline="middle"
            className="fill-[#9A9BB2] font-mono text-[11px] pointer-events-none"
          >
            12
          </text>
          <text
            x={cx - 31}
            y={cy + 1}
            textAnchor="middle"
            dominantBaseline="middle"
            className="fill-[#9A9BB2] font-mono text-[11px] pointer-events-none"
          >
            18
          </text>
        </svg>
      </div>

      <div className="grid grid-cols-2 gap-4 text-center pt-1">
        <div>
          <p className="font-mono text-3xl font-medium text-white tabular-nums">
            {displayHour !== null ? (
              <>
                <AnimatedNumber value={displayHour} padZero={2} duration={0.45} />
                <span className="text-xl font-normal text-[#C6C7D6]">h</span>
              </>
            ) : (
              '--'
            )}
          </p>
          <p className="text-xs text-[#7E7F96] mt-1">
            {activeHour !== null ? tr('Hora selecionada', 'Selected hour') : tr('Pico de escuta', 'Peak listening')}
          </p>
        </div>
        <div>
          <p className="font-mono text-3xl font-medium text-white tabular-nums">
            <AnimatedNumber value={displayCount} duration={0.45} />
          </p>
          <p className="text-xs text-[#7E7F96] mt-1">
            {activeHour !== null ? tr('Plays nessa hora', 'Plays this hour') : computed.avgLabel}
          </p>
        </div>
      </div>

      {/* Selected Hour Detailed Inspector Card */}
      <AnimatePresence mode="wait">
        {selectedHourDetails ? (
          <motion.div
            key={`inspect-${period}-${selectedHourDetails.hour}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: STAT_EASE }}
            className="ui-card rounded-[22px] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono text-xs font-semibold text-white tabular-nums">
                  {String(selectedHourDetails.hour).padStart(2, '0')}h –{' '}
                  {String(selectedHourDetails.nextHour).padStart(2, '0')}h
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white/[0.08] text-[10px] font-mono text-[#5EE0B5] tabular-nums">
                  {selectedHourDetails.sharePct}% {tr('do período', 'of period')}
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveHour((selectedHourDetails.hour + 23) % 24)}
                  className="liquid-glass-surface w-6 h-6 rounded-full text-[#9A9BB2] hover:text-white text-xs font-mono flex items-center justify-center"
                  aria-label={tr('Hora anterior', 'Previous hour')}
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => setActiveHour((selectedHourDetails.hour + 1) % 24)}
                  className="liquid-glass-surface w-6 h-6 rounded-full text-[#9A9BB2] hover:text-white text-xs font-mono flex items-center justify-center"
                  aria-label={tr('Próxima hora', 'Next hour')}
                >
                  ›
                </button>
                <button
                  type="button"
                  onClick={() => setActiveHour(null)}
                  className="liquid-glass-surface cover-accent-icon w-6 h-6 rounded-full flex items-center justify-center ml-0.5"
                  aria-label={tr('Fechar inspeção da hora', 'Close hour inspection')}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>

            {selectedHourDetails.count === 0 ? (
              <p className="text-xs text-[#7E7F96]">
                {tr(
                  `Nenhuma reprodução registrada entre ${String(selectedHourDetails.hour).padStart(2, '0')}h e ${String(selectedHourDetails.nextHour).padStart(2, '0')}h (${period.toLowerCase()}).`,
                  `No plays recorded between ${String(selectedHourDetails.hour).padStart(2, '0')}h and ${String(selectedHourDetails.nextHour).padStart(2, '0')}h.`
                )}
              </p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-white/[0.06] py-2 px-2">
                    <p className="font-mono text-sm font-semibold text-white tabular-nums">
                      {selectedHourDetails.count}
                    </p>
                    <p className="text-[10px] text-[#7E7F96]">
                      {selectedHourDetails.count === 1 ? 'Play' : 'Plays'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/[0.06] py-2 px-2">
                    <p className="font-mono text-sm font-semibold text-white tabular-nums">
                      {selectedHourDetails.totalMinutes} min
                    </p>
                    <p className="text-[10px] text-[#7E7F96]">
                      {tr('Ouvidos', 'Listened')}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/[0.06] py-2 px-2">
                    <p className="font-mono text-sm font-semibold text-white tabular-nums">
                      {selectedHourDetails.uniqueTracks}
                    </p>
                    <p className="text-[10px] text-[#7E7F96]">
                      {selectedHourDetails.uniqueTracks === 1
                        ? tr('Faixa', 'Song')
                        : tr('Faixas', 'Songs')}
                    </p>
                  </div>
                </div>

                {(() => {
                  const hourEvents = selectedHourDetails.hourEvents;
                  if (hourEvents.length === 0) return null;
                  let mel = 0;
                  let ene = 0;
                  for (const ev of hourEvents) {
                    const m = classifyTrackMoodAndProfile({
                      id: ev.trackId,
                      title: ev.title,
                      artist: ev.artist,
                      genre: ev.genre,
                      releaseYear: ev.year,
                    });
                    if (m.moodTag === 'Melancólico' || m.melancholyScore >= 58) mel += 1;
                    ene += m.energyScore;
                  }
                  const melPct = mel / hourEvents.length;
                  const avgEne = ene / hourEvents.length;
                  const isLateNight =
                    selectedHourDetails.hour >= 0 && selectedHourDetails.hour <= 5;
                  let moodMsg = '';
                  if (melPct >= 0.4 && isLateNight) {
                    moodMsg = tr(
                      'Suas madrugadas são sempre introspectivas e melancólicas.',
                      'Your late nights are always introspective and melancholic.'
                    );
                  } else if (melPct >= 0.4) {
                    moodMsg = tr(
                      'Nesse horário você ouviu muita música melancólica.',
                      'At this hour you listened to a lot of melancholic music.'
                    );
                  } else if (isLateNight) {
                    moodMsg = tr(
                      'Suas madrugadas tendem a ser mais introspectivas.',
                      'Your late nights tend to be more introspective.'
                    );
                  } else if (avgEne >= 70) {
                    moodMsg = tr(
                      'Horário de alta energia e ritmo acelerado.',
                      'High-energy, fast-paced listening hour.'
                    );
                  }
                  if (!moodMsg) return null;
                  return (
                    <p className="text-[11px] text-zinc-200 bg-white/[0.07] rounded-xl px-3 py-2">
                      {moodMsg}
                    </p>
                  );
                })()}

                {selectedHourDetails.topTracks.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[10px] uppercase tracking-wider text-[#7E7F96]">
                      {tr('Mais ouvidas nessa hora', 'Most played at this hour')}
                    </p>
                    {selectedHourDetails.topTracks.map((item, idx) => (
                      <div
                        key={`${item.title}-${idx}`}
                        className="flex items-center justify-between gap-2 text-xs min-w-0"
                      >
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span className="font-mono text-[#7E7F96] shrink-0">#{idx + 1}</span>
                          <MarqueeText
                            as="span"
                            text={`${item.title} · ${item.artist}`}
                            className="text-[#E2E3F0] font-medium min-w-0 flex-1"
                          />
                        </div>
                        <span className="font-mono text-[11px] text-[#5EE0B5] shrink-0 tabular-nums">
                          {item.count}x
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </motion.div>
        ) : (
          <p className="text-center text-[11px] text-[#7E7F96]">
            {tr(
              'Toque em qualquer raio do relógio para ver as músicas e o mood daquela hora.',
              'Tap any spoke on the clock to view songs and mood for that hour.'
            )}
          </p>
        )}
      </AnimatePresence>

      <InsightCallout text={computed.insightText} />
    </motion.section>
  );
}

/* ============================================================================
 * 4. RADAR MUSICAL (5-Axis Pentagon)
 * ============================================================================ */
interface MusicalRadarChartProps {
  profile: AudioProfile;
  traits: string[];
  insight: string;
}

/**
 * Radar axis value (0..100) -> fraction of the radius. Averaged listening profiles live
 * between ~20 and ~85, so a linear 0..100 scale drew every profile as the same small pentagon.
 * Stretching that band makes different artists/albums read as visibly different shapes.
 */
function radarRadiusFraction(value: number): number {
  return Math.max(0.12, Math.min(1, (value - 20) / 65));
}
export function MusicalRadarChart({
  profile,
  traits,
  insight,
}: MusicalRadarChartProps) {
  const { tr } = useI18n();
  const [explainOpen, setExplainOpen] = useState(false);
  const axes: Array<{ label: string; value: number }> = [
    { label: tr('Energia', 'Energy'), value: profile.energia },
    { label: tr('Alegria', 'Joy'), value: profile.alegria ?? profile.humor ?? 0 },
    { label: tr('Melancolia', 'Melancholy'), value: profile.melancolia ?? 0 },
    { label: tr('Dançabilidade', 'Danceability'), value: profile.dancabilidade },
    { label: tr('Atmosfera', 'Atmosphere'), value: profile.atmosfera ?? 0 },
  ];

  const cx = 170;
  const cy = 140;
  const maxR = 90;
  const levels = [0.25, 0.5, 0.75, 1];
  const hasValues = axes.some((a) => a.value > 0);

  const pointAt = (index: number, radius: number) => {
    const angle = ((index * 72 - 90) * Math.PI) / 180;
    return {
      x: cx + radius * Math.cos(angle),
      y: cy + radius * Math.sin(angle),
    };
  };

  const polygonPoints = axes
    .map((a, idx) => {
      const p = pointAt(idx, radarRadiusFraction(a.value) * maxR);
      return `${p.x},${p.y}`;
    })
    .join(' ');

  return (
    <motion.section
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={STAT_VIEWPORT}
      transition={{ duration: 0.5, ease: STAT_EASE }}
      className="space-y-4"
    >
      <ChartExplainTitle
        title={tr('RADAR MUSICAL', 'MUSICAL RADAR')}
        chartKey="radar"
        onOpen={() => setExplainOpen(true)}
      />
      <ChartExplainModal
        open={explainOpen}
        chartKey="radar"
        onClose={() => setExplainOpen(false)}
      />

      <div
        className="flex justify-center cursor-pointer"
        onClick={() => setExplainOpen(true)}
      >
        <svg viewBox="0 0 340 268" className="w-full h-auto">
          {levels.map((lvl) => {
            const pts = axes
              .map((_, idx) => {
                const p = pointAt(idx, maxR * lvl);
                return `${p.x},${p.y}`;
              })
              .join(' ');
            return (
              <polygon
                key={lvl}
                points={pts}
                fill={lvl === 0.5 ? 'rgba(255,255,255,0.04)' : 'none'}
                stroke="var(--chart-grid)"
                strokeWidth="1"
              />
            );
          })}

          {axes.map((_, idx) => {
            const p = pointAt(idx, maxR);
            return (
              <line
                key={`spoke-${idx}`}
                x1={cx}
                y1={cy}
                x2={p.x}
                y2={p.y}
                stroke="var(--chart-grid)"
                strokeWidth="1"
              />
            );
          })}

          {hasValues && (
            <>
              {(() => {
                const avgVal =
                  axes.reduce((sum, a) => sum + a.value, 0) / Math.max(1, axes.length);
                const radarStroke = getPurpleShadeByIntensity(avgVal / 100);
                return (
                  <>
                    <motion.polygon
                      initial={{ opacity: 0, scale: 0.25 }}
                      whileInView={{ opacity: 1, scale: 1 }}
                      viewport={STAT_VIEWPORT}
                      transition={{ duration: 0.72, delay: 0.08, ease: STAT_EASE }}
                      points={polygonPoints}
                      fill={radarStroke}
                      fillOpacity={0.25}
                      stroke={radarStroke}
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                      style={{ transformOrigin: `${cx}px ${cy}px` }}
                    />

                    {axes.map((a, idx) => {
                      const p = pointAt(idx, radarRadiusFraction(a.value) * maxR);
                      return (
                        <motion.circle
                          key={`dot-${idx}`}
                          cx={p.x}
                          cy={p.y}
                          r="3.8"
                          fill={getPurpleShadeByIntensity(a.value / 100)}
                          initial={{ opacity: 0, scale: 0 }}
                          whileInView={{ opacity: 1, scale: 1 }}
                          viewport={STAT_VIEWPORT}
                          transition={{
                            duration: 0.36,
                            delay: 0.24 + idx * 0.055,
                            ease: STAT_EASE,
                          }}
                          style={{ transformOrigin: `${p.x}px ${p.y}px` }}
                        />
                      );
                    })}
                  </>
                );
              })()}
            </>
          )}

          {axes.map((a, idx) => {
            const labelRadius = idx === 0 ? maxR + 16 : idx === 2 || idx === 3 ? maxR + 18 : maxR + 14;
            const p = pointAt(idx, labelRadius);
            const anchor = idx === 0 ? 'middle' : idx === 1 || idx === 2 ? 'start' : 'end';
            const adjustedX =
              idx === 1 ? Math.min(282, p.x) : idx === 4 ? Math.max(66, p.x) : idx === 3 ? Math.max(92, p.x) : p.x;
            const adjustedY = idx === 2 || idx === 3 ? p.y + 4 : p.y;
            return (
              <text
                key={a.label}
                x={adjustedX}
                y={adjustedY}
                textAnchor={anchor}
                dominantBaseline="middle"
                className="fill-[#9A9BB2] text-[10.5px]"
              >
                {a.label}
              </text>
            );
          })}
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2">
        {traits.map((trait, idx) => (
          <motion.span
            key={trait}
            initial={{ opacity: 0, y: 8, scale: 0.94 }}
            whileInView={{ opacity: 1, y: 0, scale: 1 }}
            viewport={STAT_VIEWPORT}
            transition={{ duration: 0.36, delay: 0.12 + idx * 0.05, ease: STAT_EASE }}
            className="px-4 py-1.5 rounded-full liquid-glass-surface text-xs text-zinc-200"
          >
            {trait}
          </motion.span>
        ))}
      </div>

      <InsightCallout text={insight} />
    </motion.section>
  );
}

/* ============================================================================
 * 5. MÚSICA POR DÉCADA (Horizontal Pill Bars)
 * ============================================================================ */
interface DecadeBarsChartProps {
  decades: DecadeBarItem[];
  insight: string;
  tracks?: Track[];
}

export function DecadeBarsChart({ decades, insight, tracks = [] }: DecadeBarsChartProps) {
  const { tr } = useI18n();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [explainOpen, setExplainOpen] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);
  const inView = useInView(sectionRef, { once: true, amount: 0.08 });
  useRevealHaptic(inView);

  return (
    <motion.section
      ref={sectionRef}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: 0.48, ease: STAT_EASE }}
      className="space-y-4"
    >
      <div className="flex items-center justify-between">
        <ChartExplainTitle
          title={tr('MÚSICA POR DÉCADA', 'MUSIC BY DECADE')}
          chartKey="decade"
          onOpen={() => setExplainOpen(true)}
        />
        <ChartExplainModal
          open={explainOpen}
          chartKey="decade"
          onClose={() => setExplainOpen(false)}
        />
        <AnimatePresence mode="wait">
          {selectedKey && (
            <motion.span
              key={selectedKey}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.18, ease: STAT_EASE }}
              className="decade-top-label font-mono text-xs tabular-nums"
            >
              {decades.find((d) => d.decadeKey === selectedKey)?.count ?? 0} registros
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      <div className="space-y-2.5">
        {decades.map((item, idx) => {
          const isSelected = selectedKey === item.decadeKey;
          const barColor = item.isTop
            ? 'var(--chart-decade-top)'
            : getPurpleShadeByIntensity(item.pct / 100);
          const targetWidth = item.pct > 0 ? `${Math.max(8, item.pct)}%` : '0%';
          return (
            <motion.button
              key={item.decadeKey}
              type="button"
              whileTap={{ scale: 0.985 }}
              onClick={() => setSelectedKey(isSelected ? null : item.decadeKey)}
              className="w-full grid grid-cols-12 items-center gap-3 text-left group"
            >
              <span
                className={`col-span-3 text-right text-[11px] font-mono tabular-nums transition-colors ${
                  item.isTop
                    ? 'decade-top-label font-semibold'
                    : isSelected
                      ? 'text-white font-medium'
                      : 'text-[#8E8FA6]'
                }`}
              >
                {item.label}
              </span>
              <div className="col-span-9 h-4 rounded-md bg-white/[0.07] overflow-hidden">
                {item.pct > 0 && (
                  <motion.div
                    initial={{ scaleX: 0, opacity: 0.4 }}
                    animate={{
                      scaleX: inView ? 1 : 0,
                      opacity: inView ? 1 : 0.4,
                    }}
                    transition={{
                      duration: 0.62,
                      delay: 0.04 + idx * 0.05,
                      ease: STAT_EASE,
                    }}
                    className={`h-full rounded-md origin-left will-change-transform ${
                      isSelected ? 'brightness-110' : 'group-hover:brightness-110'
                    }`}
                    style={{ width: targetWidth, backgroundColor: barColor }}
                  />
                )}
              </div>
            </motion.button>
          );
        })}
      </div>

      {(() => {
        const activeDecade =
          decades.find((d) => d.decadeKey === selectedKey) ??
          decades.find((d) => d.isTop) ??
          decades[0];
        const decadeNum = activeDecade
          ? parseInt(activeDecade.decadeKey.replace(/\D/g, ''), 10)
          : NaN;
        const topDecadeTracks =
          activeDecade && tracks.length > 0 && Number.isFinite(decadeNum)
            ? tracks
                .filter(
                  (t) =>
                    t.releaseYear >= decadeNum &&
                    t.releaseYear < decadeNum + 10 &&
                    t.plays > 0
                )
                .sort((a, b) => b.plays - a.plays)
                .slice(0, 3)
            : [];

        const dynamicInsight =
          selectedKey && activeDecade
            ? topDecadeTracks.length > 0
              ? tr(
                  `Nos ${activeDecade.label}, você registrou ${activeDecade.count} reproduções — lideradas por ${topDecadeTracks.map((t) => `"${t.title}"`).join(', ')}.`,
                  `In the ${activeDecade.label}, you logged ${activeDecade.count} plays — led by ${topDecadeTracks.map((t) => `"${t.title}"`).join(', ')}.`
                )
              : tr(
                  `Nos ${activeDecade.label}, você registrou ${activeDecade.count} reproduções.`,
                  `In the ${activeDecade.label}, you logged ${activeDecade.count} plays.`
                )
            : insight;

        return (
          <>
            <InsightCallout text={dynamicInsight} />
            {topDecadeTracks.length > 0 && activeDecade && (
              <div className="ui-card rounded-[22px] p-3.5 space-y-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#9A9BB2]">
                  {tr(
                    `Mais ouvidas em ${activeDecade.label}`,
                    `Most played in ${activeDecade.label}`
                  )}
                </p>
                <div className="space-y-1.5">
                  {topDecadeTracks.map((t, i) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-2 text-xs min-w-0"
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span className="font-mono text-zinc-300 shrink-0">{i + 1}.</span>
                        <MarqueeText
                          as="span"
                          text={`${t.title} · ${t.artist}`}
                          className="text-[#C6C7D6] min-w-0 flex-1"
                        />
                      </div>
                      <span className="font-mono text-[11px] text-[#5EE0B5] tabular-nums shrink-0">
                        {t.plays}×
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        );
      })()}
    </motion.section>
  );
}

/* ============================================================================
 * 6. NUVEM DE ETIQUETAS (Pure-Text Frequency-Packed Circular Word Cloud)
 * ============================================================================ */
let tagMeasureCtx: CanvasRenderingContext2D | null | undefined;

function measureTagWidth(label: string, fontSize: number, fontWeight: number): number {
  if (typeof document !== 'undefined') {
    if (tagMeasureCtx === undefined) {
      try {
        const canvas = document.createElement('canvas');
        tagMeasureCtx = canvas.getContext('2d');
      } catch {
        tagMeasureCtx = null;
      }
    }
    if (tagMeasureCtx) {
      tagMeasureCtx.font = `${fontWeight} ${fontSize}px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      const measured = tagMeasureCtx.measureText(label).width;
      if (Number.isFinite(measured) && measured > 0) {
        // Account for subtle negative letter-spacing (-0.02em)
        return measured * 0.985;
      }
    }
  }
  return label.length * fontSize * 0.55;
}

interface TagCloudChartProps {
  tags: TagCloudItem[];
  onSelectGenre: (genre: string) => void;
}

export function TagCloudChart({ tags, onSelectGenre }: TagCloudChartProps) {
  const { tr } = useI18n();
  const [explainOpen, setExplainOpen] = useState(false);

  // Pure-text circular packer: sorts genres by listening frequency (highest in the center,
  // smallest filling inner pockets and rounding the outer circular contour) with zero card chrome.
  const cloudLayout = useMemo(() => {
    if (tags.length === 0) return null;

    const sorted = [...tags]
      .sort((a, b) => b.count - a.count || b.weight - a.weight)
      .slice(0, 36);

    const n = sorted.length;
    const maxCount = sorted[0]?.count ?? 1;
    const minCount = sorted[n - 1]?.count ?? 1;
    const countRange = Math.max(0, maxCount - minCount);

    const SIZE = 380;
    const CX = SIZE / 2;
    const CY = SIZE / 2;
    const RADIUS = 180;

    const minFontBase = n >= 24 ? 11.5 : n >= 12 ? 13 : 15;
    const maxFontBase = n >= 24 ? 42 : n >= 12 ? 46 : 50;

    interface PackedWord {
      item: TagCloudItem;
      x: number;
      y: number;
      fontSize: number;
      fontWeight: number;
      colorClass: string;
      halfW: number;
      halfH: number;
      rank: number;
    }

    const packAtScale = (scale: number, allowPartial: boolean): PackedWord[] | null => {
      const placed: PackedWord[] = [];

      for (let i = 0; i < sorted.length; i++) {
        const item = sorted[i];
        const countNorm =
          countRange > 0 ? Math.pow((item.count - minCount) / countRange, 0.62) : 0;
        const rankNorm = n > 1 ? Math.pow(1 - i / (n - 1), 1.15) : 1;
        const score = countRange > 0 ? countNorm * 0.8 + rankNorm * 0.2 : rankNorm;

        const fontWeight = score >= 0.68 ? 700 : score >= 0.34 ? 600 : 500;
        let fontSize = (minFontBase + score * (maxFontBase - minFontBase)) * scale;

        // Prevent unusually long genre labels from breaking circular proportions
        const rawW = measureTagWidth(item.genre, fontSize, fontWeight);
        const maxWordW = RADIUS * (i < 4 ? 1.56 : 1.38);
        if (rawW > maxWordW && rawW > 0) {
          fontSize = Math.max(10, fontSize * (maxWordW / rawW));
        }

        const measuredW = measureTagWidth(item.genre, fontSize, fontWeight);
        const halfW = measuredW / 2 + 3.4;
        const halfH = (fontSize * 0.94) / 2 + 1.8;

        const colorClass =
          score >= 0.72 || i === 0
            ? 'text-[#56CEB2]'
            : score >= 0.42
              ? 'text-white'
              : score >= 0.18
                ? 'text-white/75'
                : 'text-white/55';

        let bestX = CX;
        let bestY = CY;
        let bestScore = Infinity;
        let found = false;

        if (i === 0) {
          found = true;
        } else {
          const startAngle = (i * 2.399963229728653) % (Math.PI * 2);
          let foundAtRadius = -1;

          for (let r = 2; r <= RADIUS; r += 2.6) {
            // Once we have a valid placement, check a few extra rings to minimize farthest-corner radius
            if (foundAtRadius >= 0 && r > foundAtRadius + 14) {
              break;
            }
            const dTheta = Math.max(0.085, 5.2 / Math.max(10, r));
            const steps = Math.ceil((Math.PI * 2) / dTheta);

            for (let s = 0; s < steps; s++) {
              const theta = startAngle + s * dTheta;
              const x = CX + r * Math.cos(theta);
              const y = CY + r * Math.sin(theta);

              // Exact distance of the word rectangle's farthest corner from circle center
              const cornerX = Math.abs(x - CX) + halfW;
              const cornerY = Math.abs(y - CY) + halfH;
              const cornerDistSq = cornerX * cornerX + cornerY * cornerY;
              if (cornerDistSq > RADIUS * RADIUS) {
                continue;
              }
              if (cornerDistSq >= bestScore) {
                continue;
              }

              let overlaps = false;
              for (let j = 0; j < placed.length; j++) {
                const p = placed[j];
                if (
                  Math.abs(x - p.x) < halfW + p.halfW &&
                  Math.abs(y - p.y) < halfH + p.halfH
                ) {
                  overlaps = true;
                  break;
                }
              }

              if (!overlaps) {
                bestX = x;
                bestY = y;
                bestScore = cornerDistSq;
                found = true;
                if (foundAtRadius < 0) {
                  foundAtRadius = r;
                }
              }
            }
          }
        }

        if (!found) {
          if (!allowPartial) return null;
          continue;
        }

        placed.push({
          item,
          x: bestX,
          y: bestY,
          fontSize,
          fontWeight,
          colorClass,
          halfW,
          halfH,
          rank: i,
        });
      }

      return placed;
    };

    let words: PackedWord[] | null = null;
    for (const scale of [1, 0.92, 0.84, 0.76, 0.68]) {
      words = packAtScale(scale, false);
      if (words) break;
    }
    if (!words) {
      words = packAtScale(0.64, true) ?? [];
    }
    if (words.length === 0) return null;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const w of words) {
      minX = Math.min(minX, w.x - w.halfW);
      maxX = Math.max(maxX, w.x + w.halfW);
      minY = Math.min(minY, w.y - w.halfH);
      maxY = Math.max(maxY, w.y + w.halfH);
    }

    const pad = 10;
    const vbX = Math.floor(minX - pad);
    const vbY = Math.floor(minY - pad);
    const vbW = Math.ceil(maxX - minX + pad * 2);
    const vbH = Math.ceil(maxY - minY + pad * 2);

    return {
      words,
      viewBox: `${vbX} ${vbY} ${vbW} ${vbH}`,
    };
  }, [tags]);

  return (
    <motion.section
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={STAT_VIEWPORT}
      transition={{ duration: 0.5, ease: STAT_EASE }}
      className="space-y-4"
    >
      <ChartExplainTitle
        title={tr('NUVEM DE ETIQUETAS', 'GENRE CLOUD')}
        chartKey="tagCloud"
        onOpen={() => setExplainOpen(true)}
      />
      <ChartExplainModal
        open={explainOpen}
        chartKey="tagCloud"
        onClose={() => setExplainOpen(false)}
      />

      {tags.length === 0 || !cloudLayout ? (
        <div className="ui-card rounded-[22px] p-6 text-center">
          <p className="text-xs text-[#8E8FA6]">
            {tr(
              'Os gêneros das suas faixas importadas formarão sua nuvem sonora aqui.',
              'Genres from your imported tracks will shape your sound cloud here.'
            )}
          </p>
        </div>
      ) : (
        <div className="py-2 flex justify-center">
          <svg
            viewBox={cloudLayout.viewBox}
            className="w-full max-w-[360px] h-auto overflow-visible"
            role="img"
            aria-label={tr('Nuvem de gêneros por frequência', 'Frequency genre cloud')}
          >
            {cloudLayout.words.map((node, idx) => (
              <motion.g
                key={node.item.genre}
                initial={{ opacity: 0, scale: 0.84 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={STAT_VIEWPORT}
                transition={{
                  duration: 0.4,
                  delay: Math.min(0.42, idx * 0.018),
                  ease: STAT_EASE,
                }}
                whileTap={{ scale: 0.93 }}
                style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
              >
                <text
                  x={node.x}
                  y={node.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectGenre(node.item.genre)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectGenre(node.item.genre);
                    }
                  }}
                  style={{
                    fontSize: `${node.fontSize.toFixed(2)}px`,
                    fontWeight: node.fontWeight,
                    letterSpacing: '-0.02em',
                    transformBox: 'fill-box',
                    transformOrigin: 'center',
                  }}
                  className={`fill-current select-none cursor-pointer transition-opacity hover:opacity-100 ${node.colorClass}`}
                >
                  <title>{`${node.item.genre} (${node.item.count})`}</title>
                  {node.item.genre}
                </text>
              </motion.g>
            ))}
          </svg>
        </div>
      )}
    </motion.section>
  );
}

/* ============================================================================
 * 7. IMPRESSÃO MUSICAL (Circular 5-Axis Spider + 2x2 Level Cards)
 * ============================================================================ */
interface MusicalImpressionChartProps {
  axes: {
    consistencia: number;
    taxaDescoberta: number;
    variacao: number;
    foco: number;
    taxaRepeticao: number;
  };
  cards: {
    consistencia: ImpressionLevel;
    repeticao: ImpressionLevel;
    descoberta: ImpressionLevel;
    foco: ImpressionLevel;
  };
  leadText: string;
  insight: string;
}

export function MusicalImpressionChart({
  axes,
  cards,
  leadText,
  insight,
}: MusicalImpressionChartProps) {
  const { tr } = useI18n();
  const [explainOpen, setExplainOpen] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);
  const inView = useInView(sectionRef, { once: true, amount: 0.08 });
  useRevealHaptic(inView);

  const axisList = [
    { label: tr('Consistência', 'Consistency'), value: axes.consistencia },
    { label: tr('Exploração', 'Exploration'), value: axes.taxaDescoberta },
    { label: tr('Diversidade', 'Diversity'), value: axes.variacao },
    { label: tr('Imersão', 'Immersion'), value: axes.foco },
    { label: tr('Repetição', 'Replay rate'), value: axes.taxaRepeticao },
  ];

  const cx = 170;
  const cy = 142;
  const maxR = 86;
  const hasData = axisList.some((a) => a.value > 0);

  const pointAt = (index: number, radius: number) => {
    const angle = ((index * 72 - 90) * Math.PI) / 180;
    return {
      x: cx + radius * Math.cos(angle),
      y: cy + radius * Math.sin(angle),
    };
  };

  const polyPoints = axisList
    .map((a, idx) => {
      const p = pointAt(idx, (Math.max(10, a.value) / 100) * maxR);
      return `${p.x},${p.y}`;
    })
    .join(' ');

  const cardRows = [
    { title: tr('Consistência', 'Consistency'), data: cards.consistencia },
    { title: tr('Repetição', 'Replay loyalty'), data: cards.repeticao },
    { title: tr('Exploração', 'Exploration'), data: cards.descoberta },
    { title: tr('Imersão', 'Immersion'), data: cards.foco },
  ];

  return (
    <motion.section
      ref={sectionRef}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: 0.5, ease: STAT_EASE }}
      className="space-y-4"
    >
      <ChartExplainTitle
        title={tr('IMPRESSÃO MUSICAL', 'MUSICAL IMPRESSION')}
        chartKey="impression"
        onOpen={() => setExplainOpen(true)}
      />
      <ChartExplainModal
        open={explainOpen}
        chartKey="impression"
        onClose={() => setExplainOpen(false)}
      />

      <div
        className="flex justify-center cursor-pointer"
        onClick={() => setExplainOpen(true)}
      >
        <svg viewBox="0 0 340 272" className="w-full h-auto">
          {/* Concentric circular webs matching image_42c53e8b.png */}
          {[0.48, 1].map((lvl) => (
            <circle
              key={lvl}
              cx={cx}
              cy={cy}
              r={maxR * lvl}
              fill="none"
              stroke="var(--chart-grid)"
              strokeWidth="1"
            />
          ))}

          {axisList.map((_, idx) => {
            const p = pointAt(idx, maxR);
            return (
              <line
                key={`imp-spoke-${idx}`}
                x1={cx}
                y1={cy}
                x2={p.x}
                y2={p.y}
                stroke="var(--chart-grid)"
                strokeWidth="1"
              />
            );
          })}

          {hasData && (
            <>
              {(() => {
                const avgImp =
                  axisList.reduce((sum, a) => sum + a.value, 0) / Math.max(1, axisList.length);
                const impPurple = getPurpleShadeByIntensity(avgImp / 100);
                return (
                  <>
                    <motion.polygon
                      initial={{ opacity: 0, scale: 0.25 }}
                      animate={{ opacity: inView ? 1 : 0, scale: inView ? 1 : 0.25 }}
                      transition={{ duration: 0.72, delay: 0.08, ease: STAT_EASE }}
                      points={polyPoints}
                      fill={impPurple}
                      fillOpacity={0.3}
                      stroke={impPurple}
                      strokeWidth="2"
                      strokeLinejoin="round"
                      style={{ transformOrigin: `${cx}px ${cy}px` }}
                    />
                    {axisList.map((a, idx) => {
                      const p = pointAt(idx, (Math.max(10, a.value) / 100) * maxR);
                      return (
                        <motion.circle
                          key={`imp-dot-${idx}`}
                          cx={p.x}
                          cy={p.y}
                          r="4.8"
                          fill={getPurpleShadeByIntensity(a.value / 100)}
                          initial={{ opacity: 0, scale: 0 }}
                          animate={{ opacity: inView ? 1 : 0, scale: inView ? 1 : 0 }}
                          transition={{
                            duration: 0.36,
                            delay: 0.22 + idx * 0.055,
                            ease: STAT_EASE,
                          }}
                          style={{ transformOrigin: `${p.x}px ${p.y}px` }}
                        />
                      );
                    })}
                  </>
                );
              })()}
            </>
          )}

          {axisList.map((a, idx) => {
            const labelRadius = idx === 0 ? maxR + 18 : idx === 2 || idx === 3 ? maxR + 18 : maxR + 14;
            const p = pointAt(idx, labelRadius);
            const anchor = idx === 0 ? 'middle' : idx === 1 || idx === 2 ? 'start' : 'end';
            const adjustedX =
              idx === 1 ? Math.min(272, p.x) : idx === 4 ? Math.max(68, p.x) : p.x;
            const lines = a.label.split('\n');
            return (
              <text
                key={a.label}
                x={adjustedX}
                y={p.y}
                textAnchor={anchor}
                className="fill-[#7E7F96] text-[10.5px]"
              >
                {lines.map((ln, lnIdx) => (
                  <tspan key={ln} x={adjustedX} dy={lnIdx === 0 ? 0 : 12}>
                    {ln}
                  </tspan>
                ))}
              </text>
            );
          })}
        </svg>
      </div>

      {/* 2x2 Metric Level Cards */}
      <div className="grid grid-cols-2 gap-3">
        {cardRows.map((card, idx) => {
          const isMonoCard =
            card.data.color === '#7C6CF6' || card.data.color === '#E4E4E7';
          const barColor = isMonoCard
            ? getPurpleShadeByIntensity(card.data.score / 100)
            : card.data.color;
          const barWidth = `${Math.max(8, card.data.score)}%`;
          return (
            <motion.div
              key={card.title}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: inView ? 1 : 0, y: inView ? 0 : 12 }}
              transition={{ duration: 0.42, delay: 0.08 + idx * 0.06, ease: STAT_EASE }}
              className="ui-card rounded-[22px] p-3.5 space-y-2.5"
            >
              <p className="text-xs text-[#9A9BB2]">{card.title}</p>
              <div className="h-2.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                <motion.div
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: inView ? 1 : 0 }}
                  transition={{ duration: 0.68, delay: 0.14 + idx * 0.07, ease: STAT_EASE }}
                  className="h-full rounded-full origin-left will-change-transform"
                  style={{ width: barWidth, backgroundColor: barColor }}
                />
              </div>
              <p className="text-xs font-medium" style={{ color: barColor }}>
                {card.data.score === 0 ? 'Sem dados' : card.data.label}
              </p>
            </motion.div>
          );
        })}
      </div>

      <InsightCallout text={insight || leadText} />
    </motion.section>
  );
}

/* ============================================================================
 * 8. DISTRIBUIÇÃO DE ESCUTA (Interactive Precision Ring) & COMPATIBILITY GAUGE
 * ============================================================================ */
interface AlbumDonutChartProps {
  total: number;
  segments: Array<{ label: string; pct: number; color: string }>;
  title?: string;
  subtitle?: string;
}

export function AlbumDonutChart({
  total,
  segments,
  title = 'DISTRIBUIÇÃO DE ESCUTA',
  subtitle,
}: AlbumDonutChartProps) {
  const { tr } = useI18n();
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [explainOpen, setExplainOpen] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);
  const inView = useInView(sectionRef, { once: true, amount: 0.15 });

  // Thin ring with flat ends and exact, even gaps between slices (real arc paths, no dash tricks)
  const SIZE = 240;
  const C = SIZE / 2;
  const R = 96;
  const STROKE = 14;
  const GAP_DEG = 3.2;
  const MIN_DEG = 7;
  const POP = 6;

  const resolvedSegments = segments.map((seg) => ({
    ...seg,
    resolvedColor:
      seg.color === '#7C6CF6' || seg.color === '#E4E4E7'
        ? getPurpleShadeByIntensity(seg.pct / 100)
        : seg.color,
  }));

  const n = resolvedSegments.length;
  const sumPct = resolvedSegments.reduce((s, item) => s + Math.max(1, item.pct), 0) || 100;
  const available = 360 - (n > 1 ? GAP_DEG * n : 0);
  const rawDeg = resolvedSegments.map((s) => (Math.max(1, s.pct) / sumPct) * available);
  // Keep tiny slices visible, taking the difference from the big ones proportionally
  const boosted = rawDeg.map((d) => Math.max(MIN_DEG, d));
  const extra = boosted.reduce((a, b) => a + b, 0) - available;
  const shrinkable = boosted.reduce((a, d) => a + (d > MIN_DEG ? d - MIN_DEG : 0), 0) || 1;
  const degs = boosted.map((d) => (d > MIN_DEG ? d - (extra * (d - MIN_DEG)) / shrinkable : d));

  const polar = (deg: number, r = R) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [C + r * Math.cos(rad), C + r * Math.sin(rad)] as const;
  };

  let cursor = n > 1 ? GAP_DEG / 2 : 0;
  const arcs = resolvedSegments.map((seg, idx) => {
    const sweep = n === 1 ? 359.99 : degs[idx];
    const start = cursor;
    const end = start + sweep;
    cursor = end + (n > 1 ? GAP_DEG : 0);
    const [x1, y1] = polar(start);
    const [x2, y2] = polar(end);
    const mid = ((start + end) / 2 - 90) * (Math.PI / 180);
    const estPlays = total > 0 ? Math.max(1, Math.round((seg.pct / 100) * total)) : 0;
    return {
      ...seg,
      idx,
      d: `M ${x1.toFixed(3)} ${y1.toFixed(3)} A ${R} ${R} 0 ${sweep > 180 ? 1 : 0} 1 ${x2.toFixed(3)} ${y2.toFixed(3)}`,
      popX: Math.cos(mid) * POP,
      popY: Math.sin(mid) * POP,
      estPlays,
    };
  });

  const RING_RADII = [96, 74, 52];
  const ringArcs = arcs.slice(0, RING_RADII.length).map((arc, i) => ({ ...arc, r: RING_RADII[i] }));
  const activeArc = selectedIdx !== null && selectedIdx < arcs.length ? arcs[selectedIdx] : null;
  const topArc = arcs[0] ?? null;
  const toggle = (idx: number) => {
    triggerHaptic('selection');
    setSelectedIdx((prev) => (prev === idx ? null : idx));
  };

  return (
    <motion.section
      ref={sectionRef}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: 0.5, ease: STAT_EASE }}
      className="space-y-4"
    >
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <ChartExplainTitle title={title} chartKey="distribution" onOpen={() => setExplainOpen(true)} />
          {subtitle && <p className="text-[11px] ui-muted mt-0.5 truncate">{subtitle}</p>}
        </div>
        <AnimatePresence initial={false} mode="wait">
          {activeArc ? (
            <motion.button
              key="reset"
              type="button"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              whileTap={{ scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 520, damping: 40 }}
              onClick={() => setSelectedIdx(null)}
              className="ui-seg-off px-2.5 py-1 rounded-full text-[10.5px] font-medium shrink-0"
            >
              {tr('Ver total', 'Show total')}
            </motion.button>
          ) : (
            arcs.length > 1 && (
              <motion.span
                key="hint"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="text-[10.5px] ui-muted shrink-0"
              >
                {tr('Toque nas fatias', 'Tap slices')}
              </motion.span>
            )
          )}
        </AnimatePresence>
      </div>

      <ChartExplainModal
        open={explainOpen}
        chartKey="distribution"
        customTitle={title}
        onClose={() => setExplainOpen(false)}
      />

      {/* Same language as the musical coefficient: thick concentric rings with round caps,
          one per leading share (up to 3), the big number in the middle */}
      <div className="flex justify-center">
        <div className="relative w-full aspect-square flex items-center justify-center">
          <svg
            viewBox="12 12 216 216"
            className="w-full h-full select-none"
            role="img"
            aria-label={title}
          >
            {ringArcs.map((ring) => {
              const circ = 2 * Math.PI * ring.r;
              const visiblePct = ring.pct > 0 ? Math.max(8, ring.pct) : 0;
              const dashOffset = circ * (1 - visiblePct / 100);
              const isSelected = selectedIdx === ring.idx;
              const isDimmed = selectedIdx !== null && !isSelected;
              return (
                <g
                  key={`ring-${ring.label}-${ring.idx}`}
                  className="cursor-pointer"
                  onClick={() => toggle(ring.idx)}
                >
                  <circle cx={120} cy={120} r={ring.r} fill="none" stroke="var(--chart-track)" strokeWidth="17" />
                  {visiblePct > 0 && total > 0 && (
                    <motion.circle
                      cx={120}
                      cy={120}
                      r={ring.r}
                      fill="none"
                      stroke={ring.resolvedColor}
                      strokeWidth="17"
                      strokeLinecap="round"
                      strokeDasharray={circ}
                      initial={{ strokeDashoffset: circ, opacity: 1 }}
                      animate={{
                        strokeDashoffset: inView ? dashOffset : circ,
                        opacity: isDimmed ? 0.28 : 1,
                      }}
                      transition={{
                        strokeDashoffset: { duration: 0.72, delay: 0.04 + ring.idx * 0.08, ease: STAT_EASE },
                        opacity: { duration: 0.22 },
                      }}
                      onAnimationComplete={() => {
                        if (inView && ring.idx === ringArcs.length - 1) statRevealHaptic('light');
                      }}
                      transform="rotate(-90 120 120)"
                    />
                  )}
                  {/* Rank at the 12 o'clock cap, like the coefficient's cap icons */}
                  <text
                    x={120}
                    y={120 - ring.r + 3.2}
                    textAnchor="middle"
                    fontSize="8.5"
                    fontWeight="700"
                    fill="var(--chart-cap-icon)"
                    opacity={ring.pct > 0 ? 0.85 : 0.35}
                    className="font-mono pointer-events-none"
                  >
                    {ring.idx + 1}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Center readout: total, or the tapped share */}
          <button
            type="button"
            onClick={() => activeArc && setSelectedIdx(null)}
            className="absolute inset-0 m-auto w-[120px] h-[120px] rounded-full flex flex-col items-center justify-center text-center focus:outline-none"
            aria-label={activeArc ? tr('Voltar ao total', 'Back to total') : `Total: ${total}`}
          >
            <AnimatePresence mode="wait" initial={false}>
              {activeArc ? (
                <motion.div
                  key={`sel-${activeArc.idx}`}
                  initial={{ opacity: 0, scale: 0.88 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.88 }}
                  transition={{ duration: 0.2, ease: STAT_EASE }}
                  className="flex flex-col items-center min-w-0"
                >
                  <span className="font-mono text-5xl font-medium leading-none tabular-nums text-white">
                    {activeArc.pct}
                    <span className="text-lg ui-muted">%</span>
                  </span>
                  <span className="mt-1.5 text-[11px] font-medium text-white truncate max-w-[110px]">
                    {activeArc.label}
                  </span>
                </motion.div>
              ) : (
                <motion.span
                  key="total"
                  initial={{ opacity: 0, scale: 0.84 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.88 }}
                  transition={{ duration: 0.4, ease: STAT_EASE }}
                  className="font-mono text-5xl font-medium text-white tabular-nums"
                >
                  <AnimatedNumber value={total} duration={0.9} haptic />
                </motion.span>
              )}
            </AnimatePresence>
          </button>
        </div>
      </div>

      {/* Leading shares as columns, like the coefficient's songs / artists / albums */}
      {ringArcs.length > 0 && total > 0 && (
        <div
          className="grid gap-3 text-center"
          style={{ gridTemplateColumns: `repeat(${ringArcs.length}, minmax(0, 1fr))` }}
        >
          {ringArcs.map((ring) => (
            <motion.button
              key={`col-${ring.label}-${ring.idx}`}
              type="button"
              initial={{ opacity: 0, y: 10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={STAT_VIEWPORT}
              whileTap={{ scale: 0.95 }}
              transition={{ duration: 0.42, delay: 0.14 + ring.idx * 0.06, ease: STAT_EASE }}
              onClick={() => toggle(ring.idx)}
              className="min-w-0 focus:outline-none"
            >
              <p className="font-mono text-2xl font-medium text-white tabular-nums">
                <AnimatedNumber value={ring.pct} duration={0.75} />
                <span className="text-sm ui-muted">%</span>
              </p>
              <p className="mt-0.5 flex items-center justify-center gap-1.5 min-w-0">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: ring.resolvedColor }} />
                <span className="text-xs text-[#7E7F96] truncate">{ring.label}</span>
              </p>
            </motion.button>
          ))}
        </div>
      )}

      {/* Breakdown: same row style as the rankings (dot, name, plays, %, thin share bar) */}
      {arcs.length > 0 && (
        <div>
          {arcs.map((arc) => {
            const isSelected = selectedIdx === arc.idx;
            const isDimmed = selectedIdx !== null && !isSelected;
            return (
              <motion.button
                key={`row-${arc.label}-${arc.idx}`}
                type="button"
                whileTap={{ scale: 0.985 }}
                onClick={() => toggle(arc.idx)}
                animate={{ opacity: isDimmed ? 0.4 : 1 }}
                transition={{ duration: 0.2 }}
                className={`ui-row w-full flex items-center gap-3 px-2 py-2.5 rounded-xl text-left min-w-0 ${
                  isSelected ? 'bg-white/[0.06]' : ''
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: arc.resolvedColor }} />
                <span className="flex-1 min-w-0 flex flex-col gap-1.5">
                  <MarqueeText
                    as="span"
                    text={arc.label}
                    className={`text-[13px] font-medium min-w-0 ${isSelected ? 'text-white' : 'text-zinc-200'}`}
                  />
                  <span className="ui-bar-track block h-[3px] w-full rounded-full overflow-hidden">
                    <motion.span
                      className="block h-full rounded-full origin-left"
                      style={{ backgroundColor: arc.resolvedColor }}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: inView ? Math.max(0.03, arc.pct / 100) : 0 }}
                      transition={{ type: 'spring', stiffness: 170, damping: 24, delay: 0.12 + arc.idx * 0.06 }}
                    />
                  </span>
                </span>
                <span className="font-mono text-[11px] ui-muted tabular-nums shrink-0">{arc.estPlays}x</span>
                <span className="font-mono text-[13px] font-semibold text-white tabular-nums shrink-0 w-10 text-right">
                  {arc.pct}%
                </span>
              </motion.button>
            );
          })}
        </div>
      )}
    </motion.section>
  );
}

interface CompatibilityGaugeProps {
  scorePct: number;
  peerName: string;
  verdict: string;
}

export function CompatibilityGauge({ scorePct, peerName, verdict }: CompatibilityGaugeProps) {
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const ringColor = scorePct >= 70 ? '#5EE0B5' : scorePct >= 50 ? '#E4E4E7' : '#E87564';
  const strokeDashoffset = circumference * (1 - scorePct / 100);

  return (
    <motion.div
      initial={{ opacity: 0, y: 16, scale: 0.97 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={STAT_VIEWPORT}
      transition={{ duration: 0.5, ease: STAT_EASE }}
      className="ui-card rounded-[28px] px-6 py-8 flex flex-col items-center text-center"
    >
      <div className="relative w-full max-w-[280px] aspect-square flex items-center justify-center">
        <svg viewBox="8 8 144 144" className="w-full h-full -rotate-90">
          <circle cx="80" cy="80" r={radius} fill="none" stroke="var(--chart-track)" strokeWidth="11" />
          <motion.circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke={ringColor}
            strokeWidth="11"
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            whileInView={{ strokeDashoffset }}
            viewport={STAT_VIEWPORT}
            transition={{ duration: 0.95, delay: 0.08, ease: STAT_EASE }}
          />
        </svg>
        <span
          className="absolute font-mono text-5xl font-semibold tabular-nums"
          style={{ color: ringColor }}
        >
          <AnimatedNumber value={scorePct} duration={0.9} />%
        </span>
      </div>

      <p className="text-sm text-[#9A9BB2] mt-5 max-w-[230px] leading-relaxed">
        Sua compatibilidade com {peerName} é{' '}
        <span className="font-semibold" style={{ color: ringColor }}>
          {verdict}
        </span>
      </p>
    </motion.div>
  );
}
