/**
 * AV2 hero kit access (A13 merchant, A15 traveler): one cached manifest load (world/k1KitCache,
 * world/heroKit parseHeroKit) and dressHero(), a skinned copy of a hero GLB. The hero carries its
 * own baked PBR textures, so a copy creates no materials; it only shares one skeleton per copy.
 */
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { createK1KitLoader } from "../world/k1KitCache";
import { parseHeroKit, type HeroKit } from "../world/heroKit";
import { useKitState, type KitState } from "./k1Dress";
import { disposeSkeletons, shareSkeleton } from "./skinnedMerge";

export const AV2_KIT_DIR = "/kits/av2";

/** Module-level: every hero figure shares one manifest fetch and one parse. */
export const loadHeroKit = createK1KitLoader(AV2_KIT_DIR, (url) => fetch(url), parseHeroKit);

/** The hero kit, loaded only when `enabled` (some figure wants a hero body). */
export function useHeroKit(enabled: boolean): KitState<HeroKit> {
  return useKitState(loadHeroKit, "AV2 hero", enabled);
}

export interface DressedHero {
  readonly root: THREE.Object3D;
  /** Frees the copy's skeleton (its bone texture); the GLB's own geometry and textures stay. Call on unmount. */
  dispose(): void;
}

/** A skinned copy of the hero scene; the source scene is never modified. */
export function dressHero(scene: THREE.Object3D): DressedHero {
  const root = cloneSkinned(scene);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // skinned bounds follow the bind pose, not the animation
  });
  shareSkeleton(root);
  return Object.freeze({ root, dispose: () => void disposeSkeletons(root) });
}

/** The authored happy clip throws the head back and to the side, which reads as haughty. */
const HEAD_TRACK = /(^|[./])(Head|Neck)\.quaternion$/;

/**
 * The hero clips under the names the gait mixer binds: idle, walk and run as authored, and
 * idle_happy as the talk clip (the merchant brightens while the player is near), its body only: the
 * head stays level, on the person spoken to.
 */
export function heroClips(animations: readonly THREE.AnimationClip[]): readonly THREE.AnimationClip[] {
  const happy = THREE.AnimationClip.findByName(animations as THREE.AnimationClip[], "idle_happy");
  if (!happy) return animations;
  const talk = happy.clone();
  talk.name = "talk";
  talk.tracks = talk.tracks.filter((track) => !HEAD_TRACK.test(track.name));
  return Object.freeze([...animations, talk]);
}
