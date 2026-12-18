export const GITHUB_REPO_URL = 'https://github.com/PeWu/topola-studio';

const DEFAULT_WIKITREE_STUDIO_URL = 'https://apps.wikitree.com/apps/wiech13/topola-studio/';

function resolveWikiTreeStudioUrl(raw: string | undefined): string {
  const candidate = raw?.trim();
  if (!candidate) return DEFAULT_WIKITREE_STUDIO_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // fall back to default
  }
  return DEFAULT_WIKITREE_STUDIO_URL;
}

export const WIKITREE_STUDIO_URL = resolveWikiTreeStudioUrl(
  import.meta.env.VITE_WIKITREE_APP_URL as string | undefined,
);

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
