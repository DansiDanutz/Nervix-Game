/**
 * The page's one arrival load: started as soon as the slice layout names the
 * arrival GLB (even while the sign-in gate is open), so the square is often
 * ready before the player enters.
 */
import { useSyncExternalStore } from "react";
import { districtAssetUrl, type PlazaLayout } from "../scene/slice";
import { createArrivalStore, downloaded, failed, prepared, received, skipWait, started, type ArrivalLoad } from "./arrivalLoad";
import { prefetchWithProgress } from "./prefetch";

export const arrivalStore = createArrivalStore();

/** Same URL as scene/ArrivalSquare.tsx arrivalUrl (not imported: that module pulls three.js into the shell). */
export const arrivalGlbUrl = (base: string, plaza: PlazaLayout) => districtAssetUrl(base, plaza.glb);

let startedUrl: string | null = null;

/** Downloads the arrival GLB once per page. A failed download still hands over to the scene, whose boundary reports it. */
export function startArrivalLoad(url: string): void {
  if (startedUrl === url) return;
  startedUrl = url;
  arrivalStore.update(started);
  prefetchWithProgress(url, (loaded, total) => arrivalStore.update((s) => received(s, loaded, total)))
    .catch(() => undefined)
    .finally(() => arrivalStore.update(downloaded));
}

export const markArrivalPrepared = () => arrivalStore.update(prepared);
export const markArrivalFailed = () => arrivalStore.update(failed);

export const useArrivalLoad = (): ArrivalLoad => useSyncExternalStore(arrivalStore.subscribe, arrivalStore.get);

/** "Enter now": the scene mounts at once and the overlay shrinks to a status line while the download goes on. */
export const skipArrivalWait = () => arrivalStore.update(skipWait);

/**
 * The scene may mount once the download is over (mounting earlier would start a
 * second download), or at once when the player chose to enter early.
 */
export const downloadSettled = (load: ArrivalLoad) => load.skipped || (load.phase !== "idle" && load.phase !== "downloading");
