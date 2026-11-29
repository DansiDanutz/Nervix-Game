// Run: node --test app/src/world3d/batchInstances.test.ts (Node type stripping; three core only)
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { addHiddenInstances } from "./batchInstances.ts";

const batchOf = (capacity: number) => {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.BatchedMesh(capacity, geometry.getAttribute("position").count, geometry.index!.count, new THREE.MeshStandardMaterial());
  return { mesh, id: mesh.addGeometry(geometry) };
};

test("adds `capacity` hidden instances of the geometry", () => {
  const { mesh, id } = batchOf(4);
  addHiddenInstances(mesh, id, 4);
  assert.equal(mesh.instanceCount, 4);
  for (let i = 0; i < 4; i++) {
    assert.equal(mesh.getVisibleAt(i), false);
    assert.equal(mesh.getGeometryIdAt(i), id);
  }
});

test("the per-instance colour texture exists before the first draw (WebGPU builds the shader without it otherwise)", () => {
  const { mesh, id } = batchOf(3);
  addHiddenInstances(mesh, id, 3);
  assert.notEqual((mesh as unknown as { _colorsTexture: THREE.DataTexture | null })._colorsTexture, null);
  const c = new THREE.Color();
  for (let i = 0; i < 3; i++) assert.deepEqual(mesh.getColorAt(i, c).toArray(), [1, 1, 1]);
});
