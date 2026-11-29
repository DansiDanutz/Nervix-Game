/**
 * Instance setup for a BatchedMesh whose instances are coloured later (crowdBatch.ts).
 * The WebGPU renderer builds a batch's shader once, from whether its per-instance colour texture
 * exists at that moment; a colour set after the first draw is never read and the figures stay
 * white. So every instance gets its colour (white) up front, before the batch is ever drawn.
 */
import * as THREE from "three";

const WHITE = Object.freeze(new THREE.Color(1, 1, 1));

/** Adds `capacity` hidden, white instances of geometry `geometryId` to `mesh`. */
export function addHiddenInstances(mesh: THREE.BatchedMesh, geometryId: number, capacity: number): void {
  for (let i = 0; i < capacity; i++) {
    const instance = mesh.addInstance(geometryId);
    mesh.setColorAt(instance, WHITE);
    mesh.setVisibleAt(instance, false);
  }
}
