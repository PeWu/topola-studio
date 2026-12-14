import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Code2, Languages, Settings, Shield, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toStudioLocale, type StudioLocale } from '../i18n.js';
import type { PluginApprovalRecord } from '../lib/approvals.js';

interface Props {
  onLocaleChange: (locale: StudioLocale) => void;
  onOpenCatalog: () => void;
  approvals: PluginApprovalRecord[];
  onRevokeApproval: (key: string) => void;
  onClearApprovals: () => void;
}

/**
 * Compact gear-icon menu housing secondary studio settings (language, custom plugins / dev mode,
 * and saved plugin approvals) so the main chrome stays calm and uncluttered.
 */
export function StudioSettingsMenu({
  onLocaleChange,
  onOpenCatalog,
  approvals,
  onRevokeApproval,
  onClearApprovals,
}: Props) {
  const { t, i18n } = useTranslation();
  const locale = toStudioLocale(i18n.language);

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          data-testid="btn-studio-menu"
          title={t('studioMenuTooltip')}
          aria-label={t('studioMenuTooltip')}
          className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
        >
          <Settings className="h-4 w-4" />
          {approvals.length > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white"
            />
          )}
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          data-testid="studio-settings-menu"
          className="z-50 w-68 rounded-xl border border-slate-200 bg-white p-2 shadow-xl"
        >
          {/* Language Switcher */}
          <div className="px-2 py-1.5">
            <div className="mb-1.5 flex items-center gap-1.5 text-[10.5px] font-bold tracking-wide text-slate-500 uppercase">
              <Languages className="h-3.5 w-3.5" />
              {t('languageLabel')}
            </div>
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
              {(
                [
                  { code: 'en', label: 'English' },
                  { code: 'pl', label: 'Polski' },
                ] as const
              ).map((item) => (
                <button
                  key={item.code}
                  type="button"
                  aria-pressed={locale === item.code}
                  data-testid={`btn-locale-${item.code}`}
                  onClick={() => onLocaleChange(item.code)}
                  className={`rounded-md px-2 py-1 transition ${
                    locale === item.code
                      ? 'bg-white text-blue-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <DropdownMenu.Separator className="my-1.5 h-px bg-slate-100" />

          {/* Custom Plugin / Developer Mode */}
          <DropdownMenu.Item
            data-testid="menu-open-catalog"
            onSelect={onOpenCatalog}
            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 outline-none data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700"
          >
            <Code2 className="h-3.5 w-3.5" />
            {t('studioMenuCustomPlugins')}
          </DropdownMenu.Item>

          {/* Saved Plugin Approvals (shown only when non-empty) */}
          {approvals.length > 0 && (
            <>
              <DropdownMenu.Separator className="my-1.5 h-px bg-slate-100" />
              <div className="px-2 py-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[10.5px] font-bold tracking-wide text-slate-500 uppercase">
                    <Shield className="h-3.5 w-3.5" />
                    {t('approvalsTitle')}
                  </span>
                  <button
                    type="button"
                    data-testid="btn-clear-approvals"
                    onClick={onClearApprovals}
                    className="text-[11px] font-medium text-red-600 hover:underline"
                  >
                    {t('clearApprovals')}
                  </button>
                </div>
                <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto">
                  {approvals.map((rec) => (
                    <li
                      key={rec.approvalKey}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-slate-800">{rec.title}</span>
                        <button
                          type="button"
                          onClick={() => onRevokeApproval(rec.approvalKey)}
                          className="inline-flex shrink-0 items-center gap-1 text-[11px] text-red-600 hover:underline"
                        >
                          <Trash2 className="h-3 w-3" />
                          {t('revokeApproval')}
                        </button>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                        sha256: {rec.sha256.slice(0, 16)}…
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
