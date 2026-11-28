/**
 * Feeds THREE.DefaultLoadingManager into sceneAssets, keeping any handler that
 * was already set. Loaded lazily with the 3D code, so three.js stays out of the
 * shell bundle.
 */
import { DefaultLoadingManager } from "three";
import { sceneAssets } from "./sceneAssets";

let watching = false;

export function watchLoadingManager(): void {
  if (watching) return;
  watching = true;
  const m = DefaultLoadingManager;
  const { onStart, onProgress, onLoad, onError } = m;
  m.onStart = (url, loaded, total) => { sceneAssets.progress(loaded, total); onStart?.(url, loaded, total); };
  m.onProgress = (url, loaded, total) => { sceneAssets.progress(loaded, total); onProgress?.(url, loaded, total); };
  m.onLoad = () => { sceneAssets.progress(1, 1); onLoad?.(); };
  m.onError = (url) => { onError?.(url); };
}
