/**
 * The remote crowd's K1 figure: a posed copy of the K1 kit baked into one static mesh per material
 * slot, at every crowd pose (idle and frames of the walk and run cycles, world/locomotion.ts
 * CROWD_POSES), so mid-distance players draw from a few batched meshes coloured per instance and
 * step through the baked gait frames by their own speed and phase (RemoteCrowdK1.tsx).
 * Skinning is applied once on the CPU at load.
 *
 * Imports three only, so it is unit-tested with Node type stripping (crowdFigure.test.ts).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CrowdPose } from "../world/locomotion";

export interface BakedPart {
  readonly key: string;
  /** Palette slot that colours this part (per instance). */
  readonly slot: string;
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;
  /** Part transforms in the figure frame; one instance per entry per player. */
  readonly locals: readonly THREE.Matrix4[];
}

function shown(o: THREE.Object3D): boolean {
  for (let cur: THREE.Object3D | null = o; cur; cur = cur.parent) if (!cur.visible) return false;
  return true;
}

/** Position and normal only, in the root's frame, with skinning applied at the current pose. */
function bakeMesh(mesh: THREE.Mesh, rootInverse: THREE.Matrix4): THREE.BufferGeometry {
  const source = mesh.geometry;
  const pos = source.getAttribute("position");
  const toRoot = new THREE.Matrix4().multiplyMatrices(rootInverse, mesh.matrixWorld);
  const skinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? (mesh as THREE.SkinnedMesh) : null;
  const out = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (skinned) skinned.applyBoneTransform(i, v);
    v.applyMatrix4(toRoot);
    out[i * 3] = v.x;
    out[i * 3 + 1] = v.y;
    out[i * 3 + 2] = v.z;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(out, 3));
  if (source.index) geometry.setIndex(source.index.clone());
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Bakes every visible mesh under `root` (at its current pose) into one geometry per material slot.
 * `slotOf` maps a material name to its palette slot; unmapped materials are skipped. The source
 * scene is never modified.
 */
export function bakeCrowdParts(root: THREE.Object3D, slotOf: (materialName: string) => string | null): readonly BakedPart[] {
  root.updateMatrixWorld(true);
  const rootInverse = root.matrixWorld.clone().invert();
  const bySlot = new Map<string, { geometries: THREE.BufferGeometry[]; roughness: number; metalness: number }>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !shown(mesh) || Array.isArray(mesh.material)) return;
    const material = mesh.material as THREE.MeshStandardMaterial;
    const slot = slotOf(material.name);
    if (!slot) return;
    const entry = bySlot.get(slot) ?? { geometries: [], roughness: material.roughness ?? 0.8, metalness: material.metalness ?? 0 };
    bySlot.set(slot, { ...entry, geometries: [...entry.geometries, bakeMesh(mesh, rootInverse)] });
  });
  const parts = [...bySlot].map(([slot, { geometries, roughness, metalness }]) => {
    const geometry = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries);
    if (!geometry) throw new Error(`crowd figure: could not merge the ${slot} parts`);
    geometries.forEach((g) => g !== geometry && g.dispose());
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness, metalness });
    return Object.freeze({ key: slot, slot, geometry, material, locals: Object.freeze([new THREE.Matrix4()]) });
  });
  return Object.freeze(parts);
}

/** Top of the baked figure above y = 0 (m). */
export function figureHeight(parts: readonly BakedPart[]): number {
  const box = new THREE.Box3();
  for (const p of parts) {
    p.geometry.computeBoundingBox();
    if (p.geometry.boundingBox) box.union(p.geometry.boundingBox);
  }
  return box.isEmpty() ? 0 : box.max.y;
}

/**
 * Bakes `root` (a dressed skinned copy) at every pose: one slot -> part map per pose, in order.
 * Unknown clips bake the copy as it stands. Every node's transform is put back afterwards.
 */
export function bakePoses(
  root: THREE.Object3D,
  animations: readonly THREE.AnimationClip[],
  poses: readonly CrowdPose[],
  slotOf: (materialName: string) => string | null,
): readonly ReadonlyMap<string, BakedPart>[] {
  const mixer = new THREE.AnimationMixer(root);
  const rest: { o: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }[] = [];
  root.traverse((o) => rest.push({ o, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }));
  try {
    return Object.freeze(
      poses.map((pose) => {
        mixer.stopAllAction();
        const clip = THREE.AnimationClip.findByName(animations as THREE.AnimationClip[], pose.clip);
        if (clip) {
          const action = mixer.clipAction(clip);
          action.reset().play();
          action.time = pose.at * clip.duration;
          mixer.update(0);
        }
        return new Map(bakeCrowdParts(root, slotOf).map((p) => [p.slot, p] as const));
      }),
    );
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
    for (const { o, p, q, s } of rest) {
      o.position.copy(p);
      o.quaternion.copy(q);
      o.scale.copy(s);
    }
    root.updateMatrixWorld(true);
  }
}
