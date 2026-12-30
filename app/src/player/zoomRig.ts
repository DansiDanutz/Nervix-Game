/**
 * Camera zoom applied to the third-person rig (CT6). Level 1 returns the view,
 * look and blockers unchanged, so the judged default camera stays exact.
 * Zooming out lengthens the boom and, outdoors, tilts it up toward an aerial
 * view; past AERIAL_ZOOM the boom may rise over the rooftops: blockers
 * without a height are taken as AERIAL_ROOF_Y tall, so the boom passes over a
 * roof only once it is really above it and is still pulled in before a facade
 * it would otherwise sink into. Indoors the walls always pull the boom in.
 * Zooming in outdoors also draws the shoulder offset and look-ahead in, lowers the eye toward
 * CLOSE_EYE and drops the gaze toward CLOSE_LOOK_DROP, while the boom eases only down to
 * CLOSE_DISTANCE: the whole 1.8 m figure, feet to the name label over its head, stays in frame
 * near the centre instead of filling the left edge and pushing the label into the HUD.
 * Zooming out outdoors draws the look-ahead in as the boom lifts (down to HIGH_LOOK_AHEAD_MIN of
 * it), so the steeper camera keeps the figure in the lower middle of the view, not at its bottom edge.
 */
import type { Box, Look, ViewRig } from "./cameraRig";

/** Extra boom pitch (rad) per zoom level above 1, outdoors only. */
export const ZOOM_PITCH_LIFT = 0.25;
/** Outdoors above this level the camera is aerial: blockers no longer pull it in. */
export const AERIAL_ZOOM = 1.6;
/** Assumed roof height (m) of a heightless blocker in aerial view: the tallest roof (casino, 9 m) plus margin. */
export const AERIAL_ROOF_Y = 9.5;

/** Closest zoom level (input/zoom.ts ZOOM_LIMITS.min; restated so this module has no runtime imports). */
export const CLOSE_ZOOM = 0.35;
/** Smallest shoulder offset (m) when zoomed in: the camera stays just off the right shoulder. */
export const CLOSE_SHOULDER_MIN = 0.35;
/** Eye height (m) the orbit eases down to at CLOSE_ZOOM: waist-to-head height for the 1.8 m figure. */
export const CLOSE_EYE = 1.3;
/** Boom length (m) at CLOSE_ZOOM: the nearest the camera comes while the full figure and its label still fit (FOV 55). */
export const CLOSE_DISTANCE = 2.6;
/** Longest outdoor boom (m): the desktop rig fully zoomed out (3 x 3.5). An upright phone starts further back and stops here too. */
export const HIGH_DISTANCE_MAX = 10.5;
/** Gaze drop (m) below the eye at CLOSE_ZOOM, so the figure's feet stay above the bottom edge. */
export const CLOSE_LOOK_DROP = 0.3;
/** Look-ahead lost per zoom level above 1 (fraction of the view's look-ahead), outdoors only. */
export const HIGH_LOOK_AHEAD_FALL = 0.65;
/** Smallest look-ahead fraction when zoomed out: the gaze never collapses onto the figure itself. */
export const HIGH_LOOK_AHEAD_MIN = 0.35;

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
  if (interior) return { view: memoView(view, "room", level, roomView), look, blockers, aerial: false };
  if (level < 1) return { view: memoView(view, "close", level, closeView), look, blockers, aerial: false };
  const lift = Math.max(0, level - 1) * ZOOM_PITCH_LIFT;
  const pitch = Math.min(maxPitch, look.pitch + lift);
  const aerial = level > AERIAL_ZOOM;
  return { view: memoView(view, "high", level, highView), look: { ...look, pitch }, blockers: aerial ? aerialBlockers(blockers) : blockers, aerial };
}

/**
 * Zoom levels are quantized to 1/ZOOM_LEVEL_STEPS when deriving a view, so the eased zoom reuses a
 * bounded set of frozen views (one per step per base view and kind) instead of allocating every frame.
 * 1/400 of a level moves the boom ~1 cm: below anything visible.
 */
export const ZOOM_LEVEL_STEPS = 400;
type ViewKind = "room" | "close" | "high";
const derivedViews = new WeakMap<ViewRig, Map<string, Readonly<ViewRig>>>();

/** `derive(view, quantized level)`, memoised per base view, kind and quantized level. */
function memoView(view: ViewRig, kind: ViewKind, level: number, derive: (view: ViewRig, level: number) => Readonly<ViewRig>): Readonly<ViewRig> {
  const step = Math.round(level * ZOOM_LEVEL_STEPS);
  const key = `${kind}:${step}`;
  let byLevel = derivedViews.get(view);
  if (!byLevel) {
    byLevel = new Map();
    derivedViews.set(view, byLevel);
  }
  const hit = byLevel.get(key);
  if (hit) return hit;
  const derived = derive(view, step / ZOOM_LEVEL_STEPS);
  byLevel.set(key, derived);
  return derived;
}

/** Indoors: only the boom length follows the zoom. */
function roomView(view: ViewRig, level: number): Readonly<ViewRig> {
  return Object.freeze({ ...view, distance: view.distance * level });
}

/** The exterior view zoomed out (level > 1): longer boom, look-ahead drawn in toward a floor. */
function highView(view: ViewRig, level: number): Readonly<ViewRig> {
  const aheadScale = Math.max(HIGH_LOOK_AHEAD_MIN, 1 - (level - 1) * HIGH_LOOK_AHEAD_FALL);
  return Object.freeze({ ...view, distance: Math.min(view.distance * level, HIGH_DISTANCE_MAX), lookAhead: view.lookAhead * aheadScale });
}

/** The exterior view zoomed in (level < 1): shorter boom, shoulder and look-ahead, lower eye and gaze. */
function closeView(view: ViewRig, level: number): Readonly<ViewRig> {
  const sideScale = Math.max(Math.min(1, CLOSE_SHOULDER_MIN / view.shoulder), level);
  const toClose = Math.min(1, Math.max(0, (1 - level) / (1 - CLOSE_ZOOM)));
  const ease = (from: number, to: number) => from + (to - from) * toClose;
  return Object.freeze({
    ...view,
    distance: ease(view.distance, Math.min(view.distance, CLOSE_DISTANCE)),
    lookDrop: ease(view.lookDrop, Math.max(view.lookDrop, CLOSE_LOOK_DROP)),
    shoulder: view.shoulder * sideScale,
    lookAhead: view.lookAhead * sideScale,
    eye: ease(view.eye, CLOSE_EYE),
  });
}
