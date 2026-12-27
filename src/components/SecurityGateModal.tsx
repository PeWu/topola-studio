import { resolveLocalizedManifestMetadata } from '@oaksjs/plugin/manifest';
import type { PluginManifest } from '@oaksjs/plugin/types';
import * as Dialog from '@radix-ui/react-dialog';
import { AlertTriangle, Database, Globe, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ApprovalDatasetScope } from '../lib/approvals.js';

/** Unapproved custom or network-enabled plugin awaiting explicit user confirmation before mounting. */
export interface PendingGateRequest {
  manifest: PluginManifest;
  manifestBaseUrl: string;
  identity: string;
  isCustom: boolean;
  /** Originating registry URL when the plugin came from a non-curated registry feed. */
  registryUrl?: string;
  /** Direct custom manifest URL when loaded outside a registry. */
  manifestUrl?: string;
  /** Label of a curated plugin whose `id` or `title` matches this unreviewed plugin. */
  collidesWithCurated?: string;
  /** Human-readable name of the active dataset this plugin will receive. */
  datasetLabel?: string;
  /** Sensitivity tier of the active dataset (`public` vs `private`). */
  datasetScope?: ApprovalDatasetScope;
  /** Initial checked state for the "Remember approval" checkbox (false for URL-triggered custom plugins). */
  defaultRemember?: boolean;
}

interface Props {
  pending: PendingGateRequest | null;
  onApprove: (req: PendingGateRequest, options?: { remember: boolean }) => void;
  onCancel: () => void;
}

function resolveDisplayBundleUrl(bundleUrl: string, manifestBaseUrl: string): string {
  try {
    return new URL(bundleUrl, manifestBaseUrl).href;
  } catch {
    return bundleUrl;
  }
}

function tryHttpOrigin(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.origin : null;
  } catch {
    return null;
  }
}

/** Security confirmation dialog displaying manifest metadata, SHA-256 hash, and requested network origins. */
export function SecurityGateModal({ pending, onApprove, onCancel }: Props) {
  const { t, i18n } = useTranslation();
  const [remember, setRemember] = useState(true);

  useEffect(() => {
    setRemember(pending?.defaultRemember ?? true);
  }, [pending]);

  const manifest = pending?.manifest ?? null;
  const isCustom = pending?.isCustom ?? false;
  const isDirectCustomManifest = Boolean(pending?.manifestUrl && !pending?.registryUrl);
  const localizedTitle = manifest
    ? resolveLocalizedManifestMetadata(manifest, i18n.language).title
    : '';
  const hasNetwork = Boolean(manifest && manifest.networkAccess.length > 0);
  const resolvedBundleUrl =
    pending && manifest ? resolveDisplayBundleUrl(manifest.bundleUrl, pending.manifestBaseUrl) : '';
  const manifestOrigin = pending?.manifestBaseUrl ? tryHttpOrigin(pending.manifestBaseUrl) : null;
  const bundleOrigin = resolvedBundleUrl ? tryHttpOrigin(resolvedBundleUrl) : null;
  const hasCrossOriginBundle = Boolean(
    isCustom && manifestOrigin && bundleOrigin && manifestOrigin !== bundleOrigin,
  );
  const isPrivateNetworkAccess = Boolean(hasNetwork && pending?.datasetScope === 'private');

  return (
    <Dialog.Root open={Boolean(pending)} onOpenChange={(o) => !o && onCancel()}>
      {pending && manifest && (
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] dark:bg-slate-950/70" />
          <Dialog.Content
            data-testid="security-gate-modal"
            className="fixed top-1/2 left-1/2 z-50 max-h-[88dvh] w-[min(560px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-amber-300 bg-white p-4 shadow-2xl sm:p-6 dark:border-amber-700/80 dark:bg-slate-900 dark:shadow-black/60"
          >
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-amber-100 p-2.5 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                {isCustom ? (
                  <ShieldAlert className="h-6 w-6" />
                ) : (
                  <AlertTriangle className="h-6 w-6" />
                )}
              </div>
              <div>
                <Dialog.Title className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {isCustom ? t('gateCustomTitle') : t('gateNetworkTitle')}
                </Dialog.Title>
                <Dialog.Description className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {isCustom ? t('gateCustomWarning') : t('gateNetworkWarning')}
                </Dialog.Description>
              </div>
            </div>

            <div className="mt-4 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-700 dark:bg-slate-800/70">
              <div>
                <span className="font-semibold text-slate-500 dark:text-slate-400">
                  {t('gateFieldTitle')}:{' '}
                </span>
                <span
                  className="font-semibold text-slate-900 dark:text-slate-100"
                  data-testid="gate-plugin-title"
                >
                  {localizedTitle}
                </span>{' '}
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  ({manifest.id})
                </span>
              </div>
              {pending.collidesWithCurated && (
                <div
                  data-testid="gate-curated-collision-warning"
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-red-900 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-200"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
                  <span>
                    {t('gateCuratedCollisionWarning', { curated: pending.collidesWithCurated })}
                  </span>
                </div>
              )}
              {pending.datasetLabel && (
                <div className="flex flex-wrap items-center gap-1.5 break-all">
                  <span className="font-semibold text-slate-500 dark:text-slate-400">
                    {t('gateFieldDataset')}:{' '}
                  </span>
                  <span
                    data-testid="gate-dataset-label"
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium ${
                      isPrivateNetworkAccess
                        ? 'bg-amber-100 text-amber-950 dark:bg-amber-950/60 dark:text-amber-200'
                        : 'bg-slate-200/70 text-slate-800 dark:bg-slate-700/70 dark:text-slate-100'
                    }`}
                  >
                    <Database className="h-3 w-3 shrink-0" />
                    {pending.datasetLabel}
                  </span>
                </div>
              )}
              {pending.registryUrl && (
                <div className="break-all">
                  <span className="font-semibold text-slate-500 dark:text-slate-400">
                    {t('gateFieldRegistryUrl')}:{' '}
                  </span>
                  <code
                    className="font-mono text-slate-800 dark:text-slate-200"
                    data-testid="gate-registry-url"
                  >
                    {pending.registryUrl}
                  </code>
                </div>
              )}
              {pending.manifestUrl && !pending.registryUrl && (
                <div className="break-all">
                  <span className="font-semibold text-slate-500 dark:text-slate-400">
                    {t('gateFieldManifestUrl')}:{' '}
                  </span>
                  <code
                    className="font-mono text-slate-800 dark:text-slate-200"
                    data-testid="gate-manifest-url"
                  >
                    {manifestOrigin && pending.manifestUrl.startsWith(manifestOrigin) ? (
                      <>
                        <span className="rounded bg-amber-100/80 px-1 py-0.5 font-semibold text-amber-950 dark:bg-amber-950/60 dark:text-amber-200">
                          {manifestOrigin}
                        </span>
                        {pending.manifestUrl.slice(manifestOrigin.length)}
                      </>
                    ) : (
                      pending.manifestUrl
                    )}
                  </code>
                </div>
              )}
              <div className="break-all">
                <span className="font-semibold text-slate-500 dark:text-slate-400">
                  {t('gateFieldBundleUrl')}:{' '}
                </span>
                <code
                  className="font-mono text-slate-800 dark:text-slate-200"
                  data-testid="gate-bundle-url"
                >
                  {resolvedBundleUrl}
                </code>
              </div>
              {hasCrossOriginBundle && manifestOrigin && bundleOrigin && (
                <div
                  data-testid="gate-cross-origin-bundle-warning"
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>{t('gateCrossOriginBundleWarning', { manifestOrigin, bundleOrigin })}</span>
                </div>
              )}
              <div className="break-all">
                <span className="font-semibold text-slate-500 dark:text-slate-400">
                  {t('gateFieldSha256')}:{' '}
                </span>
                <code
                  className="font-mono text-slate-800 dark:text-slate-200"
                  data-testid="gate-sha256"
                >
                  {manifest.sha256}
                </code>
              </div>
              <div>
                <span className="font-semibold text-slate-500 dark:text-slate-400">
                  {t('gateFieldNetworkAccess')}:{' '}
                </span>
                {hasNetwork ? (
                  <ul className="mt-1 space-y-1" data-testid="gate-network-list">
                    {manifest.networkAccess.map((origin) => (
                      <li
                        key={origin}
                        className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-amber-100 px-2 py-0.5 font-mono break-all text-amber-900 dark:bg-amber-950/60 dark:text-amber-200"
                      >
                        <Globe className="h-3 w-3 shrink-0" />
                        {origin}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="font-medium text-emerald-700 dark:text-emerald-300">
                    {t('badgeOffline')}
                  </span>
                )}
              </div>
            </div>

            <label className="mt-3.5 flex cursor-pointer items-start gap-2 text-xs text-slate-700 select-none dark:text-slate-300">
              <input
                type="checkbox"
                data-testid="gate-remember-checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-amber-600 focus-visible:ring-2 focus-visible:ring-amber-500 dark:border-slate-600"
              />
              <span>
                {isDirectCustomManifest ? t('gateRememberAndSave') : t('gateRememberApproval')}
              </span>
            </label>

            <div className="mt-4 flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                data-testid="gate-cancel-btn"
                onClick={onCancel}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {t('gateCancelBtn')}
              </button>
              <button
                type="button"
                data-testid="gate-approve-btn"
                onClick={() => onApprove(pending, { remember })}
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:outline-none"
              >
                {t('gateApproveBtn')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}
