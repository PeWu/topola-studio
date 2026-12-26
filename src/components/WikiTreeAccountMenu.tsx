import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  ChevronDown,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Search,
  TreePine,
  User,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WikiTreeUser, WikiTreeWatchlistItem } from '../lib/wikitree-auth.js';

interface Props {
  user: WikiTreeUser | null;
  authChecking?: boolean;
  watchlist: WikiTreeWatchlistItem[];
  watchlistTotal: number;
  watchlistLoading: boolean;
  watchlistError: string | null;
  loadingSource?: boolean;
  onLogin: () => void;
  onLogout: () => void;
  onOpenProfile: (wikitreeId: string) => void;
  onRefreshWatchlist: () => void;
}

function formatLifespan(
  item: WikiTreeWatchlistItem,
  t: (key: 'lifespanBorn' | 'lifespanDied', opts: { year: string }) => string,
): string | null {
  if (!item.birthYear && !item.deathYear) return null;
  if (item.birthYear && item.deathYear) return `${item.birthYear}–${item.deathYear}`;
  if (item.birthYear) {
    return item.isLiving ? t('lifespanBorn', { year: item.birthYear }) : `${item.birthYear}–`;
  }
  return t('lifespanDied', { year: item.deathYear! });
}

/**
 * Top-bar WikiTree account control shown when running on `apps.wikitree.com`.
 * Provides 1-click sign-in, quick jump to the user's own profile, recently edited Watchlist
 * profiles, and sign-out.
 */
export function WikiTreeAccountMenu({
  user,
  authChecking = false,
  watchlist,
  watchlistTotal,
  watchlistLoading,
  watchlistError,
  loadingSource = false,
  onLogin,
  onLogout,
  onOpenProfile,
  onRefreshWatchlist,
}: Props) {
  const { t } = useTranslation();
  const [watchlistFilter, setWatchlistFilter] = useState('');

  const filteredWatchlist = useMemo(() => {
    const q = watchlistFilter.trim().toLowerCase();
    if (!q) return watchlist;
    return watchlist.filter(
      (item) => item.displayName.toLowerCase().includes(q) || item.name.toLowerCase().includes(q),
    );
  }, [watchlist, watchlistFilter]);

  if (!user) {
    return (
      <button
        type="button"
        data-testid="btn-wikitree-login"
        disabled={authChecking}
        onClick={onLogin}
        title={t('wikitreeSignInTooltip')}
        aria-label={t('wikitreeSignInBtn')}
        className="flex h-9 w-9 items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 text-xs font-semibold text-emerald-800 transition hover:border-emerald-400 hover:bg-emerald-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-50 sm:h-8 sm:w-auto sm:px-2.5 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:border-emerald-600"
      >
        {authChecking ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <LogIn className="h-3.5 w-3.5" />
        )}
        <span className="hidden md:inline">{t('wikitreeSignInBtn')}</span>
      </button>
    );
  }

  return (
    <DropdownMenu.Root
      onOpenChange={(open) => {
        if (!open) setWatchlistFilter('');
      }}
    >
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          data-testid="btn-wikitree-account"
          title={t('wikitreeAccountTooltip', { id: user.userName })}
          aria-label={t('wikitreeAccountTooltip', { id: user.userName })}
          className="flex h-9 w-9 max-w-[160px] items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 text-xs font-semibold text-emerald-900 transition hover:border-emerald-400 hover:bg-emerald-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-8 sm:w-auto sm:px-2.5 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:border-emerald-600"
        >
          <User className="h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
          <span className="hidden truncate font-mono sm:inline">{user.userName}</span>
          <ChevronDown className="hidden h-3.5 w-3.5 shrink-0 text-emerald-700 sm:block dark:text-emerald-400" />
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          data-testid="wikitree-account-menu"
          className="z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] w-72 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="px-2.5 py-1.5">
            <div className="text-[10.5px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              {t('wikitreeSignedInAs')}
            </div>
            <div className="truncate font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
              {user.userName}
            </div>
          </div>

          <DropdownMenu.Item
            data-testid="wikitree-menu-my-tree"
            disabled={loadingSource}
            onSelect={() => onOpenProfile(user.userName)}
            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-emerald-800 outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-emerald-50 dark:text-emerald-300 dark:data-[highlighted]:bg-emerald-950/60"
          >
            <TreePine className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>{t('wikitreeOpenMyTree')}</span>
          </DropdownMenu.Item>

          <DropdownMenu.Separator className="my-1.5 h-px bg-slate-100 dark:bg-slate-800" />

          <div className="flex items-center justify-between gap-2 px-2.5 py-1">
            <DropdownMenu.Label className="flex items-center gap-1.5 text-[10.5px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              <Users className="h-3 w-3" />
              <span>{t('wikitreeWatchlistRecentTitle')}</span>
              {watchlistTotal > 0 && (
                <span className="rounded-full bg-slate-100 px-1.5 py-0.25 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {watchlistTotal}
                </span>
              )}
            </DropdownMenu.Label>
            <DropdownMenu.Item
              data-testid="btn-wikitree-refresh-watchlist"
              disabled={watchlistLoading}
              onSelect={(e) => {
                e.preventDefault();
                onRefreshWatchlist();
              }}
              title={t('wikitreeWatchlistRefresh')}
              aria-label={t('wikitreeWatchlistRefresh')}
              className="cursor-pointer rounded p-1 text-slate-400 outline-none hover:bg-slate-100 hover:text-slate-700 data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-slate-100 data-[highlighted]:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 dark:data-[highlighted]:bg-slate-800"
            >
              <RefreshCw className={`h-3 w-3 ${watchlistLoading ? 'animate-spin' : ''}`} />
            </DropdownMenu.Item>
          </div>

          {watchlist.length > 6 && (
            <div className="px-2 pb-1.5">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
                <input
                  type="text"
                  data-testid="wikitree-watchlist-filter"
                  value={watchlistFilter}
                  onChange={(e) => setWatchlistFilter(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Escape' && e.key !== 'Tab') {
                      e.stopPropagation();
                    }
                  }}
                  placeholder={t('wikitreeWatchlistFilterPlaceholder')}
                  aria-label={t('wikitreeWatchlistFilterPlaceholder')}
                  className="w-full rounded-md border border-slate-200 bg-slate-50 py-1 pr-2 pl-6.5 text-base text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus-visible:ring-2 focus-visible:ring-blue-500 focus:outline-none sm:text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800"
                />
              </div>
            </div>
          )}

          {watchlistLoading && watchlist.length === 0 ? (
            <div className="flex items-center gap-2 px-2.5 py-3 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
              <span>{t('wikitreeWatchlistLoading')}</span>
            </div>
          ) : watchlistError ? (
            <div className="px-2.5 py-2 text-xs text-red-600 dark:text-red-400">
              {watchlistError}
            </div>
          ) : filteredWatchlist.length === 0 ? (
            <div className="px-2.5 py-2 text-xs text-slate-500 dark:text-slate-400">
              {watchlist.length === 0 ? t('wikitreeWatchlistEmpty') : t('noSearchResults')}
            </div>
          ) : (
            <div data-testid="wikitree-menu-watchlist" className="max-h-56 overflow-y-auto">
              {filteredWatchlist.slice(0, 12).map((item) => {
                const lifespan = formatLifespan(item, t);
                return (
                  <DropdownMenu.Item
                    key={item.name}
                    data-testid={`wikitree-watchlist-item-${item.name}`}
                    disabled={loadingSource}
                    onSelect={() => onOpenProfile(item.name)}
                    className="flex cursor-pointer flex-col gap-0.5 rounded-lg px-2.5 py-1.5 text-left outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-blue-50 dark:data-[highlighted]:bg-blue-950/60"
                  >
                    <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {item.displayName}
                    </span>
                    <span className="flex items-center gap-1.5 text-[10.5px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{item.name}</span>
                      {lifespan && <span>· {lifespan}</span>}
                    </span>
                  </DropdownMenu.Item>
                );
              })}
            </div>
          )}

          <DropdownMenu.Separator className="my-1.5 h-px bg-slate-100 dark:bg-slate-800" />

          <DropdownMenu.Item
            data-testid="wikitree-menu-logout"
            onSelect={onLogout}
            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none data-[highlighted]:bg-red-50 data-[highlighted]:text-red-700 dark:text-slate-200 dark:data-[highlighted]:bg-red-950/60 dark:data-[highlighted]:text-red-300"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            <span>{t('wikitreeSignOutBtn')}</span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
