import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { gpuTierOf } from "../render/gpuTier";
import { PLAZA_WALKERS, clearWalkers, samplePath, type WalkerPlan } from "./plazaWalkers";
import type { K1Kit } from "../world/locomotionKit";
import { heroById, heroClipSpeeds, type Hero } from "../world/heroKit";
import { K1_KIT_DIR, dressK1, useK1Kit } from "../world3d/k1Dress";
import { AV2_KIT_DIR, dressHero, heroClips, useHeroKit } from "../world3d/heroDress";
import { useRimLight } from "../world3d/SkinnedAvatar";
import type { PlazaLayout } from "./slice";
import { ContactShadow } from "./ContactShadow";
import { FIGURE_HEIGHT_M } from "../player/avatarShape";

/**
 * Animated ambient pedestrians on the arrival square (People gap, A01 / A13-A15): AV2 sculpted
 * hero figures (A13 merchant, A15 traveler) walking the fountain arc and the street, and a talking
 * pair by the casino steps, falling back to K1 only while the hero kit loads or if a GLB fails.
 * GPU tier only: the software rasteriser already sits near its frame-rate floor.
 */
const CROSSFADE_S = 0.3;

function useWalkerMotion(
  root: THREE.Object3D,
  animations: readonly THREE.AnimationClip[],
  plan: WalkerPlan,
  walkClipSpeedMps: number | null,
) {
  const mixer = useMemo(() => new THREE.AnimationMixer(root), [root]);
  const travelled = useRef(plan.offset);

  useEffect(() => {
    const list = animations as THREE.AnimationClip[];
    const clip = THREE.AnimationClip.findByName(list, plan.clip) ?? THREE.AnimationClip.findByName(list, "idle");
    if (!clip) return;
    const action = mixer.clipAction(clip);
    // Match stride speed to ground speed so feet never slide on the paving.
    if (plan.clip === "walk" && plan.speed > 0 && walkClipSpeedMps && walkClipSpeedMps > 0) {
      action.setEffectiveTimeScale(plan.speed / walkClipSpeedMps);
    }
    // De-phase identical clips so the cast does not step in unison.
    action.reset().fadeIn(CROSSFADE_S).play();
    action.time = (plan.offset * 0.37) % clip.duration;
    return () => {
      action.stop();
      mixer.uncacheRoot(root);
    };
  }, [animations, mixer, plan.clip, plan.offset, plan.speed, walkClipSpeedMps, root]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    mixer.update(dt);
    travelled.current += plan.speed * dt;
    const pose = samplePath(plan.path, travelled.current);
    root.position.set(pose.x, 0, pose.z);
    root.rotation.y = plan.speed > 0 ? pose.heading : plan.yaw ?? 0;
  });
}

function HeroWalker({ plan, hero }: { plan: WalkerPlan; hero: Hero }) {
  const { scene, animations } = useGLTF(`${AV2_KIT_DIR}/${hero.glb}`);
  const dressed = useMemo(() => dressHero(scene), [scene]);
  const clips = useMemo(() => heroClips(animations), [animations]);
  const walkSpeed = useMemo(() => heroClipSpeeds(hero).walk, [hero]);
  useEffect(() => () => dressed.dispose(), [dressed]);
  useWalkerMotion(dressed.root, clips, plan, walkSpeed);
  useRimLight(dressed.root, true);

  return (
    <primitive object={dressed.root} name={`pedestrian_${plan.id}`}>
      <ContactShadow height={FIGURE_HEIGHT_M} />
    </primitive>
  );
}

function Walker({ plan, kit }: { plan: WalkerPlan; kit: K1Kit }) {
  const { scene, animations } = useGLTF(`${K1_KIT_DIR}/${kit.glb}`);
  const dressed = useMemo(() => dressK1(scene, kit, plan.preset), [scene, kit, plan.preset]);
  useEffect(() => () => dressed.dispose(), [dressed]);
  useWalkerMotion(dressed.root, animations, plan, null);
  useRimLight(dressed.root, true);

  return (
    <primitive object={dressed.root} name={`pedestrian_${plan.id}`}>
      <ContactShadow height={FIGURE_HEIGHT_M} />
    </primitive>
  );
}

/** A broken kit GLB only loses the pedestrians, never the square. */
class PedestrianBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.warn(`[arrival] pedestrians disabled: ${error.message}`);
  }

  render() {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children;
  }
}

/** Mounts the cast on GPU renderers once the kit manifest has loaded. */
export function Pedestrians({ plaza }: { plaza: PlazaLayout }) {
  const gl = useThree((s) => s.gl);
  const tier = useMemo(() => gpuTierOf(gl), [gl]);
  const { kit: heroKit } = useHeroKit(tier === "gpu");
  const { kit } = useK1Kit();
  const cast = useMemo(() => clearWalkers(PLAZA_WALKERS, plaza.obstacles, plaza.bounds), [plaza.obstacles, plaza.bounds]);
  if (tier !== "gpu" || (!heroKit && !kit)) return null;
  return (
    <PedestrianBoundary>
      <group name="arrival_pedestrians">
        {cast.map((plan) => {
          const hero = heroKit ? heroById(heroKit, plan.hero) : null;
          const k1Fallback = kit ? (
            <Suspense fallback={null}>
              <Walker plan={plan} kit={kit} />
            </Suspense>
          ) : null;
          return hero ? (
            <PedestrianBoundary key={plan.id} fallback={k1Fallback}>
              <Suspense fallback={k1Fallback}>
                <HeroWalker plan={plan} hero={hero} />
              </Suspense>
            </PedestrianBoundary>
          ) : (
            <Suspense key={plan.id} fallback={null}>
              {kit && <Walker plan={plan} kit={kit} />}
            </Suspense>
          );
        })}
      </group>
    </PedestrianBoundary>
  );
}
