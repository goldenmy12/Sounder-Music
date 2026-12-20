/**
 * Rewind — the monthly and yearly recap told as full-screen stories: tap right/left to move,
 * hold to pause, share a summary card at any point.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Play, Rewind, Share2, X } from 'lucide-react';
import {
  computeRewind,
  rewindPeriodId,
  type RewindData,
  type RewindPeriod,
  type RewindPersonality,
} from '../analytics/rewindEngine';
import { useRewindArchiveVersion } from '../analytics/rewindArchive';
import { shareRewindCard } from '../analytics/rewindShareCard';
import { useBackHandler } from '../hooks/useBackHandler';
import { useI18n } from '../i18n/translations';
import type { Track } from '../types/music';
import { triggerHaptic } from '../utils/haptics';
import { ArtistPortrait } from './ArtistPortrait';

interface RewindTheme {
  bg: string;
  blobs: [string, string, string];
  ink: string;
  accent: string;
}

const THEMES: Record<string, RewindTheme> = {
  intro: { bg: '#1b0a3a', blobs: ['#ff3d6e', '#7b2cff', '#ff9a3d'], ink: '#ffffff', accent: '#c6ff4a' },
  minutes: { bg: '#ff5b45', blobs: ['#ff2d87', '#ffb23d', '#8a3dff'], ink: '#140a1f', accent: '#c6ff4a' },
  day: { bg: '#2d0f4f', blobs: ['#d14bff', '#ff4f7b', '#3a7bff'], ink: '#ffffff', accent: '#f1a7ff' },
  hour: { bg: '#0b3436', blobs: ['#2affc0', '#1a7bff', '#c6ff4a'], ink: '#ffffff', accent: '#7dffb5' },
  genre: { bg: '#c6ff4a', blobs: ['#2affc0', '#ffe14a', '#5cf0ff'], ink: '#0f1a05', accent: '#3a0ca3' },
  artist: { bg: '#3a0ca3', blobs: ['#ff4fd8', '#4361ee', '#ff7a45'], ink: '#ffffff', accent: '#ffd166' },
  artists: { bg: '#a5a9ff', blobs: ['#ff7ad9', '#ffffff', '#6c5cff'], ink: '#140a3a', accent: '#ff3d6e' },
  song: { bg: '#120d1c', blobs: ['#ff3d6e', '#7b2cff', '#2affc0'], ink: '#ffffff', accent: '#2affc0' },
  songs: { bg: '#ff8a3d', blobs: ['#ff3d6e', '#ffd23d', '#ff5b45'], ink: '#1f0a05', accent: '#ffffff' },
  album: { bg: '#0b1d3a', blobs: ['#3a7bff', '#2affc0', '#9b5cff'], ink: '#ffffff', accent: '#7cc4ff' },
  discover: { bg: '#ff3d8b', blobs: ['#ffb23d', '#7a2cff', '#ff5b45'], ink: '#1a0510', accent: '#ffffff' },
  persona: { bg: '#14092b', blobs: ['#c6ff4a', '#ff3d6e', '#7b2cff'], ink: '#ffffff', accent: '#c6ff4a' },
  summary: { bg: '#241040', blobs: ['#ff3d6e', '#7b2cff', '#ff9a3d'], ink: '#ffffff', accent: '#c6ff4a' },
  months: { bg: '#0d2a22', blobs: ['#2affc0', '#c6ff4a', '#3a7bff'], ink: '#ffffff', accent: '#c6ff4a' },
};

const SLIDE_MS = 6500;
const MONTHS_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_INITIALS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const MONTHS_ABBR_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const MONTHS_ABBR_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEK_INITIALS_PT = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'];
const WEEK_INITIALS_EN = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** Words for the period on screen: "novembro" / "2026", "em novembro" / "este ano"... */
function periodWords(data: RewindData, isEn: boolean) {
  const isMonth = data.month !== null;
  const monthName = isMonth ? (isEn ? MONTHS_EN : MONTHS_PT)[data.month!] : '';
  const prevName = isMonth
    ? (isEn ? MONTHS_EN : MONTHS_PT)[(data.month! + 11) % 12]
    : String(data.year - 1);
  return {
    isMonth,
    monthName,
    /** "novembro" or "2026" */
    name: isMonth ? monthName : String(data.year),
    /** "em novembro" / "in November", or "este ano" / "this year" */
    inPeriod: isMonth ? (isEn ? `in ${monthName}` : `em ${monthName}`) : isEn ? 'this year' : 'este ano',
    /** "o seu novembro" / "your November", or "o seu ano" / "your year" */
    yourPeriod: isMonth ? (isEn ? `your ${monthName}` : `seu ${monthName}`) : isEn ? 'your year' : 'seu ano',
    prevName,
  };
}

const rise = (delay = 0) => ({
  initial: { opacity: 0, y: 26 },
  animate: { opacity: 1, y: 0 },
  transition: { type: 'spring' as const, stiffness: 210, damping: 24, delay },
});

function useCountUp(target: number, durationMs = 1400, delayMs = 250): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now() + delayMs;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / durationMs));
      setValue(target * (1 - Math.pow(1 - t, 4)));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs, delayMs]);
  return value;
}

function Backdrop({ theme }: { theme: RewindTheme }) {
  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: theme.bg }} aria-hidden="true">
      <div className="rewind-blob rewind-blob-a" style={{ background: `radial-gradient(circle, ${theme.blobs[0]} 0%, transparent 68%)` }} />
      <div className="rewind-blob rewind-blob-b" style={{ background: `radial-gradient(circle, ${theme.blobs[1]} 0%, transparent 68%)` }} />
      <div className="rewind-blob rewind-blob-c" style={{ background: `radial-gradient(circle, ${theme.blobs[2]} 0%, transparent 68%)` }} />
      <svg className="rewind-ribbon absolute -left-10 bottom-[-8%] w-[130%] h-[42%]" viewBox="0 0 400 160" preserveAspectRatio="none">
        <path
          d="M -10 120 C 60 20, 120 170, 190 90 S 300 10, 410 70"
          fill="none"
          stroke={theme.blobs[1]}
          strokeOpacity="0.55"
          strokeWidth="16"
          strokeLinecap="round"
        />
        <path
          d="M -10 120 C 60 20, 120 170, 190 90 S 300 10, 410 70"
          fill="none"
          stroke={theme.ink}
          strokeOpacity="0.16"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

function Burst({ color, className = '' }: { color: string; className?: string }) {
  const spikes = 14;
  const pts: string[] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? 50 : 30;
    const a = (Math.PI * i) / spikes;
    pts.push(`${50 + r * Math.cos(a)},${50 + r * Math.sin(a)}`);
  }
  return (
    <svg viewBox="0 0 100 100" className={`rewind-spin ${className}`} aria-hidden="true">
      <polygon points={pts.join(' ')} fill={color} />
    </svg>
  );
}

function Cover({ src, className = '', style }: { src?: string; className?: string; style?: CSSProperties }) {
  return src ? (
    <img src={src} alt="" draggable={false} className={`object-cover ${className}`} style={style} />
  ) : (
    <div className={`bg-white/15 ${className}`} style={style} />
  );
}

function BigNumber({ value, locale, className = '' }: { value: number; locale: string; className?: string }) {
  const v = useCountUp(value);
  return <span className={`tabular-nums ${className}`}>{Math.round(v).toLocaleString(locale)}</span>;
}

/* ------------------------------------------------------------------------- */
/* Slides                                                                     */
/* ------------------------------------------------------------------------- */

interface SlideCtx {
  data: RewindData;
  theme: RewindTheme;
  tr: (pt: string, en: string) => string;
  isEn: boolean;
  locale: string;
  onPlayTrack?: (track: Track) => void;
}

function IntroSlide({ data, theme, tr, isEn }: SlideCtx) {
  const words = periodWords(data, isEn);
  const bigText = words.isMonth ? (isEn ? MONTHS_ABBR_EN : MONTHS_ABBR_PT)[data.month!] : String(data.year);
  const covers = data.covers.length > 0 ? data.covers : [''];
  const row = (offset: number) => Array.from({ length: 6 }, (_, i) => covers[(i + offset) % covers.length]);
  return (
    <div className="relative h-full flex flex-col">
      <div className="absolute inset-x-[-30%] top-[18%] flex flex-col gap-3 rotate-[-12deg] opacity-90">
        {[0, 3, 6].map((off, r) => (
          <div key={off} className={`flex gap-3 ${r % 2 ? 'rewind-drift-rev' : 'rewind-drift'}`}>
            {row(off).concat(row(off)).map((src, i) => (
              <Cover key={i} src={src} className="w-28 h-28 rounded-2xl shrink-0 shadow-[0_12px_30px_rgba(0,0,0,0.45)]" />
            ))}
          </div>
        ))}
      </div>
      <motion.p {...rise(0.1)} className="relative text-[26px] font-bold leading-tight" style={{ color: theme.ink }}>
        {words.isMonth
          ? tr(`Seu ${words.monthName} em música`, `Your ${words.monthName} in music`)
          : data.inProgress
            ? tr(`Seu ${data.year} até agora`, `Your ${data.year} so far`)
            : tr(`Seu ${data.year} em música`, `Your ${data.year} in music`)}
      </motion.p>
      <div className="relative mt-auto mb-[16%] flex flex-col items-center text-center">
        <motion.div
          initial={{ scale: 0.4, opacity: 0, rotate: -8 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 160, damping: 13, delay: 0.35 }}
          className="relative"
        >
          <Burst color={theme.blobs[0]} className="absolute -inset-10 w-[calc(100%+5rem)] h-[calc(100%+5rem)] opacity-90" />
          <span className="relative block text-[96px] font-black tracking-[-0.06em] leading-none" style={{ color: theme.ink }}>
            {bigText}
          </span>
          {words.isMonth && (
            <span className="relative block mt-1 text-[22px] font-black tracking-[-0.03em] opacity-80" style={{ color: theme.ink }}>
              {data.year}
            </span>
          )}
        </motion.div>
        <motion.div {...rise(0.6)} className="mt-6 inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[15px] font-bold" style={{ background: theme.accent, color: '#120a1c' }}>
          <Rewind className="w-4 h-4 fill-current" /> Rewind
        </motion.div>
        <motion.p {...rise(0.8)} className="mt-4 text-[16px] font-medium opacity-85" style={{ color: theme.ink }}>
          {tr('Vamos rebobinar o que você ouviu.', "Let's rewind what you listened to.")}
        </motion.p>
      </div>
    </div>
  );
}

function MinutesSlide({ data, theme, tr, locale, isEn }: SlideCtx) {
  const words = periodWords(data, isEn);
  const prevMin = data.previousMinutes;
  const deltaPct = prevMin && prevMin > 0 ? Math.round(((data.totalMinutes - prevMin) / prevMin) * 100) : null;
  const minutes = Math.round(data.totalMinutes);
  const hours = Math.floor(minutes / 60);
  const days = (minutes / 1440).toLocaleString(locale, { maximumFractionDigits: minutes >= 1440 ? 1 : 2 });
  return (
    <div className="relative h-full flex flex-col">
      <motion.p {...rise(0.1)} className="text-[28px] font-black leading-[1.05] tracking-[-0.03em]" style={{ color: theme.ink }}>
        {words.isMonth
          ? tr(`Em ${words.monthName} você ouviu por`, `In ${words.monthName} you listened for`)
          : data.inProgress
            ? tr('Este ano, até agora, você ouviu por', 'This year so far you listened for')
            : tr('Este ano você ouviu por', 'This year you listened for')}
      </motion.p>
      <div className="relative flex-1 flex flex-col justify-center">
        <svg viewBox="0 0 200 200" className="absolute right-[-18%] top-1/2 -translate-y-1/2 w-[95%] opacity-70" aria-hidden="true">
          {[90, 72, 54].map((r, i) => (
            <motion.circle
              key={r}
              cx="100"
              cy="100"
              r={r}
              fill="none"
              stroke={i === 1 ? theme.accent : theme.ink}
              strokeOpacity={i === 1 ? 1 : 0.35}
              strokeWidth={i === 1 ? 5 : 2}
              strokeLinecap="round"
              initial={{ pathLength: 0, rotate: -90 }}
              animate={{ pathLength: [0.82, 0.68, 0.9][i] }}
              transition={{ duration: 1.6, delay: 0.25 + i * 0.15, ease: [0.22, 1, 0.36, 1] }}
              style={{ originX: '100px', originY: '100px' }}
            />
          ))}
        </svg>
        <motion.div {...rise(0.2)} className="relative">
          <BigNumber value={minutes} locale={locale} className="block text-[84px] font-black leading-[0.9] tracking-[-0.05em]" />
          <span className="block text-[40px] font-black tracking-[-0.04em] -mt-1" style={{ color: theme.accent, WebkitTextStroke: `1.5px ${theme.ink}` }}>
            {tr('minutos', 'minutes')}
          </span>
        </motion.div>
      </div>
      <motion.p {...rise(0.9)} className="text-[19px] font-semibold leading-snug" style={{ color: theme.ink }}>
        {tr('Isso dá ', "That's ")}
        <b className="font-black">{hours.toLocaleString(locale)} {tr('horas', 'hours')}</b>
        {tr(` — ou ${days} dias sem parar.`, ` — or ${days} days nonstop.`)}
      </motion.p>
      <motion.p {...rise(1.05)} className="mt-2 mb-14 text-[14px] font-medium opacity-75" style={{ color: theme.ink }}>
        {tr(`Música em ${data.activeDays} dias diferentes.`, `Music on ${data.activeDays} different days.`)}
        {deltaPct !== null && (
          <span className="block mt-1">
            {deltaPct >= 5
              ? tr(`+${deltaPct}% que em ${words.prevName}.`, `+${deltaPct}% vs ${words.prevName}.`)
              : deltaPct <= -5
                ? tr(`${Math.abs(deltaPct)}% a menos que em ${words.prevName}.`, `${Math.abs(deltaPct)}% less than ${words.prevName}.`)
                : tr(`Quase o mesmo que em ${words.prevName}.`, `About the same as ${words.prevName}.`)}
          </span>
        )}
      </motion.p>
    </div>
  );
}

function PeakDaySlide({ data, theme, tr, isEn }: SlideCtx) {
  const peak = data.peakDay;
  const max = peak?.minutes || 1;
  const [py, pm, pd] = (peak?.dateKey ?? '0-1-1').split('-').map(Number);
  const label = isEn ? `${MONTHS_EN[pm - 1]} ${pd}` : `${pd} de ${MONTHS_PT[pm - 1]}`;
  return (
    <div className="relative h-full flex flex-col">
      <motion.p {...rise(0.1)} className="text-[26px] font-black tracking-[-0.03em]" style={{ color: theme.ink }}>
        {tr('Seu maior dia foi', 'Your biggest day was')}
      </motion.p>
      <motion.p {...rise(0.25)} className="text-[50px] font-black leading-[0.95] tracking-[-0.05em]" style={{ color: theme.accent }}>
        {label}
      </motion.p>
      {data.month !== null ? (
        <MonthCalendar data={data} theme={theme} isEn={isEn} />
      ) : (
      <div className="mt-5 flex-1 min-h-0 flex flex-col justify-center gap-[5px]">
        {MONTH_INITIALS.map((m, mi) => {
          const daysInMonth = new Date(py || data.year, mi + 1, 0).getDate();
          return (
            <div key={mi} className="flex items-center gap-2 rewind-row-in" style={{ animationDelay: `${0.3 + mi * 0.05}s` }}>
              <span className="w-3 text-[11px] font-bold opacity-60" style={{ color: theme.ink }}>{m}</span>
              <div className="flex-1 grid gap-[2px]" style={{ gridTemplateColumns: 'repeat(31, minmax(0, 1fr))' }}>
                {Array.from({ length: daysInMonth }, (_, di) => {
                  const key = `${data.year}-${String(mi + 1).padStart(2, '0')}-${String(di + 1).padStart(2, '0')}`;
                  const v = data.dayMinutes[key] ?? 0;
                  const isPeak = key === peak?.dateKey;
                  return (
                    <span
                      key={di}
                      className={`aspect-square rounded-[2px] ${isPeak ? 'rewind-pulse' : ''}`}
                      style={{
                        background: isPeak ? '#ffffff' : v > 0 ? theme.accent : theme.ink,
                        opacity: isPeak ? 1 : v > 0 ? 0.35 + 0.65 * Math.min(1, v / max) : 0.1,
                      }}
                    />
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      )}
      <motion.p {...rise(1)} className="mt-5 text-[19px] font-bold" style={{ color: theme.ink }}>
        {tr(`${Math.round(peak?.minutes ?? 0)} minutos de música em um dia`, `${Math.round(peak?.minutes ?? 0)} minutes of music in one day`)}
      </motion.p>
      {peak?.topTrack && (
        <motion.div {...rise(1.15)} className="mt-3 mb-14 flex items-center gap-3">
          <Cover src={peak.topTrack.coverUrl} className="w-12 h-12 rounded-lg shrink-0" />
          <p className="text-[16px] font-semibold leading-tight min-w-0" style={{ color: theme.ink }}>
            <span className="opacity-70">{tr('Principalmente ', 'Mostly ')}</span>
            <span className="line-clamp-2">{peak.topTrack.title}</span>
          </p>
        </motion.div>
      )}
    </div>
  );
}

/** Monthly Rewind: the month as a calendar, brighter on the days with more music */
function MonthCalendar({ data, theme, isEn }: { data: RewindData; theme: RewindTheme; isEn: boolean }) {
  const month = data.month ?? 0;
  const daysInMonth = new Date(data.year, month + 1, 0).getDate();
  const firstDay = new Date(data.year, month, 1).getDay();
  const lead = firstDay === 0 ? 6 : firstDay - 1;
  const max = data.peakDay?.minutes || 1;
  const cells: Array<number | null> = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const heads = isEn ? WEEK_INITIALS_EN : WEEK_INITIALS_PT;
  return (
    <div className="mt-5 flex-1 min-h-0 flex flex-col justify-center">
      <div className="grid grid-cols-7 gap-1.5">
        {heads.map((h, i) => (
          <span key={`h${i}`} className="text-center text-[11px] font-bold opacity-60 pb-0.5" style={{ color: theme.ink }}>
            {h}
          </span>
        ))}
        {cells.map((day, i) => {
          if (day === null) return <span key={`e${i}`} />;
          const key = `${data.year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          const v = data.dayMinutes[key] ?? 0;
          const isPeak = key === data.peakDay?.dateKey;
          return (
            <span
              key={key}
              className="aspect-square rounded-[10px] flex items-center justify-center text-[11px] font-bold tabular-nums rewind-row-in"
              style={{
                animationDelay: `${0.3 + i * 0.014}s`,
                background: isPeak ? '#ffffff' : v > 0 ? theme.accent : `${theme.ink}1a`,
                opacity: isPeak ? 1 : v > 0 ? 0.4 + 0.6 * Math.min(1, v / max) : 1,
                color: isPeak || v > 0 ? '#120a1c' : theme.ink,
                boxShadow: isPeak ? '0 0 0 2px #ffffff, 0 0 18px rgba(255,255,255,0.75)' : undefined,
              }}
            >
              {day}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** Yearly Rewind: the most played song of every month */
function MonthsSlide({ data, theme, tr, isEn }: SlideCtx) {
  const abbr = isEn ? MONTHS_ABBR_EN : MONTHS_ABBR_PT;
  return (
    <div className="relative h-full flex flex-col">
      <motion.p {...rise(0.1)} className="text-[26px] font-black tracking-[-0.03em]" style={{ color: theme.ink }}>
        {tr('A trilha de cada mês', 'A song for every month')}
      </motion.p>
      <motion.p {...rise(0.2)} className="mt-1 text-[15px] font-semibold opacity-75" style={{ color: theme.ink }}>
        {tr('A música que mais tocou em cada um', 'The song you played most in each one')}
      </motion.p>
      <div className="flex-1 grid grid-cols-4 content-center gap-x-2.5 gap-y-4 mt-4 mb-14">
        {data.monthTopTracks.map((m, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ type: 'spring', stiffness: 220, damping: 18, delay: 0.3 + i * 0.06 }}
            className="min-w-0"
          >
            <div className="relative">
              {m ? (
                <Cover src={m.entry.coverUrl} className="w-full aspect-square rounded-xl shadow-[0_8px_20px_rgba(0,0,0,0.35)]" />
              ) : (
                <div className="w-full aspect-square rounded-xl" style={{ background: `${theme.ink}14` }} />
              )}
              <span
                className="absolute left-1 top-1 rounded-full px-1.5 py-[1px] text-[9.5px] font-black"
                style={{ background: theme.accent, color: '#120a1c' }}
              >
                {abbr[i]}
              </span>
            </div>
            <p className="mt-1 text-[11px] font-bold leading-tight truncate" style={{ color: theme.ink }}>
              {m ? m.entry.title : '—'}
            </p>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

function hourPeriod(h: number, tr: SlideCtx['tr']): { name: string; line: string } {
  if (h < 6) return { name: tr('Madrugada', 'Small hours'), line: tr('Quando o mundo dorme, você aperta o play.', 'While the world sleeps, you press play.') };
  if (h < 12) return { name: tr('Manhã', 'Morning'), line: tr('Seu dia começa com trilha sonora.', 'Your day starts with a soundtrack.') };
  if (h < 18) return { name: tr('Tarde', 'Afternoon'), line: tr('As tardes foram quando a música apareceu.', 'Afternoons were when the music showed up.') };
  return { name: tr('Noite', 'Night'), line: tr('As noites foram suas — e da sua playlist.', 'The nights were yours — and your playlist’s.') };
}

function PeakHourSlide({ data, theme, tr }: SlideCtx) {
  const max = Math.max(...data.hourMinutes, 1);
  const period = hourPeriod(data.peakHour, tr);
  return (
    <div className="relative h-full flex flex-col">
      <motion.p {...rise(0.1)} className="text-[28px] font-black leading-[1.05] tracking-[-0.03em]" style={{ color: theme.ink }}>
        {tr('Você ganha vida por volta das', 'You come alive around')}
      </motion.p>
      <div className="flex-1 flex items-center justify-center">
        <svg viewBox="0 0 240 240" className="w-[86%] max-w-[330px]" aria-hidden="true">
          {data.hourMinutes.map((m, h) => {
            const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
            const len = 14 + 58 * (m / max);
            const r0 = 52;
            const isPeak = h === data.peakHour;
            return (
              <motion.line
                key={h}
                x1={120 + r0 * Math.cos(a)}
                y1={120 + r0 * Math.sin(a)}
                x2={120 + (r0 + len) * Math.cos(a)}
                y2={120 + (r0 + len) * Math.sin(a)}
                stroke={isPeak ? theme.accent : theme.ink}
                strokeOpacity={isPeak ? 1 : 0.35}
                strokeWidth={isPeak ? 9 : 6}
                strokeLinecap="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.7, delay: 0.2 + h * 0.03, ease: [0.22, 1, 0.36, 1] }}
              />
            );
          })}
          <text x="120" y="132" textAnchor="middle" fontSize="34" fontWeight="900" fill={theme.ink}>
            {`${data.peakHour}h`}
          </text>
        </svg>
      </div>
      <motion.p {...rise(1)} className="text-[54px] font-black leading-none tracking-[-0.05em]" style={{ color: theme.accent }}>
        {period.name}
      </motion.p>
      <motion.p {...rise(1.15)} className="mt-3 mb-14 text-[17px] font-semibold" style={{ color: theme.ink }}>
        {period.line}
      </motion.p>
    </div>
  );
}

function GenreSlide({ data, theme, tr, isEn }: SlideCtx) {
  const words = periodWords(data, isEn);
  const top = data.topGenres[0];
  return (
    <div className="relative h-full flex flex-col">
      <motion.p {...rise(0.1)} className="text-[26px] font-black tracking-[-0.03em]" style={{ color: theme.ink }}>
        {tr(`O som do ${words.yourPeriod}`, `The sound of ${words.yourPeriod}`)}
      </motion.p>
      <motion.p
        initial={{ opacity: 0, scale: 0.7 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: 'spring', stiffness: 170, damping: 14, delay: 0.3 }}
        className="mt-6 text-[58px] font-black leading-[0.92] tracking-[-0.05em] break-words origin-left"
        style={{ color: theme.accent }}
      >
        {top?.name ?? '—'}
      </motion.p>
      <div className="flex-1 flex flex-col justify-center gap-3.5 mb-14">
        {data.topGenres.map((g, i) => (
          <motion.div key={g.name} {...rise(0.55 + i * 0.1)}>
            <div className="flex items-baseline justify-between text-[15px] font-bold" style={{ color: theme.ink }}>
              <span className="truncate pr-3">{i + 1}. {g.name}</span>
              <span className="tabular-nums opacity-70">{Math.round(g.share * 100)}%</span>
            </div>
            <div className="mt-1.5 h-3 rounded-full overflow-hidden" style={{ background: `${theme.ink}1f` }}>
              <motion.div
                className="h-full rounded-full"
                style={{ background: i === 0 ? theme.accent : theme.ink, opacity: i === 0 ? 1 : 0.55 }}
                initial={{ width: 0 }}
                animate={{ width: `${Math.max(4, (g.share / (data.topGenres[0]?.share || 1)) * 100)}%` }}
                transition={{ duration: 1, delay: 0.7 + i * 0.1, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

function TopArtistSlide({ data, theme, tr, locale }: SlideCtx) {
  const a = data.topArtists[0];
  if (!a) return null;
  return (
    <div className="relative h-full flex flex-col items-center text-center">
      <motion.p {...rise(0.1)} className="self-start text-left text-[26px] font-black tracking-[-0.03em]" style={{ color: theme.ink }}>
        {tr('Seu artista nº 1', 'Your #1 artist')}
      </motion.p>
      <div className="relative flex-1 flex items-center justify-center w-full">
        <Burst color={theme.blobs[0]} className="absolute w-[92%] max-w-[360px] opacity-80" />
        <motion.div
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 150, damping: 15, delay: 0.25 }}
          className="relative w-[58%] max-w-[240px] aspect-square rounded-full overflow-hidden ring-4"
          style={{ ['--tw-ring-color' as string]: theme.accent }}
        >
          <Cover src={a.coverUrl} className="absolute inset-0 w-full h-full" />
          <ArtistPortrait artistName={a.name} sizeClass="absolute inset-0 w-full h-full" roundedClass="rounded-full" />
        </motion.div>
      </div>
      <motion.p {...rise(0.7)} className="text-[44px] font-black leading-[0.95] tracking-[-0.045em] line-clamp-2" style={{ color: theme.ink }}>
        {a.name}
      </motion.p>
      <motion.p {...rise(0.85)} className="mt-3 mb-14 text-[16px] font-semibold" style={{ color: theme.accent }}>
        {Math.round(a.minutes).toLocaleString(locale)} {tr('minutos', 'minutes')} · {a.plays.toLocaleString(locale)} {tr('reproduções', 'plays')}
      </motion.p>
    </div>
  );
}

function RankList({
  title,
  theme,
  rows,
  round,
}: {
  title: string;
  theme: RewindTheme;
  rows: { key: string; cover: string; title: string; sub: string; artistName?: string }[];
  round?: boolean;
}) {
  return (
    <div className="relative h-full flex flex-col">
      <motion.p {...rise(0.1)} className="text-[30px] font-black leading-[1.02] tracking-[-0.035em]" style={{ color: theme.ink }}>
        {title}
      </motion.p>
      <div className="flex-1 flex flex-col justify-center gap-3.5 mb-14">
        {rows.map((r, i) => (
          <motion.div
            key={r.key}
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ type: 'spring', stiffness: 220, damping: 24, delay: 0.3 + i * 0.12 }}
            className="flex items-center gap-3.5"
          >
            <span className="w-8 text-[26px] font-black tabular-nums" style={{ color: i === 0 ? theme.accent : theme.ink, WebkitTextStroke: i === 0 ? `1px ${theme.ink}` : undefined }}>
              {i + 1}
            </span>
            <div className={`relative ${i === 0 ? 'w-[76px] h-[76px]' : 'w-14 h-14'} shrink-0 overflow-hidden ${round ? 'rounded-full' : 'rounded-xl'} shadow-[0_10px_24px_rgba(0,0,0,0.3)]`}>
              <Cover src={r.cover} className="absolute inset-0 w-full h-full" />
              {round && r.artistName && (
                <ArtistPortrait artistName={r.artistName} sizeClass="absolute inset-0 w-full h-full" roundedClass="rounded-full" />
              )}
            </div>
            <div className="min-w-0" style={{ color: theme.ink }}>
              <p className={`${i === 0 ? 'text-[20px]' : 'text-[16px]'} font-black leading-tight truncate`}>{r.title}</p>
              <p className="text-[13px] font-semibold opacity-70 truncate">{r.sub}</p>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

function TopSongSlide({ data, theme, tr, locale, isEn, onPlayTrack }: SlideCtx) {
  const words = periodWords(data, isEn);
  const s = data.topTracks[0];
  if (!s) return null;
  return (
    <div className="relative h-full flex flex-col">
      <motion.p {...rise(0.1)} className="text-[26px] font-black tracking-[-0.03em]" style={{ color: theme.ink }}>
        {words.isMonth
          ? tr(`A música do ${words.yourPeriod}`, `Your song of ${words.monthName}`)
          : tr('A música do seu ano', 'Your song of the year')}
      </motion.p>
      <div className="relative flex-1 flex items-center justify-center">
        <motion.div
          initial={{ x: 0, opacity: 0 }}
          animate={{ x: '28%', opacity: 1 }}
          transition={{ type: 'spring', stiffness: 90, damping: 16, delay: 0.55 }}
          className="absolute w-[62%] max-w-[260px] aspect-square rounded-full rewind-spin-slow"
          style={{ background: 'repeating-radial-gradient(circle, #111 0 2px, #1d1d1d 2px 4px)', boxShadow: '0 18px 40px rgba(0,0,0,0.5)' }}
        >
          <div className="absolute inset-[34%] rounded-full overflow-hidden">
            <Cover src={s.coverUrl} className="w-full h-full" />
          </div>
        </motion.div>
        <motion.div
          initial={{ scale: 0.6, opacity: 0, rotate: -6 }}
          animate={{ scale: 1, opacity: 1, rotate: -3 }}
          transition={{ type: 'spring', stiffness: 150, damping: 15, delay: 0.2 }}
          className="relative w-[66%] max-w-[280px] aspect-square -translate-x-[10%]"
        >
          <Cover src={s.coverUrl} className="w-full h-full rounded-2xl shadow-[0_24px_50px_rgba(0,0,0,0.55)]" />
        </motion.div>
      </div>
      <motion.p {...rise(0.7)} className="text-[38px] font-black leading-[0.98] tracking-[-0.04em] line-clamp-2" style={{ color: theme.ink }}>
        {s.title}
      </motion.p>
      <motion.p {...rise(0.8)} className="mt-1 text-[17px] font-semibold opacity-75" style={{ color: theme.ink }}>
        {s.artist}
      </motion.p>
      <motion.div {...rise(0.95)} className="mt-4 mb-14 flex items-center gap-3">
        <p className="text-[16px] font-bold" style={{ color: theme.accent }}>
          {tr(`Você ouviu ${s.plays.toLocaleString(locale)} vezes`, `You played it ${s.plays.toLocaleString(locale)} times`)}
        </p>
        {s.track && onPlayTrack && (
          <button
            type="button"
            onClick={() => onPlayTrack(s.track!)}
            className="ml-auto mr-14 w-11 h-11 rounded-full flex items-center justify-center active:scale-90 transition-transform"
            style={{ background: theme.accent, color: '#0b0b10' }}
            aria-label={tr('Tocar', 'Play')}
          >
            <Play className="w-5 h-5 fill-current ml-0.5" />
          </button>
        )}
      </motion.div>
    </div>
  );
}

function TopAlbumSlide({ data, theme, tr, locale }: SlideCtx) {
  const al = data.topAlbums[0];
  if (!al) return null;
  return (
    <div className="relative h-full flex flex-col">
      <motion.p {...rise(0.1)} className="text-[26px] font-black tracking-[-0.03em]" style={{ color: theme.ink }}>
        {tr('O álbum que mais girou', 'The album on repeat')}
      </motion.p>
      <div className="flex-1 flex items-center justify-center [perspective:900px]">
        <motion.div
          initial={{ rotateY: -70, opacity: 0, scale: 0.8 }}
          animate={{ rotateY: -14, opacity: 1, scale: 1 }}
          transition={{ type: 'spring', stiffness: 80, damping: 14, delay: 0.25 }}
          className="relative w-[74%] max-w-[300px] aspect-square rewind-float"
        >
          <Cover src={al.coverUrl} className="w-full h-full rounded-[22px] shadow-[0_30px_60px_rgba(0,0,0,0.6)]" />
          <div className="absolute inset-0 rounded-[22px] bg-gradient-to-tr from-transparent via-white/10 to-white/25 pointer-events-none" />
        </motion.div>
      </div>
      <motion.p {...rise(0.7)} className="text-[38px] font-black leading-[0.98] tracking-[-0.04em] line-clamp-2" style={{ color: theme.ink }}>
        {al.title}
      </motion.p>
      <motion.p {...rise(0.8)} className="mt-1 text-[17px] font-semibold opacity-75" style={{ color: theme.ink }}>
        {al.artist}
      </motion.p>
      <motion.p {...rise(0.95)} className="mt-3 mb-14 text-[16px] font-bold" style={{ color: theme.accent }}>
        {Math.round(al.minutes).toLocaleString(locale)} {tr('minutos', 'minutes')} · {al.plays.toLocaleString(locale)} {tr('faixas tocadas', 'tracks played')}
      </motion.p>
    </div>
  );
}

function DiscoverSlide({ data, theme, tr, locale, isEn }: SlideCtx) {
  const words = periodWords(data, isEn);
  const cells = [
    { v: data.uniqueTracks, l: tr('músicas', 'songs') },
    { v: data.uniqueArtists, l: tr('artistas', 'artists') },
    { v: data.uniqueAlbums, l: tr('álbuns', 'albums') },
    { v: data.uniqueGenres, l: tr('gêneros', 'genres') },
  ];
  return (
    <div className="relative h-full flex flex-col">
      <motion.p {...rise(0.1)} className="text-[30px] font-black leading-[1.02] tracking-[-0.035em]" style={{ color: theme.ink }}>
        {tr(`Você foi longe ${words.inPeriod}`, `You went far ${words.inPeriod}`)}
      </motion.p>
      <div className="flex-1 grid grid-cols-2 content-center gap-3">
        {cells.map((c, i) => (
          <motion.div
            key={c.l}
            initial={{ opacity: 0, scale: 0.7, rotate: i % 2 ? 4 : -4 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 190, damping: 16, delay: 0.3 + i * 0.12 }}
            className="rounded-[26px] p-4 aspect-square flex flex-col justify-end"
            style={{ background: i === 0 ? theme.ink : `${theme.ink}14`, color: i === 0 ? theme.bg : theme.ink }}
          >
            <BigNumber value={c.v} locale={locale} className="text-[48px] font-black leading-none tracking-[-0.05em]" />
            <span className="mt-1 text-[16px] font-bold opacity-80">{c.l}</span>
          </motion.div>
        ))}
      </div>
      <motion.p {...rise(0.9)} className="mt-4 mb-14 text-[16px] font-semibold" style={{ color: theme.ink }}>
        {tr(`Sua maior sequência: ${data.longestStreak} dias seguidos com música.`, `Longest streak: ${data.longestStreak} days in a row with music.`)}
      </motion.p>
    </div>
  );
}

function personaCopy(p: RewindPersonality, d: RewindData, tr: SlideCtx['tr'], isEn: boolean): { title: string; body: string } {
  const words = periodWords(d, isEn);
  switch (p) {
    case 'devoted':
      return {
        title: tr('Fiel até o fim', 'Ride or die'),
        body: tr(`Quando você gosta, você fica. ${d.topArtists[0]?.name ?? ''} foi sua casa ${words.inPeriod}.`, `When you like something, you stay. ${d.topArtists[0]?.name ?? ''} was home ${words.inPeriod}.`),
      };
    case 'explorer':
      return {
        title: tr('Explorador', 'Explorer'),
        body: tr(`${d.uniqueArtists} artistas diferentes. Sempre tem algo novo no seu radar.`, `${d.uniqueArtists} different artists. There's always something new on your radar.`),
      };
    case 'nightOwl':
      return {
        title: tr('Coruja noturna', 'Night owl'),
        body: tr('Boa parte da sua música tocou depois das 22h. A noite tem outro som.', 'Much of your music played after 10 PM. The night sounds different.'),
      };
    case 'replay':
      return {
        title: tr('Modo repetição', 'On repeat'),
        body: tr(`${d.topTracks[0]?.title ?? ''} tocou ${d.topTracks[0]?.plays ?? 0} vezes. Algumas músicas merecem replay.`, `${d.topTracks[0]?.title ?? ''} played ${d.topTracks[0]?.plays ?? 0} times. Some songs deserve a replay.`),
      };
    default:
      return {
        title: tr('Eclético', 'Eclectic'),
        body: tr(`${d.uniqueGenres} gêneros e nenhum rótulo. Seu gosto não cabe numa caixa.`, `${d.uniqueGenres} genres and no labels. Your taste doesn't fit in a box.`),
      };
  }
}

function PersonaSlide({ data, theme, tr, isEn }: SlideCtx) {
  const copy = personaCopy(data.personality, data, tr, isEn);
  return (
    <div className="relative h-full flex flex-col">
      <motion.p {...rise(0.1)} className="text-[22px] font-bold" style={{ color: theme.ink }}>
        {tr('Seu jeito de ouvir', 'Your listening style')}
      </motion.p>
      <div className="relative flex-1 flex items-center justify-center">
        <Burst color={theme.blobs[1]} className="absolute w-[80%] max-w-[320px] opacity-90" />
        <Burst color={theme.accent} className="absolute w-[46%] max-w-[180px] rewind-spin-rev" />
        <div className="relative grid grid-cols-3 gap-2 w-[40%] max-w-[160px] rotate-6">
          {data.covers.slice(0, 9).map((c, i) => (
            <motion.div key={i} initial={{ opacity: 0, scale: 0 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.4 + i * 0.06, type: 'spring', stiffness: 260, damping: 18 }}>
              <Cover src={c} className="w-full aspect-square rounded-md" />
            </motion.div>
          ))}
        </div>
      </div>
      <motion.p
        initial={{ opacity: 0, y: 30, scale: 0.9 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 170, damping: 15, delay: 0.7 }}
        className="text-[52px] font-black leading-[0.92] tracking-[-0.05em]"
        style={{ color: theme.accent }}
      >
        {copy.title}
      </motion.p>
      <motion.p {...rise(0.95)} className="mt-4 mb-14 text-[18px] font-semibold leading-snug" style={{ color: theme.ink }}>
        {copy.body}
      </motion.p>
    </div>
  );
}

function SummarySlide({ data, theme, tr, locale, onShare, sharing }: SlideCtx & { onShare: () => void; sharing: boolean }) {
  const hero = data.topAlbums[0]?.coverUrl || data.topTracks[0]?.coverUrl || data.covers[0];
  return (
    <div className="relative h-full flex flex-col">
      <div className="relative flex justify-center pt-1">
        <Burst color={theme.blobs[1]} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[70%] max-w-[300px] opacity-90" />
        <motion.div
          initial={{ scale: 0.7, opacity: 0, rotate: 4 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 150, damping: 15, delay: 0.15 }}
          className="relative w-[48%] max-w-[210px] aspect-square"
        >
          <Cover src={hero} className="w-full h-full rounded-2xl shadow-[0_20px_44px_rgba(0,0,0,0.55)]" />
        </motion.div>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-x-4" style={{ color: theme.ink }}>
        {[
          { t: tr('Top artistas', 'Top artists'), rows: data.topArtists.map((a) => a.name) },
          { t: tr('Top músicas', 'Top songs'), rows: data.topTracks.map((s) => s.title) },
        ].map((col, ci) => (
          <motion.div key={col.t} {...rise(0.35 + ci * 0.1)} className="min-w-0">
            <p className="text-[13px] font-bold opacity-70 mb-1.5">{col.t}</p>
            {col.rows.slice(0, 5).map((r, i) => (
              <p key={i} className="text-[14.5px] font-bold leading-[1.45] truncate">
                <span style={{ color: theme.accent }}>{i + 1}</span> {r}
              </p>
            ))}
          </motion.div>
        ))}
      </div>
      <motion.div {...rise(0.6)} className="mt-5 grid grid-cols-2 gap-x-4" style={{ color: theme.ink }}>
        <div>
          <p className="text-[13px] font-bold opacity-70">{tr('Minutos ouvidos', 'Minutes listened')}</p>
          <p className="text-[32px] font-black tracking-[-0.04em] leading-tight tabular-nums" style={{ color: theme.accent }}>
            {Math.round(data.totalMinutes).toLocaleString(locale)}
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-[13px] font-bold opacity-70">{tr('Top gênero', 'Top genre')}</p>
          <p className="text-[24px] font-black tracking-[-0.03em] leading-tight truncate pt-1" style={{ color: theme.accent }}>
            {data.topGenres[0]?.name ?? '—'}
          </p>
        </div>
      </motion.div>
      <motion.button
        {...rise(0.8)}
        type="button"
        onClick={onShare}
        disabled={sharing}
        whileTap={{ scale: 0.95 }}
        className="mt-auto mb-2 self-center inline-flex items-center gap-2 rounded-full px-6 py-3 text-[15px] font-black disabled:opacity-60"
        style={{ background: theme.accent, color: '#120a1c' }}
      >
        <Share2 className="w-4 h-4" />
        {sharing ? tr('Gerando…', 'Generating…') : tr('Compartilhar', 'Share')}
      </motion.button>
    </div>
  );
}

function EmptySlide({ theme, tr, data, isEn }: SlideCtx) {
  const big = data.month !== null ? (isEn ? MONTHS_ABBR_EN : MONTHS_ABBR_PT)[data.month] : String(data.year);
  return (
    <div className="h-full flex flex-col justify-center" style={{ color: theme.ink }}>
      <p className="text-[64px] font-black tracking-[-0.05em] leading-none">{big}</p>
      <p className="mt-4 text-[22px] font-bold leading-snug">
        {tr('Ainda não há música suficiente para rebobinar.', 'Not enough music to rewind yet.')}
      </p>
      <p className="mt-3 text-[16px] opacity-75">
        {tr('Ouça mais um pouco e volte aqui — seu Rewind se monta sozinho.', 'Keep listening and come back — your Rewind builds itself.')}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Player                                                                     */
/* ------------------------------------------------------------------------- */

interface RewindStoriesProps {
  /** The month or year to tell; null = closed */
  period: RewindPeriod | null;
  tracks: Track[];
  onClose: () => void;
  onPlayTrack?: (track: Track) => void;
}

export function RewindStories(props: RewindStoriesProps) {
  return (
    <AnimatePresence>
      {props.period && <RewindStoriesInner key={rewindPeriodId(props.period)} {...props} period={props.period} />}
    </AnimatePresence>
  );
}

function RewindStoriesInner({
  period,
  tracks,
  onClose,
  onPlayTrack,
}: RewindStoriesProps & { period: RewindPeriod }) {
  const { tr, isEn } = useI18n();
  const locale = isEn ? 'en-US' : 'pt-BR';
  // Computed once when the story opens: new plays don't reshuffle the slides mid-story.
  // The archive version only matters for the first read (it is loaded lazily).
  useRewindArchiveVersion();
  const [data] = useState(() => computeRewind(tracks, period));
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [sharing, setSharing] = useState(false);
  const holdRef = useRef<{ timer: number; held: boolean } | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  // On short screens (landscape phones) the story keeps its portrait design and is scaled to fit.
  const [fit, setFit] = useState<{ w: number; h: number; scale: number } | null>(null);
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      if (height >= 600 || width < height) {
        setFit(null);
        return;
      }
      const baseW = 400;
      const baseH = 760;
      setFit({ w: baseW, h: baseH, scale: Math.min(height / baseH, width / baseW) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useBackHandler(true, onClose);

  const share = useCallback(async () => {
    if (sharing) return;
    setSharing(true);
    setPaused(true);
    try {
      await shareRewindCard(data, isEn);
    } finally {
      setSharing(false);
      setPaused(false);
    }
  }, [data, isEn, sharing]);

  const slides = useMemo(() => {
    type S = { id: string; theme: keyof typeof THEMES; render: (ctx: SlideCtx) => ReactNode; last?: boolean };
    if (data.totalPlays === 0) return [{ id: 'empty', theme: 'intro', render: (c) => <EmptySlide {...c} /> }] as S[];
    const list: S[] = [
      { id: 'intro', theme: 'intro', render: (c) => <IntroSlide {...c} /> },
      { id: 'minutes', theme: 'minutes', render: (c) => <MinutesSlide {...c} /> },
    ];
    if (data.peakDay) list.push({ id: 'day', theme: 'day', render: (c) => <PeakDaySlide {...c} /> });
    list.push({ id: 'hour', theme: 'hour', render: (c) => <PeakHourSlide {...c} /> });
    if (data.topGenres.length > 0) list.push({ id: 'genre', theme: 'genre', render: (c) => <GenreSlide {...c} /> });
    if (data.topArtists.length > 0) {
      list.push({ id: 'artist', theme: 'artist', render: (c) => <TopArtistSlide {...c} /> });
      if (data.topArtists.length > 1)
        list.push({
          id: 'artists',
          theme: 'artists',
          render: (c) => (
            <RankList
              title={c.tr('Os artistas que te acompanharam', 'The artists who were with you')}
              theme={c.theme}
              round
              rows={c.data.topArtists.map((a) => ({
                key: a.name,
                cover: a.coverUrl,
                title: a.name,
                artistName: a.name,
                sub: `${Math.round(a.minutes).toLocaleString(c.locale)} ${c.tr('minutos', 'minutes')}`,
              }))}
            />
          ),
        });
    }
    if (data.topTracks.length > 0) {
      list.push({ id: 'song', theme: 'song', render: (c) => <TopSongSlide {...c} /> });
      if (data.topTracks.length > 1)
        list.push({
          id: 'songs',
          theme: 'songs',
          render: (c) => (
            <RankList
              title={c.tr('Suas músicas mais tocadas', 'Your most played songs')}
              theme={c.theme}
              rows={c.data.topTracks.map((s) => ({
                key: `${s.title}-${s.artist}`,
                cover: s.coverUrl,
                title: s.title,
                sub: `${s.artist} · ${s.plays}×`,
              }))}
            />
          ),
        });
    }
    if (data.month === null && data.monthTopTracks.filter(Boolean).length >= 2) {
      list.push({ id: 'months', theme: 'months', render: (c) => <MonthsSlide {...c} /> });
    }
    if (data.topAlbums.length > 0) list.push({ id: 'album', theme: 'album', render: (c) => <TopAlbumSlide {...c} /> });
    list.push({ id: 'discover', theme: 'discover', render: (c) => <DiscoverSlide {...c} /> });
    list.push({ id: 'persona', theme: 'persona', render: (c) => <PersonaSlide {...c} /> });
    list.push({
      id: 'summary',
      theme: 'summary',
      last: true,
      render: (c) => <SummarySlide {...c} onShare={share} sharing={sharing} />,
    });
    return list;
  }, [data, share, sharing]);

  const slide = slides[Math.min(index, slides.length - 1)];
  const theme = THEMES[slide.theme];

  const next = useCallback(() => {
    setIndex((i) => {
      if (i >= slides.length - 1) {
        onClose();
        return i;
      }
      return i + 1;
    });
  }, [slides.length, onClose]);
  const prev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  useEffect(() => {
    const onVis = () => setPaused(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const ctx: SlideCtx = { data, theme, tr, isEn, locale, onPlayTrack };
  const yy =
    data.month !== null
      ? `${(isEn ? MONTHS_ABBR_EN : MONTHS_ABBR_PT)[data.month].toLowerCase()} ${String(data.year).slice(-2)}`
      : String(data.year).slice(-2);

  return (
    <motion.div
      ref={stageRef}
      className="absolute inset-0 z-[80] bg-black flex items-center justify-center overflow-hidden"
      initial={{ opacity: 0, scale: 1.04 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 260, damping: 30 }}
    >
      <div
        className={`relative overflow-hidden select-none [-webkit-touch-callout:none] shrink-0 ${fit ? 'rounded-[18px]' : 'h-full w-full max-w-[calc(100dvh*9/16)]'}`}
        style={fit ? { width: fit.w, height: fit.h, transform: `scale(${fit.scale})`, transformOrigin: 'center' } : undefined}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          const timer = window.setTimeout(() => {
            if (holdRef.current) holdRef.current.held = true;
            setPaused(true);
          }, 220);
          holdRef.current = { timer, held: false };
        }}
        onPointerUp={(e) => {
          const h = holdRef.current;
          holdRef.current = null;
          if (!h) return;
          window.clearTimeout(h.timer);
          if (h.held) {
            setPaused(false);
            return;
          }
          const rect = e.currentTarget.getBoundingClientRect();
          triggerHaptic('selection');
          if (e.clientX - rect.left < rect.width * 0.3) prev();
          else next();
        }}
        onPointerCancel={() => {
          if (holdRef.current) window.clearTimeout(holdRef.current.timer);
          holdRef.current = null;
          setPaused(false);
        }}
      >
        <AnimatePresence initial={false}>
          <motion.div
            key={slide.id}
            className="absolute inset-0"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35 }}
          >
            <Backdrop theme={theme} />
            <div className="absolute inset-0 px-6 pt-[calc(env(safe-area-inset-top,0px)+5.5rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)]">
              {slide.render(ctx)}
            </div>
          </motion.div>
        </AnimatePresence>

        {/* Chrome: progress, title, close */}
        <div className="absolute inset-x-0 top-0 px-4 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pointer-events-none" style={{ color: theme.ink }}>
          <div className="flex gap-1">
            {slides.map((s, i) => (
              <div key={s.id} className="flex-1 h-[3px] rounded-full overflow-hidden" style={{ background: `${theme.ink}40` }}>
                {i < index && <div className="h-full w-full" style={{ background: theme.ink }} />}
                {i === index && (
                  <div
                    key={`${s.id}-${index}`}
                    className={`h-full ${s.last ? 'w-full' : 'rewind-seg-fill'}`}
                    style={{
                      background: theme.ink,
                      animationDuration: `${SLIDE_MS}ms`,
                      animationPlayState: paused ? 'paused' : 'running',
                    }}
                    onAnimationEnd={s.last ? undefined : next}
                  />
                )}
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[15px] font-bold">
              <b className="font-black">Rewind</b> {yy}
              <Rewind className="w-3.5 h-3.5 fill-current" />
            </span>
            <div className="flex items-center gap-3 pointer-events-auto">
              <span className="text-[13px] font-bold opacity-80">Sounder</span>
              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 -mr-1.5 rounded-full flex items-center justify-center active:scale-90 transition-transform"
                aria-label={tr('Fechar', 'Close')}
              >
                <X className="w-6 h-6" />
              </button>
            </div>
          </div>
        </div>

        {!slide.last && data.totalPlays > 0 && (
          <button
            type="button"
            onClick={share}
            disabled={sharing}
            className="absolute right-5 bottom-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] w-12 h-12 rounded-full flex items-center justify-center backdrop-blur-md active:scale-90 transition-transform disabled:opacity-60"
            style={{ background: `${theme.ink}26`, color: theme.ink }}
            aria-label={tr('Compartilhar', 'Share')}
          >
            <Share2 className="w-5 h-5" />
          </button>
        )}
      </div>
    </motion.div>
  );
}
