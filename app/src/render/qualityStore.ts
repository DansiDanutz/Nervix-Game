/**
 * The page's graphics-quality state: the active backend (from the renderer factory), the detected
 * tier (initial pick, then the start-up probe), the runtime guard's tier and the viewer's override
 * (graphicsSettings.ts, persisted in this browser). Components read it with useQuality().
 */
import { useSyncExternalStore } from "react";
import type { Backend } from "./backend";
import { createGraphicsSettingsStore, type StorageLike } from "./graphicsSettings";
import { initialTier, lowestTier, resolveTier, tierSettings, type QualityOverride, type QualityTier, type TierSettings } from "./qualityTier";

export interface QualityState {
  /** null until the first renderer exists. */
  backend: Backend | null;
  software: boolean;
  gpu: string;
  /** Why WebGPU was not used although it was picked (init failure); else undefined. */
  fallbackReason?: string;
  detected: QualityTier;
  guard: QualityTier;
  override: QualityOverride;
}

export interface Quality extends QualityState {
  tier: QualityTier;
  settings: TierSettings;
}

function browserStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export const graphicsSettingsStore = createGraphicsSettingsStore(browserStorage());

const START: QualityState = Object.freeze({ backend: null, software: false, gpu: "", detected: "high", guard: "ultra", override: graphicsSettingsStore.get() });

function derive(state: QualityState): Quality {
  const tier = resolveTier(state);
  return Object.freeze({ ...state, tier, settings: tierSettings(tier, state.backend ?? "webgl") });
}

function createQualityStore() {
  let state = derive(START);
  let listeners: readonly (() => void)[] = [];
  const publish = (next: QualityState) => {
    state = derive(next);
    for (const l of listeners) l();
  };
  graphicsSettingsStore.subscribe(() => publish({ ...state, override: graphicsSettingsStore.get() }));
  return {
    get: (): Quality => state,
    subscribe(listener: () => void) {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
    /** A renderer was created. The detected tier restarts only when the backend changes. */
    setBackend(backend: Backend, info: { software: boolean; gpu: string; fallbackReason?: string }) {
      if (state.backend === backend && state.software === info.software) return;
      publish({ ...state, backend, ...info, detected: initialTier(backend, info), guard: "ultra" });
    },
    setDetected(detected: QualityTier) {
      if (detected !== state.detected) publish({ ...state, detected });
    },
    /** The guard only ever lowers the tier; a remounted governor cannot raise it (new backend resets it). */
    setGuard(guard: QualityTier) {
      const next = lowestTier(state.guard, guard);
      if (next !== state.guard) publish({ ...state, guard: next });
    },
  };
}

export const qualityStore = createQualityStore();

export function useQuality(): Quality {
  return useSyncExternalStore(qualityStore.subscribe, qualityStore.get);
}
