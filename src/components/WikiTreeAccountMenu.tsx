import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  ChevronDown,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  TreePine,
  User,
  Users,
} from 'lucide-react';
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

  if (!user) {
    return (
      <button
        type="button"
        data-testid="btn-wikitree-login"
        disabled={authChecking}
        onClick={onLogin}
        title={t('wikitreeSignInTooltip')}
        aria-label={t('wikitreeSignInBtn')}
        className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 transition hover:border-emerald-400 hover:bg-emerald-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-50"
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
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          data-testid="btn-wikitree-account"
          title={t('wikitreeAccountTooltip', { id: user.userName })}
          aria-label={t('wikitreeAccountTooltip', { id: user.userName })}
          className="flex max-w-[160px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs font-semibold text-emerald-900 transition hover:border-emerald-400 hover:bg-emerald-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
        >
          <User className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
          <span className="hidden truncate font-mono sm:inline">{user.userName}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          data-testid="wikitree-account-menu"
          className="z-50 w-72 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
        >
          <div className="px-2.5 py-1.5">
            <div className="text-[10.5px] font-semibold tracking-wide text-slate-400 uppercase">
              {t('wikitreeSignedInAs')}
            </div>
            <div className="truncate font-mono text-xs font-bold text-slate-900">
              {user.userName}
            </div>
          </div>

          <DropdownMenu.Item
            data-testid="wikitree-menu-my-tree"
            disabled={loadingSource}
            onSelect={() => onOpenProfile(user.userName)}
            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-emerald-800 outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-emerald-50"
          >
            <TreePine className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
            <span>{t('wikitreeOpenMyTree')}</span>
          </DropdownMenu.Item>

          <DropdownMenu.Separator className="my-1.5 h-px bg-slate-100" />

          <div className="flex items-center justify-between gap-2 px-2.5 py-1">
            <DropdownMenu.Label className="flex items-center gap-1.5 text-[10.5px] font-bold tracking-wide text-slate-500 uppercase">
              <Users className="h-3 w-3" />
              <span>{t('wikitreeWatchlistRecentTitle')}</span>
              {watchlistTotal > 0 && (
                <span className="rounded-full bg-slate-100 px-1.5 py-0.25 text-[10px] font-semibold text-slate-600">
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
              className="cursor-pointer rounded p-1 text-slate-400 outline-none hover:bg-slate-100 hover:text-slate-700 data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-slate-100 data-[highlighted]:text-slate-700"
            >
              <RefreshCw className={`h-3 w-3 ${watchlistLoading ? 'animate-spin' : ''}`} />
            </DropdownMenu.Item>
          </div>

          {watchlistLoading && watchlist.length === 0 ? (
            <div className="flex items-center gap-2 px-2.5 py-3 text-xs text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
              <span>{t('wikitreeWatchlistLoading')}</span>
            </div>
          ) : watchlistError ? (
            <div className="px-2.5 py-2 text-xs text-red-600">{watchlistError}</div>
          ) : watchlist.length === 0 ? (
            <div className="px-2.5 py-2 text-xs text-slate-500">{t('wikitreeWatchlistEmpty')}</div>
          ) : (
            <div data-testid="wikitree-menu-watchlist" className="max-h-56 overflow-y-auto">
              {watchlist.slice(0, 12).map((item) => {
                const lifespan = formatLifespan(item, t);
                return (
                  <DropdownMenu.Item
                    key={item.name}
                    data-testid={`wikitree-watchlist-item-${item.name}`}
                    disabled={loadingSource}
                    onSelect={() => onOpenProfile(item.name)}
                    className="flex cursor-pointer flex-col gap-0.5 rounded-lg px-2.5 py-1.5 text-left outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-blue-50"
                  >
                    <span className="truncate text-xs font-semibold text-slate-800">
                      {item.displayName}
                    </span>
                    <span className="flex items-center gap-1.5 text-[10.5px] text-slate-500">
                      <span className="font-mono">{item.name}</span>
                      {lifespan && <span>· {lifespan}</span>}
                    </span>
                  </DropdownMenu.Item>
                );
              })}
            </div>
          )}

          <DropdownMenu.Separator className="my-1.5 h-px bg-slate-100" />

          <DropdownMenu.Item
            data-testid="wikitree-menu-logout"
            onSelect={onLogout}
            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none data-[highlighted]:bg-red-50 data-[highlighted]:text-red-700"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            <span>{t('wikitreeSignOutBtn')}</span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
