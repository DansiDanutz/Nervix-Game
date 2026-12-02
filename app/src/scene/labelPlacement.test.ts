// Run: node --test app/src/scene/labelPlacement.test.ts (three core only)
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { LABEL_WRAPPER_CSS, labelInnerStyle, labelPlacement, labelTransform } from "./labelPlacement.ts";

const camera = () => {
  const c = new THREE.PerspectiveCamera(55, 1280 / 720, 0.1, 100);
  c.position.set(0, 2, 10);
  c.lookAt(0, 2, 0);
  c.updateMatrixWorld();
  return c;
};
const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const SIZE = { width: 1280, height: 720 };

test("a point straight ahead projects to the middle of the canvas, scaled by distance like drei <Html>", () => {
  const c = camera();
  const p = labelPlacement(at(0, 2, 0), c, SIZE, { distanceFactor: 10, zIndexRange: [16777271, 0] });
  assert.ok(Math.abs(p.x - 640) < 1e-6 && Math.abs(p.y - 360) < 1e-6);
  assert.equal(p.behind, false);
  // drei objectScale: 1 / (2 * tan(fov / 2) * distance), times the distance factor.
  const expected = (1 / (2 * Math.tan((55 * Math.PI) / 360) * 10)) * 10;
  assert.ok(Math.abs(p.scale - expected) < 1e-9);
  const far = labelPlacement(at(0, 2, -20), c, SIZE, { distanceFactor: 10, zIndexRange: [16777271, 0] });
  assert.ok(far.scale < p.scale, "farther labels draw smaller");
  assert.ok(far.zIndex < p.zIndex, "nearer labels stack on top");
});

test("a point behind the camera is hidden; no distance factor keeps scale 1", () => {
  const c = camera();
  assert.equal(labelPlacement(at(0, 2, 20), c, SIZE, { zIndexRange: [20, 0] }).behind, true);
  assert.equal(labelPlacement(at(3, 2, 0), c, SIZE, { zIndexRange: [20, 0] }).scale, 1);
  const right = labelPlacement(at(3, 2, 0), c, SIZE, { zIndexRange: [20, 0] });
  assert.ok(right.x > 640, "a point to the right projects right of centre");
});

test("labelTransform is the CSS drei wrote", () => {
  assert.equal(labelTransform({ x: 10.5, y: 20, scale: 0.5, behind: false, zIndex: 3 }), "translate3d(10.5px,20px,0) scale(0.5)");
});

test("the two placement wrappers never take a pointer event: only a label's own content can", () => {
  assert.match(LABEL_WRAPPER_CSS, /(^|;)pointer-events:none;/);
  assert.equal(labelInnerStyle(true).pointerEvents, "none");
  assert.equal(labelInnerStyle(false).pointerEvents, "none");
  // Placement is unchanged: the outer wrapper starts hidden at the origin, the inner one centres the label.
  assert.match(LABEL_WRAPPER_CSS, /^position:absolute;top:0;left:0;transform-origin:0 0;display:none;/);
  assert.deepEqual({ ...labelInnerStyle(true) }, { position: "absolute", transform: "translate3d(-50%,-50%,0)", pointerEvents: "none" });
  assert.equal(labelInnerStyle(false).transform, "none");
});
