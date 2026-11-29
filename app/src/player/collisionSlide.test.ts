// Run from app/: node --test src/player/collisionSlide.test.ts
// Sliding along the fountain basin popped (per-frame speed 0, 0.38, 0, 0.29, 0 m/s): an axis move
// that would end inside a box was dropped whole instead of stopping at the contact.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveMove, type Box, type Vec2 } from "./cameraRig.ts";
import { clipVelocity, STILL, travelStep, WALK_SPEED, type Velocity } from "../input/movement.ts";

const R = 0.35;
const DT = 1 / 60;
const manifest = JSON.parse(readFileSync(new URL("../../public/slice/manifest.json", import.meta.url), "utf8"));
const plaza = manifest.runtime_layout.plaza as { obstacles: Box[]; bounds: Box };

/** Walk toward `dir` for `frames` frames with the controller's step, collision and velocity clip. */
function walk(from: Vec2, dir: Vec2, frames: number, obstacles: Box[], bounds: number | Box = 50) {
  let p = from;
  let v: Velocity = STILL;
  const len = Math.hypot(dir.x, dir.z);
  const target = { x: (dir.x / len) * WALK_SPEED, z: (dir.z / len) * WALK_SPEED };
  const out: Vec2[] = [p];
  for (let i = 0; i < frames; i++) {
    const step = travelStep(v, target, DT);
    const next = resolveMove(p, { x: p.x + step.dx, z: p.z + step.dz }, obstacles, R, bounds);
    v = clipVelocity(step.velocity, step, { dx: next.x - p.x, dz: next.z - p.z });
    p = next;
    out.push(p);
  }
  return out;
}

const speeds = (path: Vec2[]) => path.slice(1).map((p, i) => Math.hypot(p.x - path[i].x, p.z - path[i].z) / DT);

test("a head-on move stops at the contact, not short of it", () => {
  const box = { minX: -1, maxX: 1, minZ: -1, maxZ: 1 };
  assert.deepEqual(resolveMove({ x: 0, z: 2 }, { x: 0, z: 0.5 }, [box], 0.3, 50), { x: 0, z: 1.3 });
  const path = walk({ x: 0, z: 3 }, { x: 0, z: -1 }, 60, [box]);
  assert.ok(Math.abs(path.at(-1)!.z - (1 + R)) < 1e-9, `stopped at ${path.at(-1)!.z}`);
  // Once stopped it stays stopped: no creeping 0 / 0.3 / 0 m/s frames against the face.
  const v = speeds(path);
  const first = v.findIndex((s) => s === 0);
  assert.ok(first > 0 && v.slice(first).every((s) => s === 0), `speeds after contact ${v.slice(first, first + 6).map((s) => s.toFixed(2))}`);
});

test("sliding along a wall at a shallow angle keeps a steady speed (no popping frames)", () => {
  const wall = { minX: -50, maxX: 50, minZ: -1, maxZ: 1 };
  // 20 degrees into the wall, starting just off it.
  const path = walk({ x: 0, z: 1 + R + 0.05 }, { x: Math.cos(0.35), z: -Math.sin(0.35) }, 90, [wall]);
  const v = speeds(path).slice(20);
  assert.ok(Math.min(...v) > 0.5, `a frame nearly stopped: ${Math.min(...v).toFixed(2)} m/s`);
  const changes = v.slice(1).map((s, i) => Math.abs(s - v[i]));
  assert.ok(Math.max(...changes) < 0.2, `speed jumped ${Math.max(...changes).toFixed(2)} m/s between frames`);
});

test("sliding around the real fountain basin never stalls for a frame", () => {
  // From the spawn street, aim a little south of the fountain centre: the basin's east face turns the walk.
  const path = walk({ x: 8, z: 0.6 }, { x: -1, z: -0.25 }, 180, plaza.obstacles, plaza.bounds);
  const v = speeds(path).slice(15);
  const touching = v.findIndex((s, i) => i > 0 && s < v[i - 1] - 0.5);
  const after = v.slice(Math.max(0, touching + 3));
  const stalls = after.filter((s, i) => s < 0.05 && i > 0 && after[i - 1] > 0.2 && (after[i + 1] ?? 0) > 0.2);
  assert.equal(stalls.length, 0, `stall frames between moving frames: ${stalls.length}`);
});

test("a box the player already overlaps never traps the move", () => {
  const box = { minX: -1, maxX: 1, minZ: -1, maxZ: 1 };
  const out = resolveMove({ x: 0, z: 1.2 }, { x: 0, z: 1.5 }, [box], 0.3, 50);
  assert.equal(out.z, 1.5);
});
