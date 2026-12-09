/**
 * Gentle Mediterranean breeze sway for banners, cloth swags, and hanging vines in Fountain Square.
 *
 * Pure helpers (no Three.js import) so the selection and motion math are unit-tested directly
 * with Node type stripping.
 */

const SWAY_PATTERNS = ["banner", "swag", "cascade", "vine"];
const EXCLUDE_PATTERNS = ["stone", "wall", "fountain", "paving", "door", "step", "roof", "bench"];

/** Whether a scene object name represents a cloth/foliage element that should gently sway. */
export function isWindSwayNode(name: string): boolean {
  const lower = name.toLowerCase();
  if (!lower) return false;
  if (EXCLUDE_PATTERNS.some((p) => lower.includes(p))) return false;
  return SWAY_PATTERNS.some((p) => lower.includes(p));
}

/** Deterministic phase offset (radians) derived from an object name so banners don't move in lockstep. */
export function windPhaseFromName(name: string): number {
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 6283) / 1000;
}

/** Smooth layered breeze angle in radians (subtle ~1 deg max so cloth never clips masonry). */
export function windSwayAngle(timeSec: number, phase: number, amplitudeRad = 0.018): number {
  const primary = Math.sin(timeSec * 1.15 + phase);
  const gust = 0.35 * Math.sin(timeSec * 2.4 + phase * 1.7);
  return (primary + gust) * amplitudeRad;
}
