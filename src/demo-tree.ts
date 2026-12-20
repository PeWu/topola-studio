import { GedcomDataSource } from '@oaksjs/datasource';
import demoGedcomText from './data/demo-tree.ged?raw';
import { makeAvatarSvg } from './lib/avatar.js';

/**
 * Bundled synthetic 4-generation demo family tree featuring Polish diacritics,
 * portraits (embedded SVG avatars), `PLAC.MAP` coordinates, `WWW` links, notes,
 * occupations, and sources/citations for zero-friction onboarding & E2E tests.
 */
export const DEMO_GEDCOM_TEXT: string = demoGedcomText;

/** Creates an in-memory `GedcomDataSource` for the bundled Kowalski–Nowak demo tree with embedded SVG avatars. */
export function createDemoDataSource(): GedcomDataSource {
  const mediaFiles = new Map<string, { mimeType: string; bytes: Uint8Array }>([
    [
      'media/lukasz.svg',
      { mimeType: 'image/svg+xml', bytes: makeAvatarSvg('ŁK', '#dbeafe', '#1d4ed8') },
    ],
    [
      'media/piotr.svg',
      { mimeType: 'image/svg+xml', bytes: makeAvatarSvg('PK', '#dcfce7', '#15803d') },
    ],
    [
      'media/anna.svg',
      { mimeType: 'image/svg+xml', bytes: makeAvatarSvg('AN', '#fce7f3', '#be185d') },
    ],
  ]);
  return new GedcomDataSource({
    id: 'demo',
    label: 'Kowalski–Nowak Demo Tree',
    gedcomText: DEMO_GEDCOM_TEXT,
    mediaFiles,
  });
}
