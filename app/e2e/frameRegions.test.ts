// Run from app/: node --test e2e/frameRegions.test.ts
// The street-walk colour check, proven on real frames: main daf4c45's black-and-red pool must fail
// it (negative control) and the fixed pool must pass.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
import { colourProblems, regionStats, WHOLE, type Rgba } from "./helpers/frameRegions.ts";

const evidence = (name: string): Rgba => PNG.sync.read(readFileSync(new URL(`../../docs/evidence/ws/${name}`, import.meta.url)));

test("negative control: the main-branch WebGPU Ultra pool (black with red patches) is flagged", () => {
  const before = regionStats(evidence("pool-crop-before-webgpu-ultra.png"), WHOLE);
  const problems = colourProblems([before]);
  assert.ok(problems.some((p) => p.startsWith("dark")), JSON.stringify({ before, problems }));
});

test("the fixed pool passes, and a sudden brightness jump between frames is flagged as flicker", () => {
  const after = regionStats(evidence("pool-crop-after-webgpu-ultra.png"), WHOLE);
  const before = regionStats(evidence("pool-crop-before-webgpu-ultra.png"), WHOLE);
  assert.deepEqual(colourProblems([after, after]), []);
  assert.ok(colourProblems([after, before, after]).some((p) => p.startsWith("flicker")));
});

test("a saturated red region is flagged and region boxes are fractions of the frame", () => {
  const w = 10, h = 10;
  const data = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([200, 40, 30, 255], i * 4);
  const red = regionStats({ width: w, height: h, data }, { x0: 0, y0: 0, x1: 0.5, y1: 1 });
  assert.equal(red.red, 1);
  assert.ok(colourProblems([red]).some((p) => p.startsWith("red")));
});
