// Run: node --test app/src/scene/labelPlacement.test.ts (three core only)
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { LABEL_LAYER_ATTRIBUTE, LABEL_LAYER_CSS, LABEL_LAYER_Z_TOP, PLACE_LABEL_Z_RANGE, SPEECH_Z_RANGE, labelPlacement, labelTransform } from "./labelPlacement.ts";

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

test("the label layer is its own stacking context under the HUD and takes no pointer events", () => {
  const rules = Object.fromEntries(LABEL_LAYER_CSS.split(";").filter(Boolean).map((rule) => rule.split(":")));
  // Positioned with a z-index: a stacking context, so no label's z-index (up to 16777271) reaches past the layer.
  assert.equal(rules.position, "absolute");
  assert.equal(rules["z-index"], "0");
  // Inherited by every label in the layer: none of them is a pointer target.
  assert.equal(rules["pointer-events"], "none");
  // At the wrapper's origin and of no size, so labels are placed exactly as before and the layer covers nothing.
  assert.deepEqual([rules.top, rules.left, rules.width, rules.height], ["0", "0", "0", "0"]);
  assert.equal(LABEL_LAYER_ATTRIBUTE, "data-world-labels");
});

test("nearDistance stops a label growing once the camera is closer than it", () => {
  const c = camera();
  const options = { distanceFactor: 10, zIndexRange: [20, 0] as const, nearDistance: 4 };
  const atCap = labelPlacement(at(0, 2, 6), c, SIZE, options);
  const closer = labelPlacement(at(0, 2, 9), c, SIZE, options);
  const touching = labelPlacement(at(0, 2, 9.99), c, SIZE, options);
  assert.ok(Math.abs(atCap.scale - (1 / (2 * Math.tan((55 * Math.PI) / 360) * 4)) * 10) < 1e-9);
  assert.equal(closer.scale, atCap.scale, "1 m away draws at the 4 m size");
  assert.equal(touching.scale, atCap.scale);
  assert.ok(Number.isFinite(touching.scale));
  assert.ok(closer.zIndex > atCap.zIndex, "the cap changes the size only: nearer still stacks on top");
});

test("nearDistance leaves labels beyond it, and labels without it, exactly as before", () => {
  const c = camera();
  const plain = { distanceFactor: 10, zIndexRange: [20, 0] as const };
  const far = at(0, 2, 0);
  assert.equal(labelPlacement(far, c, SIZE, { ...plain, nearDistance: 4 }).scale, labelPlacement(far, c, SIZE, plain).scale);
  const near = at(0, 2, 9);
  assert.ok(labelPlacement(near, c, SIZE, plain).scale > labelPlacement(near, c, SIZE, { ...plain, nearDistance: 4 }).scale);
  assert.equal(labelPlacement(near, c, SIZE, { zIndexRange: [20, 0], nearDistance: 4 }).scale, 1, "no distance factor: scale stays 1");
});

test("a speech bubble stacks above every place label, near or far, and nearer bubbles above farther ones", () => {
  const c = camera();
  // The hostess speaks at the far end of the camera's range; a door sign sits right in front of the lens.
  // Both ranges stay under the layer's top (the side panels sit one above it), and do not overlap.
  assert.ok(Math.max(...SPEECH_Z_RANGE, ...PLACE_LABEL_Z_RANGE) <= LABEL_LAYER_Z_TOP);
  assert.ok(SPEECH_Z_RANGE[1] > PLACE_LABEL_Z_RANGE[0]);
  const farBubble = labelPlacement(at(0, 2, -89), c, SIZE, { zIndexRange: SPEECH_Z_RANGE });
  const nearBubble = labelPlacement(at(0, 2, 5), c, SIZE, { zIndexRange: SPEECH_Z_RANGE });
  const nearSign = labelPlacement(at(0, 2, 9.85), c, SIZE, { zIndexRange: PLACE_LABEL_Z_RANGE });
  assert.ok(farBubble.zIndex > nearSign.zIndex, "a bubble across the room still covers a sign up close");
  assert.ok(nearBubble.zIndex > farBubble.zIndex);
});
