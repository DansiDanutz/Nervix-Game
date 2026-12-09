/**
 * Floating plaza atmosphere particles: subtle golden-hour sunlit motes by day,
 * warm glowing amber fireflies at Festival Night (single GPU draw call).
 *
 * Keeps a clear exclusion zone around the arrival spawn camera so no particle
 * ever occludes the lens on the First Untouched Frame.
 *
 * No runtime imports: unit-tested with Node type stripping.
 */
import type { DistrictMood } from "./districtMood";

export interface PlazaParticleField {
  count: number;
  /** Packed [x, y, z, ...] base positions in runtime Y-up coordinates. */
  basePositions: Float32Array;
  /** Per-particle phase offset in [0, 2*pi). */
  phases: Float32Array;
}

export interface AtmosphereVisualStyle {
  color: string;
  opacity: number;
  size: number;
  driftSpeed: number;
  pulseDepth: number;
}

/** Deterministic PRNG (mulberry32) so particle layouts are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Generate a deterministic field of plaza motes/fireflies over Fountain Square. */
export function buildPlazaParticles(count = 72, seed = 20261209): PlazaParticleField {
  const rng = mulberry32(seed);
  const basePositions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  let i = 0;
  while (i < count) {
    const x = -18 + rng() * 34; // [-18, 16]: stays cleanly clear of the spawn camera at x ~ 22
    const y = 0.7 + rng() * 4.4;
    const z = -10.5 + rng() * 21;
    // Keep the immediate spawn corridor clear
    if (x > 14.5 && Math.abs(z + 0.7) < 3.0) continue;
    basePositions[i * 3] = x;
    basePositions[i * 3 + 1] = y;
    basePositions[i * 3 + 2] = z;
    phases[i] = rng() * Math.PI * 2;
    i += 1;
  }
  return { count, basePositions, phases };
}

/** Visual parameters for Golden Hour motes vs Festival Night fireflies. */
export function atmosphereStyle(mood: DistrictMood): AtmosphereVisualStyle {
  if (mood === "night") {
    return {
      color: "#FFBE55",
      opacity: 0.82,
      size: 0.11,
      driftSpeed: 0.85,
      pulseDepth: 0.35,
    };
  }
  return {
    color: "#FFE6B8",
    opacity: 0.24,
    size: 0.06,
    driftSpeed: 0.45,
    pulseDepth: 0.12,
  };
}
