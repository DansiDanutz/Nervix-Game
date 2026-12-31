// Run from app/: node --test src/corner/cornerFacts.test.ts
// The corner look test (DEV only): the walls Blender wrote really stop a player, with the game's own step and collision.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveMove, type Vec2 } from "../player/cameraRig.ts";
import { clipVelocity, STILL, travelStep, WALK_SPEED, type Velocity } from "../input/movement.ts";
import { CORNER_SPAWN, cornerRequested, floorAt, parseCornerFacts, tallObstacles } from "./cornerFacts.ts";

const RADIUS = 0.35;
const DT = 1 / 60;
const raw = readFileSync(new URL("../../../assets/models/nervix_corner.json", import.meta.url), "utf8");
const facts = parseCornerFacts(raw);

/** Walks in a straight line toward `to` for `seconds`; returns every position. */
function walk(from: Vec2, to: Vec2, seconds: number): Vec2[] {
  const far = Math.hypot(to.x - from.x, to.z - from.z);
  const target = { x: ((to.x - from.x) / far) * WALK_SPEED, z: ((to.z - from.z) / far) * WALK_SPEED };
  let at = from;
  let velocity: Velocity = STILL;
  const path = [at];
  for (let i = 0; i < seconds / DT; i++) {
    const step = travelStep(velocity, target, DT);
    const next = resolveMove(at, { x: at.x + step.dx, z: at.z + step.dz }, facts.obstacles, RADIUS, facts.bounds);
    velocity = clipVelocity(step.velocity, step, { dx: next.x - at.x, dz: next.z - at.z });
    at = next;
    path.push(at);
  }
  return path;
}

const inside = (p: Vec2) => facts.obstacles.some((b) => p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ);

test("the view opens only for ?view=corner", () => {
  assert.equal(cornerRequested("?view=corner&renderer=webgl"), true);
  assert.equal(cornerRequested(""), false);
  assert.equal(cornerRequested("?view=plaza"), false);
});

test("a player starts on open ground", () => {
  const clear = facts.obstacles.every((b) => CORNER_SPAWN.x < b.minX - RADIUS || CORNER_SPAWN.x > b.maxX + RADIUS || CORNER_SPAWN.z < b.minZ - RADIUS || CORNER_SPAWN.z > b.maxZ + RADIUS);
  assert.ok(clear);
});

test("nobody walks into the cafe, the fountain or the garden wall", () => {
  for (const to of [{ x: 0, z: 0 }, facts.fountain, { x: -10, z: -5 }, { x: 12, z: -6 }]) {
    const path = walk(CORNER_SPAWN, to, 12);
    assert.ok(!path.some(inside), `walked into something on the way to ${JSON.stringify(to)}`);
  }
});

test("the fountain's middle stays out of reach from every side", () => {
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    const from = { x: facts.fountain.x + 5.2 * Math.cos(a), z: facts.fountain.z + 5.2 * Math.sin(a) };
    if (inside(from)) continue;
    const near = Math.min(...walk(from, facts.fountain, 6).map((p) => Math.hypot(p.x - facts.fountain.x, p.z - facts.fountain.z)));
    assert.ok(near > 2.5, `reached ${near.toFixed(2)} m from side ${i}`);
  }
});

test("a player can walk between the cafe and the fountain, and up to the cafe door", () => {
  const through = walk({ x: 1.6, z: 9 }, { x: 1.6, z: 0 }, 3).at(-1)!;
  assert.ok(through.z < 6, `stopped at ${JSON.stringify(through)}`);
  const door = walk({ x: -1.85, z: 8 }, { x: -1.85, z: 0 }, 4).at(-1)!;
  assert.ok(door.z < 3, `stopped at ${JSON.stringify(door)}`);
});

test("the cafe floor is one low step up, and the paving is flat", () => {
  assert.equal(floorAt(facts.floors, CORNER_SPAWN.x, CORNER_SPAWN.z), 0);
  const floor = floorAt(facts.floors, -1.85, 3);
  assert.ok(floor > 0.2 && floor < 0.3);
});

test("only the walls stop the camera", () => {
  assert.equal(tallObstacles(facts).length, 3);
});

test("a broken facts file is refused", () => {
  assert.throws(() => parseCornerFacts("{}"), /corner facts/);
  assert.throws(() => parseCornerFacts(JSON.stringify({ ...JSON.parse(raw), light: { scale: 0, encoding: "srgb" } })), /corner facts/);
});
