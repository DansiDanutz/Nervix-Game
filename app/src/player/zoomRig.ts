/**
 * Camera zoom applied to the third-person rig (CT6). Level 1 returns the view,
 * look and blockers unchanged, so the judged default camera stays exact.
 * Zooming out lengthens the boom and, outdoors, tilts it up toward an aerial
 * view; past AERIAL_ZOOM the boom may rise over the rooftops: blockers
 * without a height are taken as AERIAL_ROOF_Y tall, so the boom passes over a
 * roof only once it is really above it and is still pulled in before a facade
 * it would otherwise sink into. Indoors the walls always pull the boom in.
 */
import type { Box, Look, ViewRig } from "./cameraRig";

/** Extra boom pitch (rad) per zoom level above 1, outdoors only. */
export const ZOOM_PITCH_LIFT = 0.25;
/** Outdoors above this level the camera is aerial: blockers no longer pull it in. */
export const AERIAL_ZOOM = 1.6;
/** Assumed roof height (m) of a heightless blocker in aerial view: the tallest roof (casino, 9 m) plus margin. */
export const AERIAL_ROOF_Y = 9.5;

export interface ZoomedRig {
  readonly view: ViewRig;
  readonly look: Look;
  readonly blockers: readonly Box[];
  readonly aerial: boolean;
}

const roofCapped = new WeakMap<readonly Box[], readonly Box[]>();

/** The blockers with every heightless box capped at the roofline (memoised per blocker list). */
export function aerialBlockers(blockers: readonly Box[]): readonly Box[] {
  const cached = roofCapped.get(blockers);
  if (cached) return cached;
  const capped = Object.freeze(blockers.map((b) => (b.topY === undefined ? Object.freeze({ ...b, topY: AERIAL_ROOF_Y }) : b)));
  roofCapped.set(blockers, capped);
  return capped;
}

/**
 * The rig at zoom `level`. `maxPitch` caps the lifted boom pitch; callers pass
 * PITCH_LIMITS.max from cameraRig.ts, the one source of that limit (passed in,
 * not imported, so this module has no runtime imports and runs under plain `node --test`).
 */
export function zoomedRig(view: ViewRig, look: Look, blockers: readonly Box[], level: number, interior: boolean, maxPitch: number): ZoomedRig {
  if (level === 1) return { view, look, blockers, aerial: false };
  const zoomedView = { ...view, distance: view.distance * level };
  if (interior) return { view: zoomedView, look, blockers, aerial: false };
  const lift = Math.max(0, level - 1) * ZOOM_PITCH_LIFT;
  const pitch = Math.min(maxPitch, look.pitch + lift);
  const aerial = level > AERIAL_ZOOM;
  return { view: zoomedView, look: { ...look, pitch }, blockers: aerial ? aerialBlockers(blockers) : blockers, aerial };
}
