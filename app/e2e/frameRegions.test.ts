// Run from app/: node --test e2e/frameRegions.test.ts
// The street-walk colour check, proven on real frames: main daf4c45's black-and-red pool must fail
// it (negative control) and the fixed pool must pass.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
import { colourProblems, RED_LIMITS, REGIONS, regionStats, START_LIMITS, WHOLE, type Rgba } from "./helpers/frameRegions.ts";

const evidence = (name: string): Rgba => PNG.sync.read(readFileSync(new URL(`../../docs/evidence/ws/${name}`, import.meta.url)));

test("negative control: the main-branch WebGPU Ultra pool (black with red patches) is flagged", () => {
  const before = regionStats(evidence("pool-crop-before-webgpu-ultra.png"), WHOLE);
  const problems = colourProblems([before], RED_LIMITS.pool);
  assert.ok(problems.some((p) => p.startsWith("dark")), JSON.stringify({ before, problems }));
});

test("the fixed pool passes, and a sudden brightness jump between frames is flagged as flicker", () => {
  const after = regionStats(evidence("pool-crop-after-webgpu-ultra.png"), WHOLE);
  const before = regionStats(evidence("pool-crop-before-webgpu-ultra.png"), WHOLE);
  assert.deepEqual(colourProblems([after, after], RED_LIMITS.pool), []);
  assert.ok(colourProblems([after, before, after], RED_LIMITS.pool).some((p) => p.startsWith("flicker")));
});

test("a saturated red region is flagged and region boxes are fractions of the frame", () => {
  const w = 10, h = 10;
  const data = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([200, 40, 30, 255], i * 4);
  const red = regionStats({ width: w, height: h, data }, { x0: 0, y0: 0, x1: 0.5, y1: 1 });
  assert.equal(red.red, 1);
  assert.ok(colourProblems([red], RED_LIMITS.middle).some((p) => p.startsWith("red")));
});

/** The frame with green and blue scaled by `gb`: a red/orange cast at about the same brightness. */
function redCast(img: Rgba, gb: number): Rgba {
  const data = Buffer.from(img.data);
  for (let i = 0; i < data.length; i += 4) {
    data[i + 1] = Math.round(data[i + 1] * gb);
    data[i + 2] = Math.round(data[i + 2] * gb);
  }
  return { width: img.width, height: img.height, data };
}

test("negative control: a red cast that does not darken is flagged in the pool and at the start pose's sky and middle", () => {
  const cases = [
    { name: "pool", img: evidence("pool-crop-after-webgpu-ultra.png"), region: WHOLE, limit: RED_LIMITS.pool },
    ...(["webgpu", "webgl"] as const).flatMap((b) => [
      { name: `start sky ${b}`, img: evidence(`street-start-${b}.png`), region: REGIONS.sky, limit: START_LIMITS.sky },
      { name: `start middle ${b}`, img: evidence(`street-start-${b}.png`), region: REGIONS.middle, limit: START_LIMITS.middle },
    ]),
  ];
  for (const c of cases) {
    const clean = regionStats(c.img, c.region);
    const cast = regionStats(redCast(c.img, 0.85), c.region);
    assert.deepEqual(colourProblems([clean], c.limit), [], `${c.name} clean: ${JSON.stringify(clean)}`);
    const problems = colourProblems([cast], c.limit);
    assert.ok(problems.some((p) => p.startsWith("red")), `${c.name} cast: ${JSON.stringify(cast)}`);
    assert.ok(!problems.some((p) => p.startsWith("dark")), `${c.name}: caught by red, not by darkness (${problems})`);
  }
});

test("the walk's frames with the plaza's crimson banners pass the coarse walk limits", () => {
  for (const b of ["webgpu", "webgl"]) {
    const frame = evidence(`street-walk-darkest-middle-${b}.png`);
    assert.deepEqual(colourProblems([regionStats(frame, REGIONS.middle)], RED_LIMITS.middle), [], b);
    assert.deepEqual(colourProblems([regionStats(frame, REGIONS.sky)], RED_LIMITS.sky), [], b);
  }
});
