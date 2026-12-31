// Run: node --test app/src/world3d/skinnedMerge.test.ts (Node type stripping; three core and examples only)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { parseK1Kit, presetDressing } from "../world/locomotionKit.ts";
import { disposeSkeletons, mergeByMaterial, shareSkeleton } from "./skinnedMerge.ts";

const KIT_DIR = new URL("../../public/kits/k1/", import.meta.url);
const kit = parseK1Kit(JSON.parse(readFileSync(new URL("manifest.json", KIT_DIR), "utf8")));
const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
  const bytes = readFileSync(new URL(kit.glb, KIT_DIR));
  new GLTFLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "", resolve, reject);
});

/** A clone dressed as `preset` (visibility only), posed mid-walk. */
function dressed(preset: string) {
  const root = cloneSkinned(gltf.scene);
  const { partNodes, shown } = presetDressing(kit, preset);
  root.traverse((o) => {
    if (partNodes.has(o.name)) o.visible = shown.has(o.name);
  });
  const mixer = new THREE.AnimationMixer(root);
  const walk = mixer.clipAction(THREE.AnimationClip.findByName(gltf.animations, "walk"));
  walk.play();
  walk.time = 0.3;
  mixer.update(0);
  root.updateMatrixWorld(true);
  return root;
}

function visibleSkinned(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const out: THREE.SkinnedMesh[] = [];
  root.traverseVisible((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) out.push(o as THREE.SkinnedMesh);
  });
  return out;
}

/** Every drawn vertex, skinned at the current pose, in world space, rounded and sorted per material. */
function skinnedVertices(root: THREE.Object3D): Map<string, string[]> {
  root.updateMatrixWorld(true);
  const out = new Map<string, string[]>();
  const v = new THREE.Vector3();
  for (const mesh of visibleSkinned(root)) {
    const name = (mesh.material as THREE.Material).name;
    const pos = mesh.geometry.getAttribute("position");
    const list = out.get(name) ?? [];
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      mesh.applyBoneTransform(i, v);
      v.applyMatrix4(mesh.matrixWorld);
      list.push(`${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`);
    }
    out.set(name, list);
  }
  for (const list of out.values()) list.sort();
  return out;
}

test("a dressed copy drives every mesh from one skeleton", () => {
  const root = dressed("burgundy");
  const before = new Set(visibleSkinned(root).map((m) => m.skeleton));
  assert.ok(before.size > 1, `SkeletonUtils.clone gives one skeleton per mesh (${before.size})`);
  const shared = shareSkeleton(root);
  const after = new Set<THREE.Skeleton>();
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) after.add((o as THREE.SkinnedMesh).skeleton);
  });
  assert.deepEqual([...after], [shared]);
});

for (const preset of kit.presets.map((p) => p.id)) {
  test(`${preset}: one skinned mesh per material, skinning exactly as before`, () => {
    const root = dressed(preset);
    shareSkeleton(root);
    const expected = skinnedVertices(root);
    const drawnBefore = visibleSkinned(root).length;
    const result = mergeByMaterial(root);
    const drawn = visibleSkinned(root);
    assert.equal(drawn.length, result.meshes);
    assert.ok(drawn.length <= Object.keys(kit.slots).length, `${drawn.length} meshes for ${drawnBefore} primitives`);
    assert.ok(drawn.length < drawnBefore, "fewer draw calls");
    assert.equal(new Set(drawn.map((m) => m.material)).size, drawn.length, "one mesh per material");
    assert.equal(new Set(drawn.map((m) => m.skeleton)).size, 1, "still one skeleton");
    assert.deepEqual(skinnedVertices(root), expected);
    result.geometries.forEach((g) => g.dispose());
  });
}

test("a part the renderer has drawn (extra attribute on the shared kit geometry) still merges", () => {
  const root = dressed("linen");
  shareSkeleton(root);
  const leather = visibleSkinned(root).filter((m) => (m.material as THREE.Material).name === "k1_leather");
  assert.ok(leather.length > 1, "linen shows several leather primitives");
  const drawn = leather[0].geometry.clone();
  drawn.setAttribute("tangent", new THREE.BufferAttribute(new Float32Array(drawn.getAttribute("position").count * 4), 4));
  leather[0].geometry = drawn;
  const expected = skinnedVertices(root);
  const result = mergeByMaterial(root);
  assert.deepEqual(skinnedVertices(root), expected);
  const merged = visibleSkinned(root).find((m) => (m.material as THREE.Material).name === "k1_leather")!;
  assert.equal(merged.geometry.getAttribute("tangent"), undefined, "only shared attributes are kept");
  result.geometries.forEach((g) => g.dispose());
});

test("a part whose skinIndex the WebGPU renderer widened to 32 bits still merges", () => {
  const root = dressed("linen");
  shareSkeleton(root);
  const leather = visibleSkinned(root).filter((m) => (m.material as THREE.Material).name === "k1_leather");
  const drawn = leather[0].geometry.clone();
  const skinIndex = drawn.getAttribute("skinIndex");
  assert.notEqual(skinIndex.array.constructor, Uint32Array, "the kit ships a narrower skinIndex");
  drawn.setAttribute("skinIndex", new THREE.BufferAttribute(new Uint32Array(skinIndex.array), 4));
  leather[0].geometry = drawn;
  const expected = skinnedVertices(root);
  const result = mergeByMaterial(root);
  assert.deepEqual(skinnedVertices(root), expected);
  const merged = visibleSkinned(root).find((m) => (m.material as THREE.Material).name === "k1_leather")!;
  assert.equal(merged.geometry.getAttribute("skinIndex").array.constructor, Uint32Array);
  result.geometries.forEach((g) => g.dispose());
});

test("disposeSkeletons frees each skeleton of a copy once (its bone texture), never the source's", () => {
  const root = cloneSkinned(gltf.scene);
  const skeletons = new Set<THREE.Skeleton>();
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) skeletons.add((o as THREE.SkinnedMesh).skeleton);
  });
  assert.ok(skeletons.size > 1, "SkeletonUtils.clone gives each mesh its own skeleton");
  const calls = new Map<THREE.Skeleton, number>();
  for (const sk of skeletons) {
    sk.computeBoneTexture();
    const own = sk.dispose.bind(sk);
    sk.dispose = () => {
      calls.set(sk, (calls.get(sk) ?? 0) + 1);
      own();
    };
  }
  const source = new Set<THREE.Skeleton>();
  gltf.scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) source.add((o as THREE.SkinnedMesh).skeleton);
  });
  const sourceTextures = [...source].map((sk) => sk.boneTexture);
  assert.equal(disposeSkeletons(root), skeletons.size);
  for (const sk of skeletons) {
    assert.equal(calls.get(sk), 1, "disposed exactly once");
    assert.equal(sk.boneTexture, null, "bone texture freed");
  }
  assert.deepEqual([...source].map((sk) => sk.boneTexture), sourceTextures, "the source scene keeps its skeletons");
  const shared = cloneSkinned(gltf.scene);
  shareSkeleton(shared);
  assert.equal(disposeSkeletons(shared), 1, "a shared skeleton is disposed once");
});

test("parts with the same bones but another bind pose keep their own skeleton (a face packed apart from its body)", () => {
  const bone = new THREE.Bone();
  const part = (offset: number) => {
    const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    mesh.bind(new THREE.Skeleton([bone], [new THREE.Matrix4().makeTranslation(0, offset, 0)]), new THREE.Matrix4());
    return mesh;
  };
  const [body, sleeve, face] = [part(0), part(0), part(1)];
  const root = new THREE.Group().add(bone, body, sleeve, face);
  const own = face.skeleton;
  shareSkeleton(root);
  assert.equal(sleeve.skeleton, body.skeleton);
  assert.equal(face.skeleton, own);
});
