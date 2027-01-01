import type { ExportFormat, ExportOptions } from '@oaksjs/plugin/types';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Download, Printer } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePngScale, type PngScale } from '../lib/export-prefs.js';
import type { PaneId } from '../lib/layout.js';

const PNG_SCALES: readonly PngScale[] = [1, 2, 3];

interface Props {
  paneId: PaneId;
  supportedExports: ExportFormat[];
  exportingFormat: ExportFormat | null;
  onExport: (paneId: PaneId, format: ExportFormat, options?: ExportOptions) => void;
  includeTestIds?: boolean;
}

/** Shared export format menu items with a persisted, keyboard-accessible 1×/2×/3× resolution selector when PNG is supported. */
export function ExportMenuItems({
  paneId,
  supportedExports,
  exportingFormat,
  onExport,
  includeTestIds = false,
}: Props) {
  const { t } = useTranslation();
  const [pngScale, setPngScale] = usePngScale();
  const hasPng = supportedExports.includes('png');

  return (
    <>
      {supportedExports.map((fmt) => (
        <DropdownMenu.Item
          key={fmt}
          data-testid={includeTestIds ? `export-option-${fmt}` : undefined}
          disabled={Boolean(exportingFormat)}
          onSelect={() => onExport(paneId, fmt, fmt === 'png' ? { scale: pngScale } : undefined)}
          className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-800 outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700 dark:text-slate-200 dark:data-[highlighted]:bg-blue-950/60 dark:data-[highlighted]:text-blue-300"
        >
          <span className="flex items-center gap-2">
            {fmt === 'print-html' ? (
              <Printer className="h-3.5 w-3.5" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            {fmt === 'svg'
              ? t('exportSvg')
              : fmt === 'png'
                ? t('exportPng')
                : fmt === 'pdf'
                  ? t('exportPdf')
                  : t('exportPrint')}
          </span>
          {fmt === 'png' && (
            <span className="font-mono text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
              {pngScale}×
            </span>
          )}
        </DropdownMenu.Item>
      ))}

      {hasPng && (
        <div
          data-testid={includeTestIds ? 'export-png-scale-selector' : undefined}
          className="mt-1 flex items-center justify-between gap-2 border-t border-slate-100 px-2.5 pt-1.5 pb-1 dark:border-slate-800"
        >
          <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
            {t('exportPngScaleLabel')}
          </span>
          <DropdownMenu.RadioGroup
            value={String(pngScale)}
            onValueChange={(val) => {
              const parsed = Number(val);
              if (parsed === 1 || parsed === 2 || parsed === 3) {
                setPngScale(parsed);
              }
            }}
            aria-label={t('exportPngScaleLabel')}
            className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800"
          >
            {PNG_SCALES.map((scale) => {
              const active = pngScale === scale;
              return (
                <DropdownMenu.RadioItem
                  key={scale}
                  value={String(scale)}
                  data-testid={includeTestIds ? `export-png-scale-${scale}` : undefined}
                  onSelect={(e) => {
                    e.preventDefault();
                    setPngScale(scale);
                  }}
                  className={`cursor-pointer rounded px-2 py-1 font-mono text-xs font-bold outline-none transition data-[highlighted]:ring-2 data-[highlighted]:ring-blue-500 sm:px-1.5 sm:py-0.5 sm:text-[10px] ${
                    active
                      ? 'bg-white text-blue-700 shadow-2xs ring-1 ring-blue-200/80 dark:bg-slate-700 dark:text-blue-300 dark:ring-blue-500/40'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                  }`}
                >
                  {scale}×
                </DropdownMenu.RadioItem>
              );
            })}
          </DropdownMenu.RadioGroup>
        </div>
      )}
    </>
  );
}
