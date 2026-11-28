/**
 * Whether three.js still has assets in flight (every GLTF, texture and HDR the
 * scene requests goes through THREE.DefaultLoadingManager, fed in by
 * watchLoadingManager.ts). The arrival overlay waits for idle so it never lifts
 * onto a half-loaded district. Pure apart from the module store; no three import.
 */
import { useSyncExternalStore } from "react";

export interface SceneAssets {
  idle: () => boolean;
  /** From the manager's onStart/onProgress/onLoad/onError: items finished so far of items requested. */
  progress: (loaded: number, total: number) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createSceneAssets(): SceneAssets {
  let idle = true;
  let listeners: ReadonlyArray<() => void> = [];
  return Object.freeze({
    idle: () => idle,
    progress: (loaded: number, total: number) => {
      const next = loaded >= total;
      if (next === idle) return;
      idle = next;
      for (const l of listeners) l();
    },
    subscribe: (listener: () => void) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
  });
}

export const sceneAssets = createSceneAssets();

export const useSceneAssetsIdle = (): boolean => useSyncExternalStore(sceneAssets.subscribe, sceneAssets.idle);
