import * as THREE from "three";
import { boxProjectUv, VELVET_METRES_PER_REPEAT } from "./boxUv";

/** The kit's default box-projection repeat (openpoker_common.set_box_projection_uv). */
const DEFAULT_METRES_PER_REPEAT = 2.0;

const TEXTURE_SLOTS = ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "aoMap", "alphaMap", "bumpMap"] as const;

function sampled(m: THREE.Material): boolean {
  const record = m as unknown as Record<string, unknown>;
  return TEXTURE_SLOTS.some((slot) => record[slot] instanceof THREE.Texture);
}

export function metresPerRepeat(materialName: string): number {
  return /velvet/i.test(materialName) ? VELVET_METRES_PER_REPEAT : DEFAULT_METRES_PER_REPEAT;
}

/** Three floats per vertex, tightly packed (GLB attributes may be interleaved or quantised). */
function packed(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Float32Array {
  const out = new Float32Array(a.count * 3);
  for (let i = 0; i < a.count; i++) {
    out[i * 3] = a.getX(i);
    out[i * 3 + 1] = a.getY(i);
    out[i * 3 + 2] = a.getZ(i);
  }
  return out;
}

/** One UV'd copy per source geometry, shared by every clone of the same GLB (and freed with it). */
const withUv = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/**
 * Gives every textured mesh under `root` that has no UVs a world-space box projection, so its texture
 * shows instead of a single texel (and the WebGPU renderer stops warning about the missing attribute).
 * The source geometry is left alone: the mesh gets a copy with a `uv` attribute.
 */
export function fillMissingUvs(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const source = mesh.geometry;
    const { position, normal } = source.attributes;
    if (source.attributes.uv || !position || !normal) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const textured = materials.find(sampled);
    if (!textured) return;
    let copy = withUv.get(source);
    if (!copy) {
      copy = source.clone();
      const uv = boxProjectUv(packed(position), packed(normal), mesh.matrixWorld.elements, metresPerRepeat(textured.name));
      copy.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      withUv.set(source, copy);
    }
    mesh.geometry = copy;
  });
}
