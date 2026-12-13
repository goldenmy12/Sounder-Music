import { useMemo } from 'react';
import { motion } from 'motion/react';
import { ChevronLeft, RotateCcw, Sliders, Sparkles, Volume2 } from 'lucide-react';
import { CoverArt } from '../components/CoverArt';
import { useI18n } from '../i18n/translations';
import type { EqualizerState, Track } from '../types/music';

interface EqualizerScreenProps {
  eqState: EqualizerState;
  currentTrack: Track | null;
  isPlaying: boolean;
  onChangeEq: (next: EqualizerState) => void;
  onBack: () => void;
}

const BAND_LABELS = ['60Hz', '230Hz', '910Hz', '3.6kHz', '14kHz'] as const;

interface EqPreset {
  id: string;
  label: string;
  labelEn: string;
  bands: [number, number, number, number, number];
  bassBoost: number;
  trebleBoost: number;
}

const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', label: 'Flat', labelEn: 'Flat', bands: [0, 0, 0, 0, 0], bassBoost: 0, trebleBoost: 0 },
  { id: 'bass', label: 'Grave Profundo', labelEn: 'Deep Bass', bands: [7, 5, 1, -1, 1], bassBoost: 55, trebleBoost: 10 },
  { id: 'pop', label: 'Pop', labelEn: 'Pop', bands: [-1, 3, 5, 3, -1], bassBoost: 20, trebleBoost: 25 },
  { id: 'rock', label: 'Rock', labelEn: 'Rock', bands: [5, 2, -2, 3, 6], bassBoost: 30, trebleBoost: 35 },
  { id: 'jazz', label: 'Jazz', labelEn: 'Jazz', bands: [3, 2, -1, 2, 4], bassBoost: 15, trebleBoost: 20 },
  { id: 'classic', label: 'Clássica', labelEn: 'Classical', bands: [4, 2, -1, 3, 5], bassBoost: 10, trebleBoost: 30 },
  { id: 'acoustic', label: 'Acústico', labelEn: 'Acoustic', bands: [3, 4, 2, 4, 3], bassBoost: 15, trebleBoost: 25 },
  { id: 'electronic', label: 'Eletrônica', labelEn: 'Electronic', bands: [6, 4, 0, 3, 6], bassBoost: 45, trebleBoost: 40 },
  { id: 'night', label: 'Noturno', labelEn: 'Night', bands: [3, 1, -3, -2, 1], bassBoost: 25, trebleBoost: 0 },
  { id: 'vocal', label: 'Vocal', labelEn: 'Vocal', bands: [-2, 1, 6, 4, 1], bassBoost: 0, trebleBoost: 15 },
];

export function EqualizerScreen({
  eqState,
  currentTrack,
  isPlaying,
  onChangeEq,
  onBack,
}: EqualizerScreenProps) {
  const { tr } = useI18n();
  const handleSelectPreset = (preset: EqPreset) => {
    onChangeEq({
      ...eqState,
      enabled: true,
      presetId: preset.id,
      bands: [...preset.bands] as [number, number, number, number, number],
      bassBoost: preset.bassBoost,
      trebleBoost: preset.trebleBoost,
    });
  };

  const handleBandChange = (idx: number, val: number) => {
    const nextBands = [...eqState.bands] as [number, number, number, number, number];
    nextBands[idx] = val;
    onChangeEq({
      ...eqState,
      enabled: true,
      presetId: 'custom',
      bands: nextBands,
    });
  };

  const handleReset = () => {
    onChangeEq({
      enabled: eqState.enabled,
      presetId: 'flat',
      bands: [0, 0, 0, 0, 0],
      bassBoost: 0,
      trebleBoost: 0,
      preampDb: 0,
    });
  };

  // Build smooth cubic Bezier curve for frequency response SVG
  const { curvePath, fillPath, points } = useMemo(() => {
    const width = 320;
    const height = 112;
    const padX = 24;
    const padY = 16;
    const usableW = width - padX * 2;
    const usableH = height - padY * 2;

    const pts = eqState.bands.map((db, idx) => {
      const x = padX + (idx / (eqState.bands.length - 1)) * usableW;
      const effectiveDb = eqState.enabled ? db : 0;
      const norm = (12 - effectiveDb) / 24; // +12dB -> 0 (top), -12dB -> 1 (bottom)
      const y = padY + norm * usableH;
      return { x, y, db: effectiveDb };
    });

    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const midX = (p0.x + p1.x) / 2;
      d += ` C ${midX} ${p0.y}, ${midX} ${p1.y}, ${p1.x} ${p1.y}`;
    }

    const fillD = `${d} L ${pts[pts.length - 1].x} ${height} L ${pts[0].x} ${height} Z`;
    return { curvePath: d, fillPath: fillD, points: pts };
  }, [eqState.bands, eqState.enabled]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="px-4 pt-5 pb-40 space-y-6"
    >
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
            aria-label={tr('Voltar', 'Back')}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <h1 className="text-xl font-semibold text-white">{tr('Equalizador', 'Equalizer')}</h1>
        </div>

        {/* Master Toggle Switch */}
        <div className="flex items-center gap-2.5">
          <span className="text-xs text-[#8E8FA6]">{eqState.enabled ? tr('Ativo', 'On') : 'Off'}</span>
          <button
            type="button"
            role="switch"
            aria-checked={eqState.enabled}
            onClick={() => onChangeEq({ ...eqState, enabled: !eqState.enabled })}
            className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
              eqState.enabled ? 'bg-[#7C6CF6]' : 'bg-[#232334]'
            }`}
            aria-label={tr('Ativar ou desativar equalizador', 'Toggle equalizer')}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                eqState.enabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </header>

      {/* Active Track Strip */}
      {currentTrack && (
        <div className="bg-[#12131B] border border-white/[0.05] rounded-2xl px-3.5 py-2.5 flex items-center gap-3">
          <CoverArt
            src={currentTrack.coverUrl}
            alt={currentTrack.title}
            accentColor={currentTrack.accentColor}
            sizeClass="w-10 h-10"
            roundedClass="rounded-lg"
            isPlaying={isPlaying}
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white truncate">{currentTrack.title}</p>
            <p className="text-[11px] text-[#7E7F96] truncate">
              {currentTrack.artist} · {currentTrack.qualityLine}
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-[10px] font-mono ${
              eqState.enabled
                ? 'bg-[#7C6CF6]/20 text-[#A79BFF] border border-[#7C6CF6]/40'
                : 'bg-[#1A1B27] text-[#7E7F96]'
            }`}
          >
            {eqState.enabled ? 'DSP Live' : 'Bypass'}
          </span>
        </div>
      )}

      {/* Frequency Response Curve Visualizer */}
      <section className="bg-[#11121A] border border-white/[0.05] rounded-3xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sliders className="w-3.5 h-3.5 text-[#7C6CF6]" />
            <span className="text-[11px] font-medium tracking-wider uppercase text-[#9A9BB2]">
              {tr('CURVA DE FREQUÊNCIA', 'FREQUENCY CURVE')}
            </span>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 text-[11px] text-[#8E8FA6] hover:text-white transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            <span>{tr('Resetar', 'Reset')}</span>
          </button>
        </div>

        <svg viewBox="0 0 320 112" className="w-full h-auto overflow-visible">
          <defs>
            <linearGradient id="eqCurveStroke" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#7C6CF6" />
              <stop offset="50%" stopColor="#9A8CFF" />
              <stop offset="100%" stopColor="#5EE0B5" />
            </linearGradient>
            <linearGradient id="eqCurveFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7C6CF6" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#7C6CF6" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Horizontal dB reference lines (+12, 0, -12) */}
          {[16, 56, 96].map((y, idx) => (
            <g key={y}>
              <line
                x1="20"
                y1={y}
                x2="300"
                y2={y}
                stroke={idx === 1 ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.06)'}
                strokeDasharray={idx === 1 ? undefined : '3 3'}
                strokeWidth="1"
              />
              <text
                x="4"
                y={y + 3}
                className="fill-[#5E6075] font-mono text-[8.5px]"
              >
                {idx === 0 ? '+12' : idx === 1 ? '0dB' : '-12'}
              </text>
            </g>
          ))}

          <motion.path
            d={fillPath}
            fill="url(#eqCurveFill)"
            animate={{ opacity: eqState.enabled ? 1 : 0.25 }}
            transition={{ duration: 0.25 }}
          />
          <motion.path
            d={curvePath}
            fill="none"
            stroke={eqState.enabled ? 'url(#eqCurveStroke)' : '#4A4B5E'}
            strokeWidth="2.8"
            strokeLinecap="round"
            transition={{ duration: 0.2 }}
          />

          {points.map((pt, i) => (
            <circle
              key={BAND_LABELS[i]}
              cx={pt.x}
              cy={pt.y}
              r="4.2"
              fill={eqState.enabled ? '#FFFFFF' : '#6F7085'}
              stroke={eqState.enabled ? '#7C6CF6' : '#2A2B3D'}
              strokeWidth="2.2"
            />
          ))}
        </svg>
      </section>

      {/* Presets Horizontal Pills */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[12px] font-medium tracking-wider uppercase text-[#8E8FA6]">
            {tr('PREDEFINIÇÕES', 'PRESETS')}
          </h2>
          {eqState.presetId === 'custom' && (
            <span className="text-[11px] font-medium text-[#7C6CF6]">
              {tr('Personalizado', 'Custom')}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4">
          {EQ_PRESETS.map((preset) => {
            const active = eqState.enabled && eqState.presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset)}
                className={`px-4 py-2 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'theme-keep-dark bg-[#7C6CF6] text-white shadow-[0_4px_14px_rgba(124,108,246,0.35)]'
                    : 'bg-[#151520] text-[#8E8FA6] hover:text-white border border-white/[0.04]'
                }`}
              >
                {tr(preset.label, preset.labelEn)}
              </button>
            );
          })}
        </div>
      </section>

      {/* 5-Band Vertical Sliders */}
      <section className="bg-[#11121A] border border-white/[0.05] rounded-3xl px-3.5 py-5">
        <div className="grid grid-cols-5 gap-2">
          {BAND_LABELS.map((label, idx) => {
            const val = eqState.bands[idx];
            const fillPct = ((val + 12) / 24) * 100;
            return (
              <div key={label} className="flex flex-col items-center gap-3">
                <span
                  className={`font-mono text-[11px] tabular-nums font-medium ${
                    eqState.enabled && val !== 0 ? 'text-[#A79BFF]' : 'text-[#7E7F96]'
                  }`}
                >
                  {val > 0 ? `+${val}` : val}dB
                </span>

                {/* Vertical Track Container */}
                <div className="relative h-[164px] w-10 flex items-center justify-center">
                  {/* Visual Track */}
                  <div className="w-2 h-full rounded-full bg-[#1C1D2B] relative overflow-hidden pointer-events-none">
                    <div
                      className="absolute inset-0 origin-bottom rounded-full transition-transform duration-100 will-change-transform"
                      style={{
                        transform: `scale3d(1, ${fillPct / 100}, 1)`,
                        background: eqState.enabled
                          ? 'linear-gradient(180deg, #9F92FF 0%, #7C6CF6 60%, #4E3ED4 100%)'
                          : '#3B3C50',
                      }}
                    />
                  </div>
                  {/* Zero tick line */}
                  <div className="absolute inset-x-2 top-1/2 h-px bg-white/15 pointer-events-none" />
                  {/* Glowing Thumb indicator */}
                  <div
                    className="absolute bottom-0 -mb-[9px] w-4.5 h-4.5 rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.6)] border-2 border-[#7C6CF6] pointer-events-none transition-transform duration-75 will-change-transform"
                    style={{
                      transform: `translate3d(0, ${-((fillPct / 100) * 164)}px, 0)`,
                      opacity: eqState.enabled ? 1 : 0.45,
                    }}
                  />
                  {/* Accessible rotated native range input */}
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={1}
                    value={val}
                    onChange={(e) => handleBandChange(idx, Number(e.target.value))}
                    aria-label={`Banda ${label}`}
                    className="absolute w-[164px] h-10 -rotate-90 opacity-0 cursor-pointer"
                  />
                </div>

                <span className="font-mono text-[11px] text-[#9A9BB2]">{label}</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Reforço de Áudio: Bass Boost, Treble Boost, Preamp */}
      <section className="space-y-3">
        <h2 className="text-[12px] font-medium tracking-wider uppercase text-[#8E8FA6]">
          {tr('REFORÇO DE ÁUDIO', 'AUDIO BOOST')}
        </h2>

        <div className="space-y-3">
          {/* Bass Boost */}
          <div className="bg-[#12131B] border border-white/[0.05] rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-medium text-white">
                <Volume2 className="w-3.5 h-3.5 text-[#7C6CF6]" />
                <span>{tr('Reforço de Graves (Bass Boost)', 'Bass Boost')}</span>
              </span>
              <span className="font-mono text-xs text-[#A598FF] tabular-nums">
                {eqState.bassBoost}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={eqState.bassBoost}
              onChange={(e) =>
                onChangeEq({
                  ...eqState,
                  enabled: true,
                  presetId: 'custom',
                  bassBoost: Number(e.target.value),
                })
              }
              aria-label={tr('Reforço de graves', 'Bass boost')}
              className="sounder-scrubber w-full"
              style={{
                background: `linear-gradient(to right, #7C6CF6 ${eqState.bassBoost}%, #1F2030 ${eqState.bassBoost}%)`,
                borderRadius: '9999px',
                height: '6px',
              }}
            />
          </div>

          {/* Treble Boost */}
          <div className="bg-[#12131B] border border-white/[0.05] rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-medium text-white">
                <Sparkles className="w-3.5 h-3.5 text-[#5EE0B5]" />
                <span>{tr('Brilho & Clareza (Agudos)', 'Clarity & Treble Boost')}</span>
              </span>
              <span className="font-mono text-xs text-[#5EE0B5] tabular-nums">
                {eqState.trebleBoost}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={eqState.trebleBoost}
              onChange={(e) =>
                onChangeEq({
                  ...eqState,
                  enabled: true,
                  presetId: 'custom',
                  trebleBoost: Number(e.target.value),
                })
              }
              aria-label={tr('Brilho e agudos', 'Treble boost')}
              className="sounder-scrubber w-full"
              style={{
                background: `linear-gradient(to right, #5EE0B5 ${eqState.trebleBoost}%, #1F2030 ${eqState.trebleBoost}%)`,
                borderRadius: '9999px',
                height: '6px',
              }}
            />
          </div>

          {/* Preamp */}
          <div className="bg-[#12131B] border border-white/[0.05] rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-white">{tr('Pré-amplificador', 'Preamp')}</span>
              <span className="font-mono text-xs text-[#E88565] tabular-nums">
                {eqState.preampDb > 0 ? `+${eqState.preampDb}` : eqState.preampDb} dB
              </span>
            </div>
            <input
              type="range"
              min={-6}
              max={6}
              step={1}
              value={eqState.preampDb}
              onChange={(e) =>
                onChangeEq({
                  ...eqState,
                  enabled: true,
                  preampDb: Number(e.target.value),
                })
              }
              aria-label={tr('Pré-amplificador', 'Preamp')}
              className="sounder-scrubber w-full"
              style={{
                background: `linear-gradient(to right, #E88565 ${((eqState.preampDb + 6) / 12) * 100}%, #1F2030 ${((eqState.preampDb + 6) / 12) * 100}%)`,
                borderRadius: '9999px',
                height: '6px',
              }}
            />
          </div>
        </div>
      </section>
    </motion.div>
  );
}
