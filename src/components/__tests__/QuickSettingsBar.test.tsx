import type { SettingsSchema } from '@oaksjs/plugin/types';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { i18n } from '../../i18n.js';
import {
  countModifiedSettings,
  extractSchemaDefaults,
  QuickSettingsBar,
} from '../QuickSettingsBar.js';

const sampleSchema: SettingsSchema = {
  sections: [
    {
      id: 'layout',
      title: 'Layout',
      fields: [
        {
          key: 'chartType',
          type: 'select',
          label: 'Chart type',
          default: 'hourglass',
          options: [
            { value: 'hourglass', label: 'Hourglass' },
            { value: 'relatives', label: 'Relatives' },
          ],
        },
        {
          key: 'generations',
          type: 'number',
          label: 'Generations',
          default: 4,
          min: 1,
          max: 10,
        },
        {
          key: 'showPhotos',
          type: 'boolean',
          label: 'Show photos',
          default: true,
        },
      ],
    },
  ],
};

describe('QuickSettingsBar', () => {
  it('extracts defaults and counts modified settings accurately', () => {
    expect(extractSchemaDefaults(sampleSchema)).toEqual({
      chartType: 'hourglass',
      generations: 4,
      showPhotos: true,
    });
    expect(countModifiedSettings(sampleSchema, {})).toBe(0);
    expect(
      countModifiedSettings(sampleSchema, {
        chartType: 'relatives',
        generations: 4,
        showPhotos: false,
      }),
    ).toBe(2);
  });

  it('guards against invalid or NaN numeric setting values by falling back to field.default', () => {
    const htmlWithString = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <QuickSettingsBar
          schema={sampleSchema}
          values={{ generations: 'not-a-number' }}
          drawerOpen={false}
          onChange={vi.fn()}
          onResetDefaults={vi.fn()}
          onToggleDrawer={vi.fn()}
        />
      </I18nextProvider>,
    );
    expect(htmlWithString).toContain('data-testid="quick-val-generations"');
    expect(htmlWithString).not.toContain('NaN');
    expect(htmlWithString).toContain('>4<');

    const htmlWithNaN = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <QuickSettingsBar
          schema={sampleSchema}
          values={{ generations: Number.NaN }}
          drawerOpen={false}
          onChange={vi.fn()}
          onResetDefaults={vi.fn()}
          onToggleDrawer={vi.fn()}
        />
      </I18nextProvider>,
    );
    expect(htmlWithNaN).not.toContain('NaN');
    expect(htmlWithNaN).toContain('>4<');
  });

  it('renders accessible role="group" and aria-live="polite" on number steppers', () => {
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <QuickSettingsBar
          schema={sampleSchema}
          values={{ generations: 6 }}
          drawerOpen={false}
          onChange={vi.fn()}
          onResetDefaults={vi.fn()}
          onToggleDrawer={vi.fn()}
        />
      </I18nextProvider>,
    );
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Generations"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('>6<');
  });

  it('renders hidden option count badge and accessible pane badge aria-label', () => {
    const largeSchema: SettingsSchema = {
      sections: [
        {
          id: 'many',
          title: 'Many',
          fields: [
            ...sampleSchema.sections[0]!.fields,
            { key: 'opt4', type: 'boolean', label: 'Opt 4', default: false },
            { key: 'opt5', type: 'boolean', label: 'Opt 5', default: false },
            { key: 'opt6', type: 'string', label: 'Opt 6', default: '' },
          ],
        },
      ],
    };
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <QuickSettingsBar
          schema={largeSchema}
          values={{}}
          drawerOpen={false}
          paneBadge={{ slotNumber: 2, title: 'Person Info' }}
          onChange={vi.fn()}
          onResetDefaults={vi.fn()}
          onToggleDrawer={vi.fn()}
        />
      </I18nextProvider>,
    );
    expect(html).toContain('data-testid="quick-hidden-count-badge"');
    expect(html).toContain('>+2<');
    expect(html).toContain('aria-label="Pane 2 · Person Info"');
    expect(html).toContain('data-testid="quick-settings-pane-title"');
    expect(html).toContain('>Person Info<');
  });

  it('always renders the All options drawer button when a plugin has settings, even with <= 4 fields and no descriptions', () => {
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <QuickSettingsBar
          schema={sampleSchema}
          values={{}}
          drawerOpen={false}
          onChange={vi.fn()}
          onResetDefaults={vi.fn()}
          onToggleDrawer={vi.fn()}
        />
      </I18nextProvider>,
    );
    expect(html).toContain('data-testid="btn-quick-customize"');
    expect(html).not.toContain('data-testid="quick-hidden-count-badge"');
  });
});
