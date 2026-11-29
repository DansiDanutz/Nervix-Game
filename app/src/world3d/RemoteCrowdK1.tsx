/**
 * Loads the K1 kit for the remote crowd and bakes its mid-distance figure set (crowdFigure.ts):
 * every distinct preset shape (the parts a preset dresses: garment, hair, accessories; 6 presets
 * give 6 shapes today) at every crowd pose (idle, and frames of the walk and run cycles), one
 * static geometry per material slot. Colours still come per instance from each player's preset,
 * so a burgundy player is a long robe with a bob and a satchel, as they see themselves.
 *
 * The near tier does not use the bake: RemoteCrowd mounts a SkinnedAvatar per near player.
 * Until the bake is ready, or if the kit fails, RemoteCrowd keeps the pawn figure, so remote
 * players never vanish.
 */
import { Component, Suspense, useEffect, type ReactNode } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { CROWD_POSES, type GaitDurations } from "../world/locomotion";
import { presetShapes, shapeOf, type K1Kit, type PresetShape } from "../world/locomotionKit";
import { bakePoses, figureHeight } from "./crowdFigure";
import { K1_KIT_DIR, dressK1, useK1Kit } from "./k1Dress";

/** One material slot of the baked crowd: its geometry for every variant (null where a shape lacks it). */
export interface K1CrowdSlot {
  readonly slot: string;
  readonly material: THREE.MeshStandardMaterial;
  /** Indexed by variant: shape index * CROWD_POSES.length + pose index. */
  readonly geometries: readonly (THREE.BufferGeometry | null)[];
}

export interface K1CrowdFigure {
  readonly kind: "k1";
  readonly heightM: number;
  readonly shapes: readonly PresetShape[];
  readonly slots: readonly K1CrowdSlot[];
  /** Shape index per preset id (unknown presets: the first kit preset's shape). */
  shapeIndex(preset: string): number;
  readonly durations: GaitDurations;
}

export const variantOf = (shape: number, pose: number) => shape * CROWD_POSES.length + pose;

export function createK1Figure(scene: THREE.Object3D, animations: readonly THREE.AnimationClip[], kit: K1Kit): K1CrowdFigure {
  const shapes = presetShapes(kit);
  const slotByMaterial = new Map(Object.entries(kit.slots).map(([slot, material]) => [material, slot] as const));
  const slotOf = (name: string) => slotByMaterial.get(name) ?? null;
  // baked[shape][pose]: slot -> part
  const baked = shapes.map((shape) => {
    const dressed = dressK1(scene, kit, shape.dressAs);
    try {
      return bakePoses(dressed.root, animations, CROWD_POSES, slotOf);
    } finally {
      dressed.dispose();
    }
  });
  const slotNames = [...new Set(baked.flatMap((poses) => [...poses[0].keys()]))];
  const slots = slotNames.map((slot) => {
    const parts = baked.flatMap((poses) => poses.map((parts) => parts.get(slot) ?? null));
    const first = parts.find((p) => p !== null)!;
    parts.forEach((p) => p && p !== first && p.material.dispose());
    return Object.freeze({ slot, material: first.material, geometries: Object.freeze(parts.map((p) => p?.geometry ?? null)) });
  });
  const index = new Map(shapes.map((s, i) => [s.key, i] as const));
  const length = (name: string) => THREE.AnimationClip.findByName(animations as THREE.AnimationClip[], name)?.duration ?? 0;
  return Object.freeze({
    kind: "k1",
    // Standing height: the tallest shape at idle (hair differs a little).
    heightM: Math.max(...baked.map((poses) => figureHeight([...poses[0].values()]))),
    shapes,
    slots: Object.freeze(slots),
    shapeIndex: (preset: string) => index.get(shapeOf(kit, preset)) ?? 0,
    durations: Object.freeze({ walk: length("walk"), run: length("run") }),
  });
}

export function disposeK1Figure(figure: K1CrowdFigure): void {
  for (const slot of figure.slots) {
    slot.material.dispose();
    slot.geometries.forEach((g) => g?.dispose());
  }
}

function Baker({ kit, onReady }: { kit: K1Kit; onReady: (figure: K1CrowdFigure) => void }) {
  const { scene, animations } = useGLTF(`${K1_KIT_DIR}/${kit.glb}`);
  useEffect(() => {
    onReady(createK1Figure(scene, animations, kit));
  }, [scene, animations, kit, onReady]);
  return null;
}

/** A broken kit only keeps the pawn crowd. */
class BakeBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.warn(`[crowd] K1 crowd figure disabled: ${error.message}`);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function K1CrowdFigureLoader({ onReady }: { onReady: (figure: K1CrowdFigure) => void }) {
  const { kit } = useK1Kit();
  if (!kit) return null;
  return (
    <BakeBoundary>
      <Suspense fallback={null}>
        <Baker kit={kit} onReady={onReady} />
      </Suspense>
    </BakeBoundary>
  );
}
