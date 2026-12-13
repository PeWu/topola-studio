import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import pl from './locales/pl.json';

/** Supported UI locales for Topola Studio. */
export type StudioLocale = 'en' | 'pl';

/** Compile-time parity check ensuring non-plural English keys exist in Polish translations. */
type BaseTranslationKey = Exclude<keyof typeof en, `${string}_one` | `${string}_other`>;
const _plParityCheck: Record<BaseTranslationKey, string> = pl;
void _plParityCheck;

/** Normalizes any BCP-47 language tag (e.g. `pl-PL`) to a supported `StudioLocale`. */
export function toStudioLocale(language: string | undefined): StudioLocale {
  return language?.startsWith('pl') ? 'pl' : 'en';
}

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: {
      translation: typeof en;
    };
  }
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    pl: { translation: pl },
  },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
});

/** Configured `i18next` singleton initialized with bundled locale resources. */
export { i18n };
