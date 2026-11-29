import test from "node:test";
import assert from "node:assert/strict";
import { PITCH_LIMITS, VIEW, type Box } from "./cameraRig.ts";
import { pulledInCamera, PITCH_LIMITS as LIMITS } from "./cameraRig.ts";
import { AERIAL_ROOF_Y, AERIAL_ZOOM, aerialBlockers, zoomedRig } from "./zoomRig.ts";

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
  assert.ok(Math.abs(close.view.distance - VIEW.exterior.distance * 0.5) < 1e-9);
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
