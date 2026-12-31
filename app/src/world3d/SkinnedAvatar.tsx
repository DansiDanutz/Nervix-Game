/**
 * Skinned avatar (C7): the K1 rigged pedestrian (kits/k1/k1_pedestrian.glb) dressed as a preset
 * (parts and material slots from the K1 manifest) and animated by one AnimationMixer that the
 * locomotion state machine (world/locomotion.ts) blends between idle, walk and run by speed.
 * Walk and run are driven from one shared normalised gait phase (gaitCycleRate), so their legs stay
 * in step while blended; idle plays on its own clock. The kit manifest is loaded once for all
 * avatars (world3d/k1Dress.ts).
 *
 * The outer group turns smoothly toward the direction of travel, so the parent must not set
 * rotation.y itself. Until the kit loads, or if it fails, `fallback` is drawn inside the same
 * turning group.
 *
 * AV2: `body` may name a hero (kits/av2: the A13 merchant or A15 traveler). The hero GLB plays the
 * same locomotion with its own gait profile (heroGait: playback follows its authored stride), and
 * idle_happy as the talk clip. While the hero GLB loads, if it fails, or (with `heroLod`) beyond the
 * kit's LOD distance from the camera, the figure is drawn as K1 in the hero's stand-in preset.
 *
 * Idle life (idleLife.ts) layers breath, weight shift and glances over the idle clip: always for
 * the local player, and for NPCs and remote players only while their hero body is drawn (hero LOD).
 * `rim` (the local player) swaps the copy's materials for rim-lit clones (characterRim.ts) on
 * Medium tier and above; the shared GLTF materials are never touched.
 */
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { resolvePreset, type K1Kit } from "../world/locomotionKit";
import {
  K1_GAIT, advanceGaitPhase, clipRates, clipWeights, createLocomotion, gaitCycleRate, heroGait, stepLocomotion,
  type GaitProfile, type Locomotion, type LocomotionSample,
} from "../world/locomotion";
import { heroById, heroClipProblem, heroClipSpeeds, heroInRange, type Hero, type HeroKit } from "../world/heroKit";
import { K1_KIT_DIR, dressK1, useK1Kit } from "./k1Dress";
import { AV2_KIT_DIR, dressHero, heroClips, useHeroKit } from "./heroDress";
import { actionWeights, bindClipActions, type BoundActions } from "./avatarMixer";
import { avatarDebugView, avatarLook, dominantClip, type AvatarDebugView } from "../world/avatarLook";
import { easeTalk, nextTalking, withTalk } from "../world/npcTalk";
import { useQuality } from "../render/qualityStore";
import { isNodeRenderer, nodeKit } from "../render/nodeKit";
import { rimEnabled, withRimShader } from "./characterRim";
import { applyIdleLife, createIdleClock, createIdleRig, idleSeed, stepIdleClock } from "./idleLife";
import { applyFace, createFaceClock, findFaces, stepBlink } from "./faceLife";
const CLIPS = ["idle", "walk", "run", "talk"] as const;
type ClipName = (typeof CLIPS)[number];
/** Longest mixer step (s): a stalled tab resumes mid-stride instead of skipping cycles. */
const MAX_MIXER_STEP_S = 0.1;
/** DEV hook refresh interval for E2E (ms). */
const DEBUG_EVERY_MS = 100;

/** Anything with a current position sample: playerState.ref, or a remote player's pose ref. */
export interface LocomotionSource {
  readonly current: LocomotionSample;
}

interface LocoRef {
  current: Locomotion;
}

interface BoundRef {
  current: BoundActions<ClipName> | null;
}

interface NumberRef {
  current: number;
}

interface MixerProps {
  loco: LocoRef;
  bound: BoundRef;
  /** 0..1 share of idle handed to the talk clip (world/npcTalk.ts). */
  talk: NumberRef;
  /** The body this figure draws once mounted ("k1" or a hero id), for the debug readout. */
  drawn: { current: string | null };
  /** Layer idle life over the idle clip. */
  life: boolean;
  /** Rim-light this figure's materials (local player). */
  rim: boolean;
}

/**
 * One AnimationMixer on `root` driven by the locomotion machine: weights and playback rates come
 * from the body's gait profile at the smoothed ground speed, walk and run share one gait phase.
 */
function useGaitMixer(root: THREE.Object3D, animations: readonly THREE.AnimationClip[], gait: GaitProfile, body: string, { loco, bound, talk, drawn, life }: MixerProps) {
  const mixer = useMemo(() => new THREE.AnimationMixer(root), [root]);
  // Built in the copy's bind pose, before the mixer first poses it.
  const idleRig = useMemo(() => (life ? createIdleRig(root) : null), [root, life]);
  const idleClock = useMemo(() => createIdleClock(idleSeed(root.uuid)), [root]);
  // Actions live only between an effect mount and its cleanup (see avatarMixer.ts): a StrictMode
  // remount after uncacheRoot() gets fresh ones instead of replaying stale bindings. `bound` is
  // owned by SkinnedAvatar, so its DEV hook can tell a mounted skinned figure from the fallback.
  useEffect(() => {
    const next = bindClipActions(mixer, root, animations, CLIPS);
    bound.current = next;
    drawn.current = body;
    return () => {
      if (bound.current === next) bound.current = null;
      next.release();
    };
  }, [animations, mixer, root, body]);

  const durations = useMemo(() => {
    const length = (name: string) => THREE.AnimationClip.findByName(animations as THREE.AnimationClip[], name)?.duration ?? 0;
    return Object.freeze({ walk: length("walk"), run: length("run") });
  }, [animations]);
  const phase = useRef(0);

  useFrame((_, delta) => {
    const dt = Math.min(delta, MAX_MIXER_STEP_S);
    const { speed } = loco.current;
    const rates = clipRates(speed, gait);
    const weights = withTalk(clipWeights(speed, gait), talk.current);
    phase.current = advanceGaitPhase(phase.current, dt, gaitCycleRate(weights, rates, durations));
    for (const { name, action } of bound.current?.actions ?? []) {
      action.setEffectiveWeight(weights[name]);
      if (name === "idle" || name === "talk") {
        // Idle and talk play on their own clocks.
        action.setEffectiveTimeScale(rates.idle);
        continue;
      }
      // Gait clips are posed from the shared phase, not their own clocks, so blended legs stay in step.
      action.setEffectiveTimeScale(0);
      action.time = phase.current * durations[name];
    }
    mixer.update(dt);
    if (!idleRig) return;
    stepIdleClock(idleClock, dt);
    applyIdleLife(idleRig, idleClock, weights.idle);
  });
}

/** A rim-lit clone of a standard material for this backend, or null for any other material. */
function rimCopy(material: THREE.Material, nodes: boolean): THREE.Material | null {
  const std = material as THREE.MeshStandardMaterial;
  if (!std.isMeshStandardMaterial) return null;
  return nodes ? nodeKit().characterRimNodeMaterial(std) : withRimShader(std);
}

/**
 * While `enabled` and the tier allows it, the copy under `root` draws rim-lit clones of its
 * materials; on unmount (or a tier change) the copy's own materials come back and the clones are
 * disposed. Only the dressed copy's meshes are re-pointed: the source materials are not modified.
 */
export function useRimLight(root: THREE.Object3D, enabled: boolean): void {
  const { tier } = useQuality();
  const gl = useThree((s) => s.gl);
  const on = enabled && rimEnabled(tier);
  const nodes = isNodeRenderer(gl);
  useEffect(() => {
    if (!on) return undefined;
    const copies = new Map<THREE.Material, THREE.Material | null>();
    const swapped: { mesh: THREE.Mesh; original: THREE.Material | THREE.Material[] }[] = [];
    const rimmed = (m: THREE.Material) => {
      if (!copies.has(m)) copies.set(m, rimCopy(m, nodes));
      return copies.get(m) ?? m;
    };
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      swapped.push({ mesh, original: mesh.material });
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(rimmed) : rimmed(mesh.material);
    });
    return () => {
      for (const { mesh, original } of swapped) mesh.material = original;
      for (const copy of copies.values()) copy?.dispose();
    };
  }, [root, on, nodes]);
}

interface DressedProps extends MixerProps {
  kit: K1Kit;
  preset: string;
}

function Dressed({ kit, preset, ...mixer }: DressedProps) {
  const { scene, animations } = useGLTF(`${K1_KIT_DIR}/${kit.glb}`);
  const presetId = resolvePreset(kit, preset);
  const dressed = useMemo(() => dressK1(scene, kit, presetId), [scene, kit, presetId]);
  useEffect(() => () => dressed.dispose(), [dressed]);
  useGaitMixer(dressed.root, animations, K1_GAIT, "k1", mixer);
  useRimLight(dressed.root, mixer.rim);
  return <primitive object={dressed.root} name={`skinned_avatar_${presetId}`} />;
}

interface HeroDressedProps extends MixerProps {
  hero: Hero;
}

function HeroDressed({ hero, ...mixer }: HeroDressedProps) {
  const { scene, animations } = useGLTF(`${AV2_KIT_DIR}/${hero.glb}`);
  const dressed = useMemo(() => dressHero(scene), [scene]);
  useEffect(() => () => dressed.dispose(), [dressed]);
  const clips = useMemo(() => heroClips(animations), [animations]);
  const gait = useMemo(() => {
    const { walk, run } = heroClipSpeeds(hero);
    return heroGait(walk, run, hero.clips.find((c) => c.name === "run")?.durationS);
  }, [hero]);
  useGaitMixer(dressed.root, clips, gait, hero.id, mixer);
  useRimLight(dressed.root, mixer.rim);
  const faces = useMemo(() => findFaces(dressed.root), [dressed]);
  const faceClock = useMemo(() => createFaceClock(idleSeed(dressed.root.uuid)), [dressed]);
  useFrame((_, delta) => {
    if (faces.length > 0) applyFace(faces, stepBlink(faceClock, Math.min(delta, MAX_MIXER_STEP_S)), mixer.talk.current);
  });
  // A GLB that does not match its manifest would stand in its bind pose: KitBoundary warns and draws K1.
  const problem = useMemo(() => heroClipProblem(hero, animations), [hero, animations]);
  if (problem) throw new Error(problem);
  return <primitive object={dressed.root} name={`hero_avatar_${hero.id}`} />;
}

/** A broken kit GLB falls back to `fallback`, never an empty player. */
class KitBoundary extends Component<{ fallback: ReactNode; children: ReactNode; onFail: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.warn(`[avatar] skinned avatar disabled: ${error.message}`);
    this.props.onFail();
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/**
 * DEV-only test hooks (local player): window.__nervixLocomotion (state machine) and
 * window.__nervixAvatar (skinned or fallback figure, preset, leading clip in the mixer).
 */
function publishDebug(loco: Locomotion, avatar: AvatarDebugView): void {
  if (!import.meta.env?.DEV) return;
  const { state, speed, weights, heading } = loco;
  Object.assign(window, {
    __nervixLocomotion: Object.freeze({
      state,
      speed: +speed.toFixed(2),
      heading: +heading.toFixed(3),
      weights: Object.freeze({ idle: +weights.idle.toFixed(2), walk: +weights.walk.toFixed(2), run: +weights.run.toFixed(2) }),
    }),
    __nervixAvatar: avatar,
  });
}

function leadingClip(bound: BoundActions<ClipName> | null): string | null {
  if (!bound) return null;
  return dominantClip(actionWeights(bound.actions));
}

export interface SkinnedAvatarProps {
  /** Avatar preset id (shared/contracts/avatar-presets.json). */
  readonly preset: string;
  /** Body id (shared/contracts/avatar-bodies.json): "k1" (default) or an AV2 hero. */
  readonly body?: string;
  /** Draw the hero only within the kit's LOD distance of the camera (NPCs); K1 beyond it. */
  readonly heroLod?: boolean;
  readonly source: LocomotionSource;
  /** Initial rotation.y before the first movement (0 faces +z). */
  readonly initialHeading?: number;
  /** Publish window.__nervixLocomotion and window.__nervixAvatar (local player only, DEV). */
  readonly debug?: boolean;
  /** Someone to talk to (merchant NPCs: the local player): the talk clip plays while they are near. */
  readonly listener?: LocomotionSource;
  readonly fallback?: ReactNode;
  /** A warm rim light on this figure's own material copies (the local player), Medium tier and up. */
  readonly rim?: boolean;
}

/** The hero this figure should draw now, or null for K1 (no hero body, kit not ready, out of range). */
function useHeroChoice(heroKit: HeroKit | null, body: string, heroLod: boolean, facing: { current: THREE.Group | null }): Hero | null {
  const hero = heroKit ? heroById(heroKit, body) : null;
  const [near, setNear] = useState(!heroLod);
  const nearRef = useRef(near);
  const here = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }) => {
    if (!heroLod || !hero || !heroKit || !facing.current) return;
    facing.current.getWorldPosition(here);
    const next = heroInRange(nearRef.current, camera.position.distanceTo(here), heroKit.lodDistanceM);
    if (next === nearRef.current) return;
    nearRef.current = next;
    setNear(next);
  });
  return hero && (near || !heroLod) ? hero : null;
}

export function SkinnedAvatar({
  preset, body = "k1", heroLod = false, source, initialHeading = 0, debug = false, listener, fallback = null, rim = false,
}: SkinnedAvatarProps) {
  const { kit, status } = useK1Kit();
  const wantsHero = body !== "k1";
  const { kit: heroKit } = useHeroKit(wantsHero);
  const loco = useRef<Locomotion>(createLocomotion(initialHeading));
  const facing = useRef<THREE.Group | null>(null);
  const lastDebug = useRef(0);
  const bound = useRef<BoundActions<ClipName> | null>(null);
  const drawn = useRef<string | null>(null);
  const failed = useRef(false);
  const heroFailed = useRef(false);
  const talking = useRef(false);
  const talk = useRef(0);
  const here = useMemo(() => new THREE.Vector3(), []);
  const hero = useHeroChoice(heroKit, body, heroLod, facing);
  // The K1 stand-in: the hero's own look-alike preset while it loads, fails or is far away.
  const standIn = heroKit && wantsHero ? heroById(heroKit, body)?.k1Preset ?? preset : preset;
  const presetId = kit ? resolvePreset(kit, standIn) : standIn;
  const mixer = { loco, bound, talk, drawn, rim };

  useFrame((_, delta) => {
    loco.current = stepLocomotion(loco.current, source.current);
    const group = facing.current;
    if (group) group.rotation.y = loco.current.heading;
    if (listener && group) {
      group.getWorldPosition(here);
      const { x, z } = listener.current;
      talking.current = nextTalking(talking.current, Math.hypot(x - here.x, z - here.z));
      talk.current = easeTalk(talk.current, talking.current, Math.min(delta, MAX_MIXER_STEP_S));
    }
    const now = performance.now();
    if (now - lastDebug.current <= DEBUG_EVERY_MS) return;
    lastDebug.current = now;
    const look = avatarLook({ kit: status, boundaryFailed: failed.current, mounted: bound.current !== null });
    const skinned = look === "skinned";
    const view = avatarDebugView(look, presetId, skinned ? leadingClip(bound.current) : null, skinned ? drawn.current ?? "k1" : "k1");
    // Scene-graph readout for every skinned figure (E2E reads it through the DEV scene hook).
    if (group) group.userData.avatar = view;
    if (debug) publishDebug(loco.current, view);
  });

  const k1Figure = kit ? (
    <KitBoundary fallback={fallback} onFail={() => (failed.current = true)}>
      <Suspense fallback={fallback}>
        <Dressed kit={kit} preset={standIn} {...mixer} life={!heroLod} />
      </Suspense>
    </KitBoundary>
  ) : (
    fallback
  );

  return (
    <group ref={facing} name="skinned_avatar">
      {hero && !heroFailed.current ? (
        <KitBoundary key={hero.id} fallback={k1Figure} onFail={() => (heroFailed.current = true)}>
          <Suspense fallback={k1Figure}>
            <HeroDressed hero={hero} {...mixer} life />
          </Suspense>
        </KitBoundary>
      ) : (
        k1Figure
      )}
    </group>
  );
}
