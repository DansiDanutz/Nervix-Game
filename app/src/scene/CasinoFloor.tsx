/**
 * Slot bank, tournament desk and the two floor staff, loaded with the salon.
 * Reels spin in the client. The machines take no money: they are scenery.
 */
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { AV2_KIT_DIR, dressHero, heroClips } from "../world3d/heroDress";
import { SpeechBubble } from "../world3d/SpeechBubble";
import { useRimLight } from "../world3d/SkinnedAvatar";
import { ContactShadow } from "./ContactShadow";
import { WorldLabel } from "./WorldLabel";
import { FIGURE_HEIGHT_M } from "../player/avatarShape";
import { yawToward } from "./salonLook";
import { CASINO_FLOOR, reelSpeed } from "./casinoFloor";

export const CASINO_GLB = "/slice/casino_floor.glb";

const TABLE_ONE = Object.freeze({ x: -3.6, z: 4.3 });
const ENTRANCE = Object.freeze({ x: 1.8, z: 6.4 });

function useClone(url: string) {
  const { scene } = useGLTF(url);
  return useMemo(() => {
    const root = scene.clone(true);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    return root;
  }, [scene]);
}

function SlotBank() {
  const root = useClone(CASINO_GLB);
  const reels = useMemo(() => {
    const found: THREE.Object3D[] = [];
    root.traverse((o) => { if (o.name.startsWith("casino_reel_")) found.push(o); });
    return found;
  }, [root]);
  useFrame((_, dt) => {
    const step = Math.min(dt, 0.05);
    reels.forEach((reel, i) => { reel.rotation.y += step * reelSpeed(i); });
  });
  return <primitive object={root} />;
}

function FloorNpc({
  spot, heroId, name, line, faces, testId,
}: {
  spot: { x: number; z: number };
  heroId: string;
  name: string;
  line: string;
  faces: { x: number; z: number };
  testId: string;
}) {
  const { scene, animations } = useGLTF(`${AV2_KIT_DIR}/${heroId}.glb`);
  const dressed = useMemo(() => dressHero(scene), [scene]);
  const clips = useMemo(() => heroClips(animations), [animations]);
  const mixer = useMemo(() => new THREE.AnimationMixer(dressed.root), [dressed]);
  const speaking = useRef(false);
  const [speaks, setSpeaks] = useState(false);
  useRimLight(dressed.root, true);
  useEffect(() => () => dressed.dispose(), [dressed]);
  useEffect(() => {
    const list = clips as THREE.AnimationClip[];
    const clip = THREE.AnimationClip.findByName(list, "idle_happy") ?? THREE.AnimationClip.findByName(list, "idle");
    if (!clip) return;
    const action = mixer.clipAction(clip).play();
    return () => { action.stop(); mixer.uncacheRoot(dressed.root); };
  }, [clips, mixer, dressed]);
  useFrame(({ camera }, delta) => {
    mixer.update(Math.min(delta, 0.1));
    const distance = Math.hypot(camera.position.x - spot.x, camera.position.z - spot.z);
    const next = speaking.current ? distance < 5.2 : distance < 4.2;
    if (next === speaking.current) return;
    speaking.current = next;
    setSpeaks(next);
  });
  return (
    <primitive object={dressed.root} name={name} position={[spot.x, 0, spot.z]} rotation={[0, yawToward(spot, faces), 0]}>
      <ContactShadow height={FIGURE_HEIGHT_M} />
      {speaks && <SpeechBubble name={name} text={line} data-testid={testId} />}
    </primitive>
  );
}

class FloorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { console.warn(`[salon] casino floor staff disabled: ${error.message}`); }
  render() { return this.state.failed ? null : this.props.children; }
}

/** A quiet room tone. Starts on the next click or key, and stops when the salon unmounts. */
function CasinoAmbience() {
  useEffect(() => {
    let ctx: AudioContext | null = null;
    let chime = 0;
    const start = () => {
      if (ctx) return;
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      ctx = new Ctx();
      const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * 0.2;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 280;
      const gain = ctx.createGain();
      gain.gain.value = 0.015;
      source.connect(filter).connect(gain).connect(ctx.destination);
      source.start();
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.frequency.value = 660;
      og.gain.value = 0;
      osc.connect(og).connect(ctx.destination);
      osc.start();
      chime = window.setInterval(() => {
        if (!ctx) return;
        const t = ctx.currentTime;
        og.gain.setValueAtTime(0.0001, t);
        og.gain.exponentialRampToValueAtTime(0.02, t + 0.02);
        og.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      }, 4200);
    };
    window.addEventListener("pointerdown", start);
    window.addEventListener("keydown", start);
    return () => {
      window.removeEventListener("pointerdown", start);
      window.removeEventListener("keydown", start);
      window.clearInterval(chime);
      void ctx?.close();
    };
  }, []);
  return null;
}

const west = CASINO_FLOOR.slots[1];

/** Slots, the tournament desk, a dealer and a host, inside the existing salon. */
export function CasinoFloor() {
  return (
    <group name="casino_floor">
      <SlotBank />
      <CasinoAmbience />
      <FloorBoundary>
        <FloorNpc spot={CASINO_FLOOR.dealer} heroId="a15_traveler" name="Dealer" faces={TABLE_ONE} testId="dealer-line" line="An open chair is yours. The table opens beside the game." />
        <FloorNpc spot={CASINO_FLOOR.host} heroId="a14_cafe_keeper" name="Host" faces={ENTRANCE} testId="host-line" line="The board lists the open tables. One player to a chair." />
      </FloorBoundary>
      <WorldLabel position={[west.x, 2.15, west.z]} center distanceFactor={10}>
        <div className="door-label" data-testid="label-slots"><strong>Slots</strong><small>free play</small></div>
      </WorldLabel>
      <WorldLabel position={[CASINO_FLOOR.organiser.x, 2.25, CASINO_FLOOR.organiser.z]} center distanceFactor={10}>
        <div className="door-label" data-testid="label-tournament"><strong>Tournament desk</strong><small>open tables</small></div>
      </WorldLabel>
    </group>
  );
}
