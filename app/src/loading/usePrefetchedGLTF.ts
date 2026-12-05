/**
 * Wrapper around drei's useGLTF that consumes bytes already downloaded by
 * startArrivalLoad / prefetchWithProgress so GLTFLoader never fetches the
 * arrival square GLB twice. Loaded only inside lazy 3D chunks.
 */
import { useEffect } from "react";
import { Cache, DefaultLoadingManager } from "three";
import { useGLTF } from "@react-three/drei";
import { clearPrefetchedBuffer, getPrefetchedBuffer, withSeededThreeCache } from "./prefetchedCache";

export function usePrefetchedGLTF(url: string) {
  const gltf = withSeededThreeCache(
    url,
    getPrefetchedBuffer(url),
    () => useGLTF(url),
    Cache,
    (u) => DefaultLoadingManager.resolveURL(u),
  );
  useEffect(() => {
    clearPrefetchedBuffer(url);
  }, [url]);
  return gltf;
}
