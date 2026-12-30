import type { ViewRig } from "./cameraRig";

/**
 * A phone held upright sees a slice under 30 degrees wide, so the desktop's over-the-shoulder shift
 * puts the player's own figure outside the picture. On a frame taller than wide the camera moves
 * nearly behind the player, further back and higher: the whole figure stands between the touch
 * buttons, and its head stays under the foot of the fountain on arrival. Wide frames get the rig
 * itself back, untouched.
 */

/** From this width/height up the frame is wide: the desktop rig, unchanged. */
export const WIDE_ASPECT = 1;
/** At this width/height and below (every upright phone) the portrait framing applies in full. */
export const PORTRAIT_ASPECT = 0.6;
/** Aspects are rounded to 1/ASPECT_STEPS, so resizing a window reuses a bounded set of views. */
const ASPECT_STEPS = 50;

const PORTRAIT: Readonly<Record<"exterior" | "interior", Partial<ViewRig>>> = Object.freeze({
  exterior: Object.freeze({ distance: 5, eye: 2.45, shoulder: 0.12, lookDrop: 0.75 }),
  interior: Object.freeze({ shoulder: 0.12 }),
});

const cache = new WeakMap<ViewRig, Map<number, Readonly<ViewRig>>>();

/** `view` as it should be on a frame `aspect` (width/height) wide. */
export function viewForAspect(view: ViewRig, aspect: number, interior: boolean): Readonly<ViewRig> {
  if (!Number.isFinite(aspect) || aspect <= 0 || aspect >= WIDE_ASPECT) return view;
  const step = Math.round(Math.max(aspect, PORTRAIT_ASPECT) * ASPECT_STEPS);
  const known = cache.get(view) ?? new Map<number, Readonly<ViewRig>>();
  cache.set(view, known);
  const hit = known.get(step);
  if (hit) return hit;
  const amount = Math.min(1, Math.max(0, (WIDE_ASPECT - step / ASPECT_STEPS) / (WIDE_ASPECT - PORTRAIT_ASPECT)));
  const goal = { ...view, ...PORTRAIT[interior ? "interior" : "exterior"] };
  const mixed = Object.fromEntries(
    (Object.keys(goal) as (keyof ViewRig)[]).map((key) => [key, view[key] + (goal[key] - view[key]) * amount]),
  ) as unknown as ViewRig;
  const derived = Object.freeze(mixed);
  known.set(step, derived);
  return derived;
}
