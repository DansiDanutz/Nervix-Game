/**
 * Sky dome sizing. The dome is centred on the world origin and drawn first without depth, so its
 * radius only has to keep every point of it inside the camera far plane, which the quality tier
 * pulls in (drawDistance). The camera can be up to `reach` metres from the origin, so the dome's
 * farthest point is radius + reach away. Pure: no runtime imports (node --test).
 */
export interface Footprint {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/** Preferred dome radius as a share of the exported fog far distance. */
export const SKY_RADIUS_OF_FOG_FAR = 1.4;
/** Never past this share of the far plane, measured from the farthest camera position. */
export const SKY_RADIUS_OF_FAR = 0.93;
/** Longest third-person boom (m): exterior distance 3 x the maximum zoom 3.5, plus the shoulder and lift. */
export const MAX_BOOM_M = 12.5;

/** Farthest the camera gets from the origin inside `bounds` (m). */
export function cameraReach(bounds: Footprint): number {
  const x = Math.max(Math.abs(bounds.minX), Math.abs(bounds.maxX));
  const z = Math.max(Math.abs(bounds.minZ), Math.abs(bounds.maxZ));
  return Math.hypot(x, z) + MAX_BOOM_M;
}

/** Dome radius for a fog far distance and camera far plane, never clipped from `reach` metres off centre. */
export function skyDomeRadius(fogFar: number, far: number, reach: number): number {
  return Math.min(fogFar * SKY_RADIUS_OF_FOG_FAR, far * SKY_RADIUS_OF_FAR - reach);
}
