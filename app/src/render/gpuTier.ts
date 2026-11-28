/**
 * GPU vs software tier (scene/renderTier.ts) for either backend: WebGL reads the renderer string,
 * WebGPU the adapter the factory picked (software adapters never get a WebGPU renderer, see
 * backend.ts, so this is "gpu" there unless forced).
 */
import type * as THREE from "three";
import { renderTier, rendererName, type RenderTier } from "../scene/renderTier";
import { isNodeRenderer } from "./nodeKit";
import { qualityStore } from "./qualityStore";

export function gpuTierOf(gl: THREE.WebGLRenderer): RenderTier {
  if (isNodeRenderer(gl)) return qualityStore.get().software ? "software" : "gpu";
  return renderTier(rendererName(gl.getContext()));
}
