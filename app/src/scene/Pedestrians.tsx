import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { gpuTierOf } from "../render/gpuTier";
import { PLAZA_WALKERS, clearWalkers, samplePath, type WalkerPlan } from "./plazaWalkers";
import type { K1Kit } from "../world/locomotionKit";
import { heroById, heroClipSpeeds, type Hero, type HeroKit } from "../world/heroKit";
import { K1_KIT_DIR, dressK1, useK1Kit } from "../world3d/k1Dress";
import { AV2_KIT_DIR, dressHero, heroClips, useHeroKit } from "../world3d/heroDress";
import { useRimLight } from "../world3d/SkinnedAvatar";
import type { PlazaLayout } from "./slice";
import { ContactShadow } from "./ContactShadow";
import { FIGURE_HEIGHT_M } from "../player/avatarShape";
import { SpeechBubble } from "../world3d/SpeechBubble";
import { advanceSeconds } from "./worldSeconds";
import { shortestAngleDelta, stepNpcYaw } from "./npcTurn";
import { INITIAL_MANNERS, blocksWay, stepManners, yawTo } from "./walkerManners";
import { errandLine, questErrand, speaksOfErrand } from "../world/questErrand";
import { announcer } from "../world/announce";
import { tallyStore } from "../world/tallyStore";
import {
  INITIAL_TOWNSFOLK,
  WAKE_DISTANCE_M,
  type ErrandSpeech,
  ROLE_LABELS,
  roleOfHero,
  spokenAnnouncement,
  stepTownsfolk,
  type GroundPoint,
  type Speaker,
  type TownsfolkBubble,
  type TownsfolkRole,
  type TownsfolkState,
} from "../world/townsfolkLines";

/**
 * Animated ambient pedestrians on the arrival square (People gap, A01 / A13-A15): AV2 sculpted
 * hero figures (A13 merchant, A15 traveler) walking the fountain arc and the street, and a talking
 * pair by the casino steps, falling back to K1 only while the hero kit loads or if a GLB fails.
 * GPU tier only: the software rasteriser already sits near its frame-rate floor.
 *
 * They have voices (W2): a figure the player walks up to shows one caption bubble, drawn like a
 * player chat bubble. Who speaks, what and when is decided by world/townsfolkLines.ts; captions
 * only, never audio.
 *
 * They have manners (walkerManners.ts): a player who comes close is faced and smiled at, and a
 * walker waits rather than walk through them.
 */
const CROSSFADE_S = 0.3;
/** Within this of its heading a figure faces along its path again. */
const FACING_RAD = 0.12;
/** The friendly clip: the hero's, else the K1 kit's. */
const FRIENDLY_CLIPS = ["idle_happy", "talk", "idle"] as const;
/** Scene name of the group that holds the cast. */
const CAST_NODE = "arrival_pedestrians";
/** Scene name of one walker's root, a direct child of the cast group. */
export const walkerNode = (id: string) => `pedestrian_${id}`;
/** Scene name of the local player's group (PlayerController). */
export const PLAYER_NODE = "player";
/** The voices run at 10 Hz: distances change slowly, and every step makes a new state. */
export const VOICE_STEP_S = 0.1;

const headingOf = (plan: WalkerPlan, travelled: number) => (plan.speed > 0 ? samplePath(plan.path, travelled).heading : plan.yaw ?? 0);

/** Stands a figure on its path, `travelled` metres into its walk. */
function placeOnPath(root: THREE.Object3D, plan: WalkerPlan, travelled: number) {
  const pose = samplePath(plan.path, travelled);
  root.position.set(pose.x, 0, pose.z);
  root.rotation.y = headingOf(plan, travelled);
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

function useWalkerMotion(
  root: THREE.Object3D,
  animations: readonly THREE.AnimationClip[],
  plan: WalkerPlan,
  walkClipSpeedMps: number | null,
  polite: boolean,
) {
  const mixer = useMemo(() => new THREE.AnimationMixer(root), [root]);
  const travelled = useRef(plan.offset);
  const manners = useRef(INITIAL_MANNERS);
  const actions = useRef<{ own: THREE.AnimationAction; friendly: THREE.AnimationAction } | null>(null);
  const playerSpot = usePlayerSpot();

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
    const friendly = FRIENDLY_CLIPS.map((name) => THREE.AnimationClip.findByName(list, name)).find(Boolean) ?? clip;
    actions.current = { own: action, friendly: mixer.clipAction(friendly) };
    return () => {
      actions.current = null;
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    };
  }, [animations, mixer, plan.clip, plan.offset, plan.speed, walkClipSpeedMps, root]);

  // On the path from the first commit: the voices measure to a walker before its first frame has run.
  useLayoutEffect(() => placeOnPath(root, plan, travelled.current), [root, plan]);

  useFrame(({ scene }, delta) => {
    const dt = Math.min(delta, 0.1);
    mixer.update(dt);
    const player = polite ? playerSpot(scene) : null;
    const heading = headingOf(plan, travelled.current);
    const before = manners.current.phase;
    if (player) {
      const standing = plan.speed === 0;
      manners.current = stepManners(manners.current, {
        dtS: dt,
        awake: player.awake,
        standing,
        distanceM: Math.hypot(player.x - root.position.x, player.z - root.position.z),
        blocked: !standing && blocksWay(heading, root.position, player),
        facingPath: Math.abs(shortestAngleDelta(root.rotation.y, heading)) < FACING_RAD,
      });
    }
    const { phase } = manners.current;
    const clips = actions.current;
    if (clips && clips.own !== clips.friendly) {
      if (phase === "attending" && before !== "attending") swapClip(clips.own, clips.friendly);
      if (phase === "walking" && before !== "walking") swapClip(clips.friendly, clips.own);
    }
    if (phase === "walking") {
      travelled.current += plan.speed * dt;
      placeOnPath(root, plan, travelled.current);
      return;
    }
    root.rotation.y = stepNpcYaw(root.rotation.y, phase === "attending" && player ? yawTo(root.position, player) : heading, dt);
  });
}

/** Crossfades to another clip, keeping the stride rate the clip was given. */
function swapClip(from: THREE.AnimationAction, to: THREE.AnimationAction) {
  to.enabled = true;
  to.stopFading().setEffectiveWeight(1).fadeIn(CROSSFADE_S).play();
  from.fadeOut(CROSSFADE_S);
}

function HeroWalker({ plan, hero, polite }: { plan: WalkerPlan; hero: Hero; polite: boolean }) {
  const { scene, animations } = useGLTF(`${AV2_KIT_DIR}/${hero.glb}`);
  const dressed = useMemo(() => dressHero(scene), [scene]);
  const clips = useMemo(() => heroClips(animations), [animations]);
  const walkSpeed = useMemo(() => heroClipSpeeds(hero).walk, [hero]);
  useEffect(() => () => dressed.dispose(), [dressed]);
  useWalkerMotion(dressed.root, clips, plan, walkSpeed, polite);
  useRimLight(dressed.root, true);

  return (
    <primitive object={dressed.root} name={walkerNode(plan.id)}>
      <ContactShadow height={FIGURE_HEIGHT_M} />
    </primitive>
  );
}

function Walker({ plan, kit, polite }: { plan: WalkerPlan; kit: K1Kit; polite: boolean }) {
  const { scene, animations } = useGLTF(`${K1_KIT_DIR}/${kit.glb}`);
  const dressed = useMemo(() => dressK1(scene, kit, plan.preset), [scene, kit, plan.preset]);
  useEffect(() => () => dressed.dispose(), [dressed]);
  useWalkerMotion(dressed.root, animations, plan, null, polite);
  useRimLight(dressed.root, true);

  return (
    <primitive object={dressed.root} name={walkerNode(plan.id)}>
      <ContactShadow height={FIGURE_HEIGHT_M} />
    </primitive>
  );
}

/** A broken kit GLB only loses the pedestrians, never the square. */
export class PedestrianBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, { failed: boolean }> {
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

/**
 * One figure of the cast (a walker, or the town guide of scene/TownGuide.tsx): its AV2 hero body,
 * and the K1 body while that loads, if its GLB fails or when there is no hero kit. `polite`: it
 * stops for the player (the guide has manners of its own).
 */
export function CastMember({ plan, heroKit, kit, polite = false }: { plan: WalkerPlan; heroKit: HeroKit | null; kit: K1Kit | null; polite?: boolean }) {
  const hero = heroKit ? heroById(heroKit, plan.hero) : null;
  const k1Fallback = kit ? (
    <Suspense fallback={null}>
      <Walker plan={plan} kit={kit} polite={polite} />
    </Suspense>
  ) : null;
  if (!hero) return k1Fallback;
  return (
    <PedestrianBoundary fallback={k1Fallback}>
      <Suspense fallback={k1Fallback}>
        <HeroWalker plan={plan} hero={hero} polite={polite} />
      </Suspense>
    </PedestrianBoundary>
  );
}

interface VoicedWalker {
  readonly id: string;
  readonly role: TownsfolkRole;
  readonly node: string;
}

/** The walkers that can speak: those whose hero body has a role. */
function voicedWalkers(cast: readonly WalkerPlan[]): readonly VoicedWalker[] {
  return cast.flatMap((plan) => {
    const role = roleOfHero(plan.hero);
    return role ? [{ id: plan.id, role, node: walkerNode(plan.id) }] : [];
  });
}

const walkerRoot = (cast: THREE.Object3D, node: string) => cast.children.find((child) => child.name === node);

/** Where each voiced walker that is in the scene stands now. */
function speakersIn(cast: THREE.Object3D, voiced: readonly VoicedWalker[]): readonly Speaker[] {
  return voiced.flatMap(({ id, role, node }) => {
    const root = walkerRoot(cast, node);
    return root ? [{ id, role, x: root.position.x, z: root.position.z }] : [];
  });
}

interface ShownCaption {
  readonly bubble: TownsfolkBubble;
  /** Where the speaker stood when the bubble opened; the anchor follows them from there. */
  readonly x: number;
  readonly z: number;
}

function captionOf(bubble: TownsfolkBubble | null, speakers: readonly Speaker[]): ShownCaption | null {
  const speaker = bubble ? speakers.find((s) => s.id === bubble.walkerId) : undefined;
  return bubble && speaker ? { bubble, x: speaker.x, z: speaker.z } : null;
}

/** DEV only: window.__nervixTownsfolk for e2e/townsfolk-voices.spec.ts (who stands where, who is speaking). */
export interface TownsfolkProbeState {
  awake: boolean;
  /** Bubbles shown so far in this place. */
  spoken: number;
  bubble: { walkerId: string; text: string; seq: number } | null;
  walkers: { id: string; role: TownsfolkRole; x: number; z: number; distance: number }[];
}

const PROBE_KEY = "__nervixTownsfolk";
const round = (n: number) => +n.toFixed(2);

function probeOf(state: TownsfolkState, speakers: readonly Speaker[], player: GroundPoint): TownsfolkProbeState {
  const { bubble } = state;
  return {
    awake: state.awake,
    spoken: state.bubbleCount,
    bubble: bubble ? { walkerId: bubble.walkerId, text: bubble.text, seq: bubble.seq } : null,
    walkers: speakers.map((s) => ({ id: s.id, role: s.role, x: round(s.x), z: round(s.z), distance: round(Math.hypot(s.x - player.x, s.z - player.z)) })),
  };
}

/**
 * The player's quest errand as townsfolk speech: every second thing a walker says points the way
 * to what the quest wants next (world/questErrand.ts). Read when a walker is about to speak.
 */
const errandSpeech: ErrandSpeech = (walkerSeed, spokenCount) => {
  const errand = questErrand.get();
  return errand && speaksOfErrand(spokenCount) ? errandLine(errand, walkerSeed, spokenCount) : null;
};

/**
 * The cast's voices: steps the model against the player in this canvas, shows its one bubble over
 * the speaker and reads each new line to the polite live region once. The player is the scene's own
 * "player" group, which is created on the spawn: unlike playerState it never holds the position of
 * a place the player has just left, so the model's wake gate starts from the real spawn.
 */
function TownsfolkVoices({ cast, castGroup }: { cast: readonly WalkerPlan[]; castGroup: RefObject<THREE.Group | null> }) {
  const voiced = useMemo(() => voicedWalkers(cast), [cast]);
  const voices = useRef<TownsfolkState>(INITIAL_TOWNSFOLK);
  const lastStepS = useRef(-Infinity);
  /** Drawn world time: the fiber clock restarts when the frame loop mode changes (worldSeconds.ts). */
  const worldS = useRef(0);
  const playerNode = useRef<THREE.Object3D | null>(null);
  const anchor = useRef<THREE.Group>(null);
  const [caption, setCaption] = useState<ShownCaption | null>(null);

  useEffect(
    () => () => {
      delete (window as unknown as Record<string, unknown>)[PROBE_KEY];
    },
    [],
  );

  useFrame(({ scene }, delta) => {
    worldS.current = advanceSeconds(worldS.current, delta);
    const group = castGroup.current;
    if (!group) return;
    // Every frame: the bubble stays over a walking head.
    const showing = voices.current.bubble;
    const speaking = showing ? walkerRoot(group, walkerNode(showing.walkerId)) : undefined;
    if (speaking && anchor.current) anchor.current.position.set(speaking.position.x, 0, speaking.position.z);

    const nowS = worldS.current;
    if (nowS - lastStepS.current < VOICE_STEP_S) return;
    lastStepS.current = nowS;
    if (!playerNode.current?.parent) playerNode.current = scene.getObjectByName(PLAYER_NODE) ?? null;
    if (!playerNode.current) return;
    const player = { x: playerNode.current.position.x, z: playerNode.current.position.z };
    const speakers = speakersIn(group, voiced);
    const prev = voices.current;
    const next = stepTownsfolk(prev, { nowS, player, speakers, errand: errandSpeech });
    voices.current = next;
    // Here, not in an effect: exactly once per bubble, also under StrictMode's double effects.
    const spoken = spokenAnnouncement(prev, next);
    if (spoken) announcer.announce(spoken);
    if (spoken && next.bubble) tallyStore.dispatch({ type: "role", role: next.bubble.role });
    if (next.bubble !== prev.bubble) setCaption(captionOf(next.bubble, speakers));
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>)[PROBE_KEY] = probeOf(next, speakers, player);
  });

  if (!caption) return null;
  const { bubble } = caption;
  return (
    <group key={bubble.seq} ref={anchor} name="townsfolk_caption" position={[caption.x, 0, caption.z]}>
      <SpeechBubble name={ROLE_LABELS[bubble.role]} text={bubble.text} data-testid="townsfolk-bubble" data-walker={bubble.walkerId} />
    </group>
  );
}

/** Mounts the cast on GPU renderers once the kit manifest has loaded. */
export function Pedestrians({ plaza }: { plaza: PlazaLayout }) {
  const castGroup = useRef<THREE.Group>(null);
  const gl = useThree((s) => s.gl);
  const tier = useMemo(() => gpuTierOf(gl), [gl]);
  const { kit: heroKit } = useHeroKit(tier === "gpu");
  const { kit } = useK1Kit();
  const cast = useMemo(() => clearWalkers(PLAZA_WALKERS, plaza.obstacles, plaza.bounds), [plaza.obstacles, plaza.bounds]);
  if (tier !== "gpu" || (!heroKit && !kit)) return null;
  return (
    <PedestrianBoundary>
      <group name={CAST_NODE} ref={castGroup}>
        {cast.map((plan) => <CastMember key={plan.id} plan={plan} heroKit={heroKit} kit={kit} polite />)}
        <TownsfolkVoices cast={cast} castGroup={castGroup} />
      </group>
    </PedestrianBoundary>
  );
}
