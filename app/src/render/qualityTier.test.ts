// Run from app/: node --test src/render/qualityTier.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  QUALITY_TIERS, TIER_GUARD_START, TIER_SETTINGS, PROBE_S, FRAME_BUDGET_MS, initialTier, lowerTier, resolveTier, stepTierGuard, tierAfterProbe, tierSettings,
} from "./qualityTier.ts";

const HW = { software: false };
const SW = { software: true };

test("tiers are ordered best first and each lowers cost", () => {
  assert.deepEqual(QUALITY_TIERS, ["ultra", "high", "medium", "low"]);
  for (let i = 1; i < QUALITY_TIERS.length; i++) {
    const better = TIER_SETTINGS[QUALITY_TIERS[i - 1]];
    const worse = TIER_SETTINGS[QUALITY_TIERS[i]];
    assert.ok(worse.maxDpr <= better.maxDpr);
    assert.ok(worse.shadowMapSize <= better.shadowMapSize);
    assert.ok(worse.drawDistance <= better.drawDistance);
  }
});

test("ultra on WebGPU runs GTAO, SSR, TRAA and bloom; low runs no post", () => {
  const ultra = tierSettings("ultra", "webgpu");
  assert.deepEqual({ ao: ultra.post.ao, ssr: ultra.post.ssr, aa: ultra.post.aa, bloom: ultra.post.bloom }, { ao: true, ssr: true, aa: "traa", bloom: true });
  const low = tierSettings("low", "webgpu");
  assert.deepEqual({ ao: low.post.ao, ssr: low.post.ssr, bloom: low.post.bloom }, { ao: false, ssr: false, bloom: false });
});

test("WebGL keeps its composer: no SSR or TRAA on any tier, and high matches the pre-tier pipeline", () => {
  for (const t of QUALITY_TIERS) {
    const s = tierSettings(t, "webgl");
    assert.equal(s.post.ssr, false);
    assert.notEqual(s.post.aa, "traa");
  }
  const high = tierSettings("high", "webgl");
  assert.deepEqual({ dpr: high.maxDpr, shadow: high.shadowMapSize, ao: high.post.aoSamples, bloom: high.post.bloom, far: high.drawDistance }, { dpr: 1.5, shadow: 2048, ao: 16, bloom: true, far: 1 });
});

test("initial tier: hardware WebGPU starts at ultra, hardware WebGL at high, software at low", () => {
  assert.equal(initialTier("webgpu", HW), "ultra");
  assert.equal(initialTier("webgl", HW), "high");
  assert.equal(initialTier("webgl", SW), "low");
  assert.equal(initialTier("webgpu", SW), "low");
});

test("the 2 s probe keeps the tier inside the budget and steps down once per missed budget", () => {
  const fast = Array.from({ length: 120 }, () => 16.7);
  assert.equal(tierAfterProbe("ultra", fast), "ultra");
  const slow = Array.from({ length: 60 }, () => 33);
  assert.equal(tierAfterProbe("ultra", slow), "medium");
  const verySlow = Array.from({ length: 20 }, () => 100);
  assert.equal(tierAfterProbe("high", verySlow), "low");
  assert.equal(tierAfterProbe("low", verySlow), "low");
  assert.equal(tierAfterProbe("high", []), "high", "no samples: keep");
  assert.ok(PROBE_S === 2 && FRAME_BUDGET_MS > 16.7);
});

test("the runtime guard steps down after the frame time stays over budget, never up", () => {
  let g = { ...TIER_GUARD_START, tier: "ultra" as const };
  for (let i = 0; i < 60 * 3; i++) g = stepTierGuard(g, 1 / 60);
  assert.equal(g.tier, "ultra", "60 fps holds");
  for (let i = 0; i < 30 * 4; i++) g = stepTierGuard(g, 1 / 30);
  assert.equal(g.tier, "high");
  for (let i = 0; i < 60 * 10; i++) g = stepTierGuard(g, 1 / 60);
  assert.equal(g.tier, "high", "never steps back up");
  const paused = stepTierGuard(g, 5);
  assert.equal(paused.tier, g.tier, "tab switches are ignored");
});

test("a user override pins the tier and disables automatic changes", () => {
  assert.equal(resolveTier({ override: "medium", detected: "ultra", guard: "low" }), "medium");
  assert.equal(resolveTier({ override: "auto", detected: "ultra", guard: "high" }), "high");
  assert.equal(resolveTier({ override: "auto", detected: "medium", guard: "ultra" }), "medium");
});

test("lowerTier steps one tier down and stops at low", () => {
  assert.equal(lowerTier("ultra"), "high");
  assert.equal(lowerTier("low"), "low");
});
