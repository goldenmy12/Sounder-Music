import { useState } from 'react';
import { Check, ChevronRight, Copy, Download, Smartphone, X } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackHandler';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'settings';
}

export function PWAInstallButton({ variant = 'compact' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useBackHandler(showGuide, () => setShowGuide(false));

  const currentUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const handleCopyUrl = async () => {
    if (!currentUrl) return;
    try {
      await navigator.clipboard.writeText(currentUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  // Compact header button: hides automatically when already running as installed standalone app
  if (variant === 'compact') {
    if (isInstalled) return null;
    if (!isInstallable && !isIOS) return null;

    return (
      <>
        <button
          type="button"
          onClick={() => {
            if (isInstallable) {
              void install();
            } else {
              setShowGuide(true);
            }
          }}
          className="inline-flex items-center gap-1.5 px-3 h-9 rounded-full bg-[#1C1A35] hover:bg-[#7C6CF6] border border-[#7C6CF6]/40 text-xs font-medium text-[#C8C0FF] hover:text-white transition-colors active:scale-95 shrink-0"
          aria-label="Instalar Sounder Music no celular"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Instalar</span>
        </button>

        {showGuide && (
          <InstallGuideModal
            isIOS={isIOS}
            currentUrl={currentUrl}
            copiedUrl={copiedUrl}
            onCopyUrl={handleCopyUrl}
            onClose={() => setShowGuide(false)}
          />
        )}
      </>
    );
  }

  // Settings row: always accessible so user can install on Android/iOS or wrap as APK
  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (isInstallable) {
            void install();
          } else {
            setShowGuide(true);
          }
        }}
        className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#1D1B38] text-[#7C6CF6] flex items-center justify-center shrink-0">
            {isInstalled ? <Check className="w-4 h-4 text-[#5EE0B5]" /> : <Smartphone className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-white">
              {isInstalled
                ? 'Sounder Music instalado no dispositivo'
                : isInstallable
                  ? 'Instalar aplicativo no celular'
                  : 'Instalar no Android / Celular'}
            </p>
            <p className="text-xs text-[#6F7085] mt-0.5 leading-snug">
              {isInstalled
                ? 'Executando em modo aplicativo offline'
                : isInstallable
                  ? 'Toque para instalar com ícone na tela inicial e modo offline'
                  : 'Instalação direta no Android (PWA) ou empacotamento APK'}
            </p>
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-[#6F7085] shrink-0" />
      </button>

      {showGuide && (
        <InstallGuideModal
          isIOS={isIOS}
          currentUrl={currentUrl}
          copiedUrl={copiedUrl}
          onCopyUrl={handleCopyUrl}
          onClose={() => setShowGuide(false)}
        />
      )}
    </>
  );
}

interface InstallGuideModalProps {
  isIOS: boolean;
  currentUrl: string;
  copiedUrl: boolean;
  onCopyUrl: () => void;
  onClose: () => void;
}

function InstallGuideModal({
  isIOS,
  currentUrl,
  copiedUrl,
  onCopyUrl,
  onClose,
}: InstallGuideModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 bg-black/78 flex items-end sm:items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[364px] bg-[#13131C] border border-white/10 rounded-3xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1F1D3A] text-[#7C6CF6] flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <h3 className="text-base font-semibold text-white">Testar no Celular</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-[#9A9BB2] hover:text-white"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isIOS ? (
          <div className="space-y-2 text-xs text-[#B5B6C9] leading-relaxed">
            <p className="text-white font-medium">No iPhone / iPad (Safari):</p>
            <p>1. Toque no botão <strong className="text-white">Compartilhar</strong> na barra inferior.</p>
            <p>2. Selecione <strong className="text-white">Adicionar à Tela de Início</strong>.</p>
            <p>3. Abra o ícone <strong className="text-white">Sounder</strong> em tela cheia e offline.</p>
          </div>
        ) : (
          <div className="space-y-2.5 text-xs text-[#B5B6C9] leading-relaxed">
            <p className="text-white font-medium">Usar offline agora no Android (Chrome):</p>
            <p>1. Abra este link no <strong className="text-white">Google Chrome</strong> do seu Android.</p>
            <p>2. Toque no menu <strong className="text-white">⋮</strong> e escolha <strong className="text-white">Instalar aplicativo</strong>.</p>
            <p>3. Depois de instalado, o <strong className="text-white">Sounder Music</strong> abre em tela cheia, com ícone próprio e funciona <strong className="text-[#5EE0B5]">100% offline</strong> com suas músicas locais.</p>
            <div className="pt-2 border-t border-white/[0.06] text-[11px] text-[#8E8FA6]">
              <p>
                Para gerar o arquivo <strong className="text-[#C8C0FF]">.apk nativo 100% offline</strong> (sem depender de servidor), exporte o projeto para o GitHub: o workflow automático incluído compila o <strong className="text-white">SounderMusic-offline.apk</strong> via Capacitor + Gradle.
              </p>
            </div>
          </div>
        )}

        {currentUrl && (
          <button
            type="button"
            onClick={onCopyUrl}
            className="w-full py-2.5 px-3.5 rounded-xl bg-[#1A1A28] hover:bg-[#232336] border border-white/[0.07] flex items-center justify-between gap-2 text-xs text-[#D4D5E2] transition-colors"
          >
            <span className="truncate font-mono text-[11px] text-[#9A9BB2]">{currentUrl}</span>
            <span className="inline-flex items-center gap-1 text-[#7C6CF6] font-medium shrink-0">
              {copiedUrl ? <Check className="w-3.5 h-3.5 text-[#5EE0B5]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedUrl ? 'Copiado' : 'Copiar link'}</span>
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-semibold transition-colors"
        >
          Entendi
        </button>
      </div>
    </div>
  );
}
