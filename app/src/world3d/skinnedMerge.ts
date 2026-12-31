/**
 * Draw-call and bone-upload trims for a dressed K1 copy (k1Dress.ts).
 *
 * - shareSkeleton: SkeletonUtils.clone gives every SkinnedMesh of a copy its own Skeleton over the
 *   same cloned bones, so a K1 figure uploaded 22 bone palettes per frame (and on WebGL owned 22
 *   bone textures) where one does. Every mesh is rebound to the first mesh's skeleton.
 * - mergeByMaterial: the kit exports each part as one primitive per material (22 skinned meshes,
 *   13 or so shown per preset). The shown ones are merged into one SkinnedMesh per material, so a
 *   figure draws in at most one call per material slot (8), shadows included.
 *
 * Both run once per dressed copy, after the preset's part visibility is set; the copy's part nodes
 * stay in the tree (with their visibility) but hold no meshes afterwards. Imports three only, so it
 * is unit-tested with Node type stripping (skinnedMerge.test.ts, on the shipped GLB).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

function shown(o: THREE.Object3D): boolean {
  for (let cur: THREE.Object3D | null = o; cur; cur = cur.parent) if (!cur.visible) return false;
  return true;
}

function skinnedMeshes(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const out: THREE.SkinnedMesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) out.push(o as THREE.SkinnedMesh);
  });
  return out;
}

const sameBones = (a: readonly THREE.Bone[], b: readonly THREE.Bone[]) => a.length === b.length && a.every((bone, i) => bone === b[i]);
/** Quantized meshes can carry their own scale in the inverse bind matrices: those need their own skeleton. */
const sameInverses = (a: readonly THREE.Matrix4[], b: readonly THREE.Matrix4[]) =>
  a.length === b.length && a.every((m, i) => m.elements.every((v, k) => Math.abs(v - b[i].elements[k]) < 1e-5));

/** Rebinds every SkinnedMesh under `root` that drives the same bones from the same bind pose to one Skeleton. Returns it. */
export function shareSkeleton(root: THREE.Object3D): THREE.Skeleton | null {
  const meshes = skinnedMeshes(root);
  if (meshes.length === 0) return null;
  const shared = meshes[0].skeleton;
  for (const mesh of meshes) {
    if (mesh.skeleton === shared || !sameBones(mesh.skeleton.bones, shared.bones) || !sameInverses(mesh.skeleton.boneInverses, shared.boneInverses)) continue;
    mesh.bind(shared, mesh.bindMatrix);
  }
  return shared;
}

/**
 * Frees every Skeleton a copy's SkinnedMeshes use, once each: WebGL gives a skeleton a bone
 * DataTexture the first time it is drawn, and only Skeleton.dispose() releases it. Call when the
 * copy unmounts. Returns how many skeletons were disposed.
 */
export function disposeSkeletons(root: THREE.Object3D): number {
  const skeletons = new Set(skinnedMeshes(root).map((m) => m.skeleton));
  skeletons.forEach((s) => s.dispose());
  return skeletons.size;
}

/** Attribute names every geometry carries (a renderer may add its own to a geometry it has drawn). */
function sharedAttributes(geometries: readonly THREE.BufferGeometry[]): readonly string[] {
  const [first, ...rest] = geometries;
  return Object.keys(first.attributes).filter((name) => rest.every((g) => g.getAttribute(name)));
}

type TypedArrayConstructor = new (source: ArrayLike<number>) => THREE.TypedArray;

/**
 * The array type each attribute is merged as: the widest one among the parts. The WebGPU renderer
 * widens a drawn geometry's 8-bit skinIndex to 32 bits in place, so one part of a material can
 * arrive Uint32 while its siblings are still Uint8 (mergeGeometries needs one type).
 */
function widestArrays(geometries: readonly THREE.BufferGeometry[], attributes: readonly string[]): ReadonlyMap<string, TypedArrayConstructor> {
  return new Map(
    attributes.map((name) => {
      const arrays = geometries.map((g) => g.getAttribute(name).array);
      const widest = arrays.reduce((a, b) => (b.BYTES_PER_ELEMENT > a.BYTES_PER_ELEMENT ? b : a));
      return [name, widest.constructor as TypedArrayConstructor] as const;
    }),
  );
}

/**
 * A copy of the mesh's geometry with only the given attributes (as the given array types), re-expressed in `target`'s bind space, so it
 * skins identically under the target's bindMatrix.
 */
function inBindSpace(mesh: THREE.SkinnedMesh, arrays: ReadonlyMap<string, TypedArrayConstructor>, targetBindInverse: THREE.Matrix4): THREE.BufferGeometry {
  const source = mesh.geometry;
  const geometry = new THREE.BufferGeometry();
  for (const [name, Array] of arrays) {
    const attribute = source.getAttribute(name) as THREE.BufferAttribute;
    const copy = attribute.array instanceof Array ? attribute.clone() : new THREE.BufferAttribute(new Array(attribute.array), attribute.itemSize, attribute.normalized);
    geometry.setAttribute(name, copy);
  }
  if (source.index) geometry.setIndex(source.index.clone());
  const toTarget = new THREE.Matrix4().multiplyMatrices(targetBindInverse, mesh.bindMatrix);
  if (!toTarget.equals(new THREE.Matrix4())) geometry.applyMatrix4(toTarget);
  return geometry;
}

/** What mergeGeometries compares, for the error message. */
function signature(g: THREE.BufferGeometry): string {
  const attrs = Object.entries(g.attributes).map(([name, a]) => `${name}:${a.itemSize}:${a.normalized}:${a.array.constructor.name}`);
  return `${g.index ? "indexed" : "flat"} ${attrs.join(",")} morph:${Object.keys(g.morphAttributes).join(",")}`;
}

export interface MergeResult {
  /** Geometries created for the merged meshes; the caller disposes them with the copy. */
  readonly geometries: readonly THREE.BufferGeometry[];
  /** Skinned meshes drawn after the merge. */
  readonly meshes: number;
}

/**
 * Merges the shown SkinnedMeshes under `root` that share a skeleton into one SkinnedMesh per
 * material, added to `root`; the merged sources are removed from the tree. Hidden meshes stay
 * where they are. Shadow and culling flags are taken from the first mesh of each group.
 */
export function mergeByMaterial(root: THREE.Object3D): MergeResult {
  root.updateMatrixWorld(true);
  const groups = new Map<THREE.Material, THREE.SkinnedMesh[]>();
  for (const mesh of skinnedMeshes(root)) {
    if (!shown(mesh) || Array.isArray(mesh.material)) continue;
    groups.set(mesh.material, [...(groups.get(mesh.material) ?? []), mesh]);
  }
  const geometries: THREE.BufferGeometry[] = [];
  let meshes = 0;
  for (const [material, group] of groups) {
    meshes += 1;
    if (group.length === 1) continue;
    const first = group[0];
    const targetBindInverse = first.bindMatrix.clone().invert();
    const sources = group.map((m) => m.geometry);
    const arrays = widestArrays(sources, sharedAttributes(sources));
    const parts = group.map((m) => inBindSpace(m, arrays, targetBindInverse));
    const merged = mergeGeometries(parts);
    parts.forEach((g) => g.dispose());
    if (!merged) throw new Error(`K1 merge: the ${material.name} parts have different attributes: ${parts.map(signature).join(" | ")}`);
    const mesh = new THREE.SkinnedMesh(merged, material);
    mesh.name = `${first.name}_merged`;
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.frustumCulled = first.frustumCulled;
    mesh.bind(first.skeleton, first.bindMatrix);
    root.add(mesh);
    group.forEach((m) => m.removeFromParent());
    geometries.push(merged);
  }
  return Object.freeze({ geometries: Object.freeze(geometries), meshes });
}
