/**
 * Landmark trivia: a few short facts and one riddle for each of the district's landmarks.
 *
 * - The plaque card (ui/LandmarkPlaque.tsx) shows one fact under the plaque's own words, turned
 *   over with the calendar day, so a second visit on another day reads something new.
 * - The town guide's card (ui/TownGuideCard.tsx) offers the riddle of the day, whose answer is a
 *   landmark, with the answer folded away until asked for.
 *
 * How they are written, and what landmarkTrivia.test.ts holds them to:
 * - every landmark in world/landmarks.ts has trivia, and nothing here is written for an id that
 *   is not a landmark;
 * - a fact keeps to what that landmark's plaque already says (its story and its lore in
 *   world/plaques.ts), told again in a sentence of its own: nothing new is invented;
 * - a riddle fits its own landmark better than any other and never says the landmark's name;
 * - plain British English, no exclamation marks, nothing about luck, coins, stakes or prices,
 *   and no merchant named.
 *
 * Pure (node --test): types only are imported, and the landmarks are passed in, as world/plaques.ts does.
 */
import type { Landmark } from "./landmarks";

export type LandmarkTrivia = Readonly<{
  /** The landmark's id in world/landmarks.ts. */
  id: string;
  /** Things worth knowing, each told by the landmark's plaque. */
  facts: readonly string[];
  /** A question whose answer is this landmark. */
  riddle: string;
}>;

/** How many facts each landmark has. */
export const TRIVIA_FACTS = Object.freeze({ min: 2, max: 3 });
/** The length every fact keeps to, in words. */
export const TRIVIA_WORDS = Object.freeze({ min: 10, max: 30 });
/** The length every riddle keeps to, in words. */
export const RIDDLE_WORDS = Object.freeze({ min: 12, max: 30 });

/** What the plaque card prints before its fact. */
export const TRIVIA_LABEL = "Did you know?";
/** What the guide's card prints before the riddle. */
export const RIDDLE_LABEL = "A riddle";
/** The control that unfolds the riddle's answer. */
export const RIDDLE_ANSWER_LABEL = "Answer";

const DAY_MS = 86_400_000;

const trivia = (id: string, facts: readonly string[], riddle: string): LandmarkTrivia =>
  Object.freeze({ id, facts: Object.freeze([...facts]), riddle });

/** The trivia, in the order the riddles take their days. */
export const LANDMARK_TRIVIA: readonly LandmarkTrivia[] = Object.freeze([
  trivia("compass-rose", [
    "The star in the paving has eight points, and its long point aims at the fountain, so nobody who arrives after dark has to ask the way.",
    "A brass disc set flush beside the star's eastern point tells everyone who arrives to set down their bag.",
    "The paving beside the star is a shade darker where carters once stood their crates while they asked the way.",
  ], "I have eight points and every visit starts on me. My longest point aims at running water. What am I?"),
  trivia("fountain", [
    "The square is named for the fountain, and every street in the district is measured from it.",
    "The water comes down from the hills by the old aqueduct and has not failed in living memory.",
    "The lowest tier was cut wide on purpose, so that a child can reach the water and a tired carter can fill a flask.",
  ], "I climb a central column, spill over three tiers and gather in a wide basin. Every street is measured from me. What am I?"),
  trivia("cafe", [
    "The vines on the pergola were raised from a single cutting, and the keeper will show you which stem is the oldest.",
    "By the house rules on the enamel plaque, the first pot of the morning is for the street sweepers.",
    "The café is where a deal made at the fountain is talked over a second time, and where a newcomer can watch the whole square.",
  ], "Under a teal awning and a pergola of vines, nobody is hurried and nobody is asked to leave over an empty cup. Where are you sitting?"),
  trivia("casino", [
    "The plaque at the foot of the steps is older than the doors above it.",
    "The stone urns on either side were a gift from the district's gardeners, who replant them every spring.",
    "The bougainvillea along the front grew from what the gardeners had left over.",
  ], "Climb my short flight under domes the colour of dried roses, and two ways in both lead to the Grand Salon. Where do you stand?"),
  trivia("arcade", [
    "Each arch has a plaque at eye level on the pier, which names the first trade practised under it.",
    "A cooper, a lamp maker and a seller of thread and buttons once kept the arches; the trades have changed and the plaques have stayed.",
    "The plots along the arches are where verified merchants open their houses, so a dark doorway today may carry a signboard tomorrow.",
  ], "I am one long row of arches with lanterns in the vaults, and a bookshop may stand under the cooper's plaque. What am I?"),
  trivia("merchant-house", [
    "The brass plaque beside the door frame is blank on purpose, so that it shows the face of whoever stands in front of it.",
    "Visitors may walk in, look and ask questions, but they cannot move so much as a jar.",
    "A house appears on a plot only after its owner has been verified, and the signboard carries that owner's own name.",
  ], "My brass plaque is blank, my signboard carries one owner's name, and my doorstep dips in the middle. What am I?"),
  trivia("street-arch", [
    "The plaque inside faces west, towards the road that is not there yet, and carries one line: further, in good time.",
    "The masons left a mark for each who worked on it, and a row of empty squares for those who will build what comes next.",
    "Across the valley beyond it, an aqueduct strides along the hillside among cypress trees and tiled roofs.",
  ], "Banners hang from me, swallows nest above them, and the road past me has not been laid. What am I?"),
]);

/** A landmark's trivia, or null for an id nobody has written trivia for. */
export function triviaOf(id: string): LandmarkTrivia | null {
  return LANDMARK_TRIVIA.find((t) => t.id === id) ?? null;
}

export type TriviaGaps = Readonly<{
  /** Landmarks with no trivia. */
  missing: readonly string[];
  /** Trivia written for an id that is not a landmark. */
  unknown: readonly string[];
  /** Landmarks with trivia written more than once. */
  repeated: readonly string[];
}>;

/** What is wrong between the town's landmarks and a list of trivia: all three lists empty when nothing is. */
export function triviaGaps(landmarks: readonly Landmark[], list: readonly LandmarkTrivia[]): TriviaGaps {
  const landmarkIds = new Set(landmarks.map((l) => l.id));
  const triviaIds = list.map((t) => t.id);
  const repeated = [...new Set(triviaIds.filter((id, i) => triviaIds.indexOf(id) !== i))];
  return Object.freeze({
    missing: Object.freeze([...landmarkIds].filter((id) => !triviaIds.includes(id))),
    unknown: Object.freeze([...new Set(triviaIds.filter((id) => !landmarkIds.has(id)))]),
    repeated: Object.freeze(repeated),
  });
}

/** Whole days since the epoch in UTC: the same day for everyone at the same moment; an unreadable date is day zero. */
export function triviaDay(date: Date): number {
  const ms = date.getTime();
  return Number.isFinite(ms) ? Math.floor(ms / DAY_MS) : 0;
}

/** A non-negative remainder, so days before 1970 still pick from the list. */
const turn = (day: number, count: number): number => ((day % count) + count) % count;

/**
 * The fact a landmark's plaque shows on a day: the next one each day, every fact before one
 * repeats. Each landmark starts at its own place in the turn, so neighbours differ on a day.
 */
export function triviaLineFor(id: string, day: number): string | null {
  const index = LANDMARK_TRIVIA.findIndex((t) => t.id === id);
  if (index < 0) return null;
  const { facts } = LANDMARK_TRIVIA[index];
  return facts[turn(day + index, facts.length)];
}

export type Riddle = Readonly<{ id: string; text: string; answer: string }>;

/** The riddle of the day, every landmark's before one repeats, answered with the landmark's name; null if that landmark is not in town. */
export function riddleFor(landmarks: readonly Landmark[], day: number): Riddle | null {
  const t = LANDMARK_TRIVIA[turn(day, LANDMARK_TRIVIA.length)];
  const landmark = landmarks.find((l) => l.id === t.id);
  return landmark ? Object.freeze({ id: t.id, text: t.riddle, answer: landmark.name }) : null;
}
