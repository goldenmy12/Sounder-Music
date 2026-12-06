import { createContext, useContext } from 'react';

export type AppLanguage = 'pt' | 'en';

interface I18nContextValue {
  lang: AppLanguage;
  isEn: boolean;
  /** Inline bilingual translator: tr('Português', 'English') */
  tr: (pt: string, en: string) => string;
}

const defaultValue: I18nContextValue = {
  lang: 'pt',
  isEn: false,
  tr: (pt) => pt,
};

export const I18nContext = createContext<I18nContextValue>(defaultValue);

export function createI18nValue(lang: AppLanguage): I18nContextValue {
  const isEn = lang === 'en';
  return {
    lang,
    isEn,
    tr: (pt: string, en: string) => (isEn ? en : pt),
  };
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
