/**
 * Worn terracotta floor tile palette for the walk-in room. The earlier tones
 * (#a5583a family) read as a flat, over-saturated orange under the warm
 * ceiling light; these sit around #9a6a52 with a few points of per-tile
 * variation and a darker brown grout so the joints still read.
 */
export const FLOOR_TILE = Object.freeze({
  /** Target mean of the tile faces (grout excluded). */
  average: "#9a6a52",
  tones: Object.freeze(["#9e6c54", "#94664f", "#a07258", "#94664c"] as const),
  grout: "#4a3328",
  /** Grout line width in texture pixels, per tile edge. */
  groutPx: 3,
  /** Wear speckles per tile: small light and dark flecks, deterministic. */
  specklesPerTile: 90,
  speckleAlpha: 0.08,
});

export type Rgb = readonly [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function meanRgb(hexes: readonly string[]): Rgb {
  const sum = hexes.map(hexToRgb).reduce<[number, number, number]>((a, c) => [a[0] + c[0], a[1] + c[1], a[2] + c[2]], [0, 0, 0]);
  return [sum[0] / hexes.length, sum[1] / hexes.length, sum[2] / hexes.length];
}

/** HSV saturation (0..1) of an sRGB colour. */
export function saturation([r, g, b]: Rgb): number {
  const max = Math.max(r, g, b);
  return max === 0 ? 0 : (max - Math.min(r, g, b)) / max;
}

/** Deterministic 0..1 sequence (LCG) so the floor looks the same every load. */
export function speckleSequence(seed: number, count: number): readonly number[] {
  const out: number[] = [];
  let s = seed >>> 0;
  for (let i = 0; i < count; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    out.push(s / 4294967296);
  }
  return out;
}
