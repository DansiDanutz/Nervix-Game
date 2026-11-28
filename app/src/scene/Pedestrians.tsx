import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { gpuTierOf } from "../render/gpuTier";
import { PLAZA_WALKERS, clearWalkers, samplePath, type WalkerPlan } from "./plazaWalkers";
import type { K1Kit } from "../world/locomotionKit";
import { K1_KIT_DIR, dressK1, useK1Kit } from "../world3d/k1Dress";
import type { PlazaLayout } from "./slice";
import { ContactShadow } from "./ContactShadow";

/**
 * Animated ambient pedestrians on the arrival square (People gap, A01 / A13-A15): K1 rigged kit
 * presets walking the fountain arc and the street, and a talking pair by the casino steps.
 * Dynamic, so they stay lit by the runtime rig (tuned to match the bake). GPU tier only: the
 * software rasteriser already sits near its frame-rate floor.
 */
const CROSSFADE_S = 0.3;
/** K1 figure height (kit manifest height_m). */
const FIGURE_HEIGHT_M = 1.8;

function Walker({ plan, kit }: { plan: WalkerPlan; kit: K1Kit }) {
  const { scene, animations } = useGLTF(`${K1_KIT_DIR}/${kit.glb}`);
  const dressed = useMemo(() => dressK1(scene, kit, plan.preset), [scene, kit, plan.preset]);
  const mixer = useMemo(() => new THREE.AnimationMixer(dressed.root), [dressed]);
  const travelled = useRef(plan.offset);

  useEffect(() => {
    const clip = THREE.AnimationClip.findByName(animations, plan.clip) ?? THREE.AnimationClip.findByName(animations, "idle");
    if (!clip) return;
    const action = mixer.clipAction(clip);
    // De-phase identical clips so the cast does not step in unison.
    action.reset().fadeIn(CROSSFADE_S).play();
    action.time = (plan.offset * 0.37) % clip.duration;
    return () => {
      action.stop();
      mixer.uncacheRoot(dressed.root);
    };
  }, [animations, mixer, plan.clip, plan.offset, dressed]);
  useEffect(() => () => dressed.created.forEach((m) => m.dispose()), [dressed]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    mixer.update(dt);
    travelled.current += plan.speed * dt;
    const pose = samplePath(plan.path, travelled.current);
    dressed.root.position.set(pose.x, 0, pose.z);
    dressed.root.rotation.y = plan.speed > 0 ? pose.heading : plan.yaw ?? 0;
  });

  return (
    <primitive object={dressed.root} name={`pedestrian_${plan.id}`}>
      <ContactShadow height={FIGURE_HEIGHT_M} />
    </primitive>
  );
}

/** A broken kit GLB only loses the pedestrians, never the square. */
class PedestrianBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.warn(`[arrival] pedestrians disabled: ${error.message}`);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Mounts the cast on GPU renderers once the kit manifest has loaded. */
export function Pedestrians({ plaza }: { plaza: PlazaLayout }) {
  const gl = useThree((s) => s.gl);
  const tier = useMemo(() => gpuTierOf(gl), [gl]);
  const { kit } = useK1Kit();
  const cast = useMemo(() => clearWalkers(PLAZA_WALKERS, plaza.obstacles, plaza.bounds), [plaza.obstacles, plaza.bounds]);
  if (tier !== "gpu" || !kit) return null;
  return (
    <PedestrianBoundary>
      <group name="arrival_pedestrians">
        {cast.map((plan) => (
          <Suspense key={plan.id} fallback={null}>
            <Walker plan={plan} kit={kit} />
          </Suspense>
        ))}
      </group>
    </PedestrianBoundary>
  );
}
