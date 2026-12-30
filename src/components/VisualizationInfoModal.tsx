import { resolveLocalizedManifestMetadata } from '@oaksjs/plugin/manifest';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowLeft,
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
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toStudioLocale, type StudioLocale } from '../i18n.js';
import {
  resolvePluginAssetUrl,
  resolvePluginPreviewUrl,
  type RegistryPluginEntry,
} from '../lib/registry.js';
import { InlineMarkdown, SafeMarkdown } from './SafeMarkdown.js';

interface Props {
  plugin: RegistryPluginEntry | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isActive: boolean;
  targetSlotNumber?: number | null;
  effectiveTheme?: 'light' | 'dark';
  onUsePlugin: (entry: RegistryPluginEntry) => void;
  onBackToCatalog?: () => void;
}

function formatReleaseDate(isoDate: string, locale: StudioLocale): string {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  try {
    return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(parsed);
  } catch {
    return isoDate;
  }
}

/** Detailed plugin information modal showing description, screenshots with lightbox, permissions, and changelog. */
export function VisualizationInfoModal({
  plugin,
  open,
  onOpenChange,
  isActive,
  targetSlotNumber = null,
  effectiveTheme = 'light',
  onUsePlugin,
  onBackToCatalog,
}: Props) {
  const { t, i18n } = useTranslation();
  const locale = toStudioLocale(i18n.language);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const lightboxRef = useRef<HTMLDivElement>(null);
  const lightboxCloseRef = useRef<HTMLButtonElement>(null);
  const shotBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lastShotIdxRef = useRef<number | null>(null);

  useEffect(() => {
    setLightboxIdx(null);
  }, [plugin?.id, open]);

  useEffect(() => {
    if (lightboxIdx !== null) {
      lastShotIdxRef.current = lightboxIdx;
      lightboxRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      lightboxCloseRef.current?.focus();
    } else if (lastShotIdxRef.current !== null && open) {
      const idx = lastShotIdxRef.current;
      lastShotIdxRef.current = null;
      shotBtnRefs.current[idx]?.focus();
    }
  }, [lightboxIdx, open]);

  const localized = plugin ? resolveLocalizedManifestMetadata(plugin, i18n.language) : null;
  const isOffline = plugin ? plugin.networkAccess.length === 0 : true;
  const previewUrl = plugin
    ? resolvePluginPreviewUrl(plugin, effectiveTheme, 'card').url
    : undefined;
  const screenshots = plugin
    ? (plugin.screenshots ?? [])
        .map((shot) => ({
          url: resolvePluginAssetUrl(shot.url, plugin.manifestBaseUrl),
          caption: shot.caption,
        }))
        .filter((shot): shot is { url: string; caption: string | undefined } => Boolean(shot.url))
    : [];
  const screenshotsCount = screenshots.length;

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

  const changelog = plugin?.changelog ?? [];
  const activeShot =
    lightboxIdx !== null && screenshots[lightboxIdx] ? screenshots[lightboxIdx] : null;

  return (
    <Dialog.Root open={open && Boolean(plugin)} onOpenChange={onOpenChange}>
      {plugin && localized && (
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] dark:bg-slate-950/70" />
          <Dialog.Content
            data-testid="visualization-info-modal"
            onEscapeKeyDown={(e) => {
              if (lightboxIdx !== null) {
                e.preventDefault();
                setLightboxIdx(null);
              }
            }}
            className="fixed top-1/2 left-1/2 z-50 flex max-h-[88dvh] w-[min(820px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl [@media(max-height:500px)]:overflow-y-auto dark:border-slate-700 dark:bg-slate-900 dark:shadow-black/60"
          >
            {/* Header */}
            <div className="relative flex shrink-0 flex-col gap-2.5 border-b border-slate-200 px-4 py-3 sm:px-6 sm:py-4 dark:border-slate-800">
              {onBackToCatalog && (
                <div className="flex items-center">
                  <button
                    type="button"
                    data-testid="viz-info-back-to-catalog"
                    onClick={onBackToCatalog}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold text-blue-600 transition hover:bg-blue-50 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:text-blue-400 dark:hover:bg-blue-950/60 dark:hover:text-blue-300"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>{t('vizInfoBackToCatalog')}</span>
                  </button>
                </div>
              )}
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center sm:gap-3.5">
                  <div className="hidden h-12 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50 sm:block dark:border-slate-700 dark:bg-slate-800">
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
                    <div className="flex flex-wrap items-center gap-1.5 pr-10 sm:gap-2 sm:pr-0">
                      <Dialog.Title className="text-base font-extrabold tracking-tight text-slate-900 sm:text-lg dark:text-slate-100">
                        {localized.title}
                      </Dialog.Title>
                      {plugin.version && (
                        <span
                          data-testid="viz-info-version"
                          className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          v{plugin.version}
                        </span>
                      )}
                      {isOffline ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                          <WifiOff className="h-3 w-3" />
                          {t('badgeOffline')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                          <Globe className="h-3 w-3" />
                          {t('badgeNetwork')}
                        </span>
                      )}
                      {plugin.curated ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                          <ShieldCheck className="h-3 w-3" />
                          {t('badgeCurated')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-purple-800 dark:bg-purple-950/50 dark:text-purple-300">
                          {t('badgeCustom')}
                        </span>
                      )}
                    </div>

                    <Dialog.Description asChild>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span>
                          {t('vizInfoByPrefix')}{' '}
                          <strong className="font-semibold text-slate-700 dark:text-slate-200">
                            {plugin.author}
                          </strong>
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
                            <span>
                              {t('vizInfoLicensePrefix')} {plugin.license}
                            </span>
                          </>
                        )}
                        {plugin.githubStars !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              title={t('catalogStarsTitle')}
                              className="inline-flex items-center gap-0.5 font-medium text-slate-600 dark:text-slate-300"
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
                              className="inline-flex items-center gap-0.5 rounded font-semibold text-blue-600 hover:underline focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:text-blue-400"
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
                              className="inline-flex items-center gap-0.5 rounded font-semibold text-blue-600 hover:underline focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:text-blue-400"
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
                      className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                    >
                      <span className="h-2 w-2 rounded-full bg-blue-600 dark:bg-blue-400" />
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
                      className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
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
                      className="absolute top-2.5 right-2.5 flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:static sm:h-8 sm:w-8 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </Dialog.Close>
                </div>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 [@media(max-height:500px)]:overflow-visible">
              {/* Inline Lightbox (when a screenshot is enlarged) */}
              {activeShot && lightboxIdx !== null && (
                <div
                  ref={lightboxRef}
                  data-testid="viz-info-lightbox"
                  className="overflow-hidden rounded-xl border border-blue-200 bg-slate-900/95 text-white shadow-lg dark:border-blue-800 dark:bg-slate-950"
                >
                  <div className="flex items-center justify-between border-b border-white/10 px-4 py-2 text-xs">
                    <span className="font-semibold text-slate-100">
                      {activeShot.caption ||
                        `${localized.title} (${lightboxIdx + 1}/${screenshots.length})`}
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
                            className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:outline-none"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={t('vizInfoNextShot')}
                            onClick={() => setLightboxIdx((lightboxIdx + 1) % screenshots.length)}
                            className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:outline-none"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </>
                      )}
                      <button
                        ref={lightboxCloseRef}
                        type="button"
                        aria-label={t('vizInfoCloseLightbox')}
                        onClick={() => setLightboxIdx(null)}
                        className="ml-1 rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:outline-none"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="flex max-h-[340px] items-center justify-center bg-slate-50 p-3 dark:bg-slate-900">
                    <img
                      src={activeShot.url}
                      alt={activeShot.caption || localized.title}
                      className="max-h-[310px] w-auto rounded-lg object-contain shadow-xs"
                    />
                  </div>
                </div>
              )}

              {/* Sample Screenshots Gallery */}
              {screenshots.length > 0 && (
                <section data-testid="viz-info-screenshots">
                  <h3 className="mb-2.5 text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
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
                        ref={(el) => {
                          shotBtnRefs.current[idx] = el;
                        }}
                        type="button"
                        data-testid={`viz-info-screenshot-${idx}`}
                        onClick={() => setLightboxIdx(lightboxIdx === idx ? null : idx)}
                        title={t('vizInfoScreenshotZoomHint')}
                        className={`group overflow-hidden rounded-xl border text-left transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none ${
                          lightboxIdx === idx
                            ? 'border-blue-500 ring-2 ring-blue-500/20 dark:border-blue-400 dark:ring-blue-400/25'
                            : 'border-slate-200 hover:border-blue-300 dark:border-slate-700 dark:hover:border-blue-500'
                        }`}
                      >
                        <div className="relative aspect-[16/9] w-full overflow-hidden border-b border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-800">
                          <img
                            src={shot.url}
                            alt={shot.caption || `${localized.title} ${idx + 1}`}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.03]"
                          />
                          <span className="absolute right-1.5 bottom-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/65 text-white opacity-100 transition group-hover:opacity-100 [@media(hover:hover)]:opacity-0">
                            <ZoomIn className="h-3.5 w-3.5" />
                          </span>
                        </div>
                        {shot.caption && (
                          <div className="truncate bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-slate-700 dark:bg-slate-900 dark:text-slate-200">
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
                  <h3 className="mb-2 text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                    {t('vizInfoAboutTitle')}
                  </h3>
                  <SafeMarkdown content={localized.readme || localized.description} />
                </section>

                <div className="space-y-5 md:border-l md:border-slate-200 md:pl-5 dark:md:border-slate-800">
                  <section data-testid="viz-info-changelog">
                    <h3 className="mb-2 text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                      {t('vizInfoChangelogTitle')}
                    </h3>
                    {changelog.length > 0 ? (
                      <div className="space-y-3">
                        {changelog.map((entry, idx) => (
                          <div key={`${entry.version}-${idx}`} className="text-xs leading-relaxed">
                            <div className="flex items-baseline gap-1.5">
                              <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                                v{entry.version}
                              </span>
                              {entry.date && (
                                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                  — {formatReleaseDate(entry.date, locale)}
                                </span>
                              )}
                            </div>
                            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600 dark:text-slate-300">
                              {entry.changes.map((line, lineIdx) => (
                                <li key={lineIdx}>
                                  <InlineMarkdown text={line} />
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {t('vizInfoNoChangelog')}
                      </p>
                    )}
                  </section>

                  <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/70">
                    <h3 className="mb-2 text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                      {t('vizInfoTechnicalTitle')}
                    </h3>
                    <dl className="space-y-1.5">
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500 dark:text-slate-400">
                          {t('vizInfoFormatsLabel')}
                        </dt>
                        <dd className="min-w-0 font-mono font-semibold break-words text-slate-800 dark:text-slate-100">
                          {plugin.supportedFormats.join(', ')}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="shrink-0 text-slate-500 dark:text-slate-400">
                          {t('vizInfoQueriesLabel')}
                        </dt>
                        <dd className="min-w-0 text-right font-mono text-[11px] break-words text-slate-700 dark:text-slate-200">
                          {plugin.capabilities.queries.join(', ')}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="shrink-0 text-slate-500 dark:text-slate-400">
                          {t('vizInfoNetworkLabel')}
                        </dt>
                        <dd
                          className={`min-w-0 text-right font-semibold break-words ${
                            isOffline
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-amber-800 dark:text-amber-200'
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
      )}
    </Dialog.Root>
  );
}
