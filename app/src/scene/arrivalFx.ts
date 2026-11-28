/**
 * Shared by the WebGL (ArrivalAmbientOcclusion.tsx) and WebGPU (render/WebGpuPost.tsx) arrival
 * post chains: the screen-space AO blend from the export's Cycles-baked share, and the DEV probe.
 */
import type * as THREE from "three";
import { aoBlendFor } from "./bakedLighting";
import { ARRIVAL_ROOT } from "./ArrivalSquare";
import type { ArrivalMaterialStats } from "./arrivalMaterials";
import type { RenderTier } from "./renderTier";

/** Blend strength with no baked AO in the export: soft, not a dark outline. */
export const AO_BLEND = 0.8;
/** How often the AO blend re-reads the export's baked share (s). */
export const BAKE_POLL_S = 1;

export interface FxState {
  tier: RenderTier;
  /** Renderer backend; absent means WebGL (older probes). */
  backend?: "webgpu" | "webgl";
  level: number;
  fps: number;
  ao: boolean;
  bloom: boolean;
  aoBlend: number;
  /** Share of arrival meshes drawn from the Cycles bake, and materials carrying surface detail. */
  bakedFraction?: number;
  detailed?: number;
}

export function publishFx(state: FxState) {
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__nervixFx = state;
}

/** Share of the arrival export drawn from the Cycles bake, and its AO blend (polled by both chains). */
export function arrivalBake(scene: THREE.Scene) {
  const stats = scene.getObjectByName(ARRIVAL_ROOT)?.children[0]?.userData.arrivalMaterials as ArrivalMaterialStats | undefined;
  return { blend: aoBlendFor(AO_BLEND, stats?.bakedFraction ?? 0), bakedFraction: stats?.bakedFraction ?? 0, detailed: stats?.detailed ?? 0 };
}

