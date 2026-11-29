/**
 * Shared K1 kit access for every skinned figure (C7): one cached manifest load (world/k1KitCache)
 * and dressK1(), a skinned copy of the kit GLB dressed as a preset (part visibility and material
 * slot recolour from the manifest, world/locomotionKit presetDressing). SkinnedAvatar, the merchant
 * NPCs and scene/Pedestrians.tsx all dress through it, so the figures cannot drift apart.
 */
import { useEffect, useState } from "react";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { createK1KitLoader } from "../world/k1KitCache";
import { parseK1Kit, presetDressing, type K1Kit } from "../world/locomotionKit";
import type { KitStatus } from "../world/avatarLook";
import { mergeByMaterial, shareSkeleton } from "./skinnedMerge";

export const K1_KIT_DIR = "/kits/k1";

/** Module-level: nine avatars mean one manifest fetch and one parse. */
export const loadK1Kit = createK1KitLoader(K1_KIT_DIR, (url) => fetch(url), parseK1Kit);

export interface K1KitState {
  /** The parsed kit once loaded, else null. */
  readonly kit: K1Kit | null;
  readonly status: KitStatus;
}

const LOADING: K1KitState = Object.freeze({ kit: null, status: "loading" });

/** The K1 kit and its load status ("failed", with a warning, when it is unavailable). */
export function useK1Kit(): K1KitState {
  const [state, setState] = useState<K1KitState>(() => {
    const kit = loadK1Kit.peek();
    return kit ? Object.freeze({ kit, status: "ready" }) : LOADING;
  });
  useEffect(() => {
    if (loadK1Kit.peek()) return undefined; // started dressed from the cache
    let live = true;
    loadK1Kit()
      .then((kit) => live && setState(Object.freeze({ kit, status: "ready" })))
      .catch((e: unknown) => {
        console.warn(`[avatar] K1 kit unavailable: ${e instanceof Error ? e.message : String(e)}`);
        if (live) setState(Object.freeze({ kit: null, status: "failed" }));
      });
    return () => {
      live = false;
    };
  }, []);
  return state;
}

export interface DressedK1 {
  readonly root: THREE.Object3D;
  /** Materials created for this copy (disposed by dispose()). */
  readonly created: readonly THREE.Material[];
  /** Merged geometries created for this copy (disposed by dispose()). */
  readonly geometries: readonly THREE.BufferGeometry[];
  /** Frees what this copy created; the kit's own geometry and materials stay. Call on unmount. */
  dispose(): void;
}

function recolourer(colours: ReadonlyMap<string, string>) {
  const recoloured = new Map<THREE.Material, THREE.Material>();
  const recolour = (m: THREE.Material): THREE.Material => {
    const hex = colours.get(m.name);
    const std = m as THREE.MeshStandardMaterial;
    if (!hex || !std.isMeshStandardMaterial) return m;
    const known = recoloured.get(m);
    if (known) return known;
    const copy = std.clone();
    copy.color = new THREE.Color(hex);
    recoloured.set(m, copy);
    return copy;
  };
  return { recolour, created: () => [...recoloured.values()] };
}

/**
 * A skinned copy of the kit scene dressed as `presetId`: one skeleton for the whole copy and one
 * skinned mesh per material (skinnedMerge.ts), so a figure costs at most 8 draw calls and one bone
 * palette. The source scene is never modified.
 */
export function dressK1(scene: THREE.Object3D, kit: K1Kit, presetId: string): DressedK1 {
  const root = cloneSkinned(scene);
  const { partNodes, shown, colours } = presetDressing(kit, presetId);
  const { recolour, created } = recolourer(colours);
  root.traverse((o) => {
    if (partNodes.has(o.name)) o.visible = shown.has(o.name);
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // skinned bounds follow the bind pose, not the animation
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(recolour) : recolour(mesh.material);
  });
  shareSkeleton(root);
  const { geometries } = mergeByMaterial(root);
  const materials = Object.freeze(created());
  const dispose = () => {
    materials.forEach((m) => m.dispose());
    geometries.forEach((g) => g.dispose());
  };
  return Object.freeze({ root, created: materials, geometries, dispose });
}
