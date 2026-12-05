/**
 * The page's one arrival load: started once the player enters and the slice
 * layout names the arrival GLB, storing the downloaded bytes so GLTFLoader
 * parses them directly without fetching the file a second time.
 */
import { useSyncExternalStore } from "react";
import { districtAssetUrl, type PlazaLayout } from "../scene/slice";
import { createArrivalStore, downloaded, failed, prepared, received, skipWait, started, type ArrivalLoad } from "./arrivalLoad";
import { prefetchWithProgress } from "./prefetch";
import { storePrefetchedBuffer } from "./prefetchedCache";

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
    .then((buffer) => storePrefetchedBuffer(url, buffer))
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
