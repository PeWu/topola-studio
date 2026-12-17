import { resolveLocalizedManifestMetadata } from '@oaksjs/plugin/manifest';
import type { PluginManifest } from '@oaksjs/plugin/types';
import * as Dialog from '@radix-ui/react-dialog';
import { AlertTriangle, Globe, ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Unapproved custom or network-enabled plugin awaiting explicit user confirmation before mounting. */
export interface PendingGateRequest {
  manifest: PluginManifest;
  manifestBaseUrl: string;
  identity: string;
  isCustom: boolean;
}

interface Props {
  pending: PendingGateRequest | null;
  onApprove: (req: PendingGateRequest) => void;
  onCancel: () => void;
}

/** Security confirmation dialog displaying manifest metadata, SHA-256 hash, and requested network origins. */
export function SecurityGateModal({ pending, onApprove, onCancel }: Props) {
  const { t, i18n } = useTranslation();
  if (!pending) return null;

  const { manifest, isCustom } = pending;
  const localizedTitle = resolveLocalizedManifestMetadata(manifest, i18n.language).title;
  const hasNetwork = manifest.networkAccess.length > 0;

  return (
    <Dialog.Root open={Boolean(pending)} onOpenChange={(o) => !o && onCancel()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px]" />
        <Dialog.Content
          data-testid="security-gate-modal"
          className="fixed top-1/2 left-1/2 z-50 w-[min(560px,94vw)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-amber-300 bg-white p-6 shadow-2xl"
        >
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-amber-100 p-2.5 text-amber-800">
              {isCustom ? (
                <ShieldAlert className="h-6 w-6" />
              ) : (
                <AlertTriangle className="h-6 w-6" />
              )}
            </div>
            <div>
              <Dialog.Title className="text-base font-bold text-slate-900">
                {isCustom ? t('gateCustomTitle') : t('gateNetworkTitle')}
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-xs leading-relaxed text-slate-600">
                {isCustom ? t('gateCustomWarning') : t('gateNetworkWarning')}
              </Dialog.Description>
            </div>
          </div>

          <div className="mt-4 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
            <div>
              <span className="font-semibold text-slate-500">{t('gateFieldTitle')}: </span>
              <span className="font-semibold text-slate-900" data-testid="gate-plugin-title">
                {localizedTitle}
              </span>{' '}
              <span className="font-mono text-slate-500">({manifest.id})</span>
            </div>
            <div className="break-all">
              <span className="font-semibold text-slate-500">{t('gateFieldBundleUrl')}: </span>
              <code className="font-mono text-slate-800" data-testid="gate-bundle-url">
                {manifest.bundleUrl}
              </code>
            </div>
            <div className="break-all">
              <span className="font-semibold text-slate-500">{t('gateFieldSha256')}: </span>
              <code className="font-mono text-slate-800" data-testid="gate-sha256">
                {manifest.sha256}
              </code>
            </div>
            <div>
              <span className="font-semibold text-slate-500">{t('gateFieldNetworkAccess')}: </span>
              {hasNetwork ? (
                <ul className="mt-1 space-y-1" data-testid="gate-network-list">
                  {manifest.networkAccess.map((origin) => (
                    <li
                      key={origin}
                      className="inline-flex items-center gap-1.5 rounded-md bg-amber-100 px-2 py-0.5 font-mono text-amber-900"
                    >
                      <Globe className="h-3 w-3" />
                      {origin}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="font-medium text-emerald-700">{t('badgeOffline')}</span>
              )}
            </div>
          </div>

          <div className="mt-5 flex justify-end gap-2.5">
            <button
              type="button"
              data-testid="gate-cancel-btn"
              onClick={onCancel}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {t('gateCancelBtn')}
            </button>
            <button
              type="button"
              data-testid="gate-approve-btn"
              onClick={() => onApprove(pending)}
              className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
            >
              {t('gateApproveBtn')}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
