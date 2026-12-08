import React, { useState } from 'react';
import { BarChart3, Crown, HardDriveDownload, RotateCcw, Sparkles, X } from 'lucide-react';
import type { BillingState } from '../audio/billingService';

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
  onPurchaseLifetime: () => Promise<{ ok: boolean; isUnlimited: boolean; message: string }>;
  onRestorePurchases: () => Promise<{ ok: boolean; isUnlimited: boolean; message: string }>;
}

export const UnlimitedPaywallModal: React.FC<UnlimitedPaywallModalProps> = ({
  open,
  billing,
  onClose,
  onPurchaseLifetime,
  onRestorePurchases,
}) => {
  const [busy, setBusy] = useState<'purchase' | 'restore' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'info'; text: string } | null>(null);

  if (!open) return null;

  const handlePurchase = async () => {
    if (busy) return;
    setBusy('purchase');
    setFeedback(null);
    const res = await onPurchaseLifetime();
    setBusy(null);
    setFeedback({ type: res.ok ? 'ok' : 'info', text: res.message });
    if (res.isUnlimited) {
      setTimeout(onClose, 700);
    }
  };

  const handleRestore = async () => {
    if (busy) return;
    setBusy('restore');
    setFeedback(null);
    const res = await onRestorePurchases();
    setBusy(null);
    setFeedback({ type: res.ok ? 'ok' : 'info', text: res.message });
    if (res.isUnlimited) {
      setTimeout(onClose, 700);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/80 p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl border border-purple-500/30 bg-[#13111c] text-white shadow-2xl overflow-hidden"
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
            Desbloqueie o Sounder Unlimited
          </h2>
          <p className="mt-1 text-xs text-white/70 leading-relaxed">
            {billing.trial.isInTrial
              ? `Você ainda tem ${billing.trial.daysRemaining} ${
                  billing.trial.daysRemaining === 1 ? 'dia' : 'dias'
                } de teste grátis. Garanta acesso vitalício com pagamento único.`
              : 'Seu período de teste de 14 dias terminou. Player, pastas, playlists e letras continuam 100% livres.'}
          </p>
        </div>

        <div className="p-5 space-y-3">
          <div className="flex items-start gap-3 rounded-2xl bg-white/[0.04] border border-white/10 p-3">
            <div className="w-8 h-8 rounded-xl bg-purple-500/20 text-purple-300 flex items-center justify-center shrink-0">
              <BarChart3 size={17} />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">Estatísticas &amp; Insights</p>
              <p className="text-xs text-white/65">
                Radar musical, horário de pico, impressão musical e cards compartilháveis.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-2xl bg-white/[0.04] border border-white/10 p-3">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
              <HardDriveDownload size={17} />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">Backup Completo</p>
              <p className="text-xs text-white/65">
                Exporte e importe seu histórico, favoritos e playlists a qualquer momento.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-2xl bg-white/[0.04] border border-white/10 p-3">
            <div className="w-8 h-8 rounded-xl bg-fuchsia-500/20 text-fuchsia-300 flex items-center justify-center shrink-0">
              <Sparkles size={17} />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">Compra Única Vitalícia</p>
              <p className="text-xs text-white/65">
                Sem mensalidade: pague uma vez e tenha o selo Unlimited para sempre.
              </p>
            </div>
          </div>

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

          <div className="pt-2 space-y-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={handlePurchase}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-purple-900/30 active:scale-[0.98] transition-transform disabled:opacity-60"
            >
              <Crown size={16} className="text-amber-300" />
              <span>
                {busy === 'purchase'
                  ? 'Processando...'
                  : billing.lifetimePriceLabel
                  ? `Desbloquear Vitalício (${billing.lifetimePriceLabel})`
                  : 'Desbloquear Vitalício'}
              </span>
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={handleRestore}
              className="w-full py-2.5 px-4 rounded-xl bg-white/[0.05] border border-white/10 text-white/80 text-xs font-medium flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-60"
            >
              <RotateCcw size={13} />
              <span>{busy === 'restore' ? 'Restaurando...' : 'Restaurar compras'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
