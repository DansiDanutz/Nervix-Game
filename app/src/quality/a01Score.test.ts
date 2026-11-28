// Run from app/: node --test src/quality/a01Score.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  HIST_BINS,
  a01Score,
  downsample2x,
  histogramDistance,
  lumaPlane,
  medianFps,
  rgbHistogram,
  ssim,
  type Rgba,
} from "./a01Score.ts";

/** Solid or patterned RGBA image builder for tests. */
const image = (width: number, height: number, px: (x: number, y: number) => [number, number, number]): Rgba => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = px(x, y);
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
};

const checker = (w: number, h: number) => image(w, h, (x, y) => ((x + y) % 2 ? [240, 200, 120] : [20, 40, 90]));
const gradient = (w: number, h: number) => image(w, h, (x, y) => [(x * 7) % 256, (y * 5) % 256, ((x + y) * 3) % 256]);

test("luma uses Rec. 601 weights", () => {
  const luma = lumaPlane(image(1, 1, () => [255, 0, 0]));
  assert.ok(Math.abs(luma[0] - 0.299 * 255) < 1e-9);
});

test("downsample2x box-averages 2x2 blocks and drops odd edges", () => {
  const out = downsample2x(image(3, 3, (x) => (x === 0 ? [0, 0, 0] : [200, 100, 50])));
  assert.equal(out.width, 1);
  assert.equal(out.height, 1);
  assert.deepEqual(Array.from(out.data), [100, 50, 25, 255]);
});

test("ssim is 1 for identical images and lower for different ones", () => {
  const a = gradient(32, 32);
  assert.ok(Math.abs(ssim(a, a) - 1) < 1e-12);
  const s = ssim(a, checker(32, 32));
  assert.ok(s < 0.5, `ssim ${s}`);
});

test("ssim rejects mismatched sizes", () => {
  assert.throws(() => ssim(gradient(16, 16), gradient(16, 8)), /size/);
});

test("histogram is normalised over HIST_BINS^3 cells", () => {
  const h = rgbHistogram(checker(8, 8));
  assert.equal(h.length, HIST_BINS ** 3);
  assert.ok(Math.abs(h.reduce((s, v) => s + v, 0) - 1) < 1e-12);
});

test("histogram distance is 0 for equal colour mixes and 1 for disjoint ones", () => {
  const a = rgbHistogram(checker(8, 8));
  assert.equal(histogramDistance(a, a), 0);
  const black = rgbHistogram(image(4, 4, () => [0, 0, 0]));
  const white = rgbHistogram(image(4, 4, () => [255, 255, 255]));
  assert.equal(histogramDistance(black, white), 1);
});

test("a01Score is 1 for an identical frame, in [0, 1], and deterministic", () => {
  const ref = gradient(40, 24);
  assert.ok(Math.abs(a01Score(ref, ref).score - 1) < 1e-12);
  const other = checker(40, 24);
  const first = a01Score(ref, other);
  assert.deepEqual(a01Score(ref, other), first);
  assert.ok(first.score >= 0 && first.score <= 1);
  assert.ok(first.score < a01Score(ref, ref).score);
  assert.deepEqual(Object.keys(first).sort(), ["histDistance", "score", "ssim"]);
});

test("a01Score rewards a closer frame", () => {
  const ref = gradient(40, 24);
  const near = image(40, 24, (x, y) => [((x * 7) % 256) * 0.9, ((y * 5) % 256) * 0.9, (((x + y) * 3) % 256) * 0.9]);
  assert.ok(a01Score(ref, near).score > a01Score(ref, checker(40, 24)).score);
});

test("medianFps is 1000 / median frame interval", () => {
  assert.equal(medianFps([0, 10, 20, 40, 50]), 100);
  assert.equal(medianFps([0, 16, 33, 50, 66, 83]), 1000 / 17);
});

test("medianFps needs at least two timestamps", () => {
  assert.throws(() => medianFps([5]), /timestamps/);
});
