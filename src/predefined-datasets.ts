import { GedcomDataSource } from '@oaksjs/datasource';
import BACH_GEDCOM from './data/bach.ged?raw';
import CURIE_GEDCOM from './data/curie.ged?raw';
import TUDOR_GEDCOM from './data/tudor.ged?raw';
import { createDemoDataSource } from './demo-tree.js';
import type { StudioLocale } from './i18n.js';
import type { SourceSpec } from './lib/url-state.js';

/** Descriptor for a built-in sample family tree bundled with Topola Studio. */
export interface PredefinedDataset {
  id: string;
  title: { en: string; pl: string };
  subtitle: { en: string; pl: string };
  personCount: number;
  generations: number;
  tag: { en: string; pl: string };
  createDataSource: () => GedcomDataSource;
}

function makeAvatarSvg(initials: string, bg: string, fg: string): Uint8Array {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="24" fill="${bg}"/>
  <circle cx="64" cy="48" r="22" fill="${fg}" fill-opacity="0.2"/>
  <path d="M26 112 C26 86 102 86 102 112" fill="${fg}" fill-opacity="0.2"/>
  <text x="64" y="72" text-anchor="middle" font-family="system-ui,sans-serif" font-size="38" font-weight="700" fill="${fg}">${initials}</text>
</svg>`;
  return new TextEncoder().encode(svg);
}

/** Catalog of built-in sample family trees available without uploading a file. */
export const PREDEFINED_DATASETS: readonly PredefinedDataset[] = [
  {
    id: 'demo',
    title: {
      en: 'Kowalski–Nowak Family',
      pl: 'Rodzina Kowalskich i Nowaków',
    },
    subtitle: {
      en: '4 generations · Portraits, coordinates, Polish diacritics & citations',
      pl: '4 pokolenia · Portrety, współrzędne, polskie znaki i źródła',
    },
    personCount: 13,
    generations: 4,
    tag: { en: 'Sample Tree', pl: 'Przykładowe' },
    createDataSource: createDemoDataSource,
  },
  {
    id: 'curie',
    title: {
      en: 'Skłodowska–Curie Family',
      pl: 'Rodzina Skłodowskich i Curie',
    },
    subtitle: {
      en: '4 generations · 5 Nobel laureates across Warsaw & Paris',
      pl: '4 pokolenia · 5 noblistów z Warszawy i Paryża',
    },
    personCount: 12,
    generations: 4,
    tag: { en: 'Science', pl: 'Nauka' },
    createDataSource: () =>
      new GedcomDataSource({
        id: 'preset:curie',
        label: 'Skłodowska–Curie Family',
        gedcomText: CURIE_GEDCOM,
        mediaFiles: new Map([
          [
            'media/marie.svg',
            { mimeType: 'image/svg+xml', bytes: makeAvatarSvg('MC', '#f3e8ff', '#7e22ce') },
          ],
          [
            'media/pierre.svg',
            { mimeType: 'image/svg+xml', bytes: makeAvatarSvg('PC', '#e0f2fe', '#0369a1') },
          ],
        ]),
      }),
  },
  {
    id: 'tudor',
    title: {
      en: 'House of Tudor',
      pl: 'Dynastia Tudorów',
    },
    subtitle: {
      en: '4 generations · Multiple marriages, royal titles & biographies',
      pl: '4 pokolenia · Wielokrotne małżeństwa, tytuły i biografie',
    },
    personCount: 12,
    generations: 4,
    tag: { en: 'History', pl: 'Historia' },
    createDataSource: () =>
      new GedcomDataSource({
        id: 'preset:tudor',
        label: 'House of Tudor',
        gedcomText: TUDOR_GEDCOM,
        mediaFiles: new Map([
          [
            'media/elizabeth.svg',
            { mimeType: 'image/svg+xml', bytes: makeAvatarSvg('EI', '#fef3c7', '#b45309') },
          ],
        ]),
      }),
  },
  {
    id: 'bach',
    title: {
      en: 'Bach Musical Dynasty',
      pl: 'Muzyczna dynastia Bachów',
    },
    subtitle: {
      en: '5 generations · Johann Sebastian Bach, ancestors & composer sons',
      pl: '5 pokoleń · Jan Sebastian Bach, przodkowie i synowie-kompozytorzy',
    },
    personCount: 13,
    generations: 5,
    tag: { en: 'Music', pl: 'Muzyka' },
    createDataSource: () =>
      new GedcomDataSource({
        id: 'preset:bach',
        label: 'Bach Musical Dynasty',
        gedcomText: BACH_GEDCOM,
        mediaFiles: new Map([
          [
            'media/jsbach.svg',
            { mimeType: 'image/svg+xml', bytes: makeAvatarSvg('JSB', '#ffedd5', '#c2410c') },
          ],
        ]),
      }),
  },
];

/** Looks up a built-in predefined dataset by its ID. */
export function getPredefinedDataset(id: string): PredefinedDataset | undefined {
  return PREDEFINED_DATASETS.find((d) => d.id === id);
}

/** Returns a localized display label for a dataset `SourceSpec`, falling back to `fallbackLabel`. */
export function getLocalizedSourceLabel(
  spec: SourceSpec,
  fallbackLabel: string,
  locale: StudioLocale,
): string {
  if (spec.kind === 'demo') {
    return PREDEFINED_DATASETS[0]!.title[locale];
  }
  if (spec.kind === 'preset') {
    return getPredefinedDataset(spec.presetId)?.title[locale] ?? fallbackLabel;
  }
  if (spec.kind === 'wikitree') {
    return `WikiTree (${spec.wikitreeId})`;
  }
  return fallbackLabel;
}
