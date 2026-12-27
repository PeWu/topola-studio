import { GedcomDataSource } from '@oaksjs/datasource';
import BACH_GEDCOM from './data/bach.ged?raw';
import CURIE_GEDCOM from './data/curie.ged?raw';
import TUDOR_GEDCOM from './data/tudor.ged?raw';
import { createDemoDataSource } from './demo-tree.js';
import { i18n, type StudioLocale } from './i18n.js';
import { makeAvatarSvg } from './lib/avatar.js';
import type { SourceSpec } from './lib/url-state.js';

type PresetTitleKey =
  'presetDemoTitle' | 'presetCurieTitle' | 'presetTudorTitle' | 'presetBachTitle';
type PresetSubtitleKey =
  'presetDemoSubtitle' | 'presetCurieSubtitle' | 'presetTudorSubtitle' | 'presetBachSubtitle';
type PresetTagKey = 'presetDemoTag' | 'presetCurieTag' | 'presetTudorTag' | 'presetBachTag';

/** Descriptor for a built-in sample family tree bundled with Topola Studio. */
interface PredefinedDataset {
  id: string;
  titleKey: PresetTitleKey;
  subtitleKey: PresetSubtitleKey;
  personCount: number;
  generations: number;
  tagKey: PresetTagKey;
  createDataSource: () => GedcomDataSource;
}

/** Catalog of built-in sample family trees available without uploading a file. */
export const PREDEFINED_DATASETS: readonly PredefinedDataset[] = [
  {
    id: 'demo',
    titleKey: 'presetDemoTitle',
    subtitleKey: 'presetDemoSubtitle',
    personCount: 13,
    generations: 4,
    tagKey: 'presetDemoTag',
    createDataSource: createDemoDataSource,
  },
  {
    id: 'curie',
    titleKey: 'presetCurieTitle',
    subtitleKey: 'presetCurieSubtitle',
    personCount: 12,
    generations: 4,
    tagKey: 'presetCurieTag',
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
    titleKey: 'presetTudorTitle',
    subtitleKey: 'presetTudorSubtitle',
    personCount: 12,
    generations: 4,
    tagKey: 'presetTudorTag',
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
    titleKey: 'presetBachTitle',
    subtitleKey: 'presetBachSubtitle',
    personCount: 13,
    generations: 5,
    tagKey: 'presetBachTag',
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
    return i18n.t(PREDEFINED_DATASETS[0]!.titleKey, { lng: locale });
  }
  if (spec.kind === 'preset') {
    const preset = getPredefinedDataset(spec.presetId);
    return preset ? i18n.t(preset.titleKey, { lng: locale }) : fallbackLabel;
  }
  if (spec.kind === 'wikitree') {
    return `WikiTree (${spec.wikitreeId})`;
  }
  return fallbackLabel;
}
