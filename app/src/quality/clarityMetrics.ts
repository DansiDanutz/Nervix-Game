/**
 * Clarity gate for the first untouched frame (AGENTS.md), beside the A01 score (a01Score.ts).
 *
 * A01's SSIM term compares two different geometries, so it rewards haze: every sharpness gain so
 * far has lowered it. This gate measures sharpness directly, per region of the 1672x941 arrival
 * frame, and fails when a region loses detail or the frame's brightness leaves its band:
 *
 * - lapVar: variance of the 4-neighbour Laplacian of Rec. 601 luma (fine detail, blur-sensitive);
 * - tenengrad: mean squared Sobel gradient magnitude (edge energy);
 * - meanLuma: mean Rec. 601 luma, 0-255 (the band catches a darkened frame or a bloom wash);
 * - lumaVar: variance of luma (contrast). lapVar and tenengrad scale with contrast squared, so a
 *   brighter exposure raises them with no gain in detail; contrastNormalized() divides it out.
 *
 * Measured at full resolution (no downsampling: that is itself a blur). Pure functions on RGBA
 * buffers; PNG decoding lives in the E2E spec (app/e2e/first-frame-quality.spec.ts).
 */
import type { Rgba } from "./a01Score";

/** [x0, y0, x1, y1) in pixels; clipped to the frame. */
export type PixelRect = readonly [number, number, number, number];
export type RegionClarity = { readonly lapVar: number; readonly tenengrad: number; readonly meanLuma: number; readonly lumaVar: number };
export type ClarityMetrics = { readonly whole: RegionClarity; readonly regions: Readonly<Record<string, RegionClarity>> };
export type ClarityFloor = { readonly lapVar: number; readonly tenengrad: number };
export type ClarityBaseline = {
  /** Fractional margin under each floor: a region fails below floor * (1 - margin). */
  readonly margin: number;
  readonly floors: Readonly<Record<string, ClarityFloor>>;
  readonly luma: { readonly min: number; readonly max: number };
};

const CHANNELS = 4;

/** Rec. 601 luma, as a01Score.ts lumaPlane (repeated here: a type-only import keeps this module runnable under Node type stripping). */
function lumaPlane(img: Rgba): Float64Array {
  const out = new Float64Array(img.width * img.height);
  for (let i = 0; i < out.length; i++) {
    const p = i * CHANNELS;
    out[i] = 0.299 * img.data[p] + 0.587 * img.data[p + 1] + 0.114 * img.data[p + 2];
  }
  return out;
}

/**
 * Gate regions of the arrival first frame at 1672x941 (from the clarity audit's capture harness):
 * far hill, sunlit facades on the right, far and near paving. Animated content (the fountain
 * water and the walkers) stays out, so the floors measure filtering and exposure, not motion.
 */
export const ARRIVAL_REGIONS: Readonly<Record<string, PixelRect>> = Object.freeze({
  hillFar: [600, 90, 950, 200],
  buildings: [1060, 130, 1640, 460],
  groundFar: [560, 520, 1100, 640],
  groundNear: [600, 780, 1300, 940],
});

function clip(width: number, height: number, [x0, y0, x1, y1]: PixelRect): PixelRect {
  // One pixel of border: the Laplacian and Sobel kernels need every neighbour.
  const r: PixelRect = [Math.max(1, x0), Math.max(1, y0), Math.min(width - 1, x1), Math.min(height - 1, y1)];
  if (r[2] <= r[0] || r[3] <= r[1]) throw new Error(`clarity region [${x0}, ${y0}, ${x1}, ${y1}] is empty in a ${width}x${height} frame`);
  return r;
}

export function laplacianVariance(L: Float64Array, width: number, height: number, rect: PixelRect): number {
  const [x0, y0, x1, y1] = clip(width, height, rect);
  let sum = 0, sum2 = 0, n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * width + x;
      const lap = L[i - 1] + L[i + 1] + L[i - width] + L[i + width] - 4 * L[i];
      sum += lap;
      sum2 += lap * lap;
      n++;
    }
  }
  const mean = sum / n;
  return Math.max(0, sum2 / n - mean * mean);
}

export function tenengrad(L: Float64Array, width: number, height: number, rect: PixelRect): number {
  const [x0, y0, x1, y1] = clip(width, height, rect);
  let sum = 0, n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * width + x;
      const gx = L[i - width + 1] + 2 * L[i + 1] + L[i + width + 1] - L[i - width - 1] - 2 * L[i - 1] - L[i + width - 1];
      const gy = L[i + width - 1] + 2 * L[i + width] + L[i + width + 1] - L[i - width - 1] - 2 * L[i - width] - L[i - width + 1];
      sum += gx * gx + gy * gy;
      n++;
    }
  }
  return sum / n;
}

export function meanLuma(L: Float64Array, width: number, height: number, rect: PixelRect): number {
  const [x0, y0, x1, y1] = clip(width, height, rect);
  let sum = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++, n++) sum += L[y * width + x];
  return sum / n;
}

export function lumaVariance(L: Float64Array, width: number, height: number, rect: PixelRect): number {
  const [x0, y0, x1, y1] = clip(width, height, rect);
  let sum = 0, sum2 = 0, n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++, n++) {
      const v = L[y * width + x];
      sum += v;
      sum2 += v * v;
    }
  }
  const mean = sum / n;
  return Math.max(0, sum2 / n - mean * mean);
}

const round = (v: number, digits: number) => Number(v.toFixed(digits));

/**
 * Sharpness with the region's contrast divided out (lapVar / lumaVar, tenengrad / lumaVar): a
 * uniform brightness or contrast scale leaves it unchanged, a blur lowers it. It separates a
 * filtering gain from an exposure gain; the gate itself floors the raw metrics.
 */
export function contrastNormalized(r: RegionClarity): ClarityFloor {
  if (r.lumaVar <= 0) return { lapVar: 0, tenengrad: 0 };
  return { lapVar: round(r.lapVar / r.lumaVar, 4), tenengrad: round(r.tenengrad / r.lumaVar, 4) };
}

function regionClarity(L: Float64Array, width: number, height: number, rect: PixelRect): RegionClarity {
  return {
    lapVar: round(laplacianVariance(L, width, height, rect), 1),
    tenengrad: round(tenengrad(L, width, height, rect), 0),
    meanLuma: round(meanLuma(L, width, height, rect), 2),
    lumaVar: round(lumaVariance(L, width, height, rect), 1),
  };
}

/** Whole-frame and per-region clarity of `img` (never mutated). */
export function clarityMetrics(img: Rgba, regions: Readonly<Record<string, PixelRect>> = ARRIVAL_REGIONS): ClarityMetrics {
  const L = lumaPlane(img);
  const whole = regionClarity(L, img.width, img.height, [0, 0, img.width, img.height]);
  const measured = Object.fromEntries(Object.entries(regions).map(([name, rect]) => [name, regionClarity(L, img.width, img.height, rect)]));
  return { whole, regions: measured };
}

/** Human-readable gate failures; empty when every floor and the luma band hold. */
export function clarityFailures(metrics: ClarityMetrics, baseline: ClarityBaseline): string[] {
  const failures: string[] = [];
  const keep = 1 - baseline.margin;
  for (const [name, floor] of Object.entries(baseline.floors)) {
    const got = metrics.regions[name] ?? (name === "whole" ? metrics.whole : undefined);
    if (!got) {
      failures.push(`${name}: not measured`);
      continue;
    }
    if (got.lapVar < floor.lapVar * keep) failures.push(`${name} lapVar ${got.lapVar} < ${round(floor.lapVar * keep, 1)} (floor ${floor.lapVar} - ${baseline.margin * 100}%)`);
    if (got.tenengrad < floor.tenengrad * keep) failures.push(`${name} tenengrad ${got.tenengrad} < ${round(floor.tenengrad * keep, 0)} (floor ${floor.tenengrad} - ${baseline.margin * 100}%)`);
  }
  const { meanLuma: lum } = metrics.whole;
  if (lum < baseline.luma.min || lum > baseline.luma.max) failures.push(`mean luma ${lum} outside [${baseline.luma.min}, ${baseline.luma.max}]`);
  return failures;
}

/** Separable box blur of the colour channels (alpha kept): the gate's negative control. */
export function boxBlur(img: Rgba, radius: number): Rgba {
  const { width, height } = img;
  const pass = (src: Uint8Array, dx: number, dy: number) => {
    const out = new Uint8Array(src.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * CHANNELS;
        for (let c = 0; c < 3; c++) {
          let sum = 0, n = 0;
          for (let k = -radius; k <= radius; k++) {
            const sx = x + k * dx, sy = y + k * dy;
            if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
            sum += src[(sy * width + sx) * CHANNELS + c];
            n++;
          }
          out[p + c] = Math.round(sum / n);
        }
        out[p + 3] = src[p + 3];
      }
    }
    return out;
  };
  return { width, height, data: pass(pass(img.data, 1, 0), 0, 1) };
}
