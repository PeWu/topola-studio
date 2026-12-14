import * as Dialog from '@radix-ui/react-dialog';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Globe,
  Layers,
  ShieldCheck,
  Star,
  WifiOff,
  X,
  ZoomIn,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toStudioLocale, type StudioLocale } from '../i18n.js';
import { resolvePluginAssetUrl, type RegistryPluginEntry } from '../lib/registry.js';

interface Props {
  plugin: RegistryPluginEntry | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isActive: boolean;
  targetSlotNumber?: number | null;
  onUsePlugin: (entry: RegistryPluginEntry) => void;
}

function formatReleaseDate(isoDate: string, locale: StudioLocale): string {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  try {
    return new Intl.DateTimeFormat(locale === 'pl' ? 'pl-PL' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(parsed);
  } catch {
    return isoDate;
  }
}

/**
 * Renders inline Markdown subset (`**bold**`, `*italic*`, `` `code` ``, `[text](https://...)`)
 * purely as React elements — zero `dangerouslySetInnerHTML`.
 */
function renderInlineMarkdown(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe = /\[([^\]]+)\]\((https:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*]+)\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    if (match[1] && match[2]) {
      nodes.push(
        <a
          key={key++}
          href={match[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-blue-600 underline decoration-blue-300 underline-offset-2 hover:text-blue-700"
        >
          {match[1]}
        </a>,
      );
    } else if (match[3]) {
      nodes.push(
        <strong key={key++} className="font-semibold text-slate-900">
          {match[3]}
        </strong>,
      );
    } else if (match[4]) {
      nodes.push(
        <code
          key={key++}
          className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11.5px] text-slate-800"
        >
          {match[4]}
        </code>,
      );
    } else if (match[5]) {
      nodes.push(<em key={key++}>{match[5]}</em>);
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

/**
 * Safe, zero-dependency Markdown renderer supporting headings (`##`/`###`),
 * paragraphs, and bullet lists (`- ` / `* `).
 */
function SafeMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let paragraphLines: string[] = [];
  let listItems: string[] = [];
  let blockKey = 0;

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    const text = paragraphLines.join(' ').trim();
    if (text) {
      blocks.push(
        <p key={blockKey++} className="text-[13px] leading-relaxed text-slate-700">
          {renderInlineMarkdown(text)}
        </p>,
      );
    }
    paragraphLines = [];
  };

  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul
        key={blockKey++}
        className="list-disc space-y-1.5 pl-4 text-[12.5px] leading-relaxed text-slate-700"
      >
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInlineMarkdown(item)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line);
    if (headingMatch) {
      flushParagraph();
      flushList();
      blocks.push(
        <h4
          key={blockKey++}
          className="pt-1 text-xs font-bold tracking-wide text-slate-800 uppercase"
        >
          {renderInlineMarkdown(headingMatch[2]!)}
        </h4>,
      );
      continue;
    }

    const bulletMatch = /^[-*]\s+(.+)$/.exec(line);
    if (bulletMatch) {
      flushParagraph();
      listItems.push(bulletMatch[1]!);
      continue;
    }

    flushList();
    paragraphLines.push(line);
  }

  flushParagraph();
  flushList();

  return <div className="space-y-2.5">{blocks}</div>;
}

/** Detailed plugin information modal showing description, screenshots with lightbox, permissions, and changelog. */
export function VisualizationInfoModal({
  plugin,
  open,
  onOpenChange,
  isActive,
  targetSlotNumber = null,
  onUsePlugin,
}: Props) {
  const { t, i18n } = useTranslation();
  const locale = toStudioLocale(i18n.language);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  useEffect(() => {
    setLightboxIdx(null);
  }, [plugin?.id, open]);

  const screenshotsCount = plugin?.screenshots?.length ?? 0;

  useEffect(() => {
    if (!open || lightboxIdx === null || screenshotsCount <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setLightboxIdx((prev) =>
          prev === null ? null : (prev - 1 + screenshotsCount) % screenshotsCount,
        );
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setLightboxIdx((prev) => (prev === null ? null : (prev + 1) % screenshotsCount));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, lightboxIdx, screenshotsCount]);

  if (!plugin) return null;

  const isOffline = plugin.networkAccess.length === 0;
  const previewUrl = resolvePluginAssetUrl(plugin.previewImage, plugin.manifestBaseUrl);
  const screenshots = (plugin.screenshots ?? []).map((shot) => ({
    url: resolvePluginAssetUrl(shot.url, plugin.manifestBaseUrl) ?? shot.url,
    caption: shot.caption,
  }));
  const changelog = plugin.changelog ?? [];
  const activeShot =
    lightboxIdx !== null && screenshots[lightboxIdx] ? screenshots[lightboxIdx] : null;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px]" />
        <Dialog.Content
          data-testid="visualization-info-modal"
          onEscapeKeyDown={(e) => {
            if (lightboxIdx !== null) {
              e.preventDefault();
              setLightboxIdx(null);
            }
          }}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[88vh] w-[min(820px,95vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        >
          {/* Header */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
            <div className="flex min-w-0 flex-1 items-center gap-3.5">
              <div className="h-12 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt=""
                    aria-hidden="true"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-slate-400">
                    <Layers className="h-5 w-5" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Dialog.Title className="text-lg font-extrabold tracking-tight text-slate-900">
                    {plugin.title}
                  </Dialog.Title>
                  {plugin.version && (
                    <span
                      data-testid="viz-info-version"
                      className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700"
                    >
                      v{plugin.version}
                    </span>
                  )}
                  {isOffline ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                      <WifiOff className="h-3 w-3" />
                      {t('badgeOffline')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                      <Globe className="h-3 w-3" />
                      {t('badgeNetwork')}
                    </span>
                  )}
                  {plugin.curated ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                      <ShieldCheck className="h-3 w-3" />
                      {t('badgeCurated')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-purple-800">
                      {t('badgeCustom')}
                    </span>
                  )}
                </div>

                <Dialog.Description asChild>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    <span>
                      {t('vizInfoByPrefix')}{' '}
                      <strong className="font-semibold text-slate-700">{plugin.author}</strong>
                    </span>
                    {plugin.releaseDate && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {t('vizInfoReleasedPrefix')}{' '}
                          {formatReleaseDate(plugin.releaseDate, locale)}
                        </span>
                      </>
                    )}
                    {plugin.license && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{plugin.license}</span>
                      </>
                    )}
                    {plugin.githubStars !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          title={t('catalogStarsTitle')}
                          className="inline-flex items-center gap-0.5 font-medium text-slate-600"
                        >
                          <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                          {plugin.githubStars}
                        </span>
                      </>
                    )}
                    {plugin.repositoryUrl && (
                      <>
                        <span aria-hidden="true">·</span>
                        <a
                          href={plugin.repositoryUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="viz-info-repo-link"
                          className="inline-flex items-center gap-0.5 font-semibold text-blue-600 hover:underline"
                        >
                          {t('vizInfoRepository')}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </>
                    )}
                    {plugin.homepageUrl && (
                      <>
                        <span aria-hidden="true">·</span>
                        <a
                          href={plugin.homepageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 font-semibold text-blue-600 hover:underline"
                        >
                          {t('vizInfoHomepage')}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </>
                    )}
                  </div>
                </Dialog.Description>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {isActive ? (
                <span
                  data-testid="viz-info-active-badge"
                  className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700"
                >
                  <span className="h-2 w-2 rounded-full bg-blue-600" />
                  {t('vizInfoActiveBadge')}
                </span>
              ) : (
                <button
                  type="button"
                  data-testid="viz-info-use-btn"
                  onClick={() => {
                    onUsePlugin(plugin);
                    onOpenChange(false);
                  }}
                  className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700"
                >
                  {targetSlotNumber
                    ? t('vizInfoUseInPaneBtn', { number: targetSlotNumber })
                    : t('vizInfoUseBtn')}
                </button>
              )}

              <Dialog.Close asChild>
                <button
                  type="button"
                  data-testid="viz-info-close-btn"
                  aria-label={t('closeLabel')}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="h-5 w-5" />
                </button>
              </Dialog.Close>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {/* Inline Lightbox (when a screenshot is enlarged) */}
            {activeShot && lightboxIdx !== null && (
              <div
                data-testid="viz-info-lightbox"
                className="overflow-hidden rounded-xl border border-blue-200 bg-slate-900/95 text-white shadow-lg"
              >
                <div className="flex items-center justify-between border-b border-white/10 px-4 py-2 text-xs">
                  <span className="font-semibold text-slate-100">
                    {activeShot.caption ||
                      `${plugin.title} (${lightboxIdx + 1}/${screenshots.length})`}
                  </span>
                  <div className="flex items-center gap-1">
                    {screenshots.length > 1 && (
                      <>
                        <button
                          type="button"
                          aria-label={t('vizInfoPrevShot')}
                          onClick={() =>
                            setLightboxIdx(
                              (lightboxIdx - 1 + screenshots.length) % screenshots.length,
                            )
                          }
                          className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={t('vizInfoNextShot')}
                          onClick={() => setLightboxIdx((lightboxIdx + 1) % screenshots.length)}
                          className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      aria-label={t('vizInfoCloseLightbox')}
                      onClick={() => setLightboxIdx(null)}
                      className="ml-1 rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="flex max-h-[340px] items-center justify-center bg-slate-50 p-3">
                  <img
                    src={activeShot.url}
                    alt={activeShot.caption || plugin.title}
                    className="max-h-[310px] w-auto rounded-lg object-contain shadow-xs"
                  />
                </div>
              </div>
            )}

            {/* Sample Screenshots Gallery */}
            {screenshots.length > 0 && (
              <section data-testid="viz-info-screenshots">
                <h3 className="mb-2.5 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                  {t('vizInfoScreenshotsTitle')}
                </h3>
                <div
                  className={`grid grid-cols-1 gap-3 ${
                    screenshots.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
                  }`}
                >
                  {screenshots.map((shot, idx) => (
                    <button
                      key={idx}
                      type="button"
                      data-testid={`viz-info-screenshot-${idx}`}
                      onClick={() => setLightboxIdx(lightboxIdx === idx ? null : idx)}
                      title={t('vizInfoScreenshotZoomHint')}
                      className={`group overflow-hidden rounded-xl border text-left transition ${
                        lightboxIdx === idx
                          ? 'border-blue-500 ring-2 ring-blue-500/20'
                          : 'border-slate-200 hover:border-blue-300'
                      }`}
                    >
                      <div className="relative aspect-[16/9] w-full overflow-hidden border-b border-slate-100 bg-slate-50">
                        <img
                          src={shot.url}
                          alt={shot.caption || `${plugin.title} ${idx + 1}`}
                          className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.03]"
                        />
                        <span className="absolute right-1.5 bottom-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/65 text-white opacity-0 transition group-hover:opacity-100">
                          <ZoomIn className="h-3.5 w-3.5" />
                        </span>
                      </div>
                      {shot.caption && (
                        <div className="truncate bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-slate-700">
                          {shot.caption}
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* README + Changelog / Technical Details */}
            <div className="grid grid-cols-1 gap-6 md:grid-cols-[1.35fr_1fr]">
              <section data-testid="viz-info-about">
                <h3 className="mb-2 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                  {t('vizInfoAboutTitle')}
                </h3>
                <SafeMarkdown content={plugin.readme || plugin.description} />
              </section>

              <div className="space-y-5 md:border-l md:border-slate-200 md:pl-5">
                <section data-testid="viz-info-changelog">
                  <h3 className="mb-2 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                    {t('vizInfoChangelogTitle')}
                  </h3>
                  {changelog.length > 0 ? (
                    <div className="space-y-3">
                      {changelog.map((entry, idx) => (
                        <div key={`${entry.version}-${idx}`} className="text-xs leading-relaxed">
                          <div className="flex items-baseline gap-1.5">
                            <span className="font-mono font-bold text-slate-900">
                              v{entry.version}
                            </span>
                            {entry.date && (
                              <span className="text-[11px] text-slate-500">
                                — {formatReleaseDate(entry.date, locale)}
                              </span>
                            )}
                          </div>
                          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600">
                            {entry.changes.map((line, lineIdx) => (
                              <li key={lineIdx}>{line}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">{t('vizInfoNoChangelog')}</p>
                  )}
                </section>

                <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                  <h3 className="mb-2 text-[10.5px] font-bold tracking-wider text-slate-500 uppercase">
                    {t('vizInfoTechnicalTitle')}
                  </h3>
                  <dl className="space-y-1.5">
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">{t('vizInfoFormatsLabel')}</dt>
                      <dd className="font-mono font-semibold text-slate-800">
                        {plugin.supportedFormats.join(', ')}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">{t('vizInfoQueriesLabel')}</dt>
                      <dd className="text-right font-mono text-[11px] text-slate-700">
                        {plugin.capabilities.queries.join(', ')}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">{t('vizInfoNetworkLabel')}</dt>
                      <dd
                        className={`text-right font-semibold ${
                          isOffline ? 'text-emerald-700' : 'text-amber-800'
                        }`}
                      >
                        {isOffline ? t('vizInfoNetworkNone') : plugin.networkAccess.join(', ')}
                      </dd>
                    </div>
                  </dl>
                </section>
              </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
