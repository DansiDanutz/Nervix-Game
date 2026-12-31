/**
 * Moves one figure of the arrival cast: its place and facing (walkerGait.ts), its manners
 * (walkerManners.ts), its clips, its head (headLook.ts) and its face (useFaceLife.ts).
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useFaceLife } from "../world3d/useFaceLife";
import { WAKE_DISTANCE_M, type GroundPoint } from "../world/townsfolkLines";
import { shortestAngleDelta } from "./npcTurn";
import { INITIAL_LOOK, nodAngle, stepLook } from "./headLook";
import { WALK_SPEED, samplePath, type WalkerPlan } from "./plazaWalkers";
import { clipMix, gestureWeight, pathHeading, startGait, stepGait, type Gait } from "./walkerGait";
import { INITIAL_MANNERS, blocksWay, stepManners, yawTo } from "./walkerManners";

/** Scene name of the local player's group (PlayerController). */
export const PLAYER_NODE = "player";
const MAX_STEP_S = 0.1;
/** Within this of its heading a figure faces along its path again. */
const FACING_RAD = 0.45;
/** Somebody passing this close gets a glance, also from a walker who does not stop. */
const GLANCE_M = 5.5;
/** How the look is shared out along the neck. */
const LOOK_JOINTS = [["neck", 0.4], ["head", 0.6]] as const;
/** Seconds between two gestures of somebody chatting, and after a greeting (once per visit). */
const CHAT_EVERY_S = 9;
const GREET_EVERY_S = 1000;
/** The gesture starts after the head has turned. */
const GREET_DELAY_S = 0.5;
const UP = new THREE.Vector3(0, 1, 0);

interface Clips {
  readonly idle: THREE.AnimationAction;
  readonly walk: THREE.AnimationAction | null;
  readonly gesture: THREE.AnimationAction | null;
}
interface Joint {
  readonly bone: THREE.Object3D;
  readonly share: number;
  /** What the clip alone made of the joint, put back before the clips are mixed again. */
  readonly pose: THREE.Quaternion;
}

function place(root: THREE.Object3D, plan: WalkerPlan, gait: Gait) {
  const { x, z } = samplePath(plan.path, gait.travelled);
  root.position.set(x, 0, z);
  root.rotation.y = gait.yaw;
}

/** The player's place on the ground, and whether they have left the spot they were first seen on. */
function usePlayerSpot() {
  const node = useRef<THREE.Object3D | null>(null);
  const first = useRef<GroundPoint | null>(null);
  const awake = useRef(false);
  return (scene: THREE.Scene): (GroundPoint & { awake: boolean }) | null => {
    if (!node.current?.parent) node.current = scene.getObjectByName(PLAYER_NODE) ?? null;
    if (!node.current) return null;
    const { x, z } = node.current.position;
    first.current ??= { x, z };
    awake.current ||= Math.hypot(x - first.current.x, z - first.current.z) >= WAKE_DISTANCE_M;
    return { x, z, awake: awake.current };
  };
}

function lookJoints(root: THREE.Object3D): readonly Joint[] {
  const joints: Joint[] = [];
  root.traverse((o) => {
    const share = LOOK_JOINTS.find(([name]) => o.name.toLowerCase() === name)?.[1];
    if (share && (o as THREE.Bone).isBone) joints.push({ bone: o, share, pose: o.quaternion.clone() });
  });
  return joints;
}

const inParent = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const nod = new THREE.Quaternion();
const side = new THREE.Vector3();

/** Turns the neck and head by world angles on top of the clip's pose. */
function applyLook(joints: readonly Joint[], bodyYaw: number, yaw: number, pitch: number) {
  side.set(Math.cos(bodyYaw + yaw), 0, -Math.sin(bodyYaw + yaw));
  for (const { bone, share, pose } of joints) {
    pose.copy(bone.quaternion);
    if (!bone.parent) continue;
    bone.parent.getWorldQuaternion(inParent);
    turn.setFromAxisAngle(UP, yaw * share);
    nod.setFromAxisAngle(side, pitch * share);
    turn.premultiply(nod).multiply(inParent).premultiply(inParent.invert());
    bone.quaternion.premultiply(turn);
  }
}

export function useWalkerMotion(
  root: THREE.Object3D,
  animations: readonly THREE.AnimationClip[],
  plan: WalkerPlan,
  walkClipSpeedMps: number | null,
  polite: boolean,
) {
  const mixer = useMemo(() => new THREE.AnimationMixer(root), [root]);
  const joints = useMemo(() => lookJoints(root), [root]);
  const gait = useRef<Gait>(startGait(plan));
  const manners = useRef(INITIAL_MANNERS);
  const look = useRef(INITIAL_LOOK);
  const clips = useRef<Clips | null>(null);
  /** Seconds since the player was noticed, and the figure's own clock. */
  const greetedS = useRef(Infinity);
  const livedS = useRef(plan.offset + plan.path[0][0]);
  const playerSpot = usePlayerSpot();
  const friendly = useRef(false);
  useFaceLife(root, friendly);

  useEffect(() => {
    const find = (name: string) => THREE.AnimationClip.findByName(animations as THREE.AnimationClip[], name);
    const idle = find("idle");
    if (!idle) return;
    const start = (clip: THREE.AnimationClip | null, weight: number) => {
      if (!clip) return null;
      const action = mixer.clipAction(clip).reset().setEffectiveWeight(weight).play();
      // De-phase identical clips so the cast does not move in unison.
      action.time = (livedS.current * 0.37) % clip.duration;
      return action;
    };
    const walk = plan.speed > 0 ? 1 : 0;
    clips.current = { idle: start(idle, 1 - walk)!, walk: start(find("walk"), walk), gesture: start(find("talk"), 0) };
    return () => {
      clips.current = null;
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    };
  }, [animations, mixer, plan.speed, root]);

  // On the path from the first commit: the voices measure to a walker before its first frame has run.
  useLayoutEffect(() => place(root, plan, gait.current), [root, plan]);

  useFrame(({ scene }, delta) => {
    const dtS = Math.min(delta, MAX_STEP_S);
    livedS.current += dtS;
    const seen = polite ? playerSpot(scene) : null;
    const player = seen?.awake ? seen : null;
    const distanceM = player ? Math.hypot(player.x - root.position.x, player.z - root.position.z) : Infinity;
    const toPlayer = player ? yawTo(root.position, player) : null;

    const before = manners.current.phase;
    const heading = plan.speed > 0 ? pathHeading(plan.path, gait.current.travelled) : plan.yaw ?? 0;
    const blocked = player !== null && plan.speed > 0 && blocksWay(heading, root.position, player);
    if (player) {
      manners.current = stepManners(manners.current, {
        dtS,
        awake: true,
        standing: plan.speed === 0,
        distanceM,
        blocked,
        facingPath: Math.abs(shortestAngleDelta(gait.current.yaw, heading)) < FACING_RAD,
      });
    }
    const attending = manners.current.phase === "attending";
    friendly.current = attending;
    greetedS.current = attending && before !== "attending" ? 0 : greetedS.current + dtS;
    gait.current = stepGait(gait.current, plan, { dtS, hold: attending, blocked, faceYaw: attending ? toPlayer : null, mayRest: player !== null });
    place(root, plan, gait.current);

    const { idle, walk, gesture } = clips.current ?? {};
    if (idle) {
      const gestureS = gesture?.getClip().duration ?? 0;
      const sinceGreeting = greetedS.current - GREET_DELAY_S;
      const chatting = plan.clip === "talk" && !attending ? gestureWeight(livedS.current, gestureS, CHAT_EVERY_S) : 0;
      const greeting = sinceGreeting >= 0 && Number.isFinite(sinceGreeting) ? gestureWeight(sinceGreeting, gestureS, GREET_EVERY_S) : 0;
      const wanted = gesture ? Math.max(chatting, greeting) : 0;
      const mix = clipMix(gait.current, walk ? plan.speed : 0, walkClipSpeedMps || WALK_SPEED, wanted);
      const walking = walk ? mix.walk : 0;
      walk?.setEffectiveWeight(walking).setEffectiveTimeScale(mix.walkRate);
      gesture?.setEffectiveWeight(mix.gesture);
      idle.setEffectiveWeight(1 - walking - mix.gesture);
    }

    for (const { bone, pose } of joints) bone.quaternion.copy(pose);
    mixer.update(dtS);
    const glance = toPlayer !== null && (attending || distanceM < GLANCE_M) ? shortestAngleDelta(gait.current.yaw, toPlayer) : null;
    look.current = stepLook(look.current, glance, dtS);
    applyLook(joints, gait.current.yaw, look.current.yaw, attending ? nodAngle(greetedS.current - GREET_DELAY_S) : 0);
  });
}
