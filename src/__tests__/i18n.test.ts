import { describe, expect, it } from 'vitest';
import {
  LOCALE_LABELS,
  LOCALE_RESOURCES,
  SUPPORTED_LOCALES,
  isStudioLocale,
  toStudioLocale,
} from '../i18n.js';

const PLURAL_SUFFIX_RE = /_(zero|one|two|few|many|other)$/;
const PLURAL_BASES = ['peopleCount', 'mobileLayoutPanesCount'] as const;
const PLACEHOLDER_RE = /\{\{([^}]+)\}\}/g;

function extractPlaceholders(value: string): string[] {
  return [...value.matchAll(PLACEHOLDER_RE)].map((m) => m[1]!).sort();
}

describe('i18n locales', () => {
  const en = LOCALE_RESOURCES.en as Record<string, string>;
  const enBaseKeys = Object.keys(en)
    .filter((k) => !PLURAL_SUFFIX_RE.test(k))
    .sort();

  it('normalizes and validates all 15 supported locales', () => {
    expect(SUPPORTED_LOCALES).toHaveLength(15);
    for (const code of SUPPORTED_LOCALES) {
      expect(isStudioLocale(code)).toBe(true);
      expect(toStudioLocale(code)).toBe(code);
      expect(toStudioLocale(`${code.toUpperCase()}-XX`)).toBe(code);
      expect(toStudioLocale(`${code}_XX`)).toBe(code);
      expect(LOCALE_LABELS[code].length).toBeGreaterThan(0);
    }
    expect(isStudioLocale('ja')).toBe(false);
    expect(isStudioLocale(null)).toBe(false);
    expect(toStudioLocale('ja-JP')).toBe('en');
    expect(toStudioLocale(undefined)).toBe('en');
  });

  it('maintains base key parity, placeholder parity, and CLDR plural suffixes for every locale', () => {
    for (const code of SUPPORTED_LOCALES) {
      const bundle = LOCALE_RESOURCES[code] as Record<string, string>;
      const baseKeys = Object.keys(bundle)
        .filter((k) => !PLURAL_SUFFIX_RE.test(k))
        .sort();
      expect(baseKeys, `base key mismatch for ${code}`).toEqual(enBaseKeys);

      for (const key of enBaseKeys) {
        expect(bundle[key]?.trim().length, `empty ${code}.${key}`).toBeGreaterThan(0);
        expect(
          extractPlaceholders(bundle[key]!),
          `placeholder mismatch for ${code}.${key}`,
        ).toEqual(extractPlaceholders(en[key]!));
      }

      const requiredCategories = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
      for (const base of PLURAL_BASES) {
        const expected = requiredCategories.map((cat) => `${base}_${cat}`).sort();
        const actual = Object.keys(bundle)
          .filter((k) => k.startsWith(`${base}_`) && PLURAL_SUFFIX_RE.test(k))
          .sort();
        expect(actual, `plural keys mismatch for ${code}.${base}`).toEqual(expected);
        for (const key of expected) {
          expect(
            extractPlaceholders(bundle[key]!),
            `placeholder mismatch for ${code}.${key}`,
          ).toEqual(['count']);
        }
      }
    }
  });
});
