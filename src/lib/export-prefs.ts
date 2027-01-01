import { useSyncExternalStore } from 'react';

export type PngScale = 1 | 2 | 3;

const PNG_SCALE_STORAGE_KEY = 'topola-studio:png-scale:v1';
const DEFAULT_PNG_SCALE: PngScale = 2;

const listeners = new Set<() => void>();
let cachedScale: PngScale | null = null;

function isValidPngScale(val: unknown): val is PngScale {
  return val === 1 || val === 2 || val === 3;
}

export function loadPngScale(): PngScale {
  if (cachedScale !== null) return cachedScale;
  if (typeof window === 'undefined') return DEFAULT_PNG_SCALE;
  try {
    const raw = window.localStorage.getItem(PNG_SCALE_STORAGE_KEY);
    const parsed = raw ? Number(raw) : NaN;
    if (isValidPngScale(parsed)) {
      cachedScale = parsed;
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  cachedScale = DEFAULT_PNG_SCALE;
  return DEFAULT_PNG_SCALE;
}

export function setPngScale(next: PngScale): void {
  if (!isValidPngScale(next)) return;
  cachedScale = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PNG_SCALE_STORAGE_KEY, String(next));
    } catch {
      // ignore storage errors
    }
  }
  for (const listener of listeners) {
    listener();
  }
}

/** Resets in-memory cache (for tests). */
export function resetPngScaleCache(): void {
  cachedScale = null;
}

function subscribePngScale(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

/** React hook returning the persisted PNG export resolution scale (`1 | 2 | 3`) synchronized across menus. */
export function usePngScale(): [PngScale, (next: PngScale) => void] {
  const scale = useSyncExternalStore(subscribePngScale, loadPngScale, () => DEFAULT_PNG_SCALE);
  return [scale, setPngScale];
}
