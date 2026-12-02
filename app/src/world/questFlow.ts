/**
 * The Lost Seals of the City as the player meets it (W1). The server owns the quest and its order
 * (server/src/quests.mjs): this module only decides which call the client should make when
 * something happens in the world, and how the quest reads in the HUD. Pure (node --test).
 */
import type { SealId } from "./landmarks";

/** The part of the server's progress record read here (net/api/types.ts QuestProgress). */
export interface QuestState {
  readonly stepIndex: number;
  readonly seals: readonly string[];
  readonly completed: boolean;
}

/** The quest's steps, in the server's order; ids and order are pinned to the server in the tests. */
export const QUEST_STEPS = Object.freeze([
  Object.freeze({ id: "find-fountain", text: "Find the fountain in Fountain Square", where: "fountain" }),
  Object.freeze({ id: "meet-guide", text: "Consult the city guide (press G)", where: null }),
  Object.freeze({ id: "seal-court", text: "Recover the seal in the Merchant Quarter", where: "arcade" }),
  Object.freeze({ id: "seal-cafe", text: "Recover the seal at the café", where: "cafe" }),
  Object.freeze({ id: "seal-venue", text: "Recover the seal on the casino steps", where: "casino" }),
] as const);

export type StepId = (typeof QUEST_STEPS)[number]["id"];

export const QUEST_TITLE = "The Lost Seals of the City";
export const QUEST_DONE_LINE = "All three seals are back with the city. The guide has more to tell.";

/** Seal steps carry the seal's own id (server/src/quests.mjs); the tests pin them to the landmarks. */
const SEAL_PREFIX = "seal-";
const isSeal = (id: string): id is SealId => id.startsWith(SEAL_PREFIX) && QUEST_STEPS.some((s) => s.id === id);
const indexOf = (id: string) => QUEST_STEPS.findIndex((s) => s.id === id);

/** A seal step is done when the seal is held; any other step when the quest has moved past it. */
function stepDone(q: QuestState, index: number): boolean {
  const { id } = QUEST_STEPS[index];
  return isSeal(id) ? q.seals.includes(id) : q.stepIndex > index;
}

export type QuestRow = Readonly<{ id: StepId; text: string; done: boolean; current: boolean }>;

/** The quest card's rows: what is done, and the one thing to do next. */
export function questRows(q: QuestState | null): readonly QuestRow[] {
  const state = q ?? { stepIndex: 0, seals: [], completed: false };
  const next = QUEST_STEPS.findIndex((_, i) => !stepDone(state, i));
  return QUEST_STEPS.map((s, i) => Object.freeze({ id: s.id, text: s.text, done: stepDone(state, i), current: i === next && !state.completed }));
}

export type WorldEvent = Readonly<{ kind: "near"; landmark: string }> | Readonly<{ kind: "guide-opened" }>;

/**
 * The step to report to the server for something that just happened, or null. Only the step the
 * quest is waiting on is ever reported: the server refuses anything else as out of order.
 */
export function stepFor(q: QuestState | null, event: WorldEvent): StepId | null {
  if (!q || q.completed || q.stepIndex >= QUEST_STEPS.length) return null;
  const waiting = QUEST_STEPS[q.stepIndex];
  if (event.kind === "guide-opened") return waiting.id === "meet-guide" ? waiting.id : null;
  // A seal step is passed by recovering the seal (sealAt, stepAfterSeal), not by walking past it.
  if (isSeal(waiting.id)) return null;
  return waiting.where === event.landmark ? waiting.id : null;
}

/** The seal that can be recovered at this landmark right now: reached by the quest and not yet held. */
export function sealAt(q: QuestState | null, landmarkSeal: string | undefined): SealId | null {
  if (!q || q.completed || !landmarkSeal || !isSeal(landmarkSeal)) return null;
  if (q.seals.includes(landmarkSeal)) return null;
  return indexOf(landmarkSeal) <= q.stepIndex ? landmarkSeal : null;
}

/**
 * After a seal is recovered the quest still waits on that seal's step: reporting it moves the
 * quest on, so the next seal unlocks. Null when there is nothing to report.
 */
export function stepAfterSeal(q: QuestState, seal: string): StepId | null {
  // The last seal completes the quest, and a completed quest takes no more steps.
  if (q.completed) return null;
  const index = indexOf(seal);
  return index >= 0 && q.seals.includes(seal) && q.stepIndex === index ? QUEST_STEPS[index].id : null;
}

/** Where the quest wants the player next (a landmark id), or null when it is the guide or nothing. */
export function questDestination(q: QuestState | null): string | null {
  return questRows(q).map((r, i) => (r.current ? QUEST_STEPS[i].where : null)).find((w) => w !== null) ?? null;
}
