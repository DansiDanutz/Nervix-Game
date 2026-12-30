/**
 * How strongly the square's lamps and lit windows glow by day.
 *
 * The export carries the evening strengths (lanterns 7.5, windows 3.0). Under the golden-hour sun those
 * bloom into a pale haze over the casino front and wash out its stone and doors, so by day a glow is
 * capped at the strength the first frame was accepted with. Festival Night keeps the export's own.
 *
 * No runtime imports: unit-tested with Node type stripping.
 */
import type { DistrictMood } from "./districtMood";

/** Emissive strength cap by day, keyed by Blender material name. */
export const DAYLIGHT_GLOW_CAP: Readonly<Record<string, number>> = Object.freeze({
  ar_lantern_glow: 4,
  ar_window_glow: 1.42,
  ar_interior_warm: 0.29,
});

/** The emissive strength a material is drawn with; `exported` is the strength in the GLB. */
export function glowStrength(materialName: string, exported: number, mood: DistrictMood): number {
  const cap = mood === "golden" ? DAYLIGHT_GLOW_CAP[materialName] : undefined;
  return cap === undefined ? exported : Math.min(exported, cap);
}
