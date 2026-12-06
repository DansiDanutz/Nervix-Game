// Run from app/: node --test src/player/clickToMove.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  bindCanvasClick,
  classifyClickWalkHits,
  CLICK_ARRIVAL_RADIUS,
  CLICK_MAX_TRAVEL_PX,
  CLICK_STUCK_WINDOW_S,
  CLICK_WALK_RING_NAME,
  clampClickTarget,
  isIgnoredWalkHit,
  isInteractiveHit,
  shouldCancelClickWalk,
  startClickWalk,
  stepClickWalk,
  type HitObjectLike,
  type RaycastHitLike,
} from "./clickToMove.ts";
import { resolveMove, type Box, type Vec2 } from "./cameraRig.ts";
import { clipVelocity, STILL, travelStep, WALK_SPEED, type Velocity } from "../input/movement.ts";
import { CLICK_MAX_TRAVEL_PX as SCENE_CLICK_MAX } from "../scene/clickGuard.ts";
import { LOOK_DRAG_THRESHOLD_PX } from "../input/pointer.ts";

const R = 0.35;
const DT = 1 / 60;
const manifest = JSON.parse(readFileSync(new URL("../../public/slice/manifest.json", import.meta.url), "utf8"));
const plaza = manifest.runtime_layout.plaza as { obstacles: Box[]; bounds: Box };

/** Simulates click-to-move walking through PlayerController's exact travelStep + resolveMove + clipVelocity pipeline. */
function simulateClickWalk(
  from: Vec2,
  rawTarget: Vec2,
  obstacles: Box[],
  bounds: number | Box,
  maxFrames = 600,
) {
  let pos: Vec2 = { ...from };
  let vel: Velocity = STILL;
  let state = startClickWalk(pos, rawTarget, bounds, { radius: R });
  let arrived = false;
  let stuck = false;
  let frames = 0;

  while (state && frames < maxFrames) {
    const step = stepClickWalk(state, pos, bounds, DT, WALK_SPEED, { radius: R });
    state = step.state;
    if (step.arrived) {
      arrived = true;
      break;
    }
    if (step.stuck) {
      stuck = true;
      break;
    }
    const travel = travelStep(vel, step.velocity, DT);
    const next = resolveMove(pos, { x: pos.x + travel.dx, z: pos.z + travel.dz }, obstacles, R, bounds);
    vel = clipVelocity(travel.velocity, travel, { dx: next.x - pos.x, dz: next.z - pos.z });
    pos = next;
    frames += 1;
  }

  return { pos, state, arrived, stuck, frames };
}

test("click travel threshold stays in sync with clickGuard and pointer look drag", () => {
  assert.equal(CLICK_MAX_TRAVEL_PX, SCENE_CLICK_MAX);
  assert.equal(CLICK_MAX_TRAVEL_PX, LOOK_DRAG_THRESHOLD_PX);
});

test("clampClickTarget clamps targets inside both numeric and Box bounds", () => {
  assert.deepEqual(clampClickTarget({ x: 99, z: -99 }, 38), { x: 38, z: -38 });
  const box: Box = { minX: -5.6, maxX: 5.6, minZ: -4.2, maxZ: 4.2 };
  const clamped = clampClickTarget({ x: 20, z: -20 }, box, R);
  assert.ok(Math.abs(clamped.x - (5.6 - R)) < 1e-9);
  assert.ok(Math.abs(clamped.z - (-4.2 + R)) < 1e-9);
  // Degenerate box smaller than 2*radius falls back to box centre.
  assert.deepEqual(clampClickTarget({ x: 10, z: -10 }, { minX: 1, maxX: 1.2, minZ: 2, maxZ: 2.2 }, 0.5), { x: 1.1, z: 2.1 });
});

test("startClickWalk rejects non-finite points and targets already within arrival radius", () => {
  assert.equal(startClickWalk({ x: 0, z: 0 }, { x: Number.NaN, z: 1 }, 38), null);
  assert.equal(startClickWalk({ x: 1, z: 2 }, { x: 1.2, z: 2.1 }, 38), null);
  const started = startClickWalk({ x: 0, z: 0 }, { x: 5, z: 0 }, 38);
  assert.ok(started !== null);
  assert.deepEqual(started.target, { x: 5, z: 0 });
});

test("stepClickWalk computes unit-aligned velocity, displacement and heading without overshooting", () => {
  const s0 = startClickWalk({ x: 0, z: 0 }, { x: 3, z: 4 }, 38);
  assert.ok(s0);
  const step = stepClickWalk(s0, { x: 0, z: 0 }, 38, DT, WALK_SPEED);
  assert.equal(step.active, true);
  assert.equal(step.arrived, false);
  assert.equal(step.stuck, false);
  assert.ok(Math.abs(step.velocity.x - WALK_SPEED * 0.6) < 1e-9);
  assert.ok(Math.abs(step.velocity.z - WALK_SPEED * 0.8) < 1e-9);
  assert.ok(Math.abs(step.dx - step.velocity.x * DT) < 1e-9);
  assert.ok(Math.abs(step.dz - step.velocity.z * DT) < 1e-9);
  assert.ok(step.heading !== null && Math.abs(step.heading - Math.atan2(3, 4)) < 1e-9);

  // Large dt never leaps past the target.
  const close = startClickWalk({ x: 0, z: 0 }, { x: 0, z: 0.6 }, 38);
  assert.ok(close);
  const bigDt = stepClickWalk(close, { x: 0, z: 0 }, 38, 0.5, WALK_SPEED);
  assert.ok(Math.abs(bigDt.dz - 0.6) < 1e-9);
});

test("unobstructed click-walk reaches destination smoothly and clears state on arrival", () => {
  const res = simulateClickWalk({ x: 3.2, z: 7.5 }, { x: 3.2, z: 1.5 }, [], 38);
  assert.equal(res.arrived, true);
  assert.equal(res.stuck, false);
  assert.equal(res.state, null);
  assert.ok(Math.hypot(res.pos.x - 3.2, res.pos.z - 1.5) <= CLICK_ARRIVAL_RADIUS + 1e-6);
});

test("blocked head-on by an obstacle triggers stuck detection and stops cleanly", () => {
  const wall: Box = { minX: -4, maxX: 4, minZ: -1, maxZ: 1 };
  // Click on the far side of the wall.
  const res = simulateClickWalk({ x: 0, z: 3 }, { x: 0, z: -4 }, [wall], 38);
  assert.equal(res.arrived, false);
  assert.equal(res.stuck, true);
  assert.equal(res.state, null);
  // Stopped flush against the wall (+z face = 1 + R) and cleared well before the frame budget.
  assert.ok(Math.abs(res.pos.z - (1 + R)) < 1e-6);
  const stuckFrames = Math.ceil(CLICK_STUCK_WINDOW_S / DT);
  assert.ok(res.frames < 120 + stuckFrames, `took too long to detect stuck: ${res.frames} frames`);
});

test("sliding around the real plaza fountain basin reaches the far side without false stuck", () => {
  // From the east street, click past the south corner of the fountain basin (basin maxZ + R = 4.14).
  const res = simulateClickWalk({ x: 7.5, z: 2.2 }, { x: -3.0, z: 5.2 }, plaza.obstacles, plaza.bounds, 900);
  assert.equal(res.arrived, true);
  assert.equal(res.stuck, false);
  assert.ok(Math.hypot(res.pos.x - -3.0, res.pos.z - 5.2) <= CLICK_ARRIVAL_RADIUS + 1e-6);
});

test("clicking straight through the fountain basin stops cleanly via stuck detection", () => {
  const res = simulateClickWalk({ x: 7.5, z: 0 }, { x: -7.5, z: 0 }, plaza.obstacles, plaza.bounds, 600);
  assert.equal(res.arrived, false);
  assert.equal(res.stuck, true);
  assert.equal(res.state, null);
});

test("shouldCancelClickWalk cancels on manual movement, locked, seated, or world hold", () => {
  const idle = { forward: 0, strafe: 0 };
  assert.equal(shouldCancelClickWalk({ drive: idle }), false);
  assert.equal(shouldCancelClickWalk({ drive: { forward: 1, strafe: 0 } }), true);
  assert.equal(shouldCancelClickWalk({ drive: { forward: -1, strafe: 0 } }), true);
  assert.equal(shouldCancelClickWalk({ drive: { forward: 0, strafe: 1 } }), true);
  assert.equal(shouldCancelClickWalk({ drive: { forward: 0, strafe: -1 } }), true);
  assert.equal(shouldCancelClickWalk({ drive: idle, locked: true }), true);
  assert.equal(shouldCancelClickWalk({ drive: idle, seated: { yaw: 0 } }), true);
  assert.equal(shouldCancelClickWalk({ drive: idle, held: true }), true);
});

test("shouldCancelClickWalk stops a click-walk while a text field holds the keyboard (the chat after T)", () => {
  const idle = { forward: 0, strafe: 0 };
  assert.equal(shouldCancelClickWalk({ drive: idle, typing: true }), true);
  assert.equal(shouldCancelClickWalk({ drive: idle, typing: false }), false);
});

test("PlayerController hands the focused element's typing state to the click-walk cancel rule every frame", () => {
  const src = readFileSync(new URL("./PlayerController.tsx", import.meta.url), "utf8");
  assert.match(src, /const typing = isTypingTarget\(document\.activeElement\);/);
  assert.match(src, /shouldCancelClickWalk\(\{[^}]*\btyping\b[^}]*\}\)/);
});

test("classifyClickWalkHits preserves door/product clicks and ignores player, ring, hidden and sky dome", () => {
  const playerGroup: HitObjectLike = { name: "player" };
  const playerMesh: HitObjectLike = { name: "body", parent: playerGroup };
  const ringMesh: HitObjectLike = { name: "ring", parent: { name: CLICK_WALK_RING_NAME } };
  const skyDome: HitObjectLike = { renderOrder: -1 };
  const hiddenMesh: HitObjectLike = { visible: false };
  const ground: HitObjectLike = { name: "plaza_paving" };

  // Main and east casino doors (FacadeModel).
  const mainDoor: HitObjectLike = { userData: { door: "openpoker" }, __r3f: { handlers: { onClick: () => {} } } };
  const eastDoor: HitObjectLike = { userData: { door: "openpoker-east" } };
  // Plaza merchant door (HouseDoors blockout=false).
  const houseDoorGroup: HitObjectLike = { name: "door_target_shop_1" };
  const houseDoorMesh: HitObjectLike = { userData: { house: "shop_1" }, parent: houseDoorGroup };
  // Salon blockout merchant door (HouseDoors blockout=true) vs its non-clickable floor circle.
  const salonDoorBox: HitObjectLike = { __r3f: { handlers: { onClick: () => {} } } };
  const salonFloorCircle: HitObjectLike = { userData: { house: "openplayers" } };
  // Interior product display hitbox.
  const productHit: HitObjectLike = { name: "product_hit_listing_42" };

  assert.equal(isIgnoredWalkHit(playerMesh), true);
  assert.equal(isIgnoredWalkHit(ringMesh), true);
  assert.equal(isIgnoredWalkHit(skyDome), true);
  assert.equal(isIgnoredWalkHit(hiddenMesh), true);
  assert.equal(isIgnoredWalkHit(ground), false);

  assert.equal(isInteractiveHit(mainDoor), true);
  assert.equal(isInteractiveHit(eastDoor), true);
  assert.equal(isInteractiveHit(houseDoorMesh), true);
  assert.equal(isInteractiveHit(salonDoorBox), true);
  assert.equal(isInteractiveHit(productHit), true);
  assert.equal(isInteractiveHit(salonFloorCircle), false);
  assert.equal(isInteractiveHit(ground), false);

  // Clicking through player onto casino door yields to the door.
  const doorHits: RaycastHitLike[] = [
    { object: playerMesh, point: { x: 1, y: 1, z: 2 } },
    { object: mainDoor, point: { x: 0, y: 2, z: -8 } },
    { object: ground, point: { x: 0, y: 0, z: -8 } },
  ];
  assert.deepEqual(classifyClickWalkHits(doorHits), { kind: "interactive" });

  // Clicking through player + ring + hidden onto paving returns the ground point.
  const walkHits: RaycastHitLike[] = [
    { object: playerMesh, point: { x: 3, y: 1, z: 7 } },
    { object: ringMesh, point: { x: 2, y: 0.04, z: 4 } },
    { object: hiddenMesh, point: { x: 2, y: 0.5, z: 4 } },
    { object: ground, point: { x: -2.5, y: 0, z: 1.25 } },
  ];
  assert.deepEqual(classifyClickWalkHits(walkHits), { kind: "point", x: -2.5, z: 1.25 });

  // Clicking only the sky dome returns miss (plane fallback then rejects upward rays).
  assert.deepEqual(classifyClickWalkHits([{ object: skyDome, point: { x: 100, y: 40, z: -100 } }]), { kind: "miss" });
});

test("bindCanvasClick fires on deliberate left-click and suppresses orbit drags, right-clicks and pinches", () => {
  const el = new EventTarget();
  const win = new EventTarget();
  const clicks: Array<{ x: number; y: number }> = [];
  const unbind = bindCanvasClick(el, win, (x, y) => clicks.push({ x, y }));

  const fire = (target: EventTarget, type: string, detail: Record<string, unknown>) => {
    const ev = new Event(type);
    Object.assign(ev, detail);
    target.dispatchEvent(ev);
  };

  // 1. Deliberate left-click (4px travel <= 6px).
  fire(el, "pointerdown", { clientX: 100, clientY: 200, button: 0, pointerId: 1, isPrimary: true });
  fire(win, "pointermove", { clientX: 103, clientY: 202, pointerId: 1 });
  fire(win, "pointerup", { clientX: 103, clientY: 202, button: 0, pointerId: 1 });
  assert.deepEqual(clicks, [{ x: 103, y: 202 }]);

  // 2. Camera orbit drag (> 6px) that loops back to start pixel NEVER triggers click-to-move.
  fire(el, "pointerdown", { clientX: 100, clientY: 200, button: 0, pointerId: 2, isPrimary: true });
  fire(win, "pointermove", { clientX: 160, clientY: 200, pointerId: 2 });
  fire(win, "pointermove", { clientX: 100, clientY: 200, pointerId: 2 });
  fire(win, "pointerup", { clientX: 100, clientY: 200, button: 0, pointerId: 2 });
  assert.equal(clicks.length, 1);

  // 3. Right-click is ignored.
  fire(el, "pointerdown", { clientX: 50, clientY: 50, button: 2, pointerId: 3, isPrimary: true });
  fire(win, "pointerup", { clientX: 50, clientY: 50, button: 2, pointerId: 3 });
  assert.equal(clicks.length, 1);

  // 4. Two-finger pinch is ignored.
  fire(el, "pointerdown", { clientX: 50, clientY: 50, button: 0, pointerId: 4, isPrimary: true });
  fire(el, "pointerdown", { clientX: 90, clientY: 90, button: 0, pointerId: 5, isPrimary: false });
  fire(win, "pointerup", { clientX: 50, clientY: 50, button: 0, pointerId: 4 });
  fire(win, "pointerup", { clientX: 90, clientY: 90, button: 0, pointerId: 5 });
  assert.equal(clicks.length, 1);

  // 5. Modifier click (Cmd/Ctrl) is ignored.
  fire(el, "pointerdown", { clientX: 60, clientY: 60, button: 0, pointerId: 6, isPrimary: true, metaKey: true });
  fire(win, "pointerup", { clientX: 60, clientY: 60, button: 0, pointerId: 6 });
  assert.equal(clicks.length, 1);

  unbind();
});

test("PlayerController mounts destination ring conditionally so the first untouched frame draws nothing extra", () => {
  const src = readFileSync(new URL("./PlayerController.tsx", import.meta.url), "utf8");
  assert.match(src, /useState<ClickWalkTarget \| null>\(null\)/);
  assert.match(src, /\{walkTarget && <ClickWalkRing\b/);
});
