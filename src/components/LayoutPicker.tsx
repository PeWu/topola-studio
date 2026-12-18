import { useTranslation } from 'react-i18next';
import type { PresetLayoutId } from '../lib/layout.js';

interface Props {
  value: PresetLayoutId;
  maximized?: boolean;
  onChange: (next: PresetLayoutId) => void;
}

const PRESETS = [
  { id: 'single', labelKey: 'layoutPresetSingle' },
  { id: 'main-side', labelKey: 'layoutPresetMainSide' },
  { id: 'main-two-right', labelKey: 'layoutPresetMainTwoRight' },
] as const;

function PresetIcon({ id }: { id: PresetLayoutId }) {
  if (id === 'single') {
    return (
      <svg className="h-3.5 w-4" viewBox="0 0 16 12" fill="none" aria-hidden="true">
        <rect
          x="1"
          y="1"
          width="14"
          height="10"
          rx="1.75"
          stroke="currentColor"
          strokeWidth="1.4"
        />
      </svg>
    );
  }
  if (id === 'main-side') {
    return (
      <svg className="h-3.5 w-4" viewBox="0 0 16 12" fill="none" aria-hidden="true">
        <rect
          x="1"
          y="1"
          width="14"
          height="10"
          rx="1.75"
          stroke="currentColor"
          strokeWidth="1.4"
        />
        <line x1="10.2" y1="1.5" x2="10.2" y2="10.5" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    );
  }
  return (
    <svg className="h-3.5 w-4" viewBox="0 0 16 12" fill="none" aria-hidden="true">
      <rect x="1" y="1" width="14" height="10" rx="1.75" stroke="currentColor" strokeWidth="1.4" />
      <line x1="9.8" y1="1.5" x2="9.8" y2="10.5" stroke="currentColor" strokeWidth="1.4" />
      <line x1="9.8" y1="6" x2="14.5" y2="6" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

/** Compact top-bar segmented control for switching between preset workspace layouts. */
export function LayoutPicker({ value, maximized = false, onChange }: Props) {
  const { t } = useTranslation();

  return (
    <div
      role="group"
      aria-label={t('layoutPickerLabel')}
      data-testid="layout-picker"
      className="hidden items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100/90 p-0.5 md:inline-flex dark:border-slate-700 dark:bg-slate-800/90"
    >
      {PRESETS.map((preset) => {
        const active = value === preset.id && !maximized;
        const label = t(preset.labelKey);
        return (
          <button
            key={preset.id}
            type="button"
            data-testid={`layout-preset-${preset.id}`}
            aria-pressed={active}
            title={label}
            aria-label={label}
            onClick={() => onChange(preset.id)}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none ${
              active
                ? 'bg-white text-blue-700 shadow-2xs ring-1 ring-blue-200/80 dark:bg-slate-700 dark:text-blue-300 dark:ring-blue-500/40'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <PresetIcon id={preset.id} />
          </button>
        );
      })}
    </div>
  );
}
