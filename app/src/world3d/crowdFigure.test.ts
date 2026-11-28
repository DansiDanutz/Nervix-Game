// Run: node --test app/src/world3d/crowdFigure.test.ts (Node type stripping; three core and examples only)
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { bakeCrowdParts, figureHeight } from "./crowdFigure.ts";

/** A 2-bone skinned column (0..2 m) in material `m_tunic`, plus a static hat and a hidden part. */
function rig() {
  const root = new THREE.Group();
  const hips = new THREE.Bone();
  hips.name = "hips";
  const chest = new THREE.Bone();
  chest.name = "chest";
  chest.position.y = 1;
  hips.add(chest);
  root.add(hips);
  const box = new THREE.BoxGeometry(0.4, 2, 0.4, 1, 2, 1).translate(0, 1, 0);
  const pos = box.getAttribute("position");
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const upper = pos.getY(i) > 1.01;
    skinIndex.push(upper ? 1 : 0, 0, 0, 0);
    skinWeight.push(1, 0, 0, 0);
  }
  box.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
  box.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeight, 4));
  const body = new THREE.SkinnedMesh(box, new THREE.MeshStandardMaterial({ name: "m_tunic", roughness: 0.7 }));
  body.add(hips);
  root.add(body);
  root.updateMatrixWorld(true);
  body.bind(new THREE.Skeleton([hips, chest]));
  const hat = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 4).translate(0, 2.1, 0), new THREE.MeshStandardMaterial({ name: "m_hair" }));
  root.add(hat);
  const hidden = new THREE.Mesh(new THREE.BoxGeometry(5, 5, 5), new THREE.MeshStandardMaterial({ name: "m_tunic" }));
  hidden.visible = false;
  root.add(hidden);
  return { root, chest };
}

const SLOTS: Readonly<Record<string, string>> = Object.freeze({ m_tunic: "tunic", m_hair: "hair" });
const slotOf = (name: string) => SLOTS[name] ?? null;

test("one static part per material slot, hidden parts left out, skinning attributes dropped", () => {
  const { root } = rig();
  const parts = bakeCrowdParts(root, slotOf);
  assert.deepEqual(parts.map((p) => p.slot).sort(), ["hair", "tunic"]);
  for (const p of parts) {
    assert.equal(p.geometry.getAttribute("skinIndex"), undefined);
    assert.ok(p.geometry.getAttribute("normal"), `${p.slot} has normals`);
    assert.equal(p.locals.length, 1);
  }
  assert.ok(Object.isFrozen(parts));
  const tunic = parts.find((p) => p.slot === "tunic")!;
  tunic.geometry.computeBoundingBox();
  assert.ok(tunic.geometry.boundingBox!.max.x < 1, "the hidden 5 m box is not baked in");
});

test("the bake follows the current pose of the skeleton", () => {
  const { root, chest } = rig();
  chest.rotation.z = Math.PI / 2; // fold the upper half sideways
  root.updateMatrixWorld(true);
  const tunic = bakeCrowdParts(root, slotOf).find((p) => p.slot === "tunic")!;
  tunic.geometry.computeBoundingBox();
  const bb = tunic.geometry.boundingBox!;
  assert.ok(bb.max.y < 1.6, `folded top ${bb.max.y} is lower than the 2 m rest top`);
  assert.ok(bb.min.x < -0.5, `folded half swings to -x (${bb.min.x})`);
});

test("materials whose names map to no slot are skipped; the source is never modified", () => {
  const { root } = rig();
  const before = (root.children[1] as THREE.SkinnedMesh).geometry.getAttribute("position").array.slice();
  const parts = bakeCrowdParts(root, (name) => (name === "m_hair" ? "hair" : null));
  assert.deepEqual(parts.map((p) => p.slot), ["hair"]);
  assert.deepEqual((root.children[1] as THREE.SkinnedMesh).geometry.getAttribute("position").array, before);
});

test("figureHeight is the top of the baked parts above the ground", () => {
  const { root } = rig();
  const h = figureHeight(bakeCrowdParts(root, slotOf));
  assert.ok(Math.abs(h - 2.3) < 1e-6, `height ${h}`);
});
