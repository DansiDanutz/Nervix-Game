/**
 * Runs inside the Canvas and keeps the quality tier honest (qualityTier.ts):
 * - start-up probe: the first clean PROBE_S window of frames (no frame over MAX_PROBE_FRAME_S,
 *   which are loads and shader compiles) steps the detected tier down when it misses the budget;
 * - runtime guard: afterwards the smoothed frame rate may shed one tier at a time, never add one.
 *   It starts from the lower of the detected tier and the store's guard, so remounting the Canvas
 *   for a new place never undoes a step the guard already took.
 * Both budgets scale with the display cadence (displayCadence.ts): a 30 Hz rAF cap is not load.
 * Neither runs while the viewer has chosen a tier. Publishes the tier on the canvas as
 * `data-quality` (production-safe, read by the E2E) and, in DEV, on window.__nervixQuality.
 */
import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { PROBE_S, TIER_GUARD_START, frameBudgetMs, guardMinFps, lowestTier, stepTierGuard, tierAfterProbe, type TierGuard } from "./qualityTier";
import { displayInterval } from "./displayCadence";
import { qualityStore, useQuality } from "./qualityStore";
import { arrivalCompile } from "../scene/arrivalCompile";

/** Longer frames are asset uploads or shader compiles: they restart the probe window. */
const MAX_PROBE_FRAME_S = 0.1;
const MS = 1000;

interface Probe {
  done: boolean;
  elapsed: number;
  frames: number[];
}

export function QualityGovernor() {
  const quality = useQuality();
  const canvas = useThree((s) => s.gl.domElement);
  const probe = useRef<Probe>({ done: false, elapsed: 0, frames: [] });
  const guard = useRef<TierGuard>({ ...TIER_GUARD_START, tier: lowestTier(quality.detected, quality.guard) });

  useEffect(() => {
    canvas.dataset.quality = quality.tier;
    if (quality.backend) canvas.dataset.backend = quality.backend;
    if (import.meta.env.DEV) {
      const { backend, tier, detected, guard: guardTier, override, gpu, fallbackReason, settings } = quality;
      (window as unknown as Record<string, unknown>).__nervixQuality = { backend, tier, detected, guard: guardTier, override, gpu, fallbackReason, settings };
    }
  }, [canvas, quality]);

  useFrame((_, delta) => {
    if (quality.override !== "auto" || !quality.backend) return;
    // Nothing is drawn while pipelines compile (arrivalCompile.ts): those frames say nothing about
    // the tier, so the probe starts over and the guard waits.
    if (arrivalCompile.active()) {
      if (!probe.current.done) probe.current = { done: false, elapsed: 0, frames: [] };
      return;
    }
    const p = probe.current;
    if (!p.done) {
      if (delta > MAX_PROBE_FRAME_S) {
        probe.current = { done: false, elapsed: 0, frames: [] };
        return;
      }
      const next = { done: false, elapsed: p.elapsed + delta, frames: [...p.frames, delta * MS] };
      if (next.elapsed < PROBE_S) {
        probe.current = next;
        return;
      }
      const detected = tierAfterProbe(quality.detected, next.frames, frameBudgetMs(displayInterval()));
      probe.current = { done: true, elapsed: next.elapsed, frames: [] };
      guard.current = { ...TIER_GUARD_START, tier: lowestTier(detected, qualityStore.get().guard) };
      qualityStore.setDetected(detected);
      return;
    }
    guard.current = stepTierGuard(guard.current, delta, guardMinFps(displayInterval()));
    qualityStore.setGuard(guard.current.tier);
  });
  return null;
}
