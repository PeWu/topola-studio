import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  Check,
  ChevronRight,
  Code2,
  ExternalLink,
  Languages,
  LayoutGrid,
  Monitor,
  Moon,
  Settings,
  Shield,
  Sun,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LOCALE_LABELS, SUPPORTED_LOCALES, toStudioLocale, type StudioLocale } from '../i18n.js';
import type { PluginApprovalRecord } from '../lib/approvals.js';
import type { PresetLayoutId } from '../lib/layout.js';
import { GITHUB_REPO_URL } from '../lib/links.js';
import type { StudioTheme } from '../lib/theme.js';
import { LocaleFlag } from './LocaleFlag.js';

interface Props {
  onLocaleChange: (locale: StudioLocale) => void;
  theme?: StudioTheme;
  onThemeChange?: (theme: StudioTheme) => void;
  hasData?: boolean;
  layoutPreset?: PresetLayoutId;
  onSelectPreset?: (preset: PresetLayoutId) => void;
  onOpenCatalog: () => void;
  approvals: PluginApprovalRecord[];
  onRevokeApproval: (key: string) => void;
  onClearApprovals: () => void;
}

/**
 * Compact gear-icon menu housing secondary studio settings (language, theme, mobile layout switcher,
 * custom plugins / dev mode, and saved plugin approvals) so the main chrome stays calm and uncluttered.
 */
export function StudioSettingsMenu({
  onLocaleChange,
  theme = 'system',
  onThemeChange,
  hasData = false,
  layoutPreset = 'main-side',
  onSelectPreset,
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
          className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-8 sm:w-8 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-700 dark:hover:text-slate-100"
        >
          <Settings className="h-4 w-4" />
          {approvals.length > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-800"
            />
          )}
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          data-testid="studio-settings-menu"
          className="z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] w-68 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          {/* Language Switcher */}
          <div className="px-1 py-1">
            <DropdownMenu.Sub>
              <DropdownMenu.SubTrigger
                data-testid="btn-locale-submenu"
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-2 text-xs font-medium text-slate-700 outline-none select-none data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700 data-[state=open]:bg-blue-50 data-[state=open]:text-blue-700 dark:text-slate-200 dark:data-[highlighted]:bg-blue-950/60 dark:data-[highlighted]:text-blue-300 dark:data-[state=open]:bg-blue-950/60 dark:data-[state=open]:text-blue-300"
              >
                <span className="flex items-center gap-2">
                  <Languages className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('languageLabel')}</span>
                </span>
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <LocaleFlag locale={locale} />
                  <span>{LOCALE_LABELS[locale]}</span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                </span>
              </DropdownMenu.SubTrigger>
              <DropdownMenu.Portal>
                <DropdownMenu.SubContent
                  sideOffset={6}
                  alignOffset={-4}
                  collisionPadding={8}
                  data-testid="locale-submenu-content"
                  className="z-50 max-h-[min(18rem,var(--radix-dropdown-menu-content-available-height))] w-48 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900"
                >
                  <DropdownMenu.RadioGroup
                    value={locale}
                    onValueChange={(val) => onLocaleChange(val as StudioLocale)}
                  >
                    {SUPPORTED_LOCALES.map((code) => (
                      <DropdownMenu.RadioItem
                        key={code}
                        value={code}
                        data-testid={`btn-locale-${code}`}
                        onSelect={(e) => e.preventDefault()}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none select-none data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700 dark:data-[highlighted]:bg-blue-950/60 dark:data-[highlighted]:text-blue-300 ${
                          locale === code
                            ? 'bg-blue-50/70 font-semibold text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                            : 'text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <LocaleFlag locale={code} />
                          <span className="truncate">{LOCALE_LABELS[code]}</span>
                        </span>
                        <DropdownMenu.ItemIndicator>
                          <Check className="h-3.5 w-3.5 shrink-0" />
                        </DropdownMenu.ItemIndicator>
                      </DropdownMenu.RadioItem>
                    ))}
                  </DropdownMenu.RadioGroup>
                </DropdownMenu.SubContent>
              </DropdownMenu.Portal>
            </DropdownMenu.Sub>
          </div>

          {/* Theme Switcher */}
          {onThemeChange && (
            <div className="px-2 py-1.5">
              <DropdownMenu.Label className="mb-1.5 flex items-center gap-1.5 text-[10.5px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                <Sun className="h-3.5 w-3.5" />
                {t('themeLabel')}
              </DropdownMenu.Label>
              <DropdownMenu.RadioGroup
                value={theme}
                onValueChange={(val) => onThemeChange(val as StudioTheme)}
                className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
              >
                {(
                  [
                    { id: 'system', label: t('themeSystem'), Icon: Monitor },
                    { id: 'light', label: t('themeLight'), Icon: Sun },
                    { id: 'dark', label: t('themeDark'), Icon: Moon },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <DropdownMenu.RadioItem
                    key={id}
                    value={id}
                    data-testid={`btn-theme-${id}`}
                    onSelect={(e) => e.preventDefault()}
                    className={`flex cursor-pointer items-center justify-center gap-1 rounded-md px-1.5 py-1 text-center outline-none transition data-[highlighted]:ring-2 data-[highlighted]:ring-blue-500 ${
                      theme === id
                        ? 'bg-white text-blue-700 shadow-2xs dark:bg-slate-700 dark:text-blue-300'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    <Icon className="h-3 w-3 shrink-0" />
                    <span className="truncate">{label}</span>
                  </DropdownMenu.RadioItem>
                ))}
              </DropdownMenu.RadioGroup>
            </div>
          )}

          {/* Mobile Workspace Layout Switcher (since topbar LayoutPicker is hidden below md) */}
          {hasData && onSelectPreset && (
            <div className="px-2 py-1.5 md:hidden">
              <DropdownMenu.Label className="mb-1.5 flex items-center gap-1.5 text-[10.5px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                <LayoutGrid className="h-3.5 w-3.5" />
                {t('layoutPickerLabel')}
              </DropdownMenu.Label>
              <DropdownMenu.RadioGroup
                value={layoutPreset}
                onValueChange={(val) => onSelectPreset(val as PresetLayoutId)}
                className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
              >
                {(
                  [
                    { id: 'single', label: '1' },
                    { id: 'main-side', label: '2' },
                    { id: 'main-two-right', label: '3' },
                  ] as const
                ).map((item) => (
                  <DropdownMenu.RadioItem
                    key={item.id}
                    value={item.id}
                    data-testid={`mobile-menu-layout-${item.id}`}
                    className={`cursor-pointer rounded-md px-2 py-1 text-center outline-none transition data-[highlighted]:ring-2 data-[highlighted]:ring-blue-500 ${
                      layoutPreset === item.id
                        ? 'bg-white text-blue-700 shadow-2xs dark:bg-slate-700 dark:text-blue-300'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    {t('mobileLayoutPanesCount', { count: Number(item.label) })}
                  </DropdownMenu.RadioItem>
                ))}
              </DropdownMenu.RadioGroup>
            </div>
          )}

          <DropdownMenu.Separator className="my-1.5 h-px bg-slate-100 dark:bg-slate-800" />

          {/* Custom Plugin / Developer Mode */}
          <DropdownMenu.Item
            data-testid="menu-open-catalog"
            onSelect={onOpenCatalog}
            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 outline-none data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700 dark:text-slate-200 dark:data-[highlighted]:bg-blue-950/60 dark:data-[highlighted]:text-blue-300"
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
              className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 outline-none data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700 dark:text-slate-200 dark:data-[highlighted]:bg-blue-950/60 dark:data-[highlighted]:text-blue-300"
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
              <DropdownMenu.Separator className="my-1.5 h-px bg-slate-100 dark:bg-slate-800" />
              <div className="px-2 py-1.5">
                <div className="flex items-center justify-between gap-2">
                  <DropdownMenu.Label className="flex items-center gap-1.5 text-[10.5px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                    <Shield className="h-3.5 w-3.5" />
                    {t('approvalsTitle')}
                  </DropdownMenu.Label>
                  <DropdownMenu.Item
                    data-testid="btn-clear-approvals"
                    onSelect={(e) => {
                      e.preventDefault();
                      onClearApprovals();
                    }}
                    className="cursor-pointer rounded px-1 py-0.5 text-[11px] font-medium text-red-600 outline-none hover:underline data-[highlighted]:bg-red-50 dark:text-red-400 dark:data-[highlighted]:bg-red-950/60"
                  >
                    {t('clearApprovals')}
                  </DropdownMenu.Item>
                </div>
                <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto">
                  {approvals.map((rec) => (
                    <div
                      key={rec.approvalKey}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-slate-800 dark:text-slate-200">
                          {rec.title}
                        </span>
                        <DropdownMenu.Item
                          aria-label={`${t('revokeApproval')}: ${rec.title}`}
                          onSelect={(e) => {
                            e.preventDefault();
                            onRevokeApproval(rec.approvalKey);
                          }}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-[11px] text-red-600 outline-none hover:underline data-[highlighted]:bg-red-50 dark:text-red-400 dark:data-[highlighted]:bg-red-950/60"
                        >
                          <Trash2 className="h-3 w-3" />
                          {t('revokeApproval')}
                        </DropdownMenu.Item>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        {t('gateFieldSha256')}: {rec.sha256.slice(0, 16)}…
                      </div>
                      {(rec.sessionOnly ||
                        (rec.datasetScope === 'public' && rec.networkAccess.length > 0)) && (
                        <div className="mt-0.5 flex flex-wrap gap-1 text-[10px] font-medium">
                          {rec.sessionOnly && (
                            <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                              {t('approvalSessionOnlyBadge')}
                            </span>
                          )}
                          {rec.datasetScope === 'public' && rec.networkAccess.length > 0 && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                              {t('approvalDemoOnlyBadge')}
                            </span>
                          )}
                        </div>
                      )}
                      {rec.registryUrl && (
                        <div
                          title={rec.registryUrl}
                          className="mt-0.5 truncate font-mono text-[10px] text-slate-500 dark:text-slate-400"
                        >
                          {t('approvalRegistryLabel')}: {rec.registryUrl}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
