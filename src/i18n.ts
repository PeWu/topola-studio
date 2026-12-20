import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import pl from './locales/pl.json';

/** Supported UI locales for Topola Studio. */
export type StudioLocale = 'en' | 'pl';

/** Compile-time parity check ensuring non-plural keys match between English and Polish locales. */
type EnBaseTranslationKey = Exclude<keyof typeof en, `${string}_one` | `${string}_other`>;
type PlBaseTranslationKey = Exclude<
  keyof typeof pl,
  `${string}_one` | `${string}_few` | `${string}_many` | `${string}_other`
>;
const _plParityCheck: Record<EnBaseTranslationKey, string> = pl;
const _enParityCheck: Record<PlBaseTranslationKey, string> = en;
void _plParityCheck;
void _enParityCheck;

/** Normalizes any BCP-47 language tag (e.g. `pl-PL`) to a supported `StudioLocale`. */
export function toStudioLocale(language: string | undefined): StudioLocale {
  return language?.toLowerCase().startsWith('pl') ? 'pl' : 'en';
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
