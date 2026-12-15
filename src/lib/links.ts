export const GITHUB_REPO_URL = 'https://github.com/PeWu/topola-studio';

export const DEFAULT_WIKITREE_STUDIO_URL = 'https://apps.wikitree.com/apps/wiech13/topola-studio/';

export const WIKITREE_STUDIO_URL =
  (import.meta.env.VITE_WIKITREE_APP_URL as string | undefined) || DEFAULT_WIKITREE_STUDIO_URL;

export function buildWikiTreeStudioHref(wikitreeId?: string): string {
  if (!wikitreeId) return WIKITREE_STUDIO_URL;
  try {
    const url = new URL(WIKITREE_STUDIO_URL);
    url.searchParams.set('source', `wikitree:${wikitreeId}`);
    return url.toString();
  } catch {
    return WIKITREE_STUDIO_URL;
  }
}
