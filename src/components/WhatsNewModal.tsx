import { useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Sparkles, Wrench, X } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackHandler';
import { useI18n } from '../i18n/translations';

export const CURRENT_RELEASE_VERSION = '1.1.0';
export const WHATS_NEW_DISMISSED_KEY = 'sounder_whats_new_dismissed_v1';

export function shouldShowWhatsNewOnLaunch(): boolean {
  try {
    return window.localStorage.getItem(WHATS_NEW_DISMISSED_KEY) !== CURRENT_RELEASE_VERSION;
  } catch {
    return true;
  }
}

export function dismissWhatsNewForCurrentRelease(): void {
  try {
    window.localStorage.setItem(WHATS_NEW_DISMISSED_KEY, CURRENT_RELEASE_VERSION);
  } catch {
    // ignore storage quota failures
  }
}

interface WhatsNewModalProps {
  open: boolean;
  onClose: () => void;
}

interface ChangelogEntry {
  kind: 'new' | 'improved';
  titlePt: string;
  titleEn: string;
  descPt: string;
  descEn: string;
}

const RELEASE_ENTRIES: ChangelogEntry[] = [
  {
    kind: 'new',
    titlePt: 'Artistas e gêneros divididos automaticamente',
    titleEn: 'Automatic multi-artist & multi-genre splitting',
    descPt:
      'Faixas com vários artistas (feat., &, ,) aparecem no perfil de cada participante, e gêneros como Pop/Rock entram nos dois grupos.',
    descEn:
      'Collaborations (feat., &, ,) are added to each artist’s profile, and multi-genres like Pop/Rock appear in both genres.',
  },
  {
    kind: 'new',
    titlePt: 'Scroll alfabético rápido (A–Z) na Biblioteca',
    titleEn: 'Fast A–Z alphabetical scroll in Library',
    descPt:
      'Deslize pela barra lateral A–Z em Músicas, Álbuns e Artistas para saltar direto para qualquer letra.',
    descEn:
      'Drag along the side A–Z rail in Songs, Albums, and Artists to jump instantly to any letter.',
  },
  {
    kind: 'new',
    titlePt: 'Insight de hábito de escuta no Tocando Agora',
    titleEn: 'Listening habit insight in Now Playing',
    descPt:
      'Veja se você costuma ouvir a faixa por completo, até a metade ou pular, além do selo de música amada.',
    descEn:
      'See whether you usually listen all the way through, halfway, or skip the track, plus a loved-song indicator.',
  },
  {
    kind: 'new',
    titlePt: 'Pop-up explicativo em todos os gráficos',
    titleEn: 'Interactive explanation pop-ups on every chart',
    descPt:
      'Toque no título ou ícone de informação de qualquer gráfico nas Estatísticas para ver o que significa e como funciona.',
    descEn:
      'Tap any chart title or info icon in Stats to learn what it means and how it is calculated.',
  },
  {
    kind: 'new',
    titlePt: 'Idioma Inglês + enviar bugs e sugestões',
    titleEn: 'English language + bug & suggestion reporting',
    descPt:
      'Alterne entre Português e English nas Definições e envie relatos ou ideias direto pelo novo menu de Feedback.',
    descEn:
      'Switch between Portuguese and English in Settings and send bug reports or ideas from the new Feedback menu.',
  },
  {
    kind: 'improved',
    titlePt: 'Player, Letras, Filtros e Modo Claro refinados',
    titleEn: 'Refined Player, Lyrics, Filters & Light Mode',
    descPt:
      'Barra de progresso mais grossa, fundo gradiente suave, letras ampliadas, edição aplicada ao álbum inteiro, filtros em Álbum/Artista, Ouça Agora como playlist e Modo Claro atualizado.',
    descEn:
      'Thicker scrubber, smoother ambient backdrop, taller lyrics view, album-wide tag/cover editing, Album/Artist filters, Listen Now playlists, and refreshed Light Mode.',
  },
];

export function WhatsNewModal({ open, onClose }: WhatsNewModalProps) {
  const { tr } = useI18n();
  const [dontShowAgain, setDontShowAgain] = useState(false);

  useBackHandler(open, () => handleDismiss());

  const handleDismiss = () => {
    if (dontShowAgain) {
      dismissWhatsNewForCurrentRelease();
    }
    onClose();
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={handleDismiss}
          className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[392px] max-h-[84dvh] rounded-[28px] bg-[#141422] border border-white/[0.1] shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 pt-5 pb-3.5 border-b border-white/[0.06] flex items-start justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-[#7C6CF6]/20 border border-[#7C6CF6]/45 flex items-center justify-center text-[#A89DFF] shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold text-white truncate">
                      {tr('Novidades do Sounder', "What's New in Sounder")}
                    </h2>
                    <span className="px-2 py-0.5 rounded-full bg-[#7C6CF6]/20 text-[10px] font-mono font-semibold text-[#B7A9FF] shrink-0">
                      v{CURRENT_RELEASE_VERSION}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[#8E8FA6] mt-0.5">
                    {tr(
                      'Confira as atualizações, mudanças e melhorias',
                      'Check out the latest updates, changes & improvements'
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDismiss}
                className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#9A9BB2] hover:text-white shrink-0"
                aria-label={tr('Fechar novidades', "Close what's new")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Changelog List */}
            <div className="flex-1 overflow-y-auto no-scrollbar px-5 py-3.5 space-y-2.5">
              {RELEASE_ENTRIES.map((item, idx) => (
                <div
                  key={idx}
                  className="rounded-2xl bg-[#1A1A2B] border border-white/[0.06] p-3.5 flex items-start gap-3"
                >
                  <span
                    className={`mt-0.5 w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                      item.kind === 'new'
                        ? 'bg-[#132924] text-[#5EE0B5]'
                        : 'bg-[#1E1D36] text-[#A89DFF]'
                    }`}
                  >
                    {item.kind === 'new' ? (
                      <Sparkles className="w-3.5 h-3.5" />
                    ) : (
                      <Wrench className="w-3.5 h-3.5" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-[9.5px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-md ${
                          item.kind === 'new'
                            ? 'bg-[#132924] text-[#5EE0B5]'
                            : 'bg-[#1E1D36] text-[#A89DFF]'
                        }`}
                      >
                        {item.kind === 'new'
                          ? tr('Novo', 'New')
                          : tr('Melhoria', 'Improved')}
                      </span>
                      <p className="text-xs font-semibold text-white leading-snug">
                        {tr(item.titlePt, item.titleEn)}
                      </p>
                    </div>
                    <p className="text-[11.5px] text-[#9A9BB2] leading-relaxed mt-1">
                      {tr(item.descPt, item.descEn)}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* Footer */}
            <div className="px-5 pt-3 pb-4 border-t border-white/[0.06] space-y-3 shrink-0">
              <label className="flex items-center gap-2 text-[11.5px] text-[#8E8FA6] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={dontShowAgain}
                  onChange={(e) => setDontShowAgain(e.target.checked)}
                  className="rounded accent-[#7C6CF6]"
                />
                <span>
                  {tr(
                    'Não mostrar novamente nesta versão',
                    "Don't show again for this version"
                  )}
                </span>
              </label>

              <button
                type="button"
                onClick={handleDismiss}
                className="w-full py-2.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] theme-keep-dark text-white text-xs font-semibold transition-colors"
              >
                {tr('Continuar para o Sounder', 'Continue to Sounder')}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
