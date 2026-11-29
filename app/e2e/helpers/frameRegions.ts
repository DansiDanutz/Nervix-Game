/**
 * Colour checks on canvas-only frames for street-walk.spec.ts: is a region (the sky band, the middle
 * of the view, the fountain pool) dark, saturated red, or flickering from frame to frame? Pure, so the
 * thresholds are unit-tested on real before/after frames (frameRegions.test.ts).
 */
export interface Rgba {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** A region as fractions (0-1) of the frame. */
export interface Region {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface RegionStats {
  /** Share of pixels with luma under DARK_LUMA. */
  readonly dark: number;
  /** Share of strongly red pixels (r > 110 and over 1.8x both g and b). */
  readonly red: number;
  /**
   * Median of R - G over the region: the colour cast. A red or orange cast shifts every pixel, while
   * crimson banners (a minority of pixels) barely move the median.
   */
  readonly warmth: number;
  readonly luma: number;
}

export const WHOLE: Region = Object.freeze({ x0: 0, y0: 0, x1: 1, y1: 1 });
const DARK_LUMA = 25;

/** The street-walk regions: the fountain pool at the diagnosis pose (1280x720 crop 330,340-840,470), the sky band, and the middle of the view at and above the horizon. */
export const REGIONS = Object.freeze({
  pool: Object.freeze({ x0: 330 / 1280, y0: 340 / 720, x1: 840 / 1280, y1: 470 / 720 }),
  sky: Object.freeze({ x0: 0.3, y0: 0, x1: 0.7, y1: 0.1 }),
  middle: Object.freeze({ x0: 0.35, y0: 0.28, x1: 0.65, y1: 0.5 }),
} satisfies Record<string, Region>);

/**
 * Dark and flicker limits, from the 2026-11 diagnosis (pool crop, WebGPU Ultra on main: 56% dark;
 * fixed 12%; WebGL 14.5%) with headroom for honest content such as shadowed doorways.
 */
export const COLOUR_LIMITS = Object.freeze({ dark: 0.35, flickerLuma: 12 });

export interface RedLimit {
  /** Most share of strongly red pixels. */
  readonly red: number;
  /** Highest median R - G. */
  readonly warmth: number;
}

/**
 * Red limits per region: the clean maxima measured on both backends (street-walk evidence, `maxRed`
 * and `maxWarmth`: red 7%, 11% and 21%; warmth 19, 41 and 63) plus a margin, so a red or orange cast is caught even when it does not darken
 * (negative control in frameRegions.test.ts: green and blue scaled by 0.85). The sky band and the
 * middle of the view pass the plaza's crimson banners and pillars, hence their red shares.
 */
export const RED_LIMITS = Object.freeze({
  pool: Object.freeze({ red: 0.11, warmth: 26 }),
  sky: Object.freeze({ red: 0.16, warmth: 48 }),
  middle: Object.freeze({ red: 0.26, warmth: 70 }),
} satisfies Record<keyof typeof REGIONS, RedLimit>);

/**
 * The walk's sky and middle change with the pose, so their walk limits are coarse. At the still start
 * pose (x 12.5, z 5, facing west, the same every run) they are held to the clean reference plus the
 * same margin as the pool (street-walk evidence `start`: sky red 2.1%, warmth 10; middle red 8.7%,
 * warmth 46; frame `street-start-<backend>.png`).
 */
export const START_LIMITS = Object.freeze({
  sky: Object.freeze({ red: 0.05, warmth: 17 }),
  middle: Object.freeze({ red: 0.13, warmth: 53 }),
} satisfies Record<"sky" | "middle", RedLimit>);

export function regionStats(img: Rgba, r: Region): RegionStats {
  const x0 = Math.floor(r.x0 * img.width), x1 = Math.ceil(r.x1 * img.width);
  const y0 = Math.floor(r.y0 * img.height), y1 = Math.ceil(r.y1 * img.height);
  let n = 0, dark = 0, red = 0, luma = 0;
  const cast = new Uint32Array(511);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 4;
      const R = img.data[i], G = img.data[i + 1], B = img.data[i + 2];
      const l = 0.2126 * R + 0.7152 * G + 0.0722 * B;
      n += 1;
      luma += l;
      if (l < DARK_LUMA) dark += 1;
      if (R > 110 && R > 1.8 * G && R > 1.8 * B) red += 1;
      cast[R - G + 255] += 1;
    }
  }
  return n === 0 ? { dark: 0, red: 0, warmth: 0, luma: 0 } : { dark: dark / n, red: red / n, warmth: median(cast, n), luma: luma / n };
}

/** The median of a histogram of R - G (index = value + 255) holding `n` samples. */
function median(histogram: Uint32Array, n: number): number {
  let seen = 0;
  for (let i = 0; i < histogram.length; i++) {
    seen += histogram[i];
    if (seen * 2 >= n) return i - 255;
  }
  return 0;
}

/** Problems in a sequence of one region's per-frame stats (empty: clean). */
export function colourProblems(frames: readonly RegionStats[], limit: RedLimit, limits = COLOUR_LIMITS): string[] {
  const out: string[] = [];
  frames.forEach((f, i) => {
    if (f.dark > limits.dark) out.push(`dark ${(f.dark * 100).toFixed(1)}% at frame ${i}`);
    if (f.red > limit.red) out.push(`red ${(f.red * 100).toFixed(1)}% at frame ${i}`);
    if (f.warmth > limit.warmth) out.push(`red cast: median R-G ${f.warmth} at frame ${i}`);
    if (i > 0 && Math.abs(f.luma - frames[i - 1].luma) > limits.flickerLuma) {
      out.push(`flicker: luma ${frames[i - 1].luma.toFixed(1)} -> ${f.luma.toFixed(1)} at frame ${i}`);
    }
  });
  return out;
}
