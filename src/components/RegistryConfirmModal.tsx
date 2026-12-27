import * as Dialog from '@radix-ui/react-dialog';
import { ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface Props {
  registryUrl: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

function extractOrigin(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).origin;
  } catch {
    return null;
  }
}

/** Confirmation dialog shown before fetching a cross-origin `?registry=` override URL. */
export function RegistryConfirmModal({ registryUrl, onConfirm, onCancel }: Props) {
  const { t } = useTranslation();
  const origin = registryUrl ? extractOrigin(registryUrl) : null;

  return (
    <Dialog.Root open={Boolean(registryUrl)} onOpenChange={(o) => !o && onCancel()}>
      {registryUrl && (
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] dark:bg-slate-950/70" />
          <Dialog.Content
            data-testid="registry-confirm-modal"
            className="fixed top-1/2 left-1/2 z-50 max-h-[88dvh] w-[min(520px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-amber-300 bg-white p-4 shadow-2xl sm:p-6 dark:border-amber-700/80 dark:bg-slate-900 dark:shadow-black/60"
          >
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-amber-100 p-2.5 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                <ShieldAlert className="h-6 w-6" />
              </div>
              <div>
                <Dialog.Title className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {t('registryConfirmTitle')}
                </Dialog.Title>
                <Dialog.Description className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {t('registryConfirmDesc')}
                </Dialog.Description>
              </div>
            </div>

            <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-700 dark:bg-slate-800/70">
              {origin && (
                <div className="break-all">
                  <span className="font-semibold text-slate-500 dark:text-slate-400">
                    {t('gateFieldOrigin')}:{' '}
                  </span>
                  <code className="rounded bg-amber-100/80 px-1.5 py-0.5 font-mono font-semibold text-amber-950 dark:bg-amber-950/60 dark:text-amber-200">
                    {origin}
                  </code>
                </div>
              )}
              <div className="break-all">
                <span className="font-semibold text-slate-500 dark:text-slate-400">
                  {t('gateFieldRegistryUrl')}:{' '}
                </span>
                <code
                  className="font-mono text-slate-800 dark:text-slate-200"
                  data-testid="registry-confirm-url"
                >
                  {registryUrl}
                </code>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                data-testid="btn-cancel-registry-load"
                onClick={onCancel}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {t('customRegistryResetBtn')}
              </button>
              <button
                type="button"
                data-testid="btn-confirm-registry-load"
                onClick={onConfirm}
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:outline-none"
              >
                {t('registryConfirmBtn')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}
