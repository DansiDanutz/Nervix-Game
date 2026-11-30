import test from "node:test";
import assert from "node:assert/strict";
import { PITCH_LIMITS, VIEW, type Box } from "./cameraRig.ts";
import { pulledInCamera, thirdPersonFrame, PITCH_LIMITS as LIMITS, type ViewRig } from "./cameraRig.ts";
import { AERIAL_ROOF_Y, AERIAL_ZOOM, CLOSE_DISTANCE, CLOSE_EYE, CLOSE_SHOULDER_MIN, CLOSE_ZOOM, HIGH_LOOK_AHEAD_MIN, ZOOM_LEVEL_STEPS, aerialBlockers, zoomedRig } from "./zoomRig.ts";

const LOOK = Object.freeze({ yaw: 0.4, pitch: 0.12 });
const BLOCKERS: readonly Box[] = Object.freeze([{ minX: 0, maxX: 1, minZ: 0, maxZ: 1 }]);

test("level 1 returns the judged view, look and blockers untouched", () => {
  for (const interior of [false, true]) {
    const view = interior ? VIEW.interior : VIEW.exterior;
    const rig = zoomedRig(view, LOOK, BLOCKERS, 1, interior, PITCH_LIMITS.max);
    assert.equal(rig.view, view);
    assert.equal(rig.look, LOOK);
    assert.equal(rig.blockers, BLOCKERS);
    assert.equal(rig.aerial, false);
  }
});

test("the lifted pitch is capped at the pitch limit the caller passes (PITCH_LIMITS.max, one source)", () => {
  const capped = zoomedRig(VIEW.exterior, LOOK, BLOCKERS, 3.5, false, 0.5);
  assert.equal(capped.look.pitch, 0.5);
  const top = zoomedRig(VIEW.exterior, { ...LOOK, pitch: 0.8 }, BLOCKERS, 3.5, false, PITCH_LIMITS.max);
  assert.equal(top.look.pitch, PITCH_LIMITS.max);
});

test("outdoors, zooming out lengthens and lifts the boom, then goes aerial past the threshold", () => {
  const mid = zoomedRig(VIEW.exterior, LOOK, BLOCKERS, 1.5, false, PITCH_LIMITS.max);
  assert.ok(Math.abs(mid.view.distance - VIEW.exterior.distance * 1.5) < 1e-9);
  assert.ok(mid.look.pitch > LOOK.pitch);
  assert.equal(mid.blockers, BLOCKERS);
  assert.equal(mid.aerial, false);
  const high = zoomedRig(VIEW.exterior, LOOK, BLOCKERS, AERIAL_ZOOM + 0.1, false, PITCH_LIMITS.max);
  assert.equal(high.aerial, true);
  assert.deepEqual(high.blockers, [{ ...BLOCKERS[0], topY: AERIAL_ROOF_Y }]);
  const top = zoomedRig(VIEW.exterior, LOOK, BLOCKERS, 3.5, false, PITCH_LIMITS.max);
  assert.ok(top.look.pitch <= PITCH_LIMITS.max);
  assert.equal(LOOK.pitch, 0.12);
});

test("zooming in keeps the pitch; indoors walls always block and the pitch never lifts", () => {
  const close = zoomedRig(VIEW.exterior, LOOK, BLOCKERS, 0.5, false, PITCH_LIMITS.max);
  assert.equal(close.look.pitch, LOOK.pitch);
  assert.ok(close.view.distance < VIEW.exterior.distance && close.view.distance > CLOSE_DISTANCE);
  const room = zoomedRig(VIEW.interior, LOOK, BLOCKERS, 3, true, PITCH_LIMITS.max);
  assert.equal(room.aerial, false);
  assert.equal(room.blockers, BLOCKERS);
  assert.equal(room.look, LOOK);
  assert.ok(Math.abs(room.view.distance - VIEW.interior.distance * 3) < 1e-9);
});

test("aerial blockers keep explicit heights, cap heightless boxes at the roofline and are memoised", () => {
  const low: Box = { minX: 5, maxX: 6, minZ: 5, maxZ: 6, topY: 2 };
  const list = Object.freeze([BLOCKERS[0], low]);
  const capped = aerialBlockers(list);
  assert.equal(capped[0].topY, AERIAL_ROOF_Y);
  assert.equal(capped[1], low);
  assert.equal(aerialBlockers(list), capped);
  assert.equal(BLOCKERS[0].topY, undefined);
});

/** A house wall right behind a player who faces -z (yaw 0 puts the camera at +z). */
const HOUSE: Box = Object.freeze({ minX: -10, maxX: 10, minZ: 1.5, maxZ: 12 });
const camAt = (level: number, pitch: number, house: Box = HOUSE) => {
  const rig = zoomedRig(VIEW.exterior, { yaw: 0, pitch }, [house], level, false, PITCH_LIMITS.max);
  return pulledInCamera({ at: { x: 0, z: 0 }, look: rig.look, view: rig.view, blockers: rig.blockers, boom: Number.NaN, delta: 0.016, reducedMotion: true });
};

test("just past the aerial threshold at a low look pitch the house still pulls the boom in", () => {
  const step = camAt(AERIAL_ZOOM + 0.1, LIMITS.min);
  assert.equal(step.pulledIn, true);
  assert.ok(step.camera.z < HOUSE.minZ, `camera z ${step.camera.z} is inside the house`);
});

test("high over the square the boom passes over a lower roof and is not pulled in", () => {
  const step = camAt(3.5, LIMITS.max, { minX: -10, maxX: 10, minZ: 4, maxZ: 12, topY: 6 });
  assert.equal(step.pulledIn, false);
  assert.ok(step.camera.y > AERIAL_ROOF_Y);
});

test("a heightless facade close behind still pulls even a high aerial boom in", () => {
  assert.equal(camAt(3.5, LIMITS.max).pulledIn, true);
});

test("zoomed in close outdoors, the shoulder offset shrinks to a floor and the eye eases down to chest-high framing", () => {
  const close = zoomedRig(VIEW.exterior, LOOK, BLOCKERS, CLOSE_ZOOM, false, PITCH_LIMITS.max);
  assert.ok(close.view.shoulder >= CLOSE_SHOULDER_MIN && close.view.shoulder >= 0.35, `shoulder ${close.view.shoulder}`);
  assert.ok(close.view.shoulder < VIEW.exterior.shoulder);
  assert.ok(close.view.lookAhead < VIEW.exterior.lookAhead && close.view.lookAhead > 0);
  assert.ok(Math.abs(close.view.eye - CLOSE_EYE) < 1e-9);
  assert.ok(Object.isFrozen(close.view));
  assert.equal(VIEW.exterior.shoulder, 1.3);
});

test("the shoulder offset never grows as the zoom level falls, and level 1 stays the judged view", () => {
  let prev = Number.POSITIVE_INFINITY;
  for (let level = 1; level >= CLOSE_ZOOM - 1e-9; level -= 0.05) {
    const { view } = zoomedRig(VIEW.exterior, LOOK, BLOCKERS, level, false, PITCH_LIMITS.max);
    assert.ok(view.shoulder <= prev + 1e-12, `shoulder grew at level ${level}`);
    assert.ok(view.eye <= VIEW.exterior.eye && view.eye >= CLOSE_EYE - 1e-9);
    prev = view.shoulder;
  }
  assert.equal(zoomedRig(VIEW.exterior, LOOK, BLOCKERS, 1, false, PITCH_LIMITS.max).view, VIEW.exterior);
});

test("zooming out keeps the shoulder and eye and draws the look-ahead in to a floor; indoors zooming in only shortens the boom", () => {
  const far = zoomedRig(VIEW.exterior, LOOK, BLOCKERS, 2, false, PITCH_LIMITS.max).view;
  assert.equal(far.shoulder, VIEW.exterior.shoulder);
  assert.equal(far.eye, VIEW.exterior.eye);
  assert.ok(far.lookAhead < VIEW.exterior.lookAhead);
  const top = zoomedRig(VIEW.exterior, LOOK, BLOCKERS, 3.5, false, PITCH_LIMITS.max).view;
  assert.ok(Math.abs(top.lookAhead - VIEW.exterior.lookAhead * HIGH_LOOK_AHEAD_MIN) < 1e-9);
  const room = zoomedRig(VIEW.interior, LOOK, BLOCKERS, CLOSE_ZOOM, true, PITCH_LIMITS.max).view;
  assert.equal(room.shoulder, VIEW.interior.shoulder);
  assert.equal(room.eye, VIEW.interior.eye);
});

/** Screen position (NDC, x right and y up in [-1, 1]) of a point at height h over the player, FOV 55 on the 1672x941 capture viewport. */
const FOV_TAN = Math.tan((55 * Math.PI) / 360);
const ASPECT = 1672 / 941;
function onScreen(view: ViewRig, pitch: number, h: number): { x: number; y: number } {
  const { camera: c, target: t } = thirdPersonFrame({ x: 0, z: 0 }, { yaw: 0, pitch }, view);
  const f = unit({ x: t.x - c.x, y: t.y - c.y, z: t.z - c.z });
  const r = unit({ x: -f.z, y: 0, z: f.x });
  const u = { x: r.y * f.z - r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y - r.y * f.x };
  const d = { x: -c.x, y: h - c.y, z: -c.z };
  const depth = d.x * f.x + d.y * f.y + d.z * f.z;
  return { x: (d.x * r.x + d.y * r.y + d.z * r.z) / depth / FOV_TAN / ASPECT, y: (d.x * u.x + d.y * u.y + d.z * u.z) / depth / FOV_TAN };
}
function unit(v: { x: number; y: number; z: number }) {
  const l = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}
/** Feet, head of the 1.8 m figure and its name label (about 2.25 m). */
const FEET = 0, HEAD = 1.8, LABEL = 2.25;

test("at the closest zoom the whole figure, feet to name label, is in frame with headroom and clear of the left HUD", () => {
  const { view, look } = zoomedRig(VIEW.exterior, LOOK, BLOCKERS, CLOSE_ZOOM, false, PITCH_LIMITS.max);
  const feet = onScreen(view, look.pitch, FEET);
  const head = onScreen(view, look.pitch, HEAD);
  const label = onScreen(view, look.pitch, LABEL);
  assert.ok(feet.y > -0.95, `feet at ${feet.y} are cut by the bottom edge`);
  assert.ok(label.y < 0.8, `label at ${label.y} rises into the top HUD band`);
  assert.ok(head.y - feet.y > 1.1, `figure spans only ${head.y - feet.y}: zoom-in must still enlarge it`);
  assert.ok(head.x > -0.4 && head.x < 0, `figure at x ${head.x} should sit left of centre, clear of the HUD`);
});

test("every close zoom level keeps the feet in frame and the label below the HUD band", () => {
  for (let level = CLOSE_ZOOM; level < 1; level += 0.05) {
    const { view, look } = zoomedRig(VIEW.exterior, LOOK, BLOCKERS, level, false, PITCH_LIMITS.max);
    assert.ok(onScreen(view, look.pitch, LABEL).y < 0.8, `label too high at level ${level}`);
    assert.ok(onScreen(view, look.pitch, FEET).y > -1.2, `feet far below the frame at level ${level}`);
    assert.ok(view.distance >= CLOSE_DISTANCE - 1e-9, `boom ${view.distance} under the close floor at ${level}`);
  }
});

test("zoomed out high (level 2 and the top level) the figure stays in the lower middle, not at the bottom edge", () => {
  for (const level of [2, 3.5]) {
    const { view, look } = zoomedRig(VIEW.exterior, LOOK, BLOCKERS, level, false, PITCH_LIMITS.max);
    const feet = onScreen(view, look.pitch, FEET);
    const head = onScreen(view, look.pitch, HEAD);
    assert.ok(feet.y > -0.7, `feet at ${feet.y} sink toward the bottom edge at level ${level}`);
    assert.ok(head.y < 0.5 && head.y > feet.y, `head at ${head.y} at level ${level}`);
  }
});

test("derived views are memoised per quantized level: an eased zoom reuses frozen views, never one per frame", () => {
  const rig = (level: number, interior = false) => zoomedRig(interior ? VIEW.interior : VIEW.exterior, LOOK, BLOCKERS, level, interior, PITCH_LIMITS.max).view;
  for (const level of [0.5, 1.7]) {
    const first = rig(level);
    assert.equal(rig(level), first, `level ${level} reuses its view`);
    assert.equal(rig(level + 0.4 / ZOOM_LEVEL_STEPS), first, `a sub-step change at ${level} reuses the view`);
    assert.notEqual(rig(level + 1 / ZOOM_LEVEL_STEPS), first, `a full step at ${level} derives a new view`);
    assert.ok(Object.isFrozen(first));
  }
  assert.equal(rig(0.6, true), rig(0.6, true), "indoor views are memoised too");
  assert.notEqual(rig(0.6, true), rig(0.6), "indoor and outdoor views are kept apart");
  assert.ok(Math.abs(rig(0.6, true).distance - VIEW.interior.distance * 0.6) < 1e-9);
});
