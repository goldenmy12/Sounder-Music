/** The Rewinds of the past, as a shelf of tapes (Profile). */
import '@fontsource-variable/anybody/wdth.css';
import '../../styles/rewind.css';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useRewindArchiveVersion } from '../../analytics/rewindArchive';
import { allRewinds, type RewindPeriod } from '../../analytics/rewindEngine';
import { coverHue, fillHues, makeTone } from '../../analytics/rewindPalette';
import { toLocalDateKey } from '../../data/musicData';
import { useI18n } from '../../i18n/translations';
import type { Track } from '../../types/music';
import { triggerHaptic } from '../../utils/haptics';
import { monthName } from './rewindWords';

export function RewindShelf({ tracks, onOpen }: { tracks: Track[]; onOpen: (period: RewindPeriod) => void }) {
  const { tr, isEn } = useI18n();
  const version = useRewindArchiveVersion();
  const today = toLocalDateKey(new Date());
  const tapes = useMemo(() => {
    const byId = new Map(tracks.map((t) => [t.id, t]));
    return allRewinds().map((r) => {
      const song = r.topSong;
      const track =
        song && (byId.get(song.id) ?? tracks.find((t) => t.title === song.title && t.artist === song.artist));
      return { ...r, cover: track?.coverUrl ?? '' };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracks, version, today]);

  const coverKey = tapes.map((t) => t.id + t.cover.slice(-40)).join();
  const [hues, setHues] = useState<number[]>([]);
  useEffect(() => {
    let active = true;
    void Promise.all(tapes.map((t) => coverHue(t.cover))).then((found) => {
      if (active) setHues(fillHues(found));
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coverKey]);

  const next = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1);
  return (
    <section className="space-y-3">
      <h2 className="ui-section-title">{tr('SEUS REWINDS', 'YOUR REWINDS')}</h2>
      {tapes.length > 0 && (
        <div className="rw-shelf">
          {tapes.map((t, i) => {
            const tone = makeTone(t.period.kind === 'year' ? 'hot' : 'mid', hues[i] ?? 262, 90);
            const name = t.period.kind === 'year' ? String(t.period.year) : monthName(t.period.month, isEn);
            const minutes = `${Math.round(t.minutes).toLocaleString(isEn ? 'en-US' : 'pt-BR')} min`;
            return (
              <button
                key={t.id}
                type="button"
                className="rw-tapebox"
                style={{ '--bg': tone.bg, '--ink': tone.ink, '--tape': tone.tape } as CSSProperties}
                onClick={() => {
                  triggerHaptic('light');
                  onOpen(t.period);
                }}
                aria-label={tr(`Abrir o Rewind de ${name}`, `Open the ${name} Rewind`)}
              >
                {t.cover ? <img src={t.cover} alt="" loading="lazy" draggable={false} /> : <span className="rw-nocover" />}
                <span
                  className="rw-display block"
                  style={{ fontSize: name.length > 7 ? 20 : 27, fontStretch: name.length > 7 ? '105%' : '130%', lineHeight: '30px', marginTop: 8, whiteSpace: 'nowrap' }}
                >
                  {name}
                </span>
                <span className="block" style={{ fontSize: 12.5, fontWeight: 600, color: tone.soft }}>
                  {t.period.kind === 'month' ? `${t.period.year}, ${minutes}` : t.inProgress ? tr(`até agora, ${minutes}`, `so far, ${minutes}`) : minutes}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <p className="text-xs ui-muted">
        {tr(
          `O próximo chega em 1º de ${monthName(next.getMonth(), false)}. Eles ficam guardados aqui por dois anos.`,
          `The next one arrives on ${monthName(next.getMonth(), true)} 1. They stay here for two years.`
        )}
      </p>
    </section>
  );
}
