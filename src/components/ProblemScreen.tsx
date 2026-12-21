import { Component, useState, type ErrorInfo, type ReactNode } from 'react';
import { createI18nValue, type AppLanguage } from '../i18n/translations';

/** Read directly: this screen has to work when the rest of the app does not */
function savedLanguage(): AppLanguage {
  try {
    return localStorage.getItem('sounder_pref_language')?.startsWith('en') ? 'en' : 'pt';
  } catch {
    return 'pt';
  }
}

/** Covers the app when it cannot go on, with a way back and the details to report it */
export function ProblemScreen({ kind, details }: { kind: 'crash' | 'library'; details: string }) {
  const { tr } = createI18nValue(savedLanguage());
  const [copied, setCopied] = useState(false);

  return (
    <div
      role="alert"
      className="fixed inset-0 z-[9999] bg-[#060608] text-white overflow-y-auto flex flex-col justify-center px-7 py-10"
    >
      <div className="w-full max-w-[380px] mx-auto">
        <h1 className="text-[26px] font-bold leading-tight">
          {kind === 'library'
            ? tr('Não deu para abrir sua biblioteca', 'Your library could not be opened')
            : tr('Algo deu errado', 'Something went wrong')}
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#B4B5C4]">
          {kind === 'library'
            ? tr(
                'O app não conseguiu ler os dados salvos e não alterou nada neles. Tente de novo. Se continuar, libere espaço no celular e reinicie o aparelho.',
                'The app could not read the saved data and changed nothing in it. Try again. If it continues, free up space on the phone and restart it.'
              )
            : tr(
                'O app encontrou um erro e parou. Suas músicas e estatísticas salvas continuam no aparelho.',
                'The app hit an error and stopped. Your saved music and stats are still on the device.'
              )}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-7 w-full h-12 rounded-full bg-white text-[#0E0F14] text-[15px] font-semibold"
        >
          {kind === 'library' ? tr('Tentar de novo', 'Try again') : tr('Reabrir o app', 'Reopen the app')}
        </button>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(details).then(
              () => setCopied(true),
              () => setCopied(false)
            );
          }}
          className="mt-2.5 w-full h-12 rounded-full bg-white/[0.08] text-white text-[15px] font-medium"
        >
          {copied ? tr('Detalhes copiados', 'Details copied') : tr('Copiar detalhes do erro', 'Copy error details')}
        </button>
      </div>
    </div>
  );
}

/** Without this, an error while drawing any screen leaves the whole app black */
export class CrashGuard extends Component<{ children: ReactNode }, { details: string | null }> {
  state: { details: string | null } = { details: null };

  static getDerivedStateFromError(error: unknown) {
    return { details: error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('App crashed', error, info.componentStack);
    document.getElementById('splash')?.remove();
  }

  render() {
    return this.state.details === null ? (
      this.props.children
    ) : (
      <ProblemScreen kind="crash" details={this.state.details} />
    );
  }
}
