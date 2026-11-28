/**
 * Graphics quality tiers (Ultra, High, Medium, Low) and how one is chosen.
 *
 * - initialTier: from the backend and whether the GPU is a software rasteriser.
 * - tierAfterProbe: a 2 s frame-time probe after the world appears steps down when the median frame
 *   time misses the budget (each step is assumed ~TIER_COST_RATIO cheaper). Frame rates are capped
 *   by vsync, so a probe can only lower the tier, never raise it.
 * - stepTierGuard: afterwards, a guard steps down one tier when the smoothed rate stays under
 *   MIN_FPS for LOW_HOLD_S. It never steps back up, so it cannot oscillate.
 * - resolveTier: a user override (graphicsSettings.ts) pins the tier and disables both.
 *
 * Each tier sets the pixel ratio cap, shadow map size, post effects and draw distance. WebGL keeps
 * its EffectComposer chain (GTAO + bloom, MSAA): SSR and TRAA are WebGPU-only, and WebGL "high" is
 * exactly the pipeline the arrival had before tiers existed.
 *
 * No runtime imports: unit-tested with Node type stripping.
 */
import type { Backend } from "./backend";

export type QualityTier = "ultra" | "high" | "medium" | "low";
export type QualityOverride = "auto" | QualityTier;
export type AntiAliasing = "traa" | "fxaa" | "msaa" | "none";

export const QUALITY_TIERS: readonly QualityTier[] = Object.freeze(["ultra", "high", "medium", "low"]);

export interface PostSettings {
  ao: boolean;
  aoSamples: number;
  /** GTAO resolution relative to the frame (WebGPU). */
  aoScale: number;
  ssr: boolean;
  bloom: boolean;
  aa: AntiAliasing;
}

export interface TierSettings {
  /** Upper bound on the canvas pixel ratio (the lower bound is 1). */
  maxDpr: number;
  shadowMapSize: number;
  /** Multiplier on the place's camera far plane. */
  drawDistance: number;
  post: PostSettings;
}

const post = (p: PostSettings): PostSettings => Object.freeze(p);

export const TIER_SETTINGS: Readonly<Record<QualityTier, TierSettings>> = Object.freeze({
  ultra: Object.freeze({ maxDpr: 2, shadowMapSize: 4096, drawDistance: 1.25, post: post({ ao: true, aoSamples: 16, aoScale: 1, ssr: true, bloom: true, aa: "traa" }) }),
  high: Object.freeze({ maxDpr: 1.5, shadowMapSize: 2048, drawDistance: 1, post: post({ ao: true, aoSamples: 16, aoScale: 0.5, ssr: false, bloom: true, aa: "traa" }) }),
  medium: Object.freeze({ maxDpr: 1.25, shadowMapSize: 1024, drawDistance: 0.9, post: post({ ao: true, aoSamples: 8, aoScale: 0.5, ssr: false, bloom: true, aa: "fxaa" }) }),
  low: Object.freeze({ maxDpr: 1, shadowMapSize: 1024, drawDistance: 0.8, post: post({ ao: false, aoSamples: 0, aoScale: 0.5, ssr: false, bloom: false, aa: "none" }) }),
});

/** The tier's settings on a backend: WebGL has no SSR or TRAA and anti-aliases its composer with MSAA. */
export function tierSettings(tier: QualityTier, backend: Backend): TierSettings {
  const s = TIER_SETTINGS[tier];
  if (backend === "webgpu") return s;
  const aa: AntiAliasing = s.post.ao || s.post.bloom ? "msaa" : "none";
  return Object.freeze({ ...s, post: post({ ...s.post, ssr: false, aa }) });
}

export function lowerTier(tier: QualityTier): QualityTier {
  return QUALITY_TIERS[Math.min(QUALITY_TIERS.indexOf(tier) + 1, QUALITY_TIERS.length - 1)];
}

export function initialTier(backend: Backend, gpu: { software: boolean }): QualityTier {
  if (gpu.software) return "low";
  return backend === "webgpu" ? "ultra" : "high";
}

/** Length of the start-up frame-time probe (s). */
export const PROBE_S = 2;
/** Frame-time budget: 60 Hz with headroom for vsync jitter (~52 fps). */
export const FRAME_BUDGET_MS = 1000 / 52;
/** Assumed frame-cost ratio between neighbouring tiers. */
export const TIER_COST_RATIO = 1.35;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** The tier after the start-up probe of frame times (ms). Never higher than `tier`. */
export function tierAfterProbe(tier: QualityTier, frameTimesMs: readonly number[]): QualityTier {
  if (!frameTimesMs.length) return tier;
  const ratio = median(frameTimesMs) / FRAME_BUDGET_MS;
  if (ratio <= 1) return tier;
  const steps = Math.ceil(Math.log(ratio) / Math.log(TIER_COST_RATIO));
  const index = Math.min(QUALITY_TIERS.indexOf(tier) + steps, QUALITY_TIERS.length - 1);
  return QUALITY_TIERS[index];
}

/** Frame-rate floor below which the runtime guard sheds a tier. */
export const MIN_FPS = 50;
/** Ignore the first seconds: shader compilation and asset upload hitch. */
export const WARMUP_S = 3;
/** The smoothed rate must stay low this long before a step down. */
export const LOW_HOLD_S = 2;
const EMA_TAU_S = 0.5;
/** Longer frames are tab switches or debugger pauses, not load. */
const MAX_DT_S = 0.25;

export interface TierGuard {
  tier: QualityTier;
  elapsed: number;
  fps: number;
  lowFor: number;
}

export const TIER_GUARD_START: Readonly<TierGuard> = Object.freeze({ tier: "ultra", elapsed: 0, fps: 60, lowFor: 0 });

/** Advance the guard by one frame of `dt` seconds; returns a new state. */
export function stepTierGuard(g: TierGuard, dt: number): TierGuard {
  if (!(dt > 0) || dt > MAX_DT_S) return { ...g, lowFor: 0 };
  const elapsed = g.elapsed + dt;
  const k = 1 - Math.exp(-dt / EMA_TAU_S);
  const fps = g.fps + (1 / dt - g.fps) * k;
  if (elapsed < WARMUP_S) return { ...g, elapsed, fps };
  const lowFor = fps < MIN_FPS ? g.lowFor + dt : 0;
  if (lowFor >= LOW_HOLD_S && g.tier !== "low") return { tier: lowerTier(g.tier), elapsed: WARMUP_S - LOW_HOLD_S, fps: MIN_FPS, lowFor: 0 };
  return { tier: g.tier, elapsed, fps, lowFor };
}

/** The tier in use: the override when the viewer set one, else the lower of detection and guard. */
export function resolveTier(s: { override: QualityOverride; detected: QualityTier; guard: QualityTier }): QualityTier {
  if (s.override !== "auto") return s.override;
  return QUALITY_TIERS[Math.max(QUALITY_TIERS.indexOf(s.detected), QUALITY_TIERS.indexOf(s.guard))];
}
