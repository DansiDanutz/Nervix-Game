// Run from app/: node --test e2e/firstFrameBaseline.test.ts
// The committed first-frame baselines (baselines/first-frame.json) keep their promises: the A01
// floors are never lowered, and the clarity floors reject the recorded regressions (controls) while
// passing the accepted frame they were recorded from.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clarityFailures, type ClarityBaseline, type ClarityMetrics } from "../src/quality/clarityMetrics.ts";

type Control = { readonly why: string; readonly metrics: ClarityMetrics };
type Backend = Omit<ClarityBaseline, "margin"> & { readonly accepted: ClarityMetrics; readonly controls: Readonly<Record<string, Control>> };
const json = JSON.parse(readFileSync(new URL("./baselines/first-frame.json", import.meta.url), "utf8"));
const BACKENDS = ["webgpu", "webgl"] as const;
/** The A01 floors committed before the clarity work (AGENTS.md: never lower an A01 baseline). */
const A01_FLOOR = { webgpu: 0.2338, webgl: 0.2371 } as const;

test("the A01 baselines are never lowered", () => {
  assert.ok(json.tolerance <= 0.004, `tolerance ${json.tolerance}`);
  for (const b of BACKENDS) assert.ok(json.backends[b].score >= A01_FLOOR[b], `${b} A01 ${json.backends[b].score}`);
});

for (const b of BACKENDS) {
  const backend = (): Backend => json.clarity.backends[b];
  const gate = (): ClarityBaseline => ({ margin: json.clarity.margin, floors: backend().floors, luma: backend().luma });

  test(`${b}: the accepted A1 + A2 frame passes its clarity floors`, () => {
    assert.deepEqual(clarityFailures(backend().accepted, gate()), []);
  });

  test(`${b}: every recorded regression fails the clarity gate`, () => {
    const controls = Object.entries(backend().controls ?? {});
    for (const name of ["anisotropy1", "exposure12311"]) assert.ok(controls.some(([n]) => n === name), `control ${name} recorded`);
    for (const [name, control] of controls) {
      assert.ok(clarityFailures(control.metrics, gate()).length > 0, `${b} control ${name} (${control.why}) must fail`);
    }
  });

  test(`${b}: reverting anisotropy alone fails the sharpness floors, not only the luma band`, () => {
    const failures = clarityFailures(backend().controls.anisotropy1.metrics, gate());
    for (const region of ["whole", "groundFar", "groundNear"]) {
      assert.ok(failures.some((f) => f.startsWith(`${region} lapVar`)), `${region}: ${failures.join("; ")}`);
    }
    assert.ok(!failures.some((f) => f.startsWith("mean luma")), "the anisotropy-1 frame keeps the shipped exposure");
  });
}
