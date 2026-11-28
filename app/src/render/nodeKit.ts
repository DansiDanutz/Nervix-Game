/**
 * Access to the WebGPU node kit (webgpu/kit.ts). The renderer factory loads it before it creates a
 * WebGPURenderer, so every component under that renderer can read it synchronously.
 */
import type * as THREE from "three";

export type NodeKit = typeof import("./webgpu/kit");

let loaded: NodeKit | null = null;

export async function loadNodeKit(): Promise<NodeKit> {
  loaded ??= await import("./webgpu/kit");
  return loaded;
}

/** The kit; throws if called before a WebGPU renderer exists (a programming error). */
export function nodeKit(): NodeKit {
  if (!loaded) throw new Error("WebGPU node kit used before the WebGPU renderer was created");
  return loaded;
}

/** True for three's WebGPURenderer (node materials, TSL post); false for the classic WebGLRenderer. */
export function isNodeRenderer(gl: THREE.WebGLRenderer | object): boolean {
  return (gl as { isWebGPURenderer?: boolean }).isWebGPURenderer === true;
}
