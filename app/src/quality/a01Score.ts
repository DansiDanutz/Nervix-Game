/**
 * Deterministic perceptual score of a game frame against the A01 art target.
 *
 * score = SSIM_WEIGHT * SSIM(luma) + (1 - SSIM_WEIGHT) * (1 - histogram distance)
 *
 * - SSIM: Rec. 601 luma, WINDOW x WINDOW non-overlapping windows, mean (as scripts/compare_a01.py).
 * - Colour: normalised RGB histograms with HIST_BINS per channel; distance is half the L1
 *   distance (total variation), so 0 = same colour mix and 1 = disjoint colours.
 *
 * Pure functions on RGBA buffers; PNG decoding lives in the E2E spec. Used by
 * app/e2e/first-frame-quality.spec.ts (the first untouched frame rule in AGENTS.md).
 */
export type Rgba = { readonly width: number; readonly height: number; readonly data: Uint8Array };
export type A01Score = { readonly score: number; readonly ssim: number; readonly histDistance: number };

export const WINDOW = 8;
export const HIST_BINS = 8;
export const SSIM_WEIGHT = 0.5;
const SSIM_C1 = (0.01 * 255) ** 2;
const SSIM_C2 = (0.03 * 255) ** 2;
const CHANNELS = 4;
const MS_PER_S = 1000;

const sameSize = (a: Rgba, b: Rgba) => {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`image size mismatch: ${a.width}x${a.height} vs ${b.width}x${b.height}`);
  }
};

export function lumaPlane(img: Rgba): Float64Array {
  const out = new Float64Array(img.width * img.height);
  for (let i = 0; i < out.length; i++) {
    const p = i * CHANNELS;
    out[i] = 0.299 * img.data[p] + 0.587 * img.data[p + 1] + 0.114 * img.data[p + 2];
  }
  return out;
}

/** Half-size image by averaging each 2x2 block (rounded); an odd last row or column is dropped. */
export function downsample2x(img: Rgba): Rgba {
  const width = Math.floor(img.width / 2);
  const height = Math.floor(img.height / 2);
  const data = new Uint8Array(width * height * CHANNELS);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < CHANNELS; c++) {
        const at = (dx: number, dy: number) => img.data[((2 * y + dy) * img.width + 2 * x + dx) * CHANNELS + c];
        data[(y * width + x) * CHANNELS + c] = Math.round((at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4);
      }
    }
  }
  return { width, height, data };
}

function windowSsim(a: Float64Array, b: Float64Array, width: number, x0: number, y0: number): number {
  const n = WINDOW * WINDOW;
  let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let y = y0; y < y0 + WINDOW; y++) {
    for (let x = x0; x < x0 + WINDOW; x++) {
      const pa = a[y * width + x];
      const pb = b[y * width + x];
      sa += pa; sb += pb; saa += pa * pa; sbb += pb * pb; sab += pa * pb;
    }
  }
  const ma = sa / n, mb = sb / n;
  const va = saa / n - ma * ma, vb = sbb / n - mb * mb, cov = sab / n - ma * mb;
  return ((2 * ma * mb + SSIM_C1) * (2 * cov + SSIM_C2)) / ((ma * ma + mb * mb + SSIM_C1) * (va + vb + SSIM_C2));
}

export function ssim(a: Rgba, b: Rgba): number {
  sameSize(a, b);
  const la = lumaPlane(a), lb = lumaPlane(b);
  let total = 0, count = 0;
  for (let y = 0; y + WINDOW <= a.height; y += WINDOW) {
    for (let x = 0; x + WINDOW <= a.width; x += WINDOW) {
      total += windowSsim(la, lb, a.width, x, y);
      count++;
    }
  }
  if (count === 0) throw new Error(`image smaller than the ${WINDOW}x${WINDOW} SSIM window`);
  return total / count;
}

export function rgbHistogram(img: Rgba): Float64Array {
  const hist = new Float64Array(HIST_BINS ** 3);
  const pixels = img.width * img.height;
  const bin = (v: number) => Math.min(HIST_BINS - 1, Math.floor((v * HIST_BINS) / 256));
  for (let i = 0; i < pixels; i++) {
    const p = i * CHANNELS;
    hist[(bin(img.data[p]) * HIST_BINS + bin(img.data[p + 1])) * HIST_BINS + bin(img.data[p + 2])] += 1 / pixels;
  }
  return hist;
}

/** Total variation distance between two normalised histograms, in [0, 1]. */
export function histogramDistance(a: Float64Array, b: Float64Array): number {
  if (a.length !== b.length) throw new Error("histogram size mismatch");
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return Math.min(1, Math.max(0, sum / 2));
}

export function a01Score(reference: Rgba, frame: Rgba): A01Score {
  sameSize(reference, frame);
  const s = ssim(reference, frame);
  const histDistance = histogramDistance(rgbHistogram(reference), rgbHistogram(frame));
  const score = Math.min(1, Math.max(0, SSIM_WEIGHT * s + (1 - SSIM_WEIGHT) * (1 - histDistance)));
  return { score, ssim: s, histDistance };
}

/** Frames per second from requestAnimationFrame timestamps (ms): 1000 / median interval. */
export function medianFps(timestamps: readonly number[]): number {
  if (timestamps.length < 2) throw new Error("medianFps needs at least two timestamps");
  const intervals = timestamps.slice(1).map((t, i) => t - timestamps[i]).sort((x, y) => x - y);
  const mid = Math.floor(intervals.length / 2);
  const median = intervals.length % 2 ? intervals[mid] : (intervals[mid - 1] + intervals[mid]) / 2;
  return MS_PER_S / median;
}
