import { describe, expect, it } from 'vitest';
import { resolveEffectiveTheme } from '../theme.js';

describe('theme utilities', () => {
  it('resolves explicit light and dark modes directly', () => {
    expect(resolveEffectiveTheme('light')).toBe('light');
    expect(resolveEffectiveTheme('dark')).toBe('dark');
  });

  it('defaults system theme to light in non-browser environment', () => {
    expect(resolveEffectiveTheme('system')).toBe('light');
  });
});
