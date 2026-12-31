import { Component, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { AV2_KIT_DIR, dressHero, heroClips } from "../world3d/heroDress";
import { useFaceLife } from "../world3d/useFaceLife";
import { useRimLight } from "../world3d/SkinnedAvatar";
import { SpeechBubble } from "../world3d/SpeechBubble";
import { ContactShadow } from "./ContactShadow";
import { FIGURE_HEIGHT_M } from "../player/avatarShape";
import { RECEPTIONIST, receptionistSpeaks, yawToward } from "./salonLook";
import { stepNpcYaw } from "./npcTurn";
import { casinoAdmission, receptionLine, seatAllowed } from "./receptionDesk";
import { api } from "../net/api";

type Spot = { x: number; z: number };

/** The hostess behind the salon's reception desk: an AV2 hero on an idle loop who speaks the chip check's answer to a player who walks up. */
function Hostess({ spot, houseLabel, onApproach }: { spot: Spot; houseLabel: string | null; onApproach: () => void }) {
  const { scene, animations } = useGLTF(`${AV2_KIT_DIR}/${RECEPTIONIST.heroId}.glb`);
  const dressed = useMemo(() => dressHero(scene), [scene]);
  const clips = useMemo(() => heroClips(animations), [animations]);
  const mixer = useMemo(() => new THREE.AnimationMixer(dressed.root), [dressed]);
  const speaking = useRef(false);
  const [speaks, setSpeaks] = useState(false);
  const baseYaw = useMemo(() => yawToward(spot, RECEPTIONIST.faces), [spot]);
  const yawRef = useRef(baseYaw);
  const actionsRef = useRef<{ idle?: THREE.AnimationAction; happy?: THREE.AnimationAction }>({});
  const desk = useSyncExternalStore(casinoAdmission.subscribe, casinoAdmission.get);
  useRimLight(dressed.root, true);
  useFaceLife(dressed.root, speaking);
  useEffect(() => () => dressed.dispose(), [dressed]);

  useEffect(() => {
    const list = clips as THREE.AnimationClip[];
    const idleClip = THREE.AnimationClip.findByName(list, "idle") ?? THREE.AnimationClip.findByName(list, RECEPTIONIST.clip);
    const happyClip = THREE.AnimationClip.findByName(list, "talk") ?? THREE.AnimationClip.findByName(list, RECEPTIONIST.clip) ?? idleClip;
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
    if (speaks) {
      happy.reset().fadeIn(0.3).play();
      idle.fadeOut(0.3);
    } else {
      idle.reset().fadeIn(0.45).play();
      happy.fadeOut(0.45);
    }
  }, [speaks]);

  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 0.1);
    mixer.update(dt);
    const next = receptionistSpeaks(Math.hypot(camera.position.x - spot.x, camera.position.z - spot.z), speaking.current);
    const targetYaw = next ? yawToward(spot, { x: camera.position.x, z: camera.position.z }) : baseYaw;
    yawRef.current = stepNpcYaw(yawRef.current, targetYaw, dt, 3.2);
    dressed.root.rotation.y = yawRef.current;
    if (next === speaking.current) return;
    speaking.current = next;
    setSpeaks(next);
    if (next) onApproach();
  });

  return (
    <primitive object={dressed.root} name="salon_receptionist" position={[spot.x, 0, spot.z]} rotation={[0, baseYaw, 0]}>
      <ContactShadow height={FIGURE_HEIGHT_M} />
      {speaks && <SpeechBubble name={RECEPTIONIST.name} text={receptionLine(desk, houseLabel)} data-testid="receptionist-greeting" data-desk={desk.kind === "answered" ? desk.entry.status : desk.kind} />}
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

/**
 * Asks the server for the chip check: once on arriving in the salon, and again each time a player who
 * was not admitted walks back up to the desk (after topping up, say). Lives outside the hostess's
 * error boundary, so a broken hero model never leaves the tables shut. Leaving the salon forgets the
 * answer, so the next visit checks again.
 */
function useChipCheck(): () => void {
  const inFlight = useRef(false);
  const alive = useRef(true);
  const check = useCallback(() => {
    if (inFlight.current || seatAllowed(casinoAdmission.get())) return;
    inFlight.current = true;
    casinoAdmission.set({ kind: "checking" });
    api.casinoEntry()
      .then((entry) => alive.current && casinoAdmission.set(entry ? { kind: "answered", entry } : { kind: "unavailable" }))
      .catch(() => alive.current && casinoAdmission.set({ kind: "unavailable" }))
      .finally(() => { inFlight.current = false; });
  }, []);
  useEffect(() => {
    alive.current = true;
    check();
    return () => {
      alive.current = false;
      casinoAdmission.reset();
    };
  }, [check]);
  return check;
}

export function Receptionist({ spot, houseLabel }: { spot: Spot; houseLabel: string | null }) {
  const check = useChipCheck();
  return (
    <HostessBoundary>
      <Hostess spot={spot} houseLabel={houseLabel} onApproach={check} />
    </HostessBoundary>
  );
}
