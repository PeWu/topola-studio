import type { SettingsField, SettingsSchema, SettingsValues } from '@oaksjs/plugin/types';
import { ChevronLeft, ChevronRight, Minus, Plus, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPaneBadgeStyle } from '../lib/layout.js';

interface Props {
  schema: SettingsSchema | null;
  values: SettingsValues;
  drawerOpen: boolean;
  /** Optional focused-pane badge shown when >1 pane is open. */
  paneBadge?: { slotNumber: number; title: string } | null;
  onChange: (next: SettingsValues) => void;
  onResetDefaults: () => void;
  onToggleDrawer: () => void;
}

/** Counts how many fields in `schema` currently differ from their default values. */
export function countModifiedSettings(
  schema: SettingsSchema | null,
  values: SettingsValues,
): number {
  if (!schema) return 0;
  let count = 0;
  for (const sec of schema.sections) {
    for (const f of sec.fields) {
      if (values[f.key] !== undefined && values[f.key] !== f.default) {
        count++;
      }
    }
  }
  return count;
}

/** Extracts a map of field keys to their default values from a plugin `SettingsSchema`. */
export function extractSchemaDefaults(schema: SettingsSchema | null): SettingsValues {
  const defaults: SettingsValues = {};
  if (!schema) return defaults;
  for (const sec of schema.sections) {
    for (const f of sec.fields) {
      defaults[f.key] = f.default;
    }
  }
  return defaults;
}

/**
 * Compact, schema-driven contextual quick-configuration bar rendered directly above the
 * visualization canvas so users immediately see that they can customize the active
 * visualization and can tweak primary controls in 1 click without hunting for a drawer.
 */
export function QuickSettingsBar({
  schema,
  values,
  drawerOpen,
  paneBadge,
  onChange,
  onResetDefaults,
  onToggleDrawer,
}: Props) {
  const { t } = useTranslation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollCue = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    updateScrollCue();
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateScrollCue);
    ro.observe(el);
    return () => ro.disconnect();
  }, [updateScrollCue, schema, paneBadge?.slotNumber, paneBadge?.title]);

  if (!schema) return null;

  const allFields = schema.sections.flatMap((sec) => sec.fields);
  if (allFields.length === 0) return null;

  // Surface up to 4 inline-renderable controls directly above the canvas;
  // string fields stay in SettingsDrawer and are counted accurately in hiddenCount.
  const inlineCandidates = allFields.filter((f) => f.type !== 'string');
  const quickFields = inlineCandidates.slice(0, 4);
  const hiddenCount = Math.max(0, allFields.length - quickFields.length);
  const hasDescriptions = allFields.some((f) => Boolean(f.description));
  const showDrawerBtn = hiddenCount > 0 || hasDescriptions;
  const modifiedCount = countModifiedSettings(schema, values);

  const updateField = (key: string, val: boolean | number | string) => {
    onChange({ ...values, [key]: val });
  };

  const renderQuickControl = (field: SettingsField, idx: number) => {
    const current = values[field.key] ?? field.default;

    // Select with <= 5 options: first select becomes 1-click segmented pills; subsequent short selects become compact pill group or select
    if (field.type === 'select') {
      const usePills = field.options.length <= 5 && (idx === 0 || field.options.length <= 3);
      if (usePills) {
        return (
          <div
            key={field.key}
            role="group"
            aria-label={field.label}
            title={field.description ?? field.label}
            data-testid={`quick-setting-${field.key}`}
            className="flex items-center gap-1"
          >
            <span
              title={field.description ?? field.label}
              className="max-w-[110px] truncate text-[11px] font-semibold whitespace-nowrap text-slate-500 xl:max-w-[136px] dark:text-slate-400"
            >
              {field.label}
            </span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100/90 p-0.5 dark:border-slate-700 dark:bg-slate-800/90">
              {field.options.map((opt) => {
                const active = String(current) === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    data-testid={`quick-opt-${field.key}-${opt.value}`}
                    onClick={() => updateField(field.key, opt.value)}
                    className={`rounded-md px-2 py-1.5 text-xs font-semibold whitespace-nowrap transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:px-1.5 sm:py-1 ${
                      active
                        ? 'bg-white text-blue-700 shadow-2xs ring-1 ring-blue-200/80 dark:bg-slate-700 dark:text-blue-300 dark:ring-blue-500/40'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        );
      }

      const selectId = `quick-select-${field.key}`;
      return (
        <div
          key={field.key}
          title={field.description ?? field.label}
          data-testid={`quick-setting-${field.key}`}
          className="flex items-center gap-1"
        >
          <label
            htmlFor={selectId}
            title={field.description ?? field.label}
            className="max-w-[110px] truncate text-[11px] font-semibold whitespace-nowrap text-slate-500 xl:max-w-[136px] dark:text-slate-400"
          >
            {field.label}
          </label>
          <select
            id={selectId}
            value={String(current)}
            onChange={(e) => updateField(field.key, e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-base font-semibold text-slate-800 hover:border-slate-300 focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus:outline-none sm:px-1.5 sm:text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-slate-600"
          >
            {field.options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      );
    }

    if (field.type === 'number') {
      const parsedNum = Number(current);
      const numVal = Number.isFinite(parsedNum) ? parsedNum : field.default;
      const step = field.step ?? 1;
      const roundToStep = (val: number) => {
        const s = String(step);
        const dot = s.indexOf('.');
        return dot === -1 ? val : Number(val.toFixed(s.length - dot - 1));
      };
      const canDec = field.min === undefined || numVal > field.min;
      const canInc = field.max === undefined || numVal < field.max;
      return (
        <div
          key={field.key}
          role="group"
          aria-label={field.label}
          title={field.description ?? field.label}
          data-testid={`quick-setting-${field.key}`}
          className="flex items-center gap-1"
        >
          <span
            title={field.description ?? field.label}
            className="max-w-[110px] truncate text-[11px] font-semibold whitespace-nowrap text-slate-500 xl:max-w-[136px] dark:text-slate-400"
          >
            {field.label}
          </span>
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              disabled={!canDec}
              aria-label={`${field.label} −`}
              data-testid={`quick-dec-${field.key}`}
              onClick={() => {
                const stepped = roundToStep(numVal - step);
                const next = field.min !== undefined ? Math.max(field.min, stepped) : stepped;
                updateField(field.key, next);
              }}
              className="flex h-7 w-7 items-center justify-center text-slate-600 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-35 sm:h-6 sm:w-6 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <Minus className="h-3 w-3" />
            </button>
            <span
              data-testid={`quick-val-${field.key}`}
              aria-live="polite"
              className="min-w-[20px] px-0.5 text-center font-mono text-xs font-bold text-slate-800 dark:text-slate-100"
            >
              {numVal}
            </span>
            <button
              type="button"
              disabled={!canInc}
              aria-label={`${field.label} +`}
              data-testid={`quick-inc-${field.key}`}
              onClick={() => {
                const stepped = roundToStep(numVal + step);
                const next = field.max !== undefined ? Math.min(field.max, stepped) : stepped;
                updateField(field.key, next);
              }}
              className="flex h-7 w-7 items-center justify-center text-slate-600 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-35 sm:h-6 sm:w-6 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
        </div>
      );
    }

    if (field.type === 'boolean') {
      const checked = Boolean(current);
      return (
        <button
          key={field.key}
          type="button"
          role="switch"
          aria-checked={checked}
          title={field.description ?? field.label}
          data-testid={`quick-toggle-${field.key}`}
          onClick={() => updateField(field.key, !checked)}
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-semibold whitespace-nowrap transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:py-1 ${
            checked
              ? 'border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-200'
              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-slate-100'
          }`}
        >
          <span
            className={`h-2 w-2 shrink-0 rounded-full transition ${
              checked ? 'bg-blue-600 dark:bg-blue-400' : 'bg-slate-300 dark:bg-slate-600'
            }`}
          />
          <span className="max-w-[150px] truncate">{field.label}</span>
        </button>
      );
    }

    if (field.type === 'color') {
      const colorId = `quick-color-${field.key}`;
      return (
        <div
          key={field.key}
          title={field.description ?? field.label}
          data-testid={`quick-setting-${field.key}`}
          className="flex items-center gap-1.5"
        >
          <label
            htmlFor={colorId}
            title={field.description ?? field.label}
            className="max-w-[110px] truncate text-[11px] font-semibold whitespace-nowrap text-slate-500 xl:max-w-[136px] dark:text-slate-400"
          >
            {field.label}
          </label>
          <input
            id={colorId}
            type="color"
            value={String(current)}
            onChange={(e) => updateField(field.key, e.target.value)}
            className="h-6 w-8 cursor-pointer rounded border border-slate-300 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:border-slate-700"
          />
        </div>
      );
    }

    return null;
  };

  return (
    <div
      data-testid="quick-settings-bar"
      className="flex min-h-[40px] shrink-0 items-center justify-between gap-1.5 border-b border-slate-200 bg-white/95 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] py-1 sm:min-h-[42px] sm:py-1.5 dark:border-slate-800 dark:bg-slate-900/95"
    >
      <div className="relative min-w-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={updateScrollCue}
          className="no-scrollbar sm:rail-scroll flex min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto"
        >
          {paneBadge && (
            <div
              data-testid="quick-settings-pane-badge"
              aria-label={t('exportPaneHeader', {
                number: paneBadge.slotNumber,
                title: paneBadge.title,
              })}
              title={t('exportPaneHeader', {
                number: paneBadge.slotNumber,
                title: paneBadge.title,
              })}
              className="inline-flex shrink-0 items-center gap-1.5 border-r border-slate-200 pr-2 dark:border-slate-700"
            >
              <span
                className={`inline-flex h-4.5 min-w-4.5 items-center justify-center rounded px-1 text-[10px] font-bold ${getPaneBadgeStyle(paneBadge.slotNumber).badgeBg} ${getPaneBadgeStyle(paneBadge.slotNumber).badgeText}`}
              >
                {paneBadge.slotNumber}
              </span>
              <span
                data-testid="quick-settings-pane-title"
                className="hidden max-w-[140px] truncate text-[11px] font-semibold text-slate-600 md:inline dark:text-slate-300"
              >
                {paneBadge.title}
              </span>
            </div>
          )}
          {quickFields.map((field, idx) => (
            <div key={field.key} className="shrink-0">
              {renderQuickControl(field, idx)}
            </div>
          ))}
        </div>
        {canScrollLeft && (
          <div className="pointer-events-none absolute top-0 bottom-0 left-0 flex items-center justify-start bg-gradient-to-r from-white via-white/85 to-transparent pr-5 dark:from-slate-900 dark:via-slate-900/85">
            <button
              type="button"
              data-testid="btn-quick-scroll-left"
              title={t('quickScrollPrev')}
              aria-label={t('quickScrollPrev')}
              onClick={() => {
                scrollRef.current?.scrollBy({ left: -160, behavior: 'smooth' });
              }}
              className="pointer-events-auto inline-flex h-8 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-6 sm:w-5 [@media(hover:none)]:hidden dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {canScrollRight && (
          <div className="pointer-events-none absolute top-0 right-0 bottom-0 flex items-center justify-end bg-gradient-to-l from-white via-white/85 to-transparent pl-5 dark:from-slate-900 dark:via-slate-900/85">
            <button
              type="button"
              data-testid="btn-quick-scroll-right"
              title={t('quickScrollMore')}
              aria-label={t('quickScrollMore')}
              onClick={() => {
                scrollRef.current?.scrollBy({ left: 160, behavior: 'smooth' });
              }}
              className="pointer-events-auto inline-flex h-8 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-6 sm:w-5 [@media(hover:none)]:hidden dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {(modifiedCount > 0 || showDrawerBtn) && (
        <div className="flex shrink-0 items-center gap-1.5">
          {modifiedCount > 0 && (
            <button
              type="button"
              data-testid="btn-quick-reset"
              onClick={onResetDefaults}
              title={t('resetDefaultsBtn')}
              aria-label={t('resetDefaultsBtn')}
              className="inline-flex h-8 w-8 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-auto sm:w-auto sm:px-2 sm:py-1 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-700 dark:hover:text-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
              <span className="hidden xl:inline">{t('resetDefaultsBtn')}</span>
            </button>
          )}

          {showDrawerBtn && (
            <button
              type="button"
              data-testid="btn-quick-customize"
              aria-expanded={drawerOpen}
              aria-label={t('quickOptionsAllBtn')}
              title={
                hiddenCount > 0
                  ? t('quickHiddenCountTitle', { count: hiddenCount })
                  : t('quickOptionsAllBtn')
              }
              onClick={onToggleDrawer}
              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-semibold whitespace-nowrap transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-auto sm:py-1 ${
                drawerOpen
                  ? 'border-blue-400 bg-blue-50 text-blue-700 dark:border-blue-600 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500 dark:hover:text-blue-300'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('quickOptionsAllBtn')}</span>
              {hiddenCount > 0 && modifiedCount === 0 && (
                <span
                  data-testid="quick-hidden-count-badge"
                  className="rounded-full bg-slate-200/80 px-1.5 py-0.2 text-[10px] font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                >
                  +{hiddenCount}
                </span>
              )}
              {modifiedCount > 0 && (
                <span
                  data-testid="quick-modified-badge"
                  className="rounded-full bg-blue-600 px-1.5 py-0.2 text-[10px] font-bold text-white"
                >
                  {modifiedCount}
                </span>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
