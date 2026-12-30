import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { VIEW, thirdPersonFrame, type Vec3 } from "./cameraRig.ts";
import { viewForAspect } from "./portraitView.ts";
import { zoomedRig } from "./zoomRig.ts";

const SPAWN = { x: 19, z: 0.6 };
const LOOK = { yaw: Math.PI / 2, pitch: VIEW.exterior.pitch };
const PHONE = 390 / 844;
const HALF_FOV = Math.tan((55 * Math.PI) / 360);
/** The touch pad's top edge on a 390x844 phone: 16 px inset and three rows. */
const PAD_TOP_NDC = 1 - (2 * (844 - 172)) / 844;

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(a.x, a.y, a.z); return { x: a.x / l, y: a.y / l, z: a.z / l }; };
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
function project(p: Vec3, camera: Vec3, target: Vec3, aspect: number) {
  const f = unit(sub(target, camera));
  const r = unit(cross(f, { x: 0, y: 1, z: 0 }));
  const v = sub(p, camera);
  const d = dot(v, f) * HALF_FOV;
  return { x: dot(v, r) / (d * aspect), y: dot(v, cross(r, f)) / d };
}

/** The 1.8 m figure's box on screen, standing at the arrival point. */
function figure(view: typeof VIEW.exterior, aspect: number) {
  const { camera, target } = thirdPersonFrame(SPAWN, LOOK, view);
  const pts = [-0.35, 0.35].flatMap((dz) => [0, 1.8].map((y) => project({ x: SPAWN.x, y, z: SPAWN.z + dz }, camera, target, aspect)));
  return { minX: Math.min(...pts.map((p) => p.x)), maxX: Math.max(...pts.map((p) => p.x)), top: Math.max(...pts.map((p) => p.y)), feet: Math.min(...pts.map((p) => p.y)),
    fountainFoot: project({ x: 3, y: 0, z: 0 }, camera, target, aspect), fountainTop: project({ x: 0, y: 4.5, z: 0 }, camera, target, aspect) };
}

test("wide frames keep the very same rig: the desktop view is untouched", () => {
  for (const aspect of [1, 1180 / 820, 16 / 9, 844 / 390]) {
    assert.equal(viewForAspect(VIEW.exterior, aspect, false), VIEW.exterior);
    assert.equal(viewForAspect(VIEW.interior, aspect, true), VIEW.interior);
  }
  assert.equal(viewForAspect(VIEW.exterior, Number.NaN, false), VIEW.exterior, "an unsized canvas");
});

test("before the change the figure stood outside an upright phone's picture", () => {
  assert.ok(figure(VIEW.exterior, PHONE).maxX < -1);
});

for (const [w, h] of [[320, 568], [390, 844], [430, 932]] as const) {
  test(`an upright ${w}x${h} phone shows the whole figure, under the fountain`, () => {
    const f = figure(viewForAspect(VIEW.exterior, w / h, false), w / h);
    assert.ok(f.minX > -0.6 && f.maxX < 0.6, `figure from ${f.minX.toFixed(2)} to ${f.maxX.toFixed(2)}`);
    assert.ok(f.feet > -1, `feet ${f.feet.toFixed(2)}`);
    assert.ok(f.top > PAD_TOP_NDC + 0.15, `head ${f.top.toFixed(2)} well above the buttons at ${PAD_TOP_NDC.toFixed(2)}`);
    assert.ok(f.top < f.fountainFoot.y - 0.02, `head ${f.top.toFixed(2)} under the fountain's foot ${f.fountainFoot.y.toFixed(2)}`);
    assert.ok(Math.abs(f.fountainFoot.x) < 0.25 && f.fountainTop.y < 0.6, "the fountain is whole and near the middle");
  });
}

test("indoors on an upright phone the figure is on screen, its head under the middle", () => {
  const view = viewForAspect(VIEW.interior, PHONE, true);
  const at = { x: 0, z: 2 };
  const { camera, target } = thirdPersonFrame(at, { yaw: 0, pitch: view.pitch }, view);
  const head = project({ x: 0, y: 1.8, z: 2 }, camera, target, PHONE);
  assert.ok(Math.abs(head.x) < 0.3 && head.y < -0.2, `head at ${head.x.toFixed(2)}, ${head.y.toFixed(2)}`);
});

test("the change between wide and upright is gradual, and views are reused", () => {
  const between = viewForAspect(VIEW.exterior, 0.8, false);
  assert.ok(between.shoulder < VIEW.exterior.shoulder && between.shoulder > viewForAspect(VIEW.exterior, PHONE, false).shoulder);
  assert.equal(viewForAspect(VIEW.exterior, PHONE, false), viewForAspect(VIEW.exterior, PHONE, false));
});

test("zoomed in or out on an upright phone the figure stays near the middle and the boom no longer than a desktop's", () => {
  const view = viewForAspect(VIEW.exterior, PHONE, false);
  assert.ok(zoomedRig(view, LOOK, [], 0.35, false, 0.9).view.shoulder <= view.shoulder);
  const farthest = zoomedRig(VIEW.exterior, LOOK, [], 3.5, false, 0.9).view.distance;
  assert.ok(zoomedRig(view, LOOK, [], 3.5, false, 0.9).view.distance <= farthest);
});

test("the player's camera and the Market Corner's seats both read the frame's shape", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(read("./PlayerController.tsx"), /viewForAspect\(interior \? VIEW\.interior : VIEW\.exterior, size\.width \/ size\.height, interior\)/);
  assert.match(read("../world/useMarketSeat.ts"), /viewForAspect\(/);
});
