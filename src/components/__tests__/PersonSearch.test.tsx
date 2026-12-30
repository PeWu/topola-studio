import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { i18n } from '../../i18n.js';
import { PersonSearchEngine } from '../../lib/person-search.js';
import { PersonSearch } from '../PersonSearch.js';

function createEngine() {
  const engine = new PersonSearchEngine();
  engine.upsert([
    { id: 'I1', name: 'Marie Skłodowska-Curie', birthYear: 1867, deathYear: 1934, source: 'local' },
    { id: 'I2', name: 'Pierre Curie', birthYear: 1859, deathYear: 1906, source: 'local' },
  ]);
  return engine;
}

describe('PersonSearch top-bar Root > Selected indicator', () => {
  it('shows only the root chip when selectedPersonId matches rootPersonId', () => {
    const engine = createEngine();
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <PersonSearch
          searchEngine={engine}
          dataSource={null}
          rootPersonId="I1"
          selectedPersonId="I1"
          onSelectPerson={vi.fn()}
          onInspectPerson={vi.fn()}
        />
      </I18nextProvider>,
    );

    expect(html).toContain('data-testid="topbar-root-chip"');
    expect(html).toContain('Marie Skłodowska-Curie');
    expect(html).not.toContain('data-testid="topbar-selected-chip"');
    expect(html).not.toContain('data-testid="btn-topbar-set-root"');
  });

  it('displays root > selected with a 1-click re-root button when selectedPersonId differs from rootPersonId', () => {
    const engine = createEngine();
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <PersonSearch
          searchEngine={engine}
          dataSource={null}
          rootPersonId="I1"
          selectedPersonId="I2"
          onSelectPerson={vi.fn()}
          onInspectPerson={vi.fn()}
        />
      </I18nextProvider>,
    );

    expect(html).toContain('data-testid="topbar-root-chip"');
    expect(html).toContain('Marie Skłodowska-Curie');
    expect(html).toContain('data-testid="topbar-selected-chip"');
    expect(html).toContain('Pierre Curie');
    expect(html).toContain('data-testid="btn-topbar-set-root"');
  });

  it('uses a localized fallback instead of raw person ID when selectedPersonId is not indexed yet', () => {
    const engine = createEngine();
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <PersonSearch
          searchEngine={engine}
          dataSource={null}
          rootPersonId="I1"
          selectedPersonId="@I999@"
          onSelectPerson={vi.fn()}
          onInspectPerson={vi.fn()}
        />
      </I18nextProvider>,
    );

    expect(html).toContain('data-testid="topbar-selected-chip"');
    expect(html).toContain('Selected person');
    expect(html).not.toContain('@I999@');
  });

  it('hides context chips in compact embed mode and notifies subscribers on engine updates', () => {
    const engine = createEngine();
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <PersonSearch
          compact
          searchEngine={engine}
          dataSource={null}
          rootPersonId="I1"
          selectedPersonId="I2"
          onSelectPerson={vi.fn()}
        />
      </I18nextProvider>,
    );
    expect(html).not.toContain('data-testid="topbar-root-chip"');
    expect(html).not.toContain('data-testid="topbar-selected-chip"');

    const listener = vi.fn();
    const unsubscribe = engine.subscribe(listener);
    const v0 = engine.getVersion();
    engine.upsert([{ id: 'I3', name: 'Irène Joliot-Curie', source: 'local' }]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(engine.getVersion()).toBeGreaterThan(v0);
    expect(engine.getPersonById('I3')?.name).toBe('Irène Joliot-Curie');
    unsubscribe();
    engine.clear();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(engine.getPersonById('I3')).toBeNull();
  });
});
