/**
 * Animated 14k-tri AV2 characters populating the OpenPlayers Casino floor (Croupier,
 * Roulette Regular, and Salon Guest). Each smoothly turns to face an approaching player,
 * crossfades into the `talk` clip, and greets them with rotating salon lines.
 */
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { AV2_KIT_DIR, dressHero, heroClips } from "../world3d/heroDress";
import { useFaceLife } from "../world3d/useFaceLife";
import { useRimLight } from "../world3d/SkinnedAvatar";
import { SpeechBubble } from "../world3d/SpeechBubble";
import { ContactShadow } from "./ContactShadow";
import { FIGURE_HEIGHT_M } from "../player/avatarShape";
import { yawToward } from "./salonLook";
import { SALON_CAST, stepNpcYaw, type SalonNpcSpec } from "./npcTurn";

function SalonNpc({ spec }: { spec: SalonNpcSpec }) {
  const { scene, animations } = useGLTF(`${AV2_KIT_DIR}/${spec.heroId}.glb`);
  const dressed = useMemo(() => dressHero(scene), [scene]);
  const clips = useMemo(() => heroClips(animations), [animations]);
  const mixer = useMemo(() => new THREE.AnimationMixer(dressed.root), [dressed]);
  const [near, setNear] = useState(false);
  const [lineIndex, setLineIndex] = useState(0);
  const nearRef = useRef(false);
  const baseYaw = useMemo(() => yawToward({ x: spec.spot[0], z: spec.spot[1] }, { x: spec.faces[0], z: spec.faces[1] }), [spec]);
  const yawRef = useRef(baseYaw);
  const actionsRef = useRef<{ idle?: THREE.AnimationAction; happy?: THREE.AnimationAction }>({});

  useRimLight(dressed.root, true);
  useFaceLife(dressed.root, nearRef);
  useEffect(() => () => dressed.dispose(), [dressed]);

  useEffect(() => {
    const list = clips as THREE.AnimationClip[];
    const idleClip = THREE.AnimationClip.findByName(list, "idle");
    const happyClip = THREE.AnimationClip.findByName(list, "talk") ?? idleClip;
    const idle = idleClip ? mixer.clipAction(idleClip) : undefined;
    const happy = happyClip && happyClip !== idleClip ? mixer.clipAction(happyClip) : undefined;
    idle?.play();
    actionsRef.current = { idle, happy };
    return () => {
      idle?.stop();
      happy?.stop();
      mixer.uncacheRoot(dressed.root);
    };
  }, [clips, mixer, dressed]);

  useEffect(() => {
    const { idle, happy } = actionsRef.current;
    if (!idle || !happy) return;
    if (near) {
      happy.reset().fadeIn(0.35).play();
      idle.fadeOut(0.35);
    } else {
      idle.reset().fadeIn(0.45).play();
      happy.fadeOut(0.45);
    }
  }, [near]);

  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 0.1);
    mixer.update(dt);
    const dist = Math.hypot(camera.position.x - spec.spot[0], camera.position.z - spec.spot[1]);
    const nextNear = nearRef.current ? dist < spec.greetRadius + 0.8 : dist < spec.greetRadius;
    if (nextNear !== nearRef.current) {
      nearRef.current = nextNear;
      setNear(nextNear);
      if (nextNear) setLineIndex((i) => (i + 1) % spec.lines.length);
    }
    const targetYaw = nextNear
      ? yawToward({ x: spec.spot[0], z: spec.spot[1] }, { x: camera.position.x, z: camera.position.z })
      : baseYaw;
    yawRef.current = stepNpcYaw(yawRef.current, targetYaw, dt, 3.0);
    dressed.root.rotation.y = yawRef.current;
  });

  return (
    <primitive object={dressed.root} name={spec.id} position={[spec.spot[0], 0, spec.spot[1]]} rotation={[0, baseYaw, 0]}>
      <ContactShadow height={FIGURE_HEIGHT_M} />
      {near && <SpeechBubble name={spec.name} text={spec.lines[lineIndex]} data-testid={`salon-npc-${spec.id}`} />}
    </primitive>
  );
}

class SalonCastBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function SalonCast() {
  return (
    <group name="salon_cast">
      {SALON_CAST.map((spec) => (
        <SalonCastBoundary key={spec.id}>
          <SalonNpc spec={spec} />
        </SalonCastBoundary>
      ))}
    </group>
  );
}
