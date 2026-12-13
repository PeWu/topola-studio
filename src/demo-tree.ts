import { GedcomDataSource } from '@oaksjs/datasource';
import demoGedcomText from './data/demo-tree.ged?raw';

/**
 * Bundled synthetic 4-generation demo family tree featuring Polish diacritics,
 * portraits (embedded SVG avatars), `PLAC.MAP` coordinates, `WWW` links, notes,
 * occupations, and sources/citations for zero-friction onboarding & E2E tests.
 */
export const DEMO_GEDCOM_TEXT: string = demoGedcomText;

function makeAvatarSvg(initials: string, bg: string, fg: string): Uint8Array {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="24" fill="${bg}"/>
  <circle cx="64" cy="48" r="22" fill="${fg}" fill-opacity="0.2"/>
  <path d="M26 112 C26 86 102 86 102 112" fill="${fg}" fill-opacity="0.2"/>
  <text x="64" y="72" text-anchor="middle" font-family="system-ui,sans-serif" font-size="38" font-weight="700" fill="${fg}">${initials}</text>
</svg>`;
  return new TextEncoder().encode(svg);
}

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
