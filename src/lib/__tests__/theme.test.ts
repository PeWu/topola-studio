import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyThemeToDocument, resolveEffectiveTheme } from '../theme.js';

describe('theme utilities', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('resolves explicit light and dark modes directly', () => {
    expect(resolveEffectiveTheme('light')).toBe('light');
    expect(resolveEffectiveTheme('dark')).toBe('dark');
  });

  it('defaults system theme to light in non-browser environment', () => {
    expect(resolveEffectiveTheme('system')).toBe('light');
  });

  it('syncs dark class, colorScheme, and theme-color meta tag in applyThemeToDocument', () => {
    const toggled: Array<[string, boolean]> = [];
    const style = { colorScheme: '' };
    const meta = { name: 'theme-color', content: '' };
    vi.stubGlobal('document', {
      documentElement: {
        classList: {
          toggle: (cls: string, force: boolean) => {
            toggled.push([cls, force]);
          },
        },
        style,
      },
      querySelector: (sel: string) => (sel === 'meta[name="theme-color"]' ? meta : null),
      head: { appendChild: vi.fn() },
    });

    expect(applyThemeToDocument('dark')).toBe('dark');
    expect(toggled.at(-1)).toEqual(['dark', true]);
    expect(style.colorScheme).toBe('dark');
    expect(meta.content).toBe('#0f172a');

    expect(applyThemeToDocument('light')).toBe('light');
    expect(toggled.at(-1)).toEqual(['dark', false]);
    expect(style.colorScheme).toBe('light');
    expect(meta.content).toBe('#ffffff');
  });
});
