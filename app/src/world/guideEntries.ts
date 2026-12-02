/**
 * What the District guide lists (W1): every landmark that has been placed, with where it lies
 * from the player, and what the Lost Seals quest wants there. Pure (node --test): the maths it
 * needs is passed in, because a node-tested module here imports types only.
 */
import type { Marker } from "../scene/marker";
import type { Landmark } from "./landmarks";
import type { QuestState } from "./questFlow";

export const GUIDE_INTRO =
  "Welcome to District 01. I keep the district's stories, and I am glad to tell them. Everything here is " +
  "within a short walk of the fountain: pick a place below, follow the bearing, and open its story when you arrive.";

/** What the guide says once the Lost Seals are all recovered: there is a second story for every place. */
export const GUIDE_INTRO_AFTER_SEALS =
  "The seals are home, and it was you who brought them. There is more to every place than I told you the " +
  "first time. Open the stories again: each has a part I keep for those who have earned it.";

/** The guide's opening words for this player. */
export const guideIntro = (quest: QuestState | null): string => (quest?.completed ? GUIDE_INTRO_AFTER_SEALS : GUIDE_INTRO);

export type GuideEntry = Readonly<{
  id: string;
  name: string;
  /** "here", or a distance and a compass word from the player: "25 m south-west". */
  where: string;
  hint: string;
  story: string;
  /** The second story, told only once all three seals are recovered; null until then. */
  epilogue: string | null;
  /** What the quest has to say about this place right now, or null. */
  quest: string | null;
  /** The quest is waiting for the player here. */
  wanted: boolean;
}>;

export interface GuideTools {
  distanceTo: (marker: Marker, x: number, z: number) => number;
  whereFrom: (distance: number, dx: number, dz: number) => string;
  sealAt: (quest: QuestState | null, seal: string | undefined) => string | null;
}

export interface GuideInput {
  landmarks: readonly Landmark[];
  markers: readonly Marker[];
  position: Readonly<{ x: number; z: number }>;
  quest: QuestState | null;
  /** The landmark the quest wants next (questFlow.questDestination), or null. */
  destination: string | null;
}

function questLine(l: Landmark, quest: QuestState | null, wanted: boolean, tools: GuideTools): string | null {
  if (l.seal && quest?.seals.includes(l.seal.id)) return `${l.seal.name}: recovered.`;
  if (l.seal && tools.sealAt(quest, l.seal.id)) return "A seal is waiting here. Stand close and press E.";
  return wanted ? "The quest leads here next." : null;
}

/** Guide rows in landmark order; a landmark with no marker (not measured yet) is left out. */
export function guideEntries(input: GuideInput, tools: GuideTools): readonly GuideEntry[] {
  const { x, z } = input.position;
  return input.landmarks.flatMap((l) => {
    const marker = input.markers.find((m) => m.id === l.id);
    if (!marker) return [];
    const wanted = input.destination === l.id;
    const where = tools.whereFrom(tools.distanceTo(marker, x, z), marker.position[0] - x, marker.position[2] - z);
    const epilogue = input.quest?.completed ? l.epilogue : null;
    return [Object.freeze({ id: l.id, name: l.name, where, hint: l.hint, story: l.story, epilogue, quest: questLine(l, input.quest, wanted, tools), wanted })];
  });
}
