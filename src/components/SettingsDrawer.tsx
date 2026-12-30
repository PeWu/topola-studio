import type { SettingsField, SettingsSchema, SettingsValues } from '@oaksjs/plugin/types';
import { Minus, Plus, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPaneBadgeStyle } from '../lib/layout.js';
import { countModifiedSettings } from './QuickSettingsBar.js';

interface Props {
  open: boolean;
  onClose: () => void;
  schema: SettingsSchema | null;
  values: SettingsValues;
  /** Optional target-pane badge shown in multi-pane mode. */
  paneBadge?: { slotNumber: number; title: string } | null;
  /** When true, keep the drawer as an overlay until `2xl` so multi-pane layouts aren't crushed at `1280px`. */
  isMultiPane?: boolean;
  onChange: (next: SettingsValues) => void;
  onResetDefaults: () => void;
}

function roundToStep(value: number, step: number): number {
  const stepStr = String(step);
  const dot = stepStr.indexOf('.');
  if (dot === -1) return value;
  const decimals = stepStr.length - dot - 1;
  return Number(value.toFixed(decimals));
}

function NumberStepperField({
  field,
  value,
  isModified,
  onReset,
  onUpdate,
}: {
  field: Extract<SettingsField, { type: 'number' }>;
  value: number;
  isModified: boolean;
  onReset: () => void;
  onUpdate: (n: number) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string>(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const inputId = `setting-field-${field.key}`;
  const step = field.step ?? 1;
  const clamp = (n: number) => {
    let out = roundToStep(n, step);
    if (field.min !== undefined) out = Math.max(field.min, out);
    if (field.max !== undefined) out = Math.min(field.max, out);
    return out;
  };
  const canDec = field.min === undefined || value > field.min;
  const canInc = field.max === undefined || value < field.max;

  return (
    <div className="space-y-1.5 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <label
            htmlFor={inputId}
            className="text-xs font-semibold text-slate-800 dark:text-slate-100"
          >
            {field.label}
          </label>
          {isModified && (
            <button
              type="button"
              data-testid={`setting-reset-${field.key}`}
              onClick={onReset}
              title={t('resetDefaultsBtn')}
              aria-label={`${t('resetDefaultsBtn')}: ${field.label}`}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-blue-600 transition hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-4 sm:w-4 dark:text-blue-400 dark:hover:bg-blue-950/60"
            >
              <RotateCcw className="h-3 w-3 sm:h-2.5 sm:w-2.5" />
            </button>
          )}
        </div>
        {field.min !== undefined && field.max !== undefined && (
          <span className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
            {field.min}–{field.max}
          </span>
        )}
      </div>
      {field.description && (
        <div className="text-[11px] text-slate-500 dark:text-slate-400">{field.description}</div>
      )}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={!canDec}
          aria-label={`${field.label} −`}
          onClick={() => onUpdate(clamp(value - step))}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-40 sm:h-8 sm:w-8 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <Minus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
        </button>
        <input
          id={inputId}
          type="number"
          inputMode={Number.isInteger(step) ? 'numeric' : 'decimal'}
          value={draft}
          min={field.min}
          max={field.max}
          step={step}
          onChange={(e) => {
            const raw = e.target.value;
            setDraft(raw);
            if (raw.trim() === '') return;
            const n = Number(raw);
            if (Number.isFinite(n) && n === clamp(n)) {
              onUpdate(n);
            }
          }}
          onBlur={() => {
            const n = Number(draft);
            if (draft.trim() === '' || !Number.isFinite(n)) {
              setDraft(String(value));
            } else {
              const clamped = clamp(n);
              setDraft(String(clamped));
              if (clamped !== value) onUpdate(clamped);
            }
          }}
          className="h-10 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-center font-mono text-base font-semibold text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none sm:h-8 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        />
        <button
          type="button"
          disabled={!canInc}
          aria-label={`${field.label} +`}
          onClick={() => onUpdate(clamp(value + step))}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:opacity-40 sm:h-8 sm:w-8 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
        </button>
      </div>
    </div>
  );
}

/** Slide-over panel rendering all declarative settings sections and controls for the active visualization plugin. */
export function SettingsDrawer({
  open,
  onClose,
  schema,
  values,
  paneBadge,
  isMultiPane = false,
  onChange,
  onResetDefaults,
}: Props) {
  const { t } = useTranslation();
  const drawerRef = useRef<HTMLElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const dockedBreakpointPx = isMultiPane ? 1536 : 1280;
  const [isOverlay, setIsOverlay] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < dockedBreakpointPx : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(`(max-width: ${dockedBreakpointPx - 1}px)`);
    const update = () => setIsOverlay(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [dockedBreakpointPx]);

  // Move focus into the drawer on open and restore focus to the previous trigger on close
  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    return () => {
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [open]);

  // Escape closes drawer; Tab focus-trap when rendered as an overlay below the docked breakpoint
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !document.querySelector(
          '[role="dialog"]:not([data-testid="settings-drawer"]), [role="menu"]',
        )
      ) {
        onClose();
        return;
      }
      if (e.key === 'Tab' && window.innerWidth < dockedBreakpointPx && drawerRef.current) {
        const focusables = Array.from(
          drawerRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || active === first || !drawerRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !drawerRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, isMultiPane]);

  if (!open) return null;

  const modifiedCount = countModifiedSettings(schema, values);

  const updateField = (key: string, val: boolean | number | string) => {
    onChange({ ...values, [key]: val });
  };

  const renderField = (field: SettingsField) => {
    const current = values[field.key] ?? field.default;
    const isModified = values[field.key] !== undefined && values[field.key] !== field.default;
    const fieldId = `setting-field-${field.key}`;
    const resetFieldBtn = isModified ? (
      <button
        type="button"
        data-testid={`setting-reset-${field.key}`}
        onClick={() => updateField(field.key, field.default)}
        title={t('resetDefaultsBtn')}
        aria-label={`${t('resetDefaultsBtn')}: ${field.label}`}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-blue-600 transition hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-4 sm:w-4 dark:text-blue-400 dark:hover:bg-blue-950/60"
      >
        <RotateCcw className="h-3 w-3 sm:h-2.5 sm:w-2.5" />
      </button>
    ) : null;

    switch (field.type) {
      case 'boolean': {
        const checked = Boolean(current);
        return (
          <div key={field.key} className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <label htmlFor={fieldId} className="cursor-pointer">
                  {field.label}
                </label>
                {resetFieldBtn}
              </div>
              {field.description && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {field.description}
                </div>
              )}
            </div>
            <button
              id={fieldId}
              type="button"
              role="switch"
              aria-checked={checked}
              data-testid={`setting-toggle-${field.key}`}
              onClick={() => updateField(field.key, !checked)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-5 sm:w-9 ${
                checked ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition sm:h-3.5 sm:w-3.5 ${
                  checked ? 'translate-x-5.5 sm:translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        );
      }

      case 'select': {
        if (field.options.length <= 5) {
          const labelId = `${fieldId}-label`;
          return (
            <div key={field.key} className="space-y-1.5 py-2.5">
              <div
                id={labelId}
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
              >
                <span>{field.label}</span>
                {resetFieldBtn}
              </div>
              {field.description && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {field.description}
                </div>
              )}
              <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-1.5">
                {field.options.map((opt) => {
                  const active = String(current) === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      data-testid={`setting-opt-${field.key}-${opt.value}`}
                      onClick={() => updateField(field.key, opt.value)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none ${
                        active
                          ? 'border-blue-500 bg-blue-50 text-blue-800 ring-1 ring-blue-500/20 dark:bg-blue-950/60 dark:text-blue-200'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500'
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

        return (
          <div key={field.key} className="space-y-1 py-2.5">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor={fieldId}
                className="block text-xs font-semibold text-slate-800 dark:text-slate-100"
              >
                {field.label}
              </label>
              {resetFieldBtn}
            </div>
            {field.description && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {field.description}
              </div>
            )}
            <select
              id={fieldId}
              value={String(current)}
              onChange={(e) => updateField(field.key, e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-base text-slate-900 focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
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

      case 'number': {
        const parsedNum = Number(current);
        const safeVal = Number.isFinite(parsedNum) ? parsedNum : field.default;
        return (
          <NumberStepperField
            key={field.key}
            field={field}
            value={safeVal}
            isModified={isModified}
            onReset={() => updateField(field.key, field.default)}
            onUpdate={(n) => updateField(field.key, n)}
          />
        );
      }

      case 'color':
        return (
          <div key={field.key} className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <label htmlFor={fieldId} className="cursor-pointer">
                  {field.label}
                </label>
                {resetFieldBtn}
              </div>
              {field.description && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {field.description}
                </div>
              )}
            </div>
            <input
              id={fieldId}
              type="color"
              value={String(current)}
              onChange={(e) => updateField(field.key, e.target.value)}
              className="h-8 w-12 shrink-0 cursor-pointer rounded border border-slate-300 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none dark:border-slate-700"
            />
          </div>
        );

      case 'string':
        return (
          <div key={field.key} className="space-y-1 py-2.5">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor={fieldId}
                className="block text-xs font-semibold text-slate-800 dark:text-slate-100"
              >
                {field.label}
              </label>
              {resetFieldBtn}
            </div>
            {field.description && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {field.description}
              </div>
            )}
            <input
              id={fieldId}
              type="text"
              value={String(current)}
              placeholder={field.placeholder}
              onChange={(e) => updateField(field.key, e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-base text-slate-900 focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        );
    }
  };

  const badgeStyle = paneBadge ? getPaneBadgeStyle(paneBadge.slotNumber) : null;

  return (
    <>
      {/* Backdrop overlay so the drawer never crushes narrow/multi-pane canvases */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`absolute inset-0 z-30 bg-slate-900/35 sm:bg-slate-900/20 ${isMultiPane ? '2xl:hidden' : 'xl:hidden'}`}
      />
      <aside
        ref={drawerRef}
        role={isOverlay ? 'dialog' : undefined}
        aria-modal={isOverlay ? true : undefined}
        aria-label={t('settingsDrawerTitle')}
        data-testid="settings-drawer"
        className={`absolute inset-x-0 top-auto bottom-0 z-40 flex max-h-[82%] shrink-0 flex-col rounded-t-2xl border-t border-slate-200 bg-white shadow-xl sm:inset-y-0 sm:right-0 sm:left-auto sm:max-h-none sm:w-[min(320px,90vw)] sm:rounded-none sm:border-t-0 sm:border-l dark:border-slate-800 dark:bg-slate-900 ${
          isMultiPane
            ? '2xl:static 2xl:z-auto 2xl:h-full 2xl:w-80 2xl:shadow-none'
            : 'xl:static xl:z-auto xl:h-full xl:w-80 xl:shadow-none'
        }`}
      >
        <div
          aria-hidden="true"
          className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-slate-300 sm:hidden dark:bg-slate-700"
        />
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 sm:py-3 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
              {t('settingsDrawerTitle')}
            </h2>
            {paneBadge && badgeStyle && (
              <div className="mt-1 flex items-center gap-1.5">
                <span
                  className={`inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded px-1 text-[9.5px] font-bold ${badgeStyle.badgeBg} ${badgeStyle.badgeText}`}
                >
                  {paneBadge.slotNumber}
                </span>
                <span className="truncate text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  {paneBadge.title}
                </span>
              </div>
            )}
          </div>
          <div className="flex max-w-[60%] shrink-0 items-center gap-1">
            {modifiedCount > 0 && (
              <button
                type="button"
                data-testid="btn-reset-settings"
                onClick={onResetDefaults}
                title={t('resetDefaultsBtn')}
                aria-label={t('resetDefaultsBtn')}
                className="inline-flex h-9 w-9 max-w-full min-w-0 items-center justify-center gap-1 rounded-md text-[11px] font-semibold text-blue-700 hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-auto sm:w-auto sm:px-2 sm:py-1 dark:text-blue-400 dark:hover:bg-blue-950/60"
              >
                <RotateCcw className="h-4 w-4 shrink-0 sm:h-3 sm:w-3" />
                <span className="hidden max-w-[130px] truncate sm:inline">
                  {t('resetDefaultsBtn')}
                </span>
              </button>
            )}
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label={t('closeSettingsLabel')}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:h-7 sm:w-7 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {!schema || schema.sections.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('noPluginSettings')}</p>
          ) : (
            schema.sections.map((sec) => (
              <section key={sec.id} className="space-y-1">
                <h3 className="text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  {sec.title}
                </h3>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sec.fields.map((f) => renderField(f))}
                </div>
              </section>
            ))
          )}
        </div>
      </aside>
    </>
  );
}
