/**
 * Rewind: the month or the year as one long tape. You scroll it, it plays.
 *
 * - The tape is a single band that runs through every chapter (each one continues where the
 *   previous ended) and unrolls with the scroll.
 * - Each chapter takes its color from the cover of the song that soundtracks it.
 * - The type is the chart: words get wider the more there is of what they name.
 */
import '@fontsource-variable/anybody/wdth.css';
import '../../styles/rewind.css';
import { AnimatePresence, motion } from 'motion/react';
import { Play, Rewind, Share2, Volume2, VolumeX, X } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useRewindArchiveVersion } from '../../analytics/rewindArchive';
import {
  computeRewind,
  type RewindData,
  type RewindPeriod,
  type RewindRadar,
  type RewindTrackEntry,
  type RewindTraits,
} from '../../analytics/rewindEngine';
import { coverHue, fillHues, makeTone, type Tone, type ToneName } from '../../analytics/rewindPalette';
import { shareRewindCard } from '../../analytics/rewindShareCard';
import { RewindSoundtrack } from '../../audio/rewindSoundtrack';
import { soundEngine } from '../../audio/soundEngine';
import { useBackHandler } from '../../hooks/useBackHandler';
import { useI18n } from '../../i18n/translations';
import type { Track } from '../../types/music';
import { triggerHaptic } from '../../utils/haptics';
import { prefersReducedMotion } from '../../utils/motion';
import { ArtistPortrait } from '../ArtistPortrait';
import {
  coefficientLine,
  monthName,
  MOOD_LINES,
  MOOD_NAMES,
  PART_NAMES,
  partLine,
  periodName,
  PERSONALITIES,
  tapeLength,
  TRAIT_NAMES,
  type Tr,
} from './rewindWords';

/** How long the opening takes to run the days back (rewind.css follows it) */
const WIND_MS = 2200;
const MUTED_KEY = 'sounder_rewind_muted';

interface RewindTapeProps {
  period: RewindPeriod | null;
  tracks: Track[];
  onClose: () => void;
  /** Plays the songs of the period in the real player */
  onPlayMixtape: (tracks: Track[]) => void;
}

export function RewindTape({ period, ...rest }: RewindTapeProps) {
  return <AnimatePresence>{period && <RewindPage key="rewind" period={period} {...rest} />}</AnimatePresence>;
}

interface Ctx {
  data: RewindData;
  tr: Tr;
  isEn: boolean;
  num: (n: number) => string;
  /** Hear an excerpt of this song */
  listen: (track: Track | null) => void;
}

interface Chapter {
  id: string;
  tone: ToneName;
  /** The cover that colors it and the songs that can soundtrack it, best first */
  songs: Array<RewindTrackEntry | null | undefined>;
  cover?: string;
  className?: string;
  render: (ctx: Ctx) => ReactNode;
}

/** Display size at which the longest word still fits the column */
const fit = (text: string, k: number, max: number) =>
  `min(${(k / Math.max(...text.split(/\s+/).map((w) => w.length))).toFixed(1)}cqw, ${max}px)`;

const vars = (v: Record<string, string | number>) => v as CSSProperties;

/* ------------------------------------------------------------------ pieces */

function Cover({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <span className="rw-nocover block" aria-hidden="true" />;
  return <img src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)} />;
}

function Count({ to, format }: { to: number; format: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const formatRef = useRef(format);
  formatRef.current = format;
  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    let raf = 0;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        io.disconnect();
        const startedAt = performance.now();
        const tick = (now: number) => {
          const t = Math.min(1, (now - startedAt) / 1500);
          el.textContent = formatRef.current(Math.round(to * (1 - (1 - t) ** 4)));
          if (t < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.4 }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [to]);
  return (
    <span ref={ref} className="rw-num">
      {format(to)}
    </span>
  );
}

function SongRow({ entry, sub, ctx, i = 0 }: { entry: RewindTrackEntry; sub: string; ctx: Ctx; i?: number }) {
  return (
    <button type="button" data-r="" style={vars({ '--i': i })} className="rw-song" onClick={() => ctx.listen(entry.track)}>
      <Cover src={entry.coverUrl} />
      <span className="min-w-0">
        <b className="rw-clip">{entry.title}</b>
        <small className="rw-clip">{sub}</small>
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------ chapters */

/** The days run backwards inside the reel, from the end of the period to its first day */
function DateCounter({ data, isEn }: { data: RewindData; isEn: boolean }) {
  const dayRef = useRef<HTMLSpanElement | null>(null);
  const monthRef = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const first = new Date(data.year, data.month ?? 0, 1, 12);
    const end = data.month === null ? new Date(data.year, 11, 31, 12) : new Date(data.year, data.month + 1, 0, 12);
    const last = Math.min(end.getTime(), Math.max(first.getTime(), Date.now()));
    const total = Math.round((last - first.getTime()) / 86400000);
    let raf = 0;
    const startedAt = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, now - startedAt) / WIND_MS);
      const left = Math.round(total * (1 - t) ** 2.2);
      const date = new Date(first);
      date.setDate(first.getDate() + left);
      if (dayRef.current) dayRef.current.textContent = String(date.getDate()).padStart(2, '0');
      if (monthRef.current) monthRef.current.textContent = monthName(date.getMonth(), isEn).slice(0, 3);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [data, isEn]);
  return (
    <div className="rw-date rw-display" aria-hidden="true">
      <span ref={dayRef} className="rw-num" />
      <span ref={monthRef} />
    </div>
  );
}

const WHEEL = 12;

function Opening({ data, tr, isEn }: Ctx) {
  const name = periodName(data, isEn);
  const covers = data.covers.length > 0 ? data.covers : [''];
  return (
    <>
      {/* A reel made of the covers. It rewinds the period, then rises and lets the name in;
          from there the scroll is what turns it. */}
      <div className="rw-wheel" aria-hidden="true">
        <div className="rw-wheel-scroll">
          <div className="rw-wheel-spin">
            <div className="rw-wheel-disc" />
            {Array.from({ length: WHEEL }, (_, i) => {
              const src = covers[i % covers.length];
              const at = vars({ '--a': `${(360 / WHEEL) * i}deg` });
              return src ? (
                <img key={i} className="rw-spoke" style={at} src={src} alt="" decoding="async" draggable={false} />
              ) : (
                <span key={i} className="rw-spoke" style={at} />
              );
            })}
          </div>
        </div>
        {!prefersReducedMotion() && <DateCounter data={data} isEn={isEn} />}
      </div>
      <div className="rw-body" style={{ justifyContent: 'flex-end', gap: 18 }}>
        <h1 className="rw-display rw-name" style={{ fontSize: `min(${Math.min(24, 80 / name.length)}cqw, 150px)` }}>
          {name}
        </h1>
        <p className="rw-after" style={{ ...vars({ '--i': 0 }), fontSize: 22, lineHeight: 1.3, fontWeight: 600, maxWidth: 320 }}>
          {tr('teve trilha sonora. A gente guardou a fita.', 'had a soundtrack. We kept the tape.')}
        </p>
        <p className="rw-after rw-p rw-soft" style={vars({ '--i': 1 })}>
          {tr('Role para rebobinar.', 'Scroll to rewind.')}
        </p>
      </div>
    </>
  );
}

function TimeSpent({ data, tr, isEn, num }: Ctx) {
  const minutes = Math.round(data.totalMinutes);
  const hours = data.totalMinutes / 60;
  const days = hours / 24;
  const diff = data.previousMinutes ? Math.round((data.totalMinutes / data.previousMinutes - 1) * 100) : null;
  const text = num(minutes);
  const decimals = (v: number) => v.toLocaleString(isEn ? 'en-US' : 'pt-BR', { maximumFractionDigits: 1 });
  return (
    <div className="rw-body">
      <p data-r="" className="rw-p" style={{ fontWeight: 600 }}>
        {tr('Você apertou o play e ficou.', 'You pressed play and stayed.')}
      </p>
      <div>
        <div
          data-r="stretch"
          className="rw-display"
          style={{ ...vars({ '--w': '140%' }), fontSize: `min(${Math.min(30, 100 / text.length)}cqw, 150px)`, whiteSpace: 'nowrap' }}
        >
          <Count to={minutes} format={num} />
        </div>
        <div data-r="" className="rw-display rw-h" style={{ marginTop: 6 }}>
          {tr('minutos de música', 'minutes of music')}
        </div>
      </div>
      <p data-r="" className="rw-p" style={{ fontSize: 20 }}>
        {tr('São ', 'That’s ')}
        <b>{num(Math.round(hours))} {tr('horas', 'hours')}</b>
        {days >= 1 && (
          <>
            {tr(', ou ', ', or ')}
            <b>{decimals(days)} {tr('dias inteiros', 'full days')}</b>
          </>
        )}
        {tr(
          `. Em fita cassete, daria ${tapeLength(data.totalMinutes, isEn)} para rebobinar.`,
          `. On cassette, that’s ${tapeLength(data.totalMinutes, isEn)} of tape to rewind.`
        )}
      </p>
      <p data-r="" className="rw-p rw-soft">
        {tr(
          `${num(data.totalPlays)} reproduções de ${num(data.uniqueTracks)} músicas diferentes.`,
          `${num(data.totalPlays)} plays of ${num(data.uniqueTracks)} different songs.`
        )}
        {diff !== null &&
          Math.abs(diff) >= 5 &&
          tr(
            ` ${Math.abs(diff)}% ${diff > 0 ? 'a mais' : 'a menos'} que no ${data.month === null ? 'ano' : 'mês'} anterior.`,
            ` ${Math.abs(diff)}% ${diff > 0 ? 'more' : 'less'} than the ${data.month === null ? 'year' : 'month'} before.`
          )}
      </p>
    </div>
  );
}

function NumberOne({ data, tr, num, listen }: Ctx) {
  const artist = data.topArtists[0];
  const share = Math.round((artist.minutes / Math.max(1, data.totalMinutes)) * 100);
  const song = data.topArtistSong;
  return (
    <div className="rw-stage rw-star">
      <div className="rw-star-photo">
        <ArtistPortrait artistName={artist.name} sizeClass="w-full h-full" roundedClass="rounded-none" />
      </div>
      <div className="rw-star-shade" />
      <h2 className="rw-star-intro rw-display rw-h">
        {tr('Teve uma voz que ficou mais tempo que as outras', 'One voice stayed longer than the others')}
      </h2>
      <div className="rw-star-end">
        <div className="rw-display" style={{ fontSize: fit(artist.name, 118, artist.name.length > 14 ? 42 : 60) }}>
          {artist.name}
        </div>
        <p className="rw-p" style={{ fontSize: 20, marginTop: 14 }}>
          {tr(
            `${num(Math.round(artist.minutes))} minutos juntos. De cada 100 que você ouviu, ${share} foram aqui.`,
            `${num(Math.round(artist.minutes))} minutes together. Out of every 100 you heard, ${share} were here.`
          )}
        </p>
        {song && (
          <button type="button" className="rw-song" style={{ marginTop: 18 }} onClick={() => listen(song.track)}>
            <Cover src={song.coverUrl} />
            <span className="min-w-0">
              <b className="rw-clip">{song.title}</b>
              <small>{tr(`a que mais tocou, ${song.plays}×`, `the one you played most, ${song.plays}×`)}</small>
            </span>
          </button>
        )}
      </div>
    </div>
  );
}

function OnRepeat({ data, tr, listen }: Ctx) {
  return (
    <div
      className="rw-stage"
      style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 32, padding: '96px 0 40px', boxSizing: 'border-box' }}
    >
      <h2 className="rw-display rw-h" style={{ padding: '0 24px', maxWidth: 420 }}>
        {tr('As que você não deixou descansar', 'The ones you never let rest')}
      </h2>
      <div className="rw-reel-row">
        {data.topTracks.map((s, i) => (
          <button key={`${s.title}-${s.artist}`} type="button" className="rw-card" onClick={() => listen(s.track)}>
            <span className="rw-card-art block">
              <Cover src={s.coverUrl} />
              <span className="rw-card-n rw-display rw-num" aria-hidden="true">
                {i + 1}
              </span>
            </span>
            <span className="block rw-clip" style={{ fontSize: 20, fontWeight: 700, marginTop: 20 }}>
              {s.title}
            </span>
            <span className="block rw-clip rw-soft" style={{ fontSize: 15, marginTop: 2 }}>
              {s.artist} · {tr(`${s.plays} vezes`, `${s.plays} times`)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Favorites({ data, tr, num }: Ctx) {
  const artists = data.topArtists;
  const max = artists[0]?.minutes || 1;
  return (
    <div className="rw-body">
      <h2 data-r="" className="rw-display rw-h">
        {tr('Quem mais ocupou o seu fone', 'Who took up your headphones')}
      </h2>
      {/* The wider the name, the longer the time together */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
        {artists.map((a, i) => (
          <div key={a.name} style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
            <span
              data-r="stretch"
              className="rw-display rw-clip"
              style={{
                ...vars({ '--i': i, '--w': `${Math.round(60 + (a.minutes / max) * (a.name.length > 14 ? 35 : 70))}%` }),
                fontSize: Math.max(17, Math.min(30, 420 / a.name.length)),
                lineHeight: 1.15,
                flex: 1,
                minWidth: 0,
              }}
            >
              {a.name}
            </span>
            <span className="rw-soft rw-num" style={{ fontSize: 14, whiteSpace: 'nowrap' }}>
              {num(Math.round(a.minutes))} min
            </span>
          </div>
        ))}
      </div>
      {data.topAlbums.length > 1 && (
        <div>
          <p data-r="" className="rw-p" style={{ fontWeight: 600, marginBottom: 14 }}>
            {tr('E os discos que rodaram com eles', 'And the records that spun along')}
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 8 }}>
            {data.topAlbums.slice(0, 5).map((al, i) => (
              <div
                key={`${al.title}-${al.artist}`}
                data-r=""
                className="rw-card-art"
                style={{ ...vars({ '--i': i }), gridRow: i === 0 ? 'span 2' : undefined }}
                role="img"
                aria-label={`${al.title}, ${al.artist}`}
              >
                <Cover src={al.coverUrl} />
              </div>
            ))}
          </div>
          <p data-r="" className="rw-p rw-soft" style={{ marginTop: 12, fontSize: 15 }}>
            {tr('O mais ouvido foi ', 'The most played was ')}
            <b style={{ color: 'var(--ink)' }}>{data.topAlbums[0].title}</b>, {data.topAlbums[0].artist}.
          </p>
        </div>
      )}
    </div>
  );
}

function Hours(ctx: Ctx) {
  const { data, tr, isEn, num } = ctx;
  const max = Math.max(...data.hourMinutes, 1);
  const clock = (h: number) =>
    isEn ? `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}` : `${h}h`;
  return (
    <div className="rw-body" style={{ gap: 72 }}>
      <div>
        <h2 data-r="" className="rw-display rw-h">
          {tr('Cada hora sua tem um som', 'Each of your hours has a sound')}
        </h2>
        <div
          style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 150, marginTop: 32 }}
          role="img"
          aria-label={tr(`Pico às ${clock(data.peakHour)}`, `Peak at ${clock(data.peakHour)}`)}
        >
          {data.hourMinutes.map((m, h) => (
            <span
              key={h}
              data-r="grow"
              style={{
                ...vars({ '--i': h * 0.5 }),
                flex: 1,
                height: `${Math.max(3, (m / max) * 100)}%`,
                borderRadius: 3,
                background: h === data.peakHour ? 'var(--pop)' : 'var(--soft)',
              }}
            />
          ))}
        </div>
        <div className="rw-soft rw-num" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginTop: 8 }}>
          {[0, 6, 12, 18, 23].map((h) => (
            <span key={h}>{clock(h)}</span>
          ))}
        </div>
        <p data-r="" className="rw-p" style={{ marginTop: 20 }}>
          {tr('Sua hora de ouro foi ', 'Your golden hour was ')}
          <b style={{ color: 'var(--pop)' }}>{clock(data.peakHour)}</b>
          {tr(
            `, com ${num(Math.round(data.hourMinutes[data.peakHour]))} minutos somados.`,
            `, with ${num(Math.round(data.hourMinutes[data.peakHour]))} minutes in total.`
          )}
        </p>
      </div>
      {data.dayParts.map((p, i) => {
        const words = PART_NAMES[p.part];
        return (
          <div key={p.part}>
            <div className={`rw-drift ${i % 2 ? 'rw-drift-r' : ''}`} style={{ textAlign: i % 2 ? 'right' : 'left' }}>
              <span
                className="rw-display"
                style={{ fontSize: 'min(15cqw, 84px)', whiteSpace: 'nowrap', fontStretch: '130%', color: 'var(--pop)' }}
              >
                {tr(...words.name)}
              </span>
            </div>
            <p data-r="" className="rw-p" style={{ margin: '12px 0 16px', fontSize: 19 }}>
              {partLine(p.part, p.mood, tr)}{' '}
              <span className="rw-soft">
                {tr(...words.hours)}, {num(Math.round(p.minutes))} min
              </span>
            </p>
            <div style={{ display: 'grid', gap: 10 }}>
              {p.songs.map((s, j) => (
                <SongRow key={`${s.title}-${s.artist}`} entry={s} sub={s.artist} ctx={ctx} i={j} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Mood(ctx: Ctx) {
  const { data, tr, isEn } = ctx;
  const top = data.moods[0];
  const word = tr(...MOOD_NAMES[top.mood]);
  return (
    <div className="rw-body">
      <p data-r="" className="rw-p" style={{ fontWeight: 600 }}>
        {data.month === null
          ? tr('O humor que mais tocou no seu ano foi', 'The mood that played most in your year was')
          : tr(`O humor que mais tocou em ${monthName(data.month, isEn)} foi`, `The mood that played most in ${monthName(data.month, isEn)} was`)}
      </p>
      <h2
        className="rw-display rw-mood rw-in-mood"
        data-mood={top.mood}
        aria-label={word}
        style={{ fontSize: `min(${Math.min(24, 120 / word.length)}cqw, 120px)`, whiteSpace: 'nowrap', fontStretch: '110%', lineHeight: 1.1 }}
      >
        {[...word].map((letter, i) => (
          <span key={i} aria-hidden="true" style={vars({ '--i': i })}>
            {letter}
          </span>
        ))}
      </h2>
      <p data-r="" className="rw-p" style={{ fontSize: 21 }}>
        {tr(...MOOD_LINES[top.mood])}
      </p>
      {data.moods.length > 1 && (
        <div style={{ display: 'grid', gap: 14 }}>
          {data.moods.slice(0, 4).map((m, i) => (
            <div key={m.mood}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 600, marginBottom: 6 }}>
                <span>{tr(...MOOD_NAMES[m.mood])}</span>
                <span className="rw-num">{Math.max(1, Math.round(m.share * 100))}%</span>
              </div>
              <div style={{ height: 14, borderRadius: 4, background: 'var(--tape)', overflow: 'hidden' }}>
                <div
                  data-r="wide"
                  style={{ ...vars({ '--i': i }), height: '100%', width: `${Math.max(2, m.share * 100)}%`, background: 'var(--pop)' }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
      {top.song && (
        <SongRow entry={top.song} ctx={ctx} sub={tr(`${top.song.artist}, a cara desse humor`, `${top.song.artist}, the face of that mood`)} />
      )}
    </div>
  );
}

const FADERS: Array<{ key: keyof RewindRadar; label: [string, string] }> = [
  { key: 'energia', label: ['energia', 'energy'] },
  { key: 'alegria', label: ['alegria', 'joy'] },
  { key: 'melancolia', label: ['melancolia', 'sadness'] },
  { key: 'dancabilidade', label: ['dança', 'dance'] },
  { key: 'atmosfera', label: ['atmosfera', 'atmosphere'] },
];

function Sound({ data, tr, isEn }: Ctx) {
  const genre = data.topGenres[0];
  const decade = [...data.decades].sort((a, b) => b.share - a.share)[0];
  const decadeName = (d: number) => {
    const short = d >= 2000 ? String(d) : String(d).slice(2);
    return isEn ? `${short}s` : `anos ${short}`;
  };
  return (
    <div className="rw-body">
      <div>
        <h2 data-r="" className="rw-display rw-h">
          {tr('Se você fosse uma mesa de som, estaria assim', 'If you were a mixing desk, it would sit like this')}
        </h2>
      </div>
      <div>
        <div data-r="" className="rw-faders">
          {FADERS.map((f, i) => (
            <div key={f.key} style={{ textAlign: 'center' }}>
              <div className="rw-fader" style={vars({ '--v': data.radar[f.key], '--i': i })}>
                <div className="rw-knob">
                  <span className="rw-num">{data.radar[f.key]}</span>
                </div>
              </div>
              <span style={{ display: 'block', marginTop: 10, fontSize: 12.5, fontWeight: 600 }}>{tr(...f.label)}</span>
            </div>
          ))}
        </div>
      </div>
      {genre && (
        <div>
          <p data-r="" className="rw-p rw-soft">
            {tr(`O gênero da casa, com ${Math.round(genre.share * 100)}% do tempo`, `Your house genre, with ${Math.round(genre.share * 100)}% of the time`)}
          </p>
          <div data-r="stretch" className="rw-display" style={{ ...vars({ '--w': '125%' }), fontSize: fit(genre.name, 100, 50), marginTop: 6 }}>
            {genre.name}
          </div>
          {data.topGenres.length > 1 && (
            <p data-r="" className="rw-p" style={{ marginTop: 10 }}>
              {tr('Seguido de ', 'Then ')}
              {data.topGenres
                .slice(1, 4)
                .map((g) => g.name)
                .join(', ')}
              .
            </p>
          )}
        </div>
      )}
      {decade && data.decades.length > 1 && (
        <div>
          <div style={{ display: 'flex', gap: 3, height: 40 }}>
            {data.decades.map((d, i) => (
              <span
                key={d.decade}
                data-r="grow"
                title={`${decadeName(d.decade)}: ${Math.round(d.share * 100)}%`}
                style={{
                  ...vars({ '--i': i }),
                  flex: `${Math.max(0.03, d.share)} 1 0`,
                  borderRadius: 4,
                  background: d === decade ? 'var(--pop)' : 'var(--ink)',
                }}
              />
            ))}
          </div>
          <p data-r="" className="rw-p" style={{ marginTop: 12 }}>
            {tr(
              `${data.decades.length} décadas na mesma fita. ${Math.round(decade.share * 100)}% veio dos ${decadeName(decade.decade)}.`,
              `${data.decades.length} decades on one tape. ${Math.round(decade.share * 100)}% came from the ${decadeName(decade.decade)}.`
            )}
          </p>
        </div>
      )}
    </div>
  );
}

function Days(ctx: Ctx) {
  const { data, tr, isEn, num } = ctx;
  const max = Math.max(...Object.values(data.dayMinutes), 1);
  const peak = data.peakDay!;
  const level = (key: string) => (data.dayMinutes[key] ?? 0) / max;
  const key = (m: number, d: number) => `${data.year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const daysIn = (m: number) => new Date(data.year, m + 1, 0).getDate();
  const peakDate = new Date(`${peak.dateKey}T12:00`).toLocaleDateString(isEn ? 'en-US' : 'pt-BR', {
    day: 'numeric',
    month: 'long',
  });
  const cell = (k: string, radius: number) => {
    const v = level(k);
    return (
      <span
        key={k}
        style={{
          aspectRatio: '1',
          borderRadius: radius,
          background: k === peak.dateKey ? 'var(--pop)' : v > 0 ? 'var(--ink)' : 'var(--tape)',
          opacity: v > 0 && k !== peak.dateKey ? 0.35 + 0.65 * Math.sqrt(v) : 1,
        }}
      />
    );
  };
  const months = data.monthMinutes.map((v, m) => ({ v, m })).filter((x) => x.v > 0);
  const monthSongs = data.monthTopTracks.map((x, m) => ({ x, m })).filter((r) => r.x !== null);
  return (
    <div className="rw-body">
      <h2 data-r="" className="rw-display rw-h">
        {tr(
          `${data.activeDays} ${data.activeDays === 1 ? 'dia' : 'dias'} com música`,
          `${data.activeDays} ${data.activeDays === 1 ? 'day' : 'days'} with music`
        )}
      </h2>
      <div data-r="" aria-hidden="true">
        {data.month === null ? (
          <div style={{ display: 'grid', gap: 3 }}>
            {Array.from({ length: 12 }, (_, m) => (
              <div key={m} style={{ display: 'grid', gridTemplateColumns: '30px repeat(31, 1fr)', gap: 2, alignItems: 'center' }}>
                <span className="rw-soft" style={{ fontSize: 11.5 }}>
                  {monthName(m, isEn).slice(0, 3)}
                </span>
                {Array.from({ length: daysIn(m) }, (_, d) => cell(key(m, d + 1), 2))}
              </div>
            ))}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 6 }}>
            {Array.from({ length: new Date(data.year, data.month, 1).getDay() }, (_, i) => (
              <span key={`e${i}`} />
            ))}
            {Array.from({ length: daysIn(data.month) }, (_, d) => cell(key(data.month!, d + 1), 7))}
          </div>
        )}
      </div>
      <p data-r="" className="rw-p" style={{ fontSize: 19 }}>
        {tr('O mais intenso foi ', 'The most intense was ')}
        <b style={{ color: 'var(--pop)' }}>{peakDate}</b>
        {tr(`: ${num(Math.round(peak.minutes))} minutos.`, `: ${num(Math.round(peak.minutes))} minutes.`)}
        {data.longestStreak > 1 &&
          tr(
            ` E teve uma fase de ${data.longestStreak} dias seguidos sem silêncio.`,
            ` And there was a run of ${data.longestStreak} days with no silence.`
          )}
      </p>
      {peak.topTrack && (
        <SongRow entry={peak.topTrack} ctx={ctx} sub={tr(`${peak.topTrack.artist}, a mais ouvida nesse dia`, `${peak.topTrack.artist}, the most played that day`)} />
      )}
      {data.month === null && months.length > 1 && (
        <div>
          <p data-r="" className="rw-p" style={{ marginBottom: 14 }}>
            {tr('Seu mês mais musical foi ', 'Your most musical month was ')}
            <b>{monthName(data.peakMonth, isEn)}</b>.{' '}
            {tr('Cada um deixou a sua música:', 'Each one left its song:')}
          </p>
          <div style={{ display: 'grid', gap: 10 }}>
            {monthSongs.map(({ x, m }) => (
              <SongRow key={m} entry={x!.entry} ctx={ctx} sub={`${monthName(m, isEn)} · ${x!.entry.artist}`} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Discoveries({ data, tr, num, listen }: Ctx) {
  const d = data.discoveries!;
  const found = [
    { n: d.songs, one: tr('música', 'song'), many: tr('músicas', 'songs') },
    { n: d.artists, one: tr('artista', 'artist'), many: tr('artistas', 'artists') },
    { n: d.albums, one: tr('álbum', 'album'), many: tr('álbuns', 'albums') },
  ]
    .filter((f) => f.n > 0)
    .map((f) => `${num(f.n)} ${f.n === 1 ? f.one : f.many}`);
  return (
    <div className="rw-body">
      <h2 data-r="" className="rw-display rw-h">
        {tr('Coisas que você ainda não conhecia', 'Things you hadn’t met yet')}
      </h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
        {d.topSongs.map((s, i) => (
          <button
            key={`${s.title}-${s.artist}`}
            type="button"
            data-r=""
            className="rw-card-art"
            style={vars({ '--i': i })}
            aria-label={tr(`Ouvir um trecho de ${s.title}, ${s.artist}`, `Hear an excerpt of ${s.title}, ${s.artist}`)}
            onClick={() => listen(s.track)}
          >
            <Cover src={s.coverUrl} />
          </button>
        ))}
      </div>
      <p data-r="" className="rw-p" style={{ fontSize: 21 }}>
        {tr('Entraram na sua vida ', 'Into your life came ')}
        {found.map((f, i) => (
          <Fragment key={f}>
            {i > 0 && (i === found.length - 1 ? tr(' e ', ' and ') : ', ')}
            <b>{f}</b>
          </Fragment>
        ))}
        .
      </p>
      {d.topArtist && (
        <p data-r="" className="rw-p">
          {tr('A melhor surpresa foi ', 'The best surprise was ')}
          <b>{d.topArtist.name}</b>
          {tr(`: ${num(Math.round(d.topArtist.minutes))} minutos desde o primeiro play.`, `: ${num(Math.round(d.topArtist.minutes))} minutes since the first play.`)}
        </p>
      )}
    </div>
  );
}

function Impression({ data, tr, num }: Ctx) {
  const persona = PERSONALITIES[data.personality];
  return (
    <div className="rw-body">
      <div>
        <p data-r="" className="rw-p rw-soft">
          {tr('Juntando tudo, o seu jeito de ouvir é', 'Put it all together and your way of listening is')}
        </p>
        <h2 data-r="stretch" className="rw-display" style={{ ...vars({ '--w': '105%' }), fontSize: fit(tr(...persona.name), 112, 60), color: 'var(--pop)', margin: '10px 0 16px' }}>
          {tr(...persona.name)}
        </h2>
        <p data-r="" className="rw-p" style={{ fontSize: 19 }}>
          {tr(...persona.line)}
        </p>
      </div>
      {/* The type is the chart: each word is as wide as its value */}
      <div style={{ display: 'grid', gap: 10 }}>
        {(Object.keys(TRAIT_NAMES) as Array<keyof RewindTraits>).map((k, i) => (
          <div key={k} style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
            <span
              data-r="stretch"
              className="rw-display"
              style={{ ...vars({ '--i': i, '--w': `${50 + data.traits[k]}%` }), fontSize: 'min(8.2cqw, 38px)', lineHeight: 1.1, whiteSpace: 'nowrap' }}
            >
              {tr(...TRAIT_NAMES[k])}
            </span>
            <span className="rw-soft rw-num" style={{ fontSize: 15 }}>
              {data.traits[k]}
            </span>
          </div>
        ))}
      </div>
      <p data-r="" className="rw-p">
        <b>{tr(`Coeficiente musical ${data.coefficient}. `, `Musical coefficient ${data.coefficient}. `)}</b>
        {coefficientLine(data.coefficient, tr)}{' '}
        <span className="rw-soft">
          {tr(
            `${num(data.uniqueTracks)} músicas, ${num(data.uniqueArtists)} artistas e ${num(data.uniqueAlbums)} álbuns.`,
            `${num(data.uniqueTracks)} songs, ${num(data.uniqueArtists)} artists and ${num(data.uniqueAlbums)} albums.`
          )}
        </span>
      </p>
    </div>
  );
}

function Ending({ ctx, tone, onPlay, onRewind }: { ctx: Ctx; tone: Tone; onPlay: () => void; onRewind: () => void }) {
  const { data, tr, isEn, num } = ctx;
  const [sharing, setSharing] = useState(false);
  const name = periodName(data, isEn);
  const share = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      await shareRewindCard(data, isEn, tone);
    } catch {
      // The share sheet reports its own failures
    } finally {
      setSharing(false);
    }
  };
  return (
    <div className="rw-body">
      <h2 data-r="" className="rw-display rw-h">
        {tr('Fim da fita. Esta fica com você.', 'End of the tape. This one is yours.')}
      </h2>
      <div data-r="" className="rw-label">
        <div className="rw-display" style={{ fontSize: `min(${Math.min(20, 66 / name.length)}cqw, 96px)`, fontStretch: '140%', whiteSpace: 'nowrap' }}>
          {name}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginTop: 12, fontSize: 14.5, fontWeight: 600 }}>
          <span className="rw-num">{num(Math.round(data.totalMinutes))} min</span>
          {data.moods[0] && <span>{tr(...MOOD_NAMES[data.moods[0].mood])}</span>}
          <span className="rw-clip">{data.topGenres[0]?.name}</span>
        </div>
        <hr />
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 18 }}>
          {[
            { side: tr('Lado A', 'Side A'), rows: data.topTracks.map((t) => t.title) },
            { side: tr('Lado B', 'Side B'), rows: data.topArtists.map((a) => a.name) },
          ].map((c) => (
            <div key={c.side}>
              <div className="rw-display" style={{ fontSize: 20, marginBottom: 6 }}>
                {c.side}
              </div>
              <ol>
                {c.rows.map((r) => (
                  <li key={r} className="rw-clip">
                    {r}
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
        <hr />
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13.5, fontWeight: 600 }}>
          <span className="rw-clip">{tr(...PERSONALITIES[data.personality].name)}</span>
          <span>Sounder Rewind</span>
        </div>
      </div>
      <div style={{ display: 'grid', gap: 10 }}>
        <button
          type="button"
          onClick={share}
          disabled={sharing}
          className="rw-btn"
          style={{ background: 'var(--pop)', color: 'var(--popink)', opacity: sharing ? 0.6 : 1 }}
        >
          <Share2 className="w-5 h-5" />
          {tr('Compartilhar', 'Share')}
        </button>
        {data.mixtape.length > 0 && (
          <button type="button" onClick={onPlay} className="rw-btn" style={{ boxShadow: 'inset 0 0 0 2px var(--ink)' }}>
            <Play className="w-5 h-5 fill-current" />
            {tr(`Ouvir a fita inteira (${data.mixtape.length})`, `Play the whole tape (${data.mixtape.length})`)}
          </button>
        )}
        <button type="button" onClick={onRewind} className="rw-btn">
          <Rewind className="w-5 h-5 fill-current" />
          {tr('Rebobinar', 'Rewind')}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ page */

function chaptersOf(data: RewindData): Chapter[] {
  const list: Chapter[] = [];
  const [s1, s2, s3, s4] = data.topTracks;
  list.push({ id: 'opening', tone: 'deep', songs: [s1], className: 'rw-opening', render: (c) => <Opening {...c} /> });
  list.push({ id: 'time', tone: 'hot', songs: [s2, s1], render: (c) => <TimeSpent {...c} /> });
  if (data.topArtists.length > 0)
    list.push({ id: 'artist', tone: 'deep', songs: [data.topArtistSong, s1], className: 'rw-pin rw-pin-star', render: (c) => <NumberOne {...c} /> });
  if (data.topTracks.length > 1)
    list.push({ id: 'songs', tone: 'pale', songs: [s1], className: 'rw-pin rw-pin-row', render: (c) => <OnRepeat {...c} /> });
  if (data.topArtists.length > 1)
    list.push({ id: 'favorites', tone: 'mid', songs: [s3, s2], cover: data.topAlbums[0]?.coverUrl, render: (c) => <Favorites {...c} /> });
  if (data.dayParts.length > 0) {
    const peakPart = [...data.dayParts].sort((a, b) => b.minutes - a.minutes)[0];
    list.push({ id: 'hours', tone: 'deep', songs: [...peakPart.songs, s1], render: (c) => <Hours {...c} /> });
  }
  if (data.moods.length > 0)
    list.push({ id: 'mood', tone: 'hot', songs: [data.moods[0].song, s1], render: (c) => <Mood {...c} /> });
  list.push({ id: 'sound', tone: 'pale', songs: [s4, s3, s2, s1], render: (c) => <Sound {...c} /> });
  if (data.peakDay) list.push({ id: 'days', tone: 'mid', songs: [data.peakDay.topTrack, s1], render: (c) => <Days {...c} /> });
  if (data.discoveries)
    list.push({ id: 'discoveries', tone: 'pale', songs: data.discoveries.topSongs, render: (c) => <Discoveries {...c} /> });
  list.push({ id: 'impression', tone: 'deep', songs: [s2, s1], render: (c) => <Impression {...c} /> });
  return list;
}

/** Where the tape crosses from one chapter to the next, in % of the width */
const CROSSINGS = [78, 14, 86, 30, 90, 10, 82, 22, 88, 12, 74, 50, 50];

function Tape({ index, last }: { index: number; last?: boolean }) {
  const from = CROSSINGS[index % CROSSINGS.length];
  const to = CROSSINGS[(index + 1) % CROSSINGS.length];
  const d = last
    ? `M ${from} -1 C ${from} 30, ${100 - from} 40, 50 101`
    : index === 0
      ? `M 50 20 C 118 34, ${to} 66, ${to} 101` // leaves the reel of the opening
      : `M ${from} -1 C ${from} 38, ${to} 58, ${to} 101`;
  return (
    <svg className="rw-tape" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path className="rw-tape-band" d={d} />
      <path className="rw-tape-line" d={d} />
    </svg>
  );
}

function RewindPage({ period, tracks, onClose, onPlayMixtape }: Omit<RewindTapeProps, 'period'> & { period: RewindPeriod }) {
  const { tr, isEn } = useI18n();
  // Computed once when it opens: new plays don't reshuffle the tape while it is being read
  useRewindArchiveVersion();
  const [data] = useState(() => computeRewind(tracks, period));
  const chapters = useMemo(() => (data.totalPlays > 0 ? chaptersOf(data) : []), [data]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const soundtrackRef = useRef<RewindSoundtrack | null>(null);
  const resumeRef = useRef(false);
  const [playing, setPlaying] = useState<Track | null>(null);
  const [muted, setMuted] = useState(() => {
    try {
      return window.localStorage.getItem(MUTED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const mutedRef = useRef(muted);

  useBackHandler(true, onClose);

  // Colors from the covers of the chapters (the last entry is the ending)
  const covers = useMemo(
    () => [...chapters.map((c) => c.cover || c.songs.find((s) => s?.coverUrl)?.coverUrl || ''), data.topAlbums[0]?.coverUrl ?? ''],
    [chapters, data]
  );
  const [hues, setHues] = useState<number[]>(() => fillHues(covers.map(() => null)));
  // The opening waits for the colors, so it doesn't change color halfway (but never for long)
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    let active = true;
    const limit = window.setTimeout(() => setPainted(true), 1200);
    void Promise.all(covers.map(coverHue)).then((found) => {
      if (!active) return;
      setHues(fillHues(found));
      setPainted(true);
    });
    return () => {
      active = false;
      window.clearTimeout(limit);
    };
  }, [covers]);
  const toneAt = useCallback(
    (i: number, name: ToneName) => {
      // The highlight comes from the next cover, unless it is nearly the same color
      const hue = hues[i];
      const next = hues[(i + 1) % hues.length];
      const gap = Math.abs(((next - hue + 540) % 360) - 180);
      return makeTone(name, hue, gap > 40 ? next : (hue + 150) % 360);
    },
    [hues]
  );

  // Soundtrack: the player steps aside while the tape is open and comes back when it closes
  useEffect(() => {
    resumeRef.current = soundEngine.isPlaying();
    if (resumeRef.current) soundEngine.pause();
    const soundtrack = new RewindSoundtrack(mutedRef.current, setPlaying);
    soundtrackRef.current = soundtrack;
    const onVisibility = () => soundtrack.setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      soundtrack.dispose();
      soundtrackRef.current = null;
      if (resumeRef.current) soundEngine.play();
    };
  }, []);

  const toggleSound = () => {
    const next = !muted;
    triggerHaptic('selection');
    setMuted(next);
    mutedRef.current = next;
    soundtrackRef.current?.setMuted(next);
    try {
      window.localStorage.setItem(MUTED_KEY, next ? '1' : '0');
    } catch {
      // only a preference
    }
  };

  // Which chapter is being read (its song plays), and entrances as things show up
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const reading = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((e) => e.isIntersecting);
        if (!hit) return;
        const chapter = chapters[Number((hit.target as HTMLElement).dataset.chapter)];
        const songs = chapter?.songs.map((s) => s?.track).filter((t): t is Track => Boolean(t));
        if (songs && songs.length > 0) soundtrackRef.current?.request(songs);
      },
      { root, rootMargin: '-50% 0px -49% 0px' }
    );
    root.querySelectorAll('[data-chapter]').forEach((el) => reading.observe(el));
    const entrances = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          (e.target as HTMLElement).dataset.in = '';
          entrances.unobserve(e.target);
        }
      },
      { root, rootMargin: '0px 0px -8% 0px' }
    );
    root.querySelectorAll('[data-r]').forEach((el) => entrances.observe(el));
    return () => {
      reading.disconnect();
      entrances.disconnect();
    };
  }, [chapters, painted]);

  const listen = useCallback((track: Track | null) => {
    if (!track) return;
    triggerHaptic('light');
    if (mutedRef.current) {
      mutedRef.current = false;
      setMuted(false);
      soundtrackRef.current?.setMuted(false);
    }
    soundtrackRef.current?.request([track], true);
  }, []);

  const ctx: Ctx = {
    data,
    tr,
    isEn,
    num: (n) => n.toLocaleString(isEn ? 'en-US' : 'pt-BR'),
    listen,
  };
  const toneVars = (t: Tone) =>
    vars({ '--bg': t.bg, '--ink': t.ink, '--soft': t.soft, '--tape': t.tape, '--pop': t.pop, '--popink': t.popInk });
  const endTone = toneAt(chapters.length, 'hot');

  return (
    <motion.div
      className="rw-root"
      role="dialog"
      aria-modal="true"
      aria-label="Rewind"
      initial={{ opacity: 0, y: 40 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 40 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
    >
      <div ref={scrollRef} className="rw-scroll">
        <div className="rw-bar">
          <div className="rw-bar-in">
            <div className="rw-chip rw-now">
              <span className="rw-reels" aria-hidden="true">
                <span className="rw-reel">
                  <i />
                </span>
                <span className="rw-reel">
                  <i />
                </span>
              </span>
              <span className="rw-clip" style={{ fontSize: 13.5, fontWeight: 600 }} aria-live="polite">
                {playing ? `${playing.title}, ${playing.artist}` : 'Rewind'}
              </span>
            </div>
            {chapters.length > 0 && (
              <button
                type="button"
                className="rw-chip rw-chip-btn"
                onClick={toggleSound}
                aria-pressed={!muted}
                aria-label={muted ? tr('Ligar o som', 'Turn sound on') : tr('Desligar o som', 'Turn sound off')}
              >
                {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>
            )}
            <button type="button" className="rw-chip rw-chip-btn" onClick={onClose} aria-label={tr('Fechar', 'Close')}>
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        {chapters.length === 0 ? (
          <section className="rw-ch" style={toneVars(endTone)}>
            <Tape index={1} />
            <div className="rw-body">
              <h2 className="rw-display rw-h">{tr('Esta fita ainda está em branco', 'This tape is still blank')}</h2>
              <p className="rw-p">{tr('Ouça alguma coisa e volte aqui.', 'Listen to something and come back.')}</p>
            </div>
          </section>
        ) : !painted ? null : (
          <>
            {chapters.map((c, i) => (
              <section key={c.id} data-chapter={i} className={`rw-ch ${c.className ?? ''}`} style={toneVars(toneAt(i, c.tone))}>
                <Tape index={i} />
                {c.render(ctx)}
              </section>
            ))}
            <section className="rw-ch" style={toneVars(endTone)}>
              <Tape index={chapters.length} last />
              <Ending
                ctx={ctx}
                tone={endTone}
                onPlay={() => {
                  resumeRef.current = false;
                  onPlayMixtape(data.mixtape);
                  onClose();
                }}
                onRewind={() => {
                  triggerHaptic('light');
                  scrollRef.current?.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
                }}
              />
            </section>
          </>
        )}
      </div>
    </motion.div>
  );
}
