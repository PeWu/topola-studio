import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '../../i18n.js';
import { LocaleFlag } from '../LocaleFlag.js';

describe('LocaleFlag', () => {
  it('renders a distinct, aria-hidden SVG flag for every supported locale', () => {
    const rendered = new Set<string>();
    for (const locale of SUPPORTED_LOCALES) {
      const html = renderToStaticMarkup(<LocaleFlag locale={locale} />);
      expect(html).toContain('<svg ');
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain('viewBox="0 0 24 18"');
      expect(rendered.has(html), `duplicate flag markup for ${locale}`).toBe(false);
      rendered.add(html);
    }
    expect(rendered.size).toBe(SUPPORTED_LOCALES.length);
  });
});
