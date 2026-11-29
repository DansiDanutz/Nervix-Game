// Run from app/: node --test src/render/qualityTier.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  QUALITY_TIERS, TIER_GUARD_START, TIER_SETTINGS, PROBE_S, FRAME_BUDGET_MS, MIN_FPS, DISPLAY_60HZ_MS, displayIntervalOf, frameBudgetMs, guardMinFps,
  initialTier, lowerTier, lowestTier, resolveTier, stepTierGuard, tierAfterProbe, tierSettings,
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

test("ultra on WebGPU runs GTAO, SSR, SMAA and bloom; low runs no post", () => {
  const ultra = tierSettings("ultra", "webgpu");
  assert.deepEqual({ ao: ultra.post.ao, ssr: ultra.post.ssr, aa: ultra.post.aa, bloom: ultra.post.bloom }, { ao: true, ssr: true, aa: "smaa", bloom: true });
  const low = tierSettings("low", "webgpu");
  assert.deepEqual({ ao: low.post.ao, ssr: low.post.ssr, bloom: low.post.bloom }, { ao: false, ssr: false, bloom: false });
});

test("no tier uses temporal AA: its history ghosted the animated walkers (spatial SMAA/FXAA only)", () => {
  for (const t of QUALITY_TIERS) for (const b of ["webgpu", "webgl"] as const) assert.ok(["smaa", "fxaa", "msaa", "none"].includes(tierSettings(t, b).post.aa), `${t}/${b}`);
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

test("lowestTier picks the cheaper of two tiers", () => {
  assert.equal(lowestTier("ultra", "medium"), "medium");
  assert.equal(lowestTier("low", "high"), "low");
  assert.equal(lowestTier("high", "high"), "high");
});

test("display cadence: the 25th percentile of idle frame intervals, robust to load hitches", () => {
  assert.equal(displayIntervalOf([]), DISPLAY_60HZ_MS);
  const throttled = [...Array.from({ length: 36 }, () => 33.3), 120, 250, 90, 80];
  assert.ok(Math.abs(displayIntervalOf(throttled) - 33.3) < 1e-9);
  const promotion = Array.from({ length: 40 }, (_, i) => (i % 2 ? 8.3 : 8.4));
  assert.ok(displayIntervalOf(promotion) < 8.5);
});

test("a 30 Hz rAF cap (Low Power Mode) is not GPU cost: the probe keeps the tier and the guard never sheds", () => {
  const capped = 1000 / 30;
  assert.equal(frameBudgetMs(DISPLAY_60HZ_MS), FRAME_BUDGET_MS, "60 Hz keeps the 52 fps budget");
  assert.equal(frameBudgetMs(1000 / 120), FRAME_BUDGET_MS, "faster displays never tighten it");
  const frames = Array.from({ length: 60 }, () => capped);
  assert.equal(tierAfterProbe("ultra", frames, frameBudgetMs(capped)), "ultra");
  assert.equal(tierAfterProbe("ultra", frames), "medium", "the 60 Hz budget alone would have shed two tiers");
  const slow = Array.from({ length: 30 }, () => 2 * capped);
  assert.notEqual(tierAfterProbe("ultra", slow, frameBudgetMs(capped)), "ultra", "real load at 30 Hz still steps down");
  assert.equal(guardMinFps(DISPLAY_60HZ_MS), MIN_FPS);
  let g = { ...TIER_GUARD_START, tier: "ultra" as const };
  for (let i = 0; i < 30 * 20; i++) g = stepTierGuard(g, 1 / 30, guardMinFps(capped));
  assert.equal(g.tier, "ultra");
  for (let i = 0; i < 15 * 10; i++) g = stepTierGuard(g, 1 / 15, guardMinFps(capped));
  assert.notEqual(g.tier, "ultra", "half the capped rate is still load");
});

test("hysteresis: brief dips shorter than the hold never shed a tier, and the tier never flip-flops", () => {
  let g = { ...TIER_GUARD_START, tier: "ultra" as const };
  const tiers: string[] = [];
  // 60 s of 1 s at 30 fps then 1 s at 60 fps: each dip is shorter than LOW_HOLD_S.
  for (let s = 0; s < 60; s++) {
    const dt = s % 2 ? 1 / 60 : 1 / 30;
    for (let i = 0; i < 1 / dt; i++) {
      g = stepTierGuard(g, dt);
      tiers.push(g.tier);
    }
  }
  assert.ok(tiers.every((t) => t === "ultra"), "a dip under the hold never sheds");
  // A sustained drop sheds monotonically: a rank sequence that never rises (no rebuild flashes back up).
  for (let i = 0; i < 30 * 30; i++) {
    g = stepTierGuard(g, 1 / 30);
    tiers.push(g.tier);
  }
  const rank = tiers.map((t) => QUALITY_TIERS.indexOf(t as never));
  assert.ok(rank.every((r, i) => i === 0 || r >= rank[i - 1]), "the tier only ever steps down");
  const changes = rank.filter((r, i) => i > 0 && r !== rank[i - 1]).length;
  assert.ok(changes <= QUALITY_TIERS.length - 1, `${changes} tier changes`);
});
