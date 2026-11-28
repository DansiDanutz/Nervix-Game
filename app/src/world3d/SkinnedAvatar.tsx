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
 * turning group. Not mounted yet: the lead applies the hookup in the scene wave.
 */
import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { resolvePreset, type K1Kit } from "../world/locomotionKit";
import {
  advanceGaitPhase, createLocomotion, gaitCycleRate, stepLocomotion, type Locomotion, type LocomotionSample,
} from "../world/locomotion";
import { K1_KIT_DIR, dressK1, useK1Kit } from "./k1Dress";
import { bindClipActions, type BoundActions } from "./avatarMixer";
import { avatarDebugView, avatarLook, dominantClip, type AvatarDebugView } from "../world/avatarLook";
import { easeTalk, nextTalking, withTalk } from "../world/npcTalk";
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

interface DressedProps {
  kit: K1Kit;
  preset: string;
  loco: LocoRef;
  bound: BoundRef;
  /** 0..1 share of idle handed to the talk clip (world/npcTalk.ts). */
  talk: NumberRef;
}

function Dressed({ kit, preset, loco, bound, talk }: DressedProps) {
  const { scene, animations } = useGLTF(`${K1_KIT_DIR}/${kit.glb}`);
  const presetId = resolvePreset(kit, preset);
  const dressed = useMemo(() => dressK1(scene, kit, presetId), [scene, kit, presetId]);
  const mixer = useMemo(() => new THREE.AnimationMixer(dressed.root), [dressed]);
  // Actions live only between an effect mount and its cleanup (see avatarMixer.ts): a StrictMode
  // remount after uncacheRoot() gets fresh ones instead of replaying stale bindings. `bound` is
  // owned by SkinnedAvatar, so its DEV hook can tell a mounted skinned figure from the fallback.
  useEffect(() => {
    const next = bindClipActions(mixer, dressed.root, animations, CLIPS);
    bound.current = next;
    return () => {
      if (bound.current === next) bound.current = null;
      next.release();
    };
  }, [animations, mixer, dressed]);
  useEffect(() => () => dressed.created.forEach((m) => m.dispose()), [dressed]);

  const durations = useMemo(() => {
    const length = (name: string) => THREE.AnimationClip.findByName(animations, name)?.duration ?? 0;
    return Object.freeze({ walk: length("walk"), run: length("run") });
  }, [animations]);
  const phase = useRef(0);

  useFrame((_, delta) => {
    const dt = Math.min(delta, MAX_MIXER_STEP_S);
    const { rates } = loco.current;
    const weights = withTalk(loco.current.weights, talk.current);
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
  });

  return <primitive object={dressed.root} name={`skinned_avatar_${presetId}`} />;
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
  const { state, speed, weights } = loco;
  Object.assign(window, {
    __nervixLocomotion: Object.freeze({
      state,
      speed: +speed.toFixed(2),
      weights: Object.freeze({ idle: +weights.idle.toFixed(2), walk: +weights.walk.toFixed(2), run: +weights.run.toFixed(2) }),
    }),
    __nervixAvatar: avatar,
  });
}

function leadingClip(bound: BoundActions<ClipName> | null): string | null {
  if (!bound) return null;
  return dominantClip(bound.actions.map(({ name, action }) => ({ name, weight: action.isRunning() ? action.getEffectiveWeight() : 0 })));
}

export interface SkinnedAvatarProps {
  /** Avatar preset id (shared/contracts/avatar-presets.json). */
  readonly preset: string;
  readonly source: LocomotionSource;
  /** Initial rotation.y before the first movement (0 faces +z). */
  readonly initialHeading?: number;
  /** Publish window.__nervixLocomotion and window.__nervixAvatar (local player only, DEV). */
  readonly debug?: boolean;
  /** Someone to talk to (merchant NPCs: the local player): the talk clip plays while they are near. */
  readonly listener?: LocomotionSource;
  readonly fallback?: ReactNode;
}

export function SkinnedAvatar({ preset, source, initialHeading = 0, debug = false, listener, fallback = null }: SkinnedAvatarProps) {
  const { kit, status } = useK1Kit();
  const loco = useRef<Locomotion>(createLocomotion(initialHeading));
  const facing = useRef<THREE.Group | null>(null);
  const lastDebug = useRef(0);
  const bound = useRef<BoundActions<ClipName> | null>(null);
  const failed = useRef(false);
  const talking = useRef(false);
  const talk = useRef(0);
  const here = useMemo(() => new THREE.Vector3(), []);
  const presetId = kit ? resolvePreset(kit, preset) : preset;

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
    const view = avatarDebugView(look, presetId, look === "skinned" ? leadingClip(bound.current) : null);
    // Scene-graph readout for every skinned figure (E2E reads it through the DEV scene hook).
    if (group) group.userData.avatar = view;
    if (debug) publishDebug(loco.current, view);
  });

  return (
    <group ref={facing} name="skinned_avatar">
      {kit ? (
        <KitBoundary fallback={fallback} onFail={() => (failed.current = true)}>
          <Suspense fallback={fallback}>
            <Dressed kit={kit} preset={preset} loco={loco} bound={bound} talk={talk} />
          </Suspense>
        </KitBoundary>
      ) : (
        fallback
      )}
    </group>
  );
}
