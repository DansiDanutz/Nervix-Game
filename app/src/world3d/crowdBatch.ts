/**
 * The mid-distance K1 crowd as one BatchedMesh per material slot (RemoteCrowdK1.tsx bakes the
 * geometries): every shape and pose lives in the same batch, and each player is one instance per
 * slot that picks its variant (preset shape x gait pose) every frame. So draw calls stay at one per
 * slot (8) however many shapes and gait frames are on screen. Nothing allocates per frame.
 */
import * as THREE from "three";
import { CROWD_LIMITS, type CrowdEntry } from "../world/remoteCrowd";
import { crowdPoseIndex } from "../world/locomotion";
import { variantOf, type K1CrowdFigure } from "./RemoteCrowdK1";
import { noRaycast, presetSlotColour, type PresetColours } from "./RemoteCrowdParts";
import { addHiddenInstances } from "./batchInstances";

export interface SlotBatch {
  readonly slot: string;
  readonly mesh: THREE.BatchedMesh;
  /** Batch geometry id per variant, -1 where the variant has no geometry in this slot. */
  readonly ids: readonly number[];
}

const count = (geometries: readonly THREE.BufferGeometry[], f: (g: THREE.BufferGeometry) => number) => geometries.reduce((n, g) => n + f(g), 0);

/** One batch per slot with every variant's geometry and `capacity` hidden instances. */
export function createSlotBatches(figure: K1CrowdFigure, capacity: number = CROWD_LIMITS.fullCap): readonly SlotBatch[] {
  return Object.freeze(
    figure.slots.map((slot) => {
      const present = slot.geometries.filter((g): g is THREE.BufferGeometry => g !== null);
      const vertices = count(present, (g) => g.getAttribute("position").count);
      const indices = count(present, (g) => g.index?.count ?? 0);
      const mesh = new THREE.BatchedMesh(capacity, vertices, indices, slot.material);
      mesh.name = `crowd_mid_${slot.slot}`;
      mesh.frustumCulled = false;
      mesh.perObjectFrustumCulled = false;
      mesh.sortObjects = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.raycast = noRaycast;
      const ids = slot.geometries.map((g) => (g ? mesh.addGeometry(g) : -1));
      const first = ids.find((id) => id >= 0) ?? 0;
      addHiddenInstances(mesh, first, capacity);
      return Object.freeze({ slot: slot.slot, mesh, ids: Object.freeze(ids) });
    }),
  );
}

// Render-loop scratch (reused every frame, never shared outside this module).
const scratch = { m: new THREE.Matrix4(), pos: new THREE.Vector3(), quat: new THREE.Quaternion(), one: new THREE.Vector3(1, 1, 1), up: new THREE.Vector3(0, 1, 0) };

/**
 * Draws `entries` (the mid tier, nearest first, at most the batch capacity): each one's shape from
 * its preset, its gait frame from its speed and `phases`, its colours from the preset palette.
 */
export function writeSlotBatches(
  batches: readonly SlotBatch[],
  figure: K1CrowdFigure,
  entries: readonly CrowdEntry[],
  phases: ReadonlyMap<string, number>,
  colours: PresetColours,
): void {
  for (const batch of batches) {
    const capacity = batch.mesh.maxInstanceCount;
    for (let i = 0; i < capacity; i++) {
      const e = i < entries.length ? entries[i] : null;
      const id = e ? batch.ids[variantOf(figure.shapeIndex(e.preset), crowdPoseIndex(e.speed, phases.get(e.id) ?? 0))] : -1;
      if (!e || id < 0) {
        batch.mesh.setVisibleAt(i, false);
        continue;
      }
      scratch.pos.set(e.x, 0, e.z);
      scratch.quat.setFromAxisAngle(scratch.up, e.bodyYaw);
      batch.mesh.setGeometryIdAt(i, id);
      batch.mesh.setMatrixAt(i, scratch.m.compose(scratch.pos, scratch.quat, scratch.one));
      batch.mesh.setColorAt(i, presetSlotColour(colours, e.preset, batch.slot));
      batch.mesh.setVisibleAt(i, true);
    }
  }
}

export function disposeSlotBatches(batches: readonly SlotBatch[]): void {
  batches.forEach((b) => b.mesh.dispose());
}
