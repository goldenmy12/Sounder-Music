import React, { useEffect, useState } from 'react';
import { ChartNoAxesColumn, Crown, HardDriveDownload, Infinity as InfinityIcon, X } from 'lucide-react';
import {
  purchaseLifetime,
  refreshLifetimePrice,
  restorePurchases,
  type BillingOutcome,
  type BillingState,
} from '../audio/billingService';
import { useBackHandler } from '../hooks/useBackHandler';
import { useI18n } from '../i18n/translations';

export const UnlimitedBadge: React.FC<{ className?: string; compact?: boolean }> = ({
  className = '',
  compact = false,
}) => (
  <span
    className={`unlimited-badge inline-flex items-center gap-1 rounded-full border border-white/25 bg-gradient-to-r from-white/15 via-white/10 to-white/15 text-white font-semibold tracking-wider uppercase select-none ${
      compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-[11px]'
    } ${className}`}
  >
    <Crown size={compact ? 10 : 11} className="text-zinc-200 shrink-0" />
    <span>UNLIMITED</span>
  </span>
);

interface UnlimitedPaywallModalProps {
  open: boolean;
  billing: BillingState;
  onClose: () => void;
}

export const UnlimitedPaywallModal: React.FC<UnlimitedPaywallModalProps> = ({ open, billing, onClose }) => {
  const { tr } = useI18n();
  const [busy, setBusy] = useState<'buy' | 'restore' | null>(null);
  const [outcome, setOutcome] = useState<BillingOutcome | null>(null);

  useBackHandler(open, onClose);
  useEffect(() => {
    if (!open) return;
    setOutcome(null);
    void refreshLifetimePrice();
  }, [open]);

  if (!open) return null;

  const run = async (kind: 'buy' | 'restore') => {
    if (busy) return;
    setBusy(kind);
    setOutcome(null);
    const result = await (kind === 'buy' ? purchaseLifetime() : restorePurchases());
    setBusy(null);
    // Closing Google Play's own sheet needs no comment
    if (result !== 'cancelled') setOutcome(result);
  };

  const messages: Record<BillingOutcome, string> = {
    active: tr('Pronto! O Sounder Unlimited é seu.', 'Done! Sounder Unlimited is yours.'),
    cancelled: '',
    pending: tr(
      'O pagamento ainda está sendo confirmado. O Unlimited é liberado sozinho assim que terminar.',
      'Your payment is still being confirmed. Unlimited unlocks by itself once it is done.'
    ),
    offline: tr('Sem internet. Conecte-se e tente de novo.', 'No internet. Connect and try again.'),
    unavailable: tr(
      'A loja não respondeu com este produto. Tente de novo mais tarde.',
      'The store did not return this product. Try again later.'
    ),
    'nothing-to-restore': tr(
      'Nenhuma compra encontrada nesta conta do Google Play.',
      'No purchase found on this Google Play account.'
    ),
    'not-supported': tr('A compra é feita no app para Android.', 'Purchases happen in the Android app.'),
    failed: tr('Não deu certo desta vez. Nada foi confirmado; tente de novo.', "That didn't work. Nothing was confirmed; try again."),
  };

  const { trial, isUnlimited, lifetimePriceLabel } = billing;
  const benefits = [
    {
      icon: ChartNoAxesColumn,
      title: tr('Todas as estatísticas', 'All your stats'),
      text: tr('Gráficos, insights e seu coeficiente musical.', 'Charts, insights and your music coefficient.'),
    },
    {
      icon: HardDriveDownload,
      title: tr('Backup do seu histórico', 'Backup of your history'),
      text: tr('Exporte e restaure quando trocar de celular.', 'Export it and restore it on a new phone.'),
    },
    {
      icon: InfinityIcon,
      title: tr('Um pagamento, para sempre', 'One payment, forever'),
      text: tr('Sem assinatura e sem anúncios.', 'No subscription and no ads.'),
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[120] modal-backdrop-blur flex items-end sm:items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sounder Unlimited"
        className="liquid-glass liquid-glass-modal w-full max-w-md rounded-3xl text-white max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-xl font-bold tracking-tight text-white">Sounder Unlimited</h2>
              <p className="mt-1 text-sm text-white/70 leading-relaxed">
                {isUnlimited
                  ? tr('Ativo para sempre nesta conta.', 'Active forever on this account.')
                  : trial.isInTrial
                    ? tr(
                        `Seu teste grátis termina em ${trial.daysRemaining} ${trial.daysRemaining === 1 ? 'dia' : 'dias'}.`,
                        `Your free trial ends in ${trial.daysRemaining} ${trial.daysRemaining === 1 ? 'day' : 'days'}.`
                      )
                    : tr(
                        'Seu teste grátis terminou. Seu histórico continua sendo salvo.',
                        'Your free trial has ended. Your history is still being saved.'
                      )}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={tr('Fechar', 'Close')}
              className="liquid-glass-surface cover-accent-icon w-11 h-11 -mt-1 -mr-1 rounded-full flex items-center justify-center shrink-0 active:scale-95 transition-transform"
            >
              <X size={18} />
            </button>
          </div>

          <ul className="space-y-4">
            {benefits.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex items-center gap-3.5">
                <Icon className="w-5 h-5 shrink-0 text-white/85" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">{title}</p>
                  <p className="text-xs text-white/60 mt-0.5">{text}</p>
                </div>
              </li>
            ))}
          </ul>

          {outcome && (
            <p role="status" className="rounded-2xl px-4 py-3 text-sm bg-white/10 text-white/90">
              {messages[outcome]}
            </p>
          )}

          {isUnlimited ? (
            <button
              type="button"
              onClick={onClose}
              className="mono-cta w-full py-3.5 px-4 rounded-2xl font-semibold text-sm active:scale-[0.98] transition-transform"
            >
              {tr('Continuar', 'Continue')}
            </button>
          ) : (
            <div className="space-y-1">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void run('buy')}
                className="mono-cta w-full py-3.5 px-4 rounded-2xl font-semibold text-sm active:scale-[0.98] transition-transform disabled:opacity-60"
              >
                {busy === 'buy'
                  ? tr('Abrindo a loja…', 'Opening the store…')
                  : lifetimePriceLabel
                    ? tr(`Desbloquear por ${lifetimePriceLabel}`, `Unlock for ${lifetimePriceLabel}`)
                    : tr('Desbloquear para sempre', 'Unlock forever')}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void run('restore')}
                className="w-full min-h-11 px-4 rounded-2xl text-sm font-medium text-white/75 active:scale-[0.98] transition-transform disabled:opacity-60"
              >
                {busy === 'restore' ? tr('Procurando…', 'Looking…') : tr('Já comprei, restaurar', 'Already bought, restore')}
              </button>
              <p className="pt-1 text-xs text-white/50 text-center leading-relaxed">
                {tr(
                  'Player, pastas, playlists e letras continuam grátis.',
                  'Player, folders, playlists and lyrics stay free.'
                )}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
