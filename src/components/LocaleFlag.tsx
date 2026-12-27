import type { ReactNode } from 'react';
import type { StudioLocale } from '../i18n.js';

interface Props {
  locale: StudioLocale;
  className?: string;
}

const FLAG_SHAPES: Record<StudioLocale, ReactNode> = {
  bg: (
    <>
      <rect width="24" height="6" y="0" fill="#ffffff" />
      <rect width="24" height="6" y="6" fill="#00966e" />
      <rect width="24" height="6" y="12" fill="#d62612" />
    </>
  ),
  cs: (
    <>
      <rect width="24" height="9" y="0" fill="#ffffff" />
      <rect width="24" height="9" y="9" fill="#d7141a" />
      <polygon points="0,0 11,9 0,18" fill="#11457e" />
    </>
  ),
  de: (
    <>
      <rect width="24" height="6" y="0" fill="#111827" />
      <rect width="24" height="6" y="6" fill="#dd0000" />
      <rect width="24" height="6" y="12" fill="#ffce00" />
    </>
  ),
  en: (
    <>
      <rect width="24" height="18" fill="#012169" />
      <path d="M0 0 L24 18 M24 0 L0 18" stroke="#ffffff" strokeWidth="3.6" />
      <path d="M0 0 L24 18 M24 0 L0 18" stroke="#c8102e" strokeWidth="1.6" />
      <path d="M12 0 V18 M0 9 H24" stroke="#ffffff" strokeWidth="5.4" />
      <path d="M12 0 V18 M0 9 H24" stroke="#c8102e" strokeWidth="3" />
    </>
  ),
  es: (
    <>
      <rect width="24" height="4.5" y="0" fill="#aa151b" />
      <rect width="24" height="9" y="4.5" fill="#f1bf00" />
      <rect width="24" height="4.5" y="13.5" fill="#aa151b" />
      <rect x="6.6" y="6.8" width="2.8" height="4.2" rx="0.6" fill="#c60b1e" />
      <rect x="7.3" y="7.5" width="1.4" height="2.4" rx="0.3" fill="#f1bf00" />
    </>
  ),
  fi: (
    <>
      <rect width="24" height="18" fill="#ffffff" />
      <rect x="6.5" y="0" width="4" height="18" fill="#003580" />
      <rect x="0" y="7" width="24" height="4" fill="#003580" />
    </>
  ),
  fr: (
    <>
      <rect width="8" height="18" x="0" fill="#002395" />
      <rect width="8" height="18" x="8" fill="#ffffff" />
      <rect width="8" height="18" x="16" fill="#ed2939" />
    </>
  ),
  hu: (
    <>
      <rect width="24" height="6" y="0" fill="#cd2a3e" />
      <rect width="24" height="6" y="6" fill="#ffffff" />
      <rect width="24" height="6" y="12" fill="#436f4d" />
    </>
  ),
  it: (
    <>
      <rect width="8" height="18" x="0" fill="#009246" />
      <rect width="8" height="18" x="8" fill="#ffffff" />
      <rect width="8" height="18" x="16" fill="#ce2b37" />
    </>
  ),
  nl: (
    <>
      <rect width="24" height="6" y="0" fill="#ae1c28" />
      <rect width="24" height="6" y="6" fill="#ffffff" />
      <rect width="24" height="6" y="12" fill="#21468b" />
    </>
  ),
  pl: (
    <>
      <rect width="24" height="9" y="0" fill="#ffffff" />
      <rect width="24" height="9" y="9" fill="#dc143c" />
    </>
  ),
  pt: (
    <>
      <rect width="9.5" height="18" x="0" fill="#006600" />
      <rect width="14.5" height="18" x="9.5" fill="#ff0000" />
      <circle cx="9.5" cy="9" r="3.4" fill="#ff0" />
      <rect x="8.1" y="7.4" width="2.8" height="3.2" rx="0.8" fill="#da291c" />
      <rect x="8.8" y="8.1" width="1.4" height="1.8" rx="0.4" fill="#ffffff" />
    </>
  ),
  ru: (
    <>
      <rect width="24" height="6" y="0" fill="#ffffff" />
      <rect width="24" height="6" y="6" fill="#0039a6" />
      <rect width="24" height="6" y="12" fill="#d52b1e" />
    </>
  ),
  sv: (
    <>
      <rect width="24" height="18" fill="#006aa7" />
      <rect x="7" y="0" width="3.6" height="18" fill="#fecc00" />
      <rect x="0" y="7.2" width="24" height="3.6" fill="#fecc00" />
    </>
  ),
  uk: (
    <>
      <rect width="24" height="9" y="0" fill="#005bbb" />
      <rect width="24" height="9" y="9" fill="#ffd500" />
    </>
  ),
};

/**
 * Compact, cross-platform inline SVG flag icon (avoids regional-indicator emoji
 * fallback to two-letter codes on Windows and keeps white bands visible via a subtle ring).
 */
export function LocaleFlag({ locale, className = 'h-3 w-4' }: Props) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 18"
      className={`shrink-0 overflow-hidden rounded-[2px] ring-1 ring-black/15 dark:ring-white/20 ${className}`}
    >
      {FLAG_SHAPES[locale]}
    </svg>
  );
}
