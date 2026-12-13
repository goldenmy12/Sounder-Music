import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AudioWaveform,
  Cpu,
  Disc3,
  Headphones,
  Layers,
  ShieldCheck,
  Sparkles,
  Usb,
  X,
} from 'lucide-react';
import type { NativeAudioPipelineInfo } from '../audio/nativeBridge';
import { soundEngine } from '../audio/soundEngine';
import { useBackHandler } from '../hooks/useBackHandler';
import { useI18n } from '../i18n/translations';
import type { Track } from '../types/music';

interface AudioPipelineModalProps {
  open: boolean;
  track: Track | null;
  hiResDirectMode: boolean;
  onToggleHiResDirectMode?: (enabled: boolean) => void;
  onClose: () => void;
}

function formatKhz(hz: number): string {
  if (!hz || hz <= 0) return '44.1 kHz';
  const khz = hz / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${Number(khz.toFixed(1))} kHz`;
}

export const AudioPipelineModal: React.FC<AudioPipelineModalProps> = ({
  open,
  track,
  hiResDirectMode,
  onToggleHiResDirectMode,
  onClose,
}) => {
  const { tr } = useI18n();
  const [pipeline, setPipeline] = useState<NativeAudioPipelineInfo | null>(() =>
    soundEngine.getAudioPipelineSnapshot()
  );

  useBackHandler(open, onClose);

  useEffect(() => {
    if (!open) return;
    setPipeline(soundEngine.getAudioPipelineSnapshot());
    void soundEngine.refreshNativePipelineStatus().then((info) => {
      if (info) setPipeline(info);
    });

    const unsubPipeline = soundEngine.subscribe('pipeline', () => {
      setPipeline(soundEngine.getAudioPipelineSnapshot());
    });
    const unsubPlay = soundEngine.subscribe('playstate', () => {
      void soundEngine.refreshNativePipelineStatus().then((info) => {
        if (info) setPipeline(info);
      });
    });

    return () => {
      unsubPipeline();
      unsubPlay();
    };
  }, [open, track?.id, hiResDirectMode]);

  const info = pipeline ?? soundEngine.getAudioPipelineSnapshot();
  const score = Math.max(0, Math.min(100, Math.round(info?.fidelityScore ?? (hiResDirectMode ? 100 : 86))));
  const bitDepth = info?.bitDepth ?? track?.bitDepth ?? 16;
  const sampleRateHz = info?.sampleRateHz ?? track?.sampleRateHz ?? 44100;
  const outputSampleRateHz = info?.outputSampleRateHz ?? sampleRateHz;
  const formatLabel = (info?.format ?? track?.formatLabel ?? 'AUDIO').toUpperCase();
  const bitrateKbps = info?.bitrateKbps ?? track?.bitrateKbps ?? 0;
  const pcmDataRateKbps =
    info?.pcmDataRateKbps ?? Math.round((sampleRateHz * bitDepth * (info?.channelCount ?? track?.channels ?? 2)) / 1000);
  const channels = info?.channels ?? ((track?.channels ?? 2) === 1 ? 'Mono' : 'Stereo');
  const decoderName = info?.decoderName ?? 'android.media.AudioTrack';
  const isBitPerfect = Boolean(info?.isBitPerfect);
  const outputRoute = info?.outputRoute ?? (hiResDirectMode ? 'Direct AudioTrack' : 'WebAudio Mixer');
  const isUsb = outputRoute.toLowerCase().includes('usb');
  const isLosslessOrHiRes =
    formatLabel === 'FLAC' ||
    formatLabel === 'WAV' ||
    formatLabel === 'ALAC' ||
    formatLabel === 'AIFF' ||
    bitDepth >= 24 ||
    sampleRateHz > 48000;

  // Semi-arc gauge geometry
  const radius = 32;
  const circumference = 2 * Math.PI * radius;
  const arcFraction = 0.78;
  const totalArcLen = circumference * arcFraction;
  const filledArcLen = totalArcLen * (score / 100);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/72 backdrop-blur-md p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 42, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 42, opacity: 0, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl p-5 pb-6"
          >
            {/* Drag handle on mobile */}
            <div className="w-10 h-1 rounded-full bg-[var(--text-muted)]/30 mx-auto mb-4 sm:hidden" />

            {/* Header */}
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[19px] font-bold tracking-tight">Audio Pipeline</h2>
                  {isLosslessOrHiRes && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-400/15 text-amber-300 border border-amber-400/35">
                      <Sparkles size={10} />
                      Hi-Res
                    </span>
                  )}
                </div>
                <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                  {tr(
                    'Caminho do sinal ao vivo, decodificador até a saída',
                    'Live signal path, decoder to output'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-90 transition"
                aria-label={tr('Fechar', 'Close')}
              >
                <X size={16} />
              </button>
            </div>

            {/* Fidelity Hero Card (ReChord / Poweramp inspired) */}
            <div
              className={`rounded-2xl p-4 border mb-5 transition-colors ${
                isBitPerfect
                  ? 'bg-gradient-to-br from-emerald-500/12 via-teal-500/8 to-transparent border-emerald-400/30'
                  : 'bg-[var(--bg-card)] border-[var(--border-subtle)]'
              }`}
            >
              <div className="flex items-center gap-4">
                {/* Circular Score Ring */}
                <div className="relative w-20 h-20 shrink-0 flex items-center justify-center">
                  <svg viewBox="0 0 80 80" className="w-20 h-20 -rotate-[230deg]">
                    <circle
                      cx="40"
                      cy="40"
                      r={radius}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="6.5"
                      strokeDasharray={`${totalArcLen} ${circumference}`}
                      strokeLinecap="round"
                      className="text-[var(--text-muted)]/20"
                    />
                    <circle
                      cx="40"
                      cy="40"
                      r={radius}
                      fill="none"
                      stroke={isBitPerfect ? '#2dd4bf' : '#8b5cf6'}
                      strokeWidth="6.5"
                      strokeDasharray={`${filledArcLen} ${circumference}`}
                      strokeLinecap="round"
                      className="transition-all duration-500"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pt-0.5">
                    <span className="text-[20px] font-extrabold leading-none tabular-nums">
                      {score}
                    </span>
                    <span className="text-[10px] font-medium text-[var(--text-muted)] mt-0.5">
                      / 100
                    </span>
                  </div>
                </div>

                {/* Right Status Summary */}
                <div className="min-w-0 flex-1">
                  <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    {tr('FIDELIDADE', 'FIDELITY')}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <span className="text-[18px] font-bold tracking-tight">
                      {isBitPerfect
                        ? 'Bit-Perfect'
                        : info?.mode ?? tr('Mixer Padrão', 'Standard Mixer')}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                        isBitPerfect
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                          : 'bg-violet-500/15 text-violet-300 border-violet-400/30'
                      }`}
                    >
                      {isUsb ? <Usb size={11} /> : <Headphones size={11} />}
                      {outputRoute}
                    </span>
                  </div>
                  <p className="text-[12px] text-[var(--text-secondary)] mt-1 leading-snug">
                    {isBitPerfect
                      ? tr(
                          'Áudio exato enviado diretamente ao DAC sem reamostragem',
                          'Exact audio sent directly to DAC without resampling'
                        )
                      : tr(
                          `Passando pelo mixer do sistema a ${formatKhz(outputSampleRateHz)}`,
                          `Routed through system mixer at ${formatKhz(outputSampleRateHz)}`
                        )}
                  </p>
                </div>
              </div>
            </div>

            {/* Signal Timeline */}
            <div className="relative pl-6 space-y-5 mb-5">
              {/* Vertical connecting rail */}
              <div className="absolute left-[11px] top-3 bottom-3 w-[1.5px] bg-[var(--border-subtle)]" />

              {/* Node 1: TRACK INFO */}
              <div className="relative">
                <span className="absolute -left-6 top-0.5 w-[22px] h-[22px] rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)]">
                  <Disc3 size={12} />
                </span>
                <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--text-muted)] mb-2">
                  {tr('INFORMAÇÕES DA FAIXA', 'TRACK INFO')}
                </div>
                <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]/60 overflow-hidden">
                  <PipelineRow label={tr('Origem', 'Source')} value={info?.source ?? 'Local File'} />
                  <PipelineRow label={tr('Formato', 'Format')} value={formatLabel} highlight={isLosslessOrHiRes} />
                  <PipelineRow
                    label={tr('Profundidade de Bits', 'Bit Depth')}
                    value={`${bitDepth}-bit`}
                    highlight={bitDepth >= 24}
                  />
                  <PipelineRow
                    label={tr('Taxa de Amostragem', 'Sample Rate')}
                    value={formatKhz(sampleRateHz)}
                    highlight={sampleRateHz > 48000}
                  />
                  <PipelineRow
                    label="Bitrate"
                    value={bitrateKbps > 0 ? `${bitrateKbps} kbps` : 'Lossless VBR'}
                  />
                  <PipelineRow
                    label={tr('Taxa de Dados PCM', 'PCM Data Rate')}
                    value={`${pcmDataRateKbps.toLocaleString()} kbps`}
                  />
                  <PipelineRow label={tr('Canais', 'Channels')} value={channels} />
                </div>
              </div>

              {/* Node 2: DECODER */}
              <div className="relative">
                <span className="absolute -left-6 top-0.5 w-[22px] h-[22px] rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)]">
                  <Cpu size={12} />
                </span>
                <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--text-muted)] mb-2">
                  {tr('DECODIFICADOR', 'DECODER')}
                </div>
                <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]/60 overflow-hidden">
                  <PipelineRow label={tr('Nome do Codec', 'Decoder Name')} value={decoderName} mono />
                  <PipelineRow
                    label={tr('Dispositivo de Saída', 'Output Device')}
                    value={`${info?.deviceName ?? 'Device DAC'} (${formatKhz(outputSampleRateHz)})`}
                  />
                </div>
              </div>
            </div>

            {/* Compatibility Layer Switch */}
            {onToggleHiResDirectMode && (
              <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-3.5 mb-5 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
                    {isBitPerfect ? <ShieldCheck size={16} /> : <AudioWaveform size={16} />}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold flex items-center gap-1.5">
                      <span>{tr('Camada Hi-Res Direct PCM', 'Hi-Res Direct PCM Layer')}</span>
                      <Activity size={12} className="text-emerald-400 shrink-0" />
                    </div>
                    <p className="text-[11.5px] text-[var(--text-muted)] leading-snug mt-0.5">
                      {tr(
                        'Decodifica e envia PCM nativo (24-bit/192kHz) ao AudioTrack sem compressão WebView.',
                        'Decodes native PCM (24-bit/192kHz) straight to AudioTrack bypassing WebView compression.'
                      )}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hiResDirectMode}
                  onClick={() => onToggleHiResDirectMode(!hiResDirectMode)}
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                    hiResDirectMode ? 'bg-emerald-500' : 'bg-[var(--text-muted)]/30'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      hiResDirectMode ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            )}

            {/* Footer Note + Done button */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <Layers size={12} />
                <span>
                  {isBitPerfect
                    ? tr('Sem reamostragem ativa', 'Zero resampling active')
                    : tr('Modo compatível WebAudio', 'WebAudio compatibility active')}
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="px-6 py-2.5 rounded-full bg-[var(--text-primary)] text-[var(--bg-primary)] text-[13px] font-bold active:scale-95 transition"
              >
                {tr('Concluído', 'Done')}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

const PipelineRow: React.FC<{
  label: string;
  value: string;
  mono?: boolean;
  highlight?: boolean;
}> = ({ label, value, mono = false, highlight = false }) => (
  <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12.5px]">
    <span className="text-[var(--text-muted)] shrink-0">{label}</span>
    <span
      className={`text-right truncate ${mono ? 'font-mono text-[11.5px]' : 'font-semibold'} ${
        highlight ? 'text-emerald-300' : 'text-[var(--text-primary)]'
      }`}
    >
      {value}
    </span>
  </div>
);
