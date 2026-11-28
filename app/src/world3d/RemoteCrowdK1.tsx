/**
 * Loads the K1 kit for the remote crowd and bakes its full-detail figure (crowdFigure.ts): the
 * kit dressed in one generic shape (knee tunic, curly hair, satchel; colours still come per
 * instance from each player's preset) and posed at the start of its idle clip. Until it is ready,
 * or if the kit fails, RemoteCrowd keeps the pawn figure, so remote players never vanish.
 */
import { Component, Suspense, useEffect, type ReactNode } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import type { K1Kit } from "../world/locomotionKit";
import { bakeCrowdParts, figureHeight } from "./crowdFigure";
import { K1_KIT_DIR, dressK1, useK1Kit } from "./k1Dress";
import type { CrowdFigure } from "./RemoteCrowdParts";

/** The crowd's one body shape (a preset id); per-instance colours make each player's preset. */
const CROWD_SHAPE_PRESET = "teal";
const POSE_CLIP = "idle";

export function createK1Figure(scene: THREE.Object3D, animations: readonly THREE.AnimationClip[], kit: K1Kit): CrowdFigure {
  const dressed = dressK1(scene, kit, CROWD_SHAPE_PRESET);
  const mixer = new THREE.AnimationMixer(dressed.root);
  const clip = THREE.AnimationClip.findByName(animations as THREE.AnimationClip[], POSE_CLIP);
  if (clip) {
    mixer.clipAction(clip).play();
    mixer.update(0);
  }
  const slotByMaterial = new Map(Object.entries(kit.slots).map(([slot, material]) => [material, slot] as const));
  try {
    const parts = bakeCrowdParts(dressed.root, (name) => slotByMaterial.get(name) ?? null);
    return Object.freeze({ kind: "k1", parts, scale: 1, heightM: figureHeight(parts) });
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(dressed.root);
    dressed.created.forEach((m) => m.dispose());
  }
}

function Baker({ kit, onReady }: { kit: K1Kit; onReady: (figure: CrowdFigure) => void }) {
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

export function K1CrowdFigure({ onReady }: { onReady: (figure: CrowdFigure) => void }) {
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
