import React, { useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  ExternalLink,
  KeyRound,
  MessageCircle,
  X,
} from 'lucide-react';
import {
  buildSendIdUrl,
  ITCH_STORE_URL,
  type BillingState,
} from '../audio/billingService';

export const UnlimitedBadge: React.FC<{ className?: string; compact?: boolean }> = ({
  className = '',
  compact = false,
}) => (
  <span
    className={`unlimited-badge inline-flex items-center gap-1 rounded-full border border-purple-400/50 bg-gradient-to-r from-purple-500/20 via-fuchsia-500/15 to-amber-400/20 text-purple-100 font-semibold tracking-wider uppercase select-none ${
      compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-0.5 text-[10.5px]'
    } ${className}`}
  >
    <Crown size={compact ? 10 : 11} className="text-amber-300 shrink-0" />
    <span>UNLIMITED</span>
  </span>
);

interface UnlimitedPaywallModalProps {
  open: boolean;
  billing: BillingState;
  onClose: () => void;
  onActivateKey: (key: string) => Promise<{ ok: boolean; isUnlimited: boolean; message: string }>;
}

export const UnlimitedPaywallModal: React.FC<UnlimitedPaywallModalProps> = ({
  open,
  billing,
  onClose,
  onActivateKey,
}) => {
  const [keyInput, setKeyInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'info'; text: string } | null>(null);

  if (!open) return null;

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(billing.deviceId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !keyInput.trim()) return;
    setBusy(true);
    setFeedback(null);
    const res = await onActivateKey(keyInput);
    setBusy(false);
    setFeedback({ type: res.ok ? 'ok' : 'info', text: res.message });
    if (res.isUnlimited) {
      setTimeout(onClose, 800);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/80 p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl border border-purple-500/30 bg-[#13111c] text-white shadow-2xl overflow-hidden max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="unlimited-paywall-header relative px-5 pt-5 pb-4 bg-gradient-to-br from-purple-900/50 via-[#191426] to-[#13111c] border-b border-white/10">
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white/75 active:scale-95 transition-transform"
          >
            <X size={16} />
          </button>

          <UnlimitedBadge className="mb-3" />

          <h2 className="text-xl font-bold tracking-tight text-white">
            Sounder Unlimited · Early Access
          </h2>
          <p className="mt-1 text-xs text-white/70 leading-relaxed">
            {billing.trial.isInTrial
              ? `Você ainda tem ${billing.trial.daysRemaining} ${
                  billing.trial.daysRemaining === 1 ? 'dia' : 'dias'
                } de teste grátis. Ative sua Chave Fundador vitalícia.`
              : 'Seu teste grátis de 14 dias terminou. Player, pastas, playlists e letras continuam 100% livres.'}
          </p>
        </div>

        <div className="p-5 space-y-4">
          {/* Device ID Card */}
          <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wider text-white/60">
                ID do Dispositivo
              </span>
              <button
                type="button"
                onClick={handleCopyId}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-500/20 border border-purple-400/30 text-[11px] font-semibold text-purple-200 active:scale-95 transition-transform"
              >
                {copiedId ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedId ? 'Copiado!' : 'Copiar ID'}</span>
              </button>
            </div>
            <p className="font-mono text-base font-bold tracking-widest text-white select-all">
              {billing.deviceId}
            </p>
            <p className="text-[11px] text-white/60 leading-snug">
              Sua chave é vinculada a este aparelho e funciona 100% offline mesmo ao atualizar o APK.
            </p>
          </div>

          {/* Step 1 & Step 2 Action Buttons */}
          <div className="space-y-2">
            <a
              href={ITCH_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-purple-900/30 active:scale-[0.98] transition-transform"
            >
              <Crown size={15} className="text-amber-300 shrink-0" />
              <span>1. Adquirir Licença Fundador (itch.io)</span>
              <ExternalLink size={14} className="opacity-80 shrink-0" />
            </a>

            <a
              href={buildSendIdUrl(billing.deviceId)}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-2.5 px-4 rounded-xl bg-white/[0.05] border border-white/10 text-white/90 text-xs font-medium flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            >
              <MessageCircle size={14} className="text-[#5EE0B5] shrink-0" />
              <span>2. Já paguei — Enviar meu ID</span>
            </a>
          </div>

          {/* Step 3: Founder Key Input */}
          <form onSubmit={handleActivate} className="space-y-2 pt-1 border-t border-white/10">
            <label
              htmlFor="founder-key-input"
              className="block text-[11px] font-medium uppercase tracking-wider text-white/65"
            >
              3. Cole sua Chave de Ativação
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <KeyRound
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40 pointer-events-none"
                />
                <input
                  id="founder-key-input"
                  type="text"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value.toUpperCase())}
                  placeholder="PRO-XXXX-XXXX"
                  autoCapitalize="characters"
                  spellCheck={false}
                  className="w-full pl-8 pr-3 py-2.5 rounded-xl bg-white/[0.05] border border-white/15 font-mono text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-purple-400"
                />
              </div>
              <button
                type="submit"
                disabled={busy || !keyInput.trim()}
                className="px-4 py-2.5 rounded-xl bg-[#7C6CF6] text-white text-xs font-semibold active:scale-95 transition-transform disabled:opacity-50"
              >
                {busy ? '...' : 'Ativar'}
              </button>
            </div>
          </form>

          {feedback && (
            <div
              className={`rounded-xl px-3 py-2 text-xs border ${
                feedback.type === 'ok'
                  ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
                  : 'bg-white/10 border-white/15 text-white/85'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const ProPaywallModal = UnlimitedPaywallModal;
