// Run from app/: node --test src/quality/clarityMetrics.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import type { Rgba } from "./a01Score.ts";
import {
  ARRIVAL_REGIONS,
  boxBlur,
  clarityFailures,
  clarityMetrics,
  contrastNormalized,
  laplacianVariance,
  meanLuma,
  tenengrad,
  type ClarityBaseline,
  type PixelRect,
} from "./clarityMetrics.ts";

const image = (width: number, height: number, px: (x: number, y: number) => [number, number, number]): Rgba => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set([...px(x, y), 255], (y * width + x) * 4);
  }
  return { width, height, data };
};

/** Deterministic pseudo-random texture (LCG): detail at every scale, like paving seen far away. */
const noisy = (w: number, h: number) => {
  let s = 12345;
  const next = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * 255;
  return image(w, h, () => {
    const v = next();
    return [v, v * 0.8, v * 0.6];
  });
};

const W = 64;
const H = 48;
const WHOLE: PixelRect = [0, 0, W, H];
const luma = (img: Rgba) => {
  const out = new Float64Array(img.width * img.height);
  for (let i = 0; i < out.length; i++) out[i] = 0.299 * img.data[i * 4] + 0.587 * img.data[i * 4 + 1] + 0.114 * img.data[i * 4 + 2];
  return out;
};

test("a flat image has zero Laplacian variance and Tenengrad", () => {
  const flat = image(W, H, () => [120, 120, 120]);
  const L = luma(flat);
  assert.equal(laplacianVariance(L, W, H, WHOLE), 0);
  assert.equal(tenengrad(L, W, H, WHOLE), 0);
  assert.ok(Math.abs(meanLuma(L, W, H, WHOLE) - 120) < 1e-9);
});

test("a sharp image scores above its blurred copy on every metric that measures detail", () => {
  const sharp = noisy(W, H);
  const blurred = boxBlur(sharp, 1);
  const a = clarityMetrics(sharp, { whole: WHOLE });
  const b = clarityMetrics(blurred, { whole: WHOLE });
  assert.ok(a.whole.lapVar > b.whole.lapVar * 2, `lapVar ${a.whole.lapVar} vs blurred ${b.whole.lapVar}`);
  assert.ok(a.whole.tenengrad > b.whole.tenengrad * 1.5, `tenengrad ${a.whole.tenengrad} vs blurred ${b.whole.tenengrad}`);
  assert.ok(Math.abs(a.whole.meanLuma - b.whole.meanLuma) < 2, "a blur keeps the mean luma");
});

test("more blur means less detail (monotonic)", () => {
  const sharp = noisy(W, H);
  const one = clarityMetrics(boxBlur(sharp, 1), { whole: WHOLE }).whole.lapVar;
  const two = clarityMetrics(boxBlur(sharp, 2), { whole: WHOLE }).whole.lapVar;
  assert.ok(one > two, `radius 1 ${one} vs radius 2 ${two}`);
});

test("metrics are deterministic and the input is never mutated", () => {
  const img = noisy(W, H);
  const before = Uint8Array.from(img.data);
  const a = clarityMetrics(img, { whole: WHOLE, left: [0, 0, W / 2, H] });
  const b = clarityMetrics(img, { whole: WHOLE, left: [0, 0, W / 2, H] });
  assert.deepEqual(a, b);
  assert.deepEqual(img.data, before);
  boxBlur(img, 2);
  assert.deepEqual(img.data, before);
});

test("regions are clipped to the frame and an empty region throws", () => {
  const img = noisy(W, H);
  const clipped = clarityMetrics(img, { big: [-10, -10, W + 10, H + 10] }).regions.big;
  const whole = clarityMetrics(img, { whole: WHOLE }).regions.whole;
  assert.deepEqual(clipped, whole);
  assert.throws(() => clarityMetrics(img, { none: [W, H, W + 5, H + 5] }), /empty/);
});

test("the arrival regions fit the 1672x941 gate frame", () => {
  for (const [name, [x0, y0, x1, y1]] of Object.entries(ARRIVAL_REGIONS)) {
    assert.ok(x0 >= 0 && y0 >= 0 && x1 <= 1672 && y1 <= 941 && x1 > x0 && y1 > y0, name);
  }
});

const baselineFor = (img: Rgba, margin: number): ClarityBaseline => {
  const m = clarityMetrics(img, { whole: WHOLE });
  return {
    margin,
    floors: { whole: { lapVar: m.whole.lapVar, tenengrad: m.whole.tenengrad } },
    luma: { min: m.whole.meanLuma - 5, max: m.whole.meanLuma + 5 },
  };
};

test("the gate passes the frame it was recorded on and fails its blurred copy (negative control)", () => {
  const sharp = noisy(W, H);
  const baseline = baselineFor(sharp, 0.1);
  assert.deepEqual(clarityFailures(clarityMetrics(sharp, { whole: WHOLE }), baseline), []);
  const failures = clarityFailures(clarityMetrics(boxBlur(sharp, 1), { whole: WHOLE }), baseline);
  assert.ok(failures.some((f) => /whole lapVar/.test(f)), failures.join("; "));
});

test("the gate fails a frame outside the mean-luma band", () => {
  const sharp = noisy(W, H);
  const baseline = baselineFor(sharp, 0.1);
  const darker = image(W, H, (x, y) => {
    const p = (y * W + x) * 4;
    return [sharp.data[p] * 0.5, sharp.data[p + 1] * 0.5, sharp.data[p + 2] * 0.5];
  });
  const failures = clarityFailures(clarityMetrics(darker, { whole: WHOLE }), baseline);
  assert.ok(failures.some((f) => /mean luma/.test(f)), failures.join("; "));
});

test("a floor for a region the frame was not measured on is a failure, not a pass", () => {
  const sharp = noisy(W, H);
  const baseline = { ...baselineFor(sharp, 0.1), floors: { missing: { lapVar: 1, tenengrad: 1 } } };
  assert.match(clarityFailures(clarityMetrics(sharp, { whole: WHOLE }), baseline).join(";"), /missing: not measured/);
});

test("mean luma matches the A01 score's Rec. 601 luma plane", async () => {
  const { lumaPlane } = await import("./a01Score.ts");
  const img = noisy(W, H);
  const L = lumaPlane(img);
  const expected = L.reduce((a, b) => a + b, 0) / L.length;
  assert.ok(Math.abs(clarityMetrics(img, {}).whole.meanLuma - expected) < 0.5);
});

const scaled = (img: Rgba, k: number) =>
  image(img.width, img.height, (x, y) => {
    const p = (y * img.width + x) * 4;
    return [img.data[p] * k, img.data[p + 1] * k, img.data[p + 2] * k];
  });

test("each region reports its luma variance (contrast), zero on a flat image", () => {
  assert.equal(clarityMetrics(image(W, H, () => [90, 90, 90]), { whole: WHOLE }).whole.lumaVar, 0);
  assert.ok(clarityMetrics(noisy(W, H), { whole: WHOLE }).whole.lumaVar > 100);
});

test("contrast-normalised sharpness ignores a brightness/contrast scale but not a blur", () => {
  const sharp = noisy(W, H);
  const a = clarityMetrics(sharp, { whole: WHOLE }).whole;
  const dim = clarityMetrics(scaled(sharp, 0.5), { whole: WHOLE }).whole;
  // Raw metrics scale with contrast squared: a 0.5x frame keeps about a quarter.
  assert.ok(dim.lapVar < a.lapVar * 0.3, `raw lapVar ${dim.lapVar} vs ${a.lapVar}`);
  const na = contrastNormalized(a);
  const nd = contrastNormalized(dim);
  assert.ok(Math.abs(nd.lapVar / na.lapVar - 1) < 0.05, `normalised lapVar ${nd.lapVar} vs ${na.lapVar}`);
  assert.ok(Math.abs(nd.tenengrad / na.tenengrad - 1) < 0.05, `normalised tenengrad ${nd.tenengrad} vs ${na.tenengrad}`);
  const nb = contrastNormalized(clarityMetrics(boxBlur(sharp, 1), { whole: WHOLE }).whole);
  assert.ok(nb.lapVar < na.lapVar * 0.6, `blurred normalised lapVar ${nb.lapVar} vs ${na.lapVar}`);
  assert.deepEqual(contrastNormalized({ lapVar: 5, tenengrad: 5, meanLuma: 9, lumaVar: 0 }), { lapVar: 0, tenengrad: 0 }, "a flat region has no detail");
});
