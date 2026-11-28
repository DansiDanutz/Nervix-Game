/**
 * The viewer's graphics quality override ("auto" or a tier), local to this browser. Pure: storage
 * is injected and every read and write is guarded, so a private window or blocked site data only
 * means "auto" for this visit.
 *
 * No runtime imports: unit-tested with Node type stripping.
 */
import type { QualityOverride } from "./qualityTier";

export const QUALITY_OVERRIDES = Object.freeze(["auto", "ultra", "high", "medium", "low"] as const satisfies readonly QualityOverride[]);

/** A stored or chosen override; anything unknown is "auto". */
export function parseQualityOverride(raw: unknown): QualityOverride {
  return QUALITY_OVERRIDES.find((q) => q === raw) ?? "auto";
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const GRAPHICS_SETTINGS_KEY = "nervix.graphics.v1";

export function loadQualityOverride(storage: StorageLike | null): QualityOverride {
  if (!storage) return "auto";
  try {
    const raw = storage.getItem(GRAPHICS_SETTINGS_KEY);
    if (raw === null) return "auto";
    const parsed: unknown = JSON.parse(raw);
    return parseQualityOverride(parsed && typeof parsed === "object" ? (parsed as { quality?: unknown }).quality : null);
  } catch {
    return "auto";
  }
}

/** True when stored; false when storage is missing or refuses (quota, private mode). */
export function saveQualityOverride(storage: StorageLike | null, quality: QualityOverride): boolean {
  if (!storage) return false;
  try {
    storage.setItem(GRAPHICS_SETTINGS_KEY, JSON.stringify({ quality }));
    return true;
  } catch {
    return false;
  }
}

export interface GraphicsSettingsStore {
  get(): QualityOverride;
  set(quality: QualityOverride): void;
  subscribe(listener: () => void): () => void;
}

export function createGraphicsSettingsStore(storage: StorageLike | null): GraphicsSettingsStore {
  let current = loadQualityOverride(storage);
  let listeners: readonly (() => void)[] = [];
  return {
    get: () => current,
    set(quality) {
      current = parseQualityOverride(quality);
      saveQualityOverride(storage, current);
      for (const l of listeners) l();
    },
    subscribe(listener) {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
  };
}
