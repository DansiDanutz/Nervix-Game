/**
 * Fiber's async `gl` factory: WebGPURenderer when the browser has a hardware WebGPU adapter
 * (backend.ts), else the classic WebGLRenderer, which keeps the GLSL materials and EffectComposer
 * chain. If WebGPURenderer.init() fails or lands on its WebGL2 fallback backend, the factory
 * disposes it and builds a WebGLRenderer instead.
 *
 * WebGPURenderer keeps R3F's antialias default (MSAA): venues and houses draw straight to the
 * canvas, and the arrival's post pipeline sets its own scene-pass samples (webgpu/postPipeline.ts).
 *
 * The active backend is published to the quality store and on the canvas as
 * `data-backend="webgpu|webgl"` (production-safe, read by the E2E).
 */
import * as THREE from "three";
import type { GLProps } from "@react-three/fiber";
import { backendOverride, isSoftwareGpu, pickBackend, type AdapterInfoLike, type Backend } from "./backend";
import { loadNodeKit } from "./nodeKit";
import { qualityStore } from "./qualityStore";
import { renderTier, rendererName } from "../scene/renderTier";

/** The defaults R3F hands an async gl factory (canvas, antialias, alpha, power preference). */
type FactoryDefaults = Parameters<Extract<GLProps, (defaults: never) => unknown>>[0];

interface GpuLike {
  requestAdapter(options?: { powerPreference?: string }): Promise<{ info?: Partial<AdapterInfoLike>; isFallbackAdapter?: boolean } | null>;
}

interface Detection {
  backend: Backend;
  software: boolean;
  gpu: string;
}

let detection: Promise<Detection> | null = null;

async function detect(): Promise<Detection> {
  const gpu = (navigator as Navigator & { gpu?: GpuLike }).gpu;
  const override = backendOverride(window.location.search);
  let adapter: AdapterInfoLike | null = null;
  try {
    const found = gpu ? await gpu.requestAdapter({ powerPreference: "high-performance" }) : null;
    if (found) {
      const info = found.info ?? {};
      adapter = {
        vendor: info.vendor ?? "",
        architecture: info.architecture ?? "",
        description: info.description ?? "",
        isFallbackAdapter: info.isFallbackAdapter ?? found.isFallbackAdapter ?? false,
      };
    }
  } catch {
    adapter = null;
  }
  const backend = pickBackend({ hasNavigatorGpu: !!gpu, adapter, override });
  const gpuName = adapter ? `${adapter.vendor} ${adapter.architecture}`.trim() : "";
  return { backend, software: backend === "webgpu" ? isSoftwareGpu(adapter) : false, gpu: gpuName };
}

/** Detected once per page: adapters do not change between places. */
export function detectBackend(): Promise<Detection> {
  detection ??= detect();
  return detection;
}

function tagCanvas(canvas: FactoryDefaults["canvas"], backend: Backend) {
  if ("dataset" in canvas) (canvas as HTMLCanvasElement).dataset.backend = backend;
}

function webgl(defaults: FactoryDefaults, gpu: string, fallbackReason?: string): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ ...defaults, canvas: defaults.canvas });
  tagCanvas(defaults.canvas, "webgl");
  const name = rendererName(renderer.getContext());
  qualityStore.setBackend("webgl", { software: renderTier(name) === "software", gpu: name || gpu, fallbackReason });
  return renderer;
}

async function webgpu(defaults: FactoryDefaults) {
  const kit = await loadNodeKit();
  const renderer = new kit.WebGPURenderer({ canvas: defaults.canvas as unknown as HTMLCanvasElement, antialias: defaults.antialias, alpha: defaults.alpha, powerPreference: "high-performance" });
  try {
    await renderer.init();
  } catch (error) {
    renderer.dispose();
    throw error;
  }
  if (!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) {
    renderer.dispose();
    throw new Error("WebGPURenderer fell back to its WebGL2 backend");
  }
  tagCanvas(defaults.canvas, "webgpu");
  return renderer;
}

export async function createRenderer(defaults: FactoryDefaults) {
  const found = await detectBackend();
  if (found.backend === "webgpu") {
    try {
      const renderer = await webgpu(defaults);
      qualityStore.setBackend("webgpu", { software: found.software, gpu: found.gpu });
      return renderer;
    } catch (error) {
      return webgl(defaults, found.gpu, error instanceof Error ? error.message : String(error));
    }
  }
  return webgl(defaults, found.gpu);
}
