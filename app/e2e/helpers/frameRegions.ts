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
  readonly luma: number;
}

export const WHOLE: Region = Object.freeze({ x0: 0, y0: 0, x1: 1, y1: 1 });
const DARK_LUMA = 25;

/**
 * Limits, from the 2026-11 diagnosis (pool crop, WebGPU Ultra on main: 56% dark; fixed 12%; WebGL
 * 14.5%) with headroom for honest content such as shadowed doorways. The broken pool's red was an
 * orange glow on few pixels (3.7% by this measure), so `red` is a coarse guard against a red clear
 * colour or a red-washed frame, set above the plaza's crimson banners and pillars (up to ~24% of the
 * middle of the view while walking past them).
 */
export const COLOUR_LIMITS = Object.freeze({ dark: 0.35, red: 0.4, flickerLuma: 12 });

export function regionStats(img: Rgba, r: Region): RegionStats {
  const x0 = Math.floor(r.x0 * img.width), x1 = Math.ceil(r.x1 * img.width);
  const y0 = Math.floor(r.y0 * img.height), y1 = Math.ceil(r.y1 * img.height);
  let n = 0, dark = 0, red = 0, luma = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 4;
      const R = img.data[i], G = img.data[i + 1], B = img.data[i + 2];
      const l = 0.2126 * R + 0.7152 * G + 0.0722 * B;
      n += 1;
      luma += l;
      if (l < DARK_LUMA) dark += 1;
      if (R > 110 && R > 1.8 * G && R > 1.8 * B) red += 1;
    }
  }
  return n === 0 ? { dark: 0, red: 0, luma: 0 } : { dark: dark / n, red: red / n, luma: luma / n };
}

/** Problems in a sequence of one region's per-frame stats (empty: clean). */
export function colourProblems(frames: readonly RegionStats[], limits = COLOUR_LIMITS): string[] {
  const out: string[] = [];
  frames.forEach((f, i) => {
    if (f.dark > limits.dark) out.push(`dark ${(f.dark * 100).toFixed(1)}% at frame ${i}`);
    if (f.red > limits.red) out.push(`red ${(f.red * 100).toFixed(1)}% at frame ${i}`);
    if (i > 0 && Math.abs(f.luma - frames[i - 1].luma) > limits.flickerLuma) {
      out.push(`flicker: luma ${frames[i - 1].luma.toFixed(1)} -> ${f.luma.toFixed(1)} at frame ${i}`);
    }
  });
  return out;
}
