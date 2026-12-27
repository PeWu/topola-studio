import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import bg from './locales/bg.json';
import cs from './locales/cs.json';
import de from './locales/de.json';
import en from './locales/en.json';
import es from './locales/es.json';
import fi from './locales/fi.json';
import fr from './locales/fr.json';
import hu from './locales/hu.json';
import it from './locales/it.json';
import nl from './locales/nl.json';
import pl from './locales/pl.json';
import pt from './locales/pt.json';
import ru from './locales/ru.json';
import sv from './locales/sv.json';
import uk from './locales/uk.json';

/** Ordered list of supported UI locales for Topola Studio. */
export const SUPPORTED_LOCALES = [
  'bg',
  'cs',
  'de',
  'en',
  'es',
  'fi',
  'fr',
  'hu',
  'it',
  'nl',
  'pl',
  'pt',
  'ru',
  'sv',
  'uk',
] as const;

/** Supported UI locales for Topola Studio. */
export type StudioLocale = (typeof SUPPORTED_LOCALES)[number];

/** Native display labels for every supported UI locale. */
export const LOCALE_LABELS: Record<StudioLocale, string> = {
  bg: 'Български',
  cs: 'Čeština',
  de: 'Deutsch',
  en: 'English',
  es: 'Español',
  fi: 'Suomi',
  fr: 'Français',
  hu: 'Magyar',
  it: 'Italiano',
  nl: 'Nederlands',
  pl: 'Polski',
  pt: 'Português',
  ru: 'Русский',
  sv: 'Svenska',
  uk: 'Українська',
};

const SUPPORTED_LOCALE_SET: ReadonlySet<string> = new Set(SUPPORTED_LOCALES);

/** Returns `true` when `value` is an exact supported `StudioLocale` code. */
export function isStudioLocale(value: string | null | undefined): value is StudioLocale {
  return Boolean(value && SUPPORTED_LOCALE_SET.has(value));
}

/** Bundled translation JSON objects indexed by `StudioLocale`. */
export const LOCALE_RESOURCES = {
  bg,
  cs,
  de,
  en,
  es,
  fi,
  fr,
  hu,
  it,
  nl,
  pl,
  pt,
  ru,
  sv,
  uk,
} as const;

/** Compile-time parity check ensuring non-plural keys match between English and every locale. */
type PluralSuffix = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';
type BaseKey<T> = Exclude<keyof T, `${string}_${PluralSuffix}`>;
type EnBaseKey = BaseKey<typeof en>;
type CheckLocale<T extends Record<EnBaseKey, string>> =
  Exclude<BaseKey<T>, EnBaseKey> extends never ? true : never;
const _parityChecks: readonly true[] = [
  true as CheckLocale<typeof bg>,
  true as CheckLocale<typeof cs>,
  true as CheckLocale<typeof de>,
  true as CheckLocale<typeof es>,
  true as CheckLocale<typeof fi>,
  true as CheckLocale<typeof fr>,
  true as CheckLocale<typeof hu>,
  true as CheckLocale<typeof it>,
  true as CheckLocale<typeof nl>,
  true as CheckLocale<typeof pl>,
  true as CheckLocale<typeof pt>,
  true as CheckLocale<typeof ru>,
  true as CheckLocale<typeof sv>,
  true as CheckLocale<typeof uk>,
];
void _parityChecks;

/** Normalizes any BCP-47 language tag (e.g. `pl-PL`, `pt_BR`) to a supported `StudioLocale`. */
export function toStudioLocale(language: string | undefined): StudioLocale {
  const primary = language
    ?.trim()
    .split(/[-_.@]/)[0]
    ?.toLowerCase();
  return primary && SUPPORTED_LOCALE_SET.has(primary) ? (primary as StudioLocale) : 'en';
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
    bg: { translation: bg },
    cs: { translation: cs },
    de: { translation: de },
    en: { translation: en },
    es: { translation: es },
    fi: { translation: fi },
    fr: { translation: fr },
    hu: { translation: hu },
    it: { translation: it },
    nl: { translation: nl },
    pl: { translation: pl },
    pt: { translation: pt },
    ru: { translation: ru },
    sv: { translation: sv },
    uk: { translation: uk },
  },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
});

/** Configured `i18next` singleton initialized with bundled locale resources. */
export { i18n };
