/**
 * Which renderer backend draws the world: three's WebGPURenderer (node materials, TSL post) or the
 * classic WebGLRenderer (GLSL materials, EffectComposer), decided before the canvas is created.
 *
 * WebGPU needs navigator.gpu and a hardware adapter. Fallback adapters (SwiftShader) and software
 * rasterisers keep WebGL, where the arrival already has a tuned software path (renderTier.ts).
 * `?renderer=webgl|webgpu` forces a backend (tests, comparisons); a forced WebGPU still needs an
 * adapter. If WebGPURenderer.init() fails later, the factory falls back to WebGL anyway.
 *
 * No runtime imports: unit-tested with Node type stripping.
 */
export type Backend = "webgpu" | "webgl";
export const BACKENDS: readonly Backend[] = Object.freeze(["webgpu", "webgl"]);

export interface AdapterInfoLike {
  vendor: string;
  architecture: string;
  description: string;
  isFallbackAdapter: boolean;
}

export interface BackendProbe {
  hasNavigatorGpu: boolean;
  adapter: AdapterInfoLike | null;
  override: Backend | null;
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render driver|warp/i;

export function isSoftwareGpu(adapter: AdapterInfoLike | null): boolean {
  if (!adapter) return true;
  if (adapter.isFallbackAdapter) return true;
  return SOFTWARE.test(`${adapter.vendor} ${adapter.architecture} ${adapter.description}`);
}

export function pickBackend(probe: BackendProbe): Backend {
  if (probe.override === "webgl") return "webgl";
  if (!probe.hasNavigatorGpu || !probe.adapter) return "webgl";
  if (probe.override === "webgpu") return "webgpu";
  return isSoftwareGpu(probe.adapter) ? "webgl" : "webgpu";
}

/** `?renderer=webgl|webgpu` from a location.search string; null when absent or unknown. */
export function backendOverride(search: string): Backend | null {
  const value = new URLSearchParams(search).get("renderer");
  return BACKENDS.find((b) => b === value) ?? null;
}
