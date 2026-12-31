import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { Object3D } from "three";
import { gpuTierOf } from "../render/gpuTier";
import { useK1Kit } from "../world3d/k1Dress";
import { useHeroKit } from "../world3d/heroDress";
import { SpeechBubble } from "../world3d/SpeechBubble";
import { questErrand } from "../world/questErrand";
import { GUIDE_NAME, greetingFor, stepGuide, townGuide, type GuideInput } from "../world/townGuide";
import { tellGuide } from "../world/tellTownGuide";
import { guideSpot } from "../world/guideFinder";
import { CastMember, PLAYER_NODE, PedestrianBoundary, VOICE_STEP_S, walkerNode } from "./Pedestrians";
import { TOWN_GUIDE, clearWalkers, type WalkerPlan } from "./plazaWalkers";
import { advanceSeconds } from "./worldSeconds";
import type { PlazaLayout } from "./slice";

/**
 * The town guide on the arrival street: one standing member of the pedestrian cast (no asset of
 * their own) who greets the player that walks up and gives a written tip (world/townGuide.ts
 * decides what and when; ui/TownGuideCard.tsx shows the tip). GPU tier only, like the cast.
 *
 * The spot is behind the arrival camera, so the first untouched frame (AGENTS.md) never holds the
 * figure, and nothing is said until the player has walked up (scene/townGuideSpot.test.ts).
 */
/** The guide's body in the scene: absent while its model is still loading, or when it failed and there is no fallback. */
const GUIDE_BODY = walkerNode(TOWN_GUIDE.id);
const NOBODY: GuideInput = Object.freeze({ distanceM: Number.POSITIVE_INFINITY, errand: null });

type GuideSpot = Readonly<{ x: number; z: number }>;

/** DEV only: window.__nervixTownGuide for e2e/town-guide.spec.ts (where the guide stands, how far the player is). */
export interface TownGuideProbeState {
  x: number;
  z: number;
  distance: number;
  talking: boolean;
  told: number;
}

const PROBE_KEY = "__nervixTownGuide";
const round = (n: number) => +n.toFixed(2);

/**
 * Steps the guide against the player of this canvas at 10 Hz and draws the greeting over the
 * guide's head. The player is the scene's own "player" group, as for the townsfolk: it never holds
 * the position of a place the player has just left.
 */
function GuideVoice({ spot }: { spot: GuideSpot }) {
  const lastStepS = useRef(-Infinity);
  /** Drawn world time: the fiber clock restarts when the frame loop mode changes (worldSeconds.ts). */
  const worldS = useRef(0);
  const playerNode = useRef<Object3D | null>(null);
  const bodyShown = useRef(false);
  const visits = useSyncExternalStore(townGuide.subscribe, () => (townGuide.get().talking ? townGuide.get().visits : 0));

  // Leaving the square, or losing the body, takes the guide off the map and the compass strip.
  useEffect(() => () => guideSpot.set(null), []);

  useEffect(
    () => () => {
      // Leaving the square (the canvas is rebuilt per place) ends the conversation.
      tellGuide(stepGuide(townGuide.get(), NOBODY));
      delete (window as unknown as Record<string, unknown>)[PROBE_KEY];
    },
    [],
  );

  useFrame(({ scene }, delta) => {
    worldS.current = advanceSeconds(worldS.current, delta);
    if (worldS.current - lastStepS.current < VOICE_STEP_S) return;
    lastStepS.current = worldS.current;
    // Findable only while the body is really drawn: the model may still be loading, or have failed with no fallback.
    const shown = scene.getObjectByName(GUIDE_BODY) !== undefined;
    if (shown !== bodyShown.current) {
      bodyShown.current = shown;
      guideSpot.set(shown ? spot : null);
    }
    if (!playerNode.current?.parent) playerNode.current = scene.getObjectByName(PLAYER_NODE) ?? null;
    if (!playerNode.current) return;
    const distanceM = Math.hypot(playerNode.current.position.x - spot.x, playerNode.current.position.z - spot.z);
    tellGuide(stepGuide(townGuide.get(), { distanceM, errand: questErrand.get() }));
    if (import.meta.env.DEV) {
      const { talking, told } = townGuide.get();
      const probe: TownGuideProbeState = { ...spot, distance: round(distanceM), talking, told };
      (window as unknown as Record<string, unknown>)[PROBE_KEY] = probe;
    }
  });

  if (visits === 0) return null;
  return (
    <group key={visits} name="town_guide_caption" position={[spot.x, 0, spot.z]}>
      <SpeechBubble name={GUIDE_NAME} text={greetingFor(visits)} data-testid="town-guide-bubble" />
    </group>
  );
}

/** Mounts the guide on GPU renderers once a kit manifest has loaded, if the spot is still clear in this export. */
export function TownGuide({ plaza, standing = TOWN_GUIDE }: { plaza: PlazaLayout; standing?: WalkerPlan }) {
  const gl = useThree((s) => s.gl);
  const tier = useMemo(() => gpuTierOf(gl), [gl]);
  const { kit: heroKit } = useHeroKit(tier === "gpu");
  const { kit } = useK1Kit();
  const placed = useMemo(() => clearWalkers([standing], plaza.obstacles, plaza.bounds).length === 1, [standing, plaza.obstacles, plaza.bounds]);
  const talking = useSyncExternalStore(townGuide.subscribe, () => townGuide.get().talking);
  // Talking, the figure plays the kit's talk clip (the hero's idle_happy), as a merchant does.
  const plan = useMemo<WalkerPlan>(() => (talking ? { ...standing, clip: "talk" } : standing), [talking, standing]);
  // Reported while the figure is in the scene, so the map and the compass strip mark a guide who is really there.
  const spot = useMemo<GuideSpot>(() => ({ x: standing.path[0][0], z: standing.path[0][1] }), [standing]);
  if (tier !== "gpu" || !placed || (!heroKit && !kit)) return null;
  return (
    <PedestrianBoundary>
      <group name="town_guide">
        <CastMember plan={plan} heroKit={heroKit} kit={kit} />
        <GuideVoice spot={spot} />
      </group>
    </PedestrianBoundary>
  );
}
