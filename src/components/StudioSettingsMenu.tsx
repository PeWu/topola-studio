import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Code2, ExternalLink, Languages, Settings, Shield, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toStudioLocale, type StudioLocale } from '../i18n.js';
import type { PluginApprovalRecord } from '../lib/approvals.js';
import { GITHUB_REPO_URL } from '../lib/links.js';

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

          {/* GitHub Repository Link */}
          <DropdownMenu.Item asChild>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="menu-github-link"
              className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 outline-none data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700"
            >
              <span className="flex items-center gap-2">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  fill="currentColor"
                  className="h-3.5 w-3.5 shrink-0"
                >
                  <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
                </svg>
                {t('githubLinkLabel')}
              </span>
              <ExternalLink className="h-3 w-3 opacity-60" />
            </a>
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
                        {t('gateFieldSha256')}: {rec.sha256.slice(0, 16)}…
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
