import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { AV2_KIT_DIR, dressHero, heroClips } from "../world3d/heroDress";
import { useRimLight } from "../world3d/SkinnedAvatar";
import { SpeechBubble } from "../world3d/SpeechBubble";
import { ContactShadow } from "./ContactShadow";
import { FIGURE_HEIGHT_M } from "../player/avatarShape";
import { RECEPTIONIST, receptionistSpeaks, yawToward } from "./salonLook";

/** The hostess behind the salon's reception desk: an AV2 hero on an idle loop who greets a player who walks up. */
function Hostess({ spot }: { spot: { x: number; z: number } }) {
  const { scene, animations } = useGLTF(`${AV2_KIT_DIR}/${RECEPTIONIST.heroId}.glb`);
  const dressed = useMemo(() => dressHero(scene), [scene]);
  const clips = useMemo(() => heroClips(animations), [animations]);
  const mixer = useMemo(() => new THREE.AnimationMixer(dressed.root), [dressed]);
  const speaking = useRef(false);
  const [speaks, setSpeaks] = useState(false);
  useRimLight(dressed.root, true);
  useEffect(() => () => dressed.dispose(), [dressed]);

  useEffect(() => {
    const list = clips as THREE.AnimationClip[];
    const clip = THREE.AnimationClip.findByName(list, RECEPTIONIST.clip) ?? THREE.AnimationClip.findByName(list, "idle");
    if (!clip) return;
    const action = mixer.clipAction(clip).play();
    return () => {
      action.stop();
      mixer.uncacheRoot(dressed.root);
    };
  }, [clips, mixer, dressed]);

  useFrame(({ camera }, delta) => {
    mixer.update(Math.min(delta, 0.1));
    const next = receptionistSpeaks(Math.hypot(camera.position.x - spot.x, camera.position.z - spot.z), speaking.current);
    if (next === speaking.current) return;
    speaking.current = next;
    setSpeaks(next);
  });

  return (
    <primitive object={dressed.root} name="salon_receptionist" position={[spot.x, 0, spot.z]} rotation={[0, yawToward(spot, RECEPTIONIST.faces), 0]}>
      <ContactShadow height={FIGURE_HEIGHT_M} />
      {speaks && <SpeechBubble name={RECEPTIONIST.name} text={RECEPTIONIST.greeting} data-testid="receptionist-greeting" />}
    </primitive>
  );
}

/** A broken hero GLB loses only the hostess, never the salon. */
class HostessBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.warn(`[salon] receptionist disabled: ${error.message}`);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function Receptionist({ spot }: { spot: { x: number; z: number } }) {
  return (
    <HostessBoundary>
      <Hostess spot={spot} />
    </HostessBoundary>
  );
}
