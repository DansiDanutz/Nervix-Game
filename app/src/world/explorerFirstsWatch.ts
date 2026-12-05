/**
 * Explorer firsts (world/explorerFirsts.ts): which change to one of the town's stores is a first.
 * Each rule compares the store's value before and after one change, so the state the page opened
 * in is never a first (the first-frame rule): only something the player then did. Pure (node
 * --test): the values are read structurally, and only a type comes from a sibling.
 */
import type { ExplorerFirstId } from "./explorerFirsts";

/** What one change reveals: the first it is, or null. */
export type Reveal<T> = (was: T, is: T) => ExplorerFirstId | null;

/** The town map opened (world/townMap.ts townMapOpen). */
export const mapFirst: Reveal<boolean> = (was, is) => (!was && is ? "map" : null);

/**
 * Photo mode (world/postcard.ts phases): framing from nothing is the photo; reaching "saved" is the
 * postcard kept. Framing again after a failed save is the same photo, not a new one.
 */
export const postcardFirst: Reveal<string> = (was, is) => {
  if (was === is) return null;
  if (was === "off" && is === "framing") return "photo";
  return is === "saved" ? "postcard" : null;
};

/** A walking tour started (world/walkingTours.ts: `active` goes from none to a tour). */
export const walkFirst: Reveal<unknown> = (was, is) => (was === null && is !== null ? "walk" : null);

/**
 * Through a door off the square (world/place.ts kinds). Only while exploring: a link can land the
 * player in a house before they have taken a step, and that is arriving, not a door walked through.
 */
export function doorFirst(was: string, is: string, exploring: boolean): ExplorerFirstId | null {
  return exploring && was === "plaza" && is !== "plaza" ? "door" : null;
}

type EmoteMark = Readonly<{ emote: string; self: boolean }>;
const EMOTE_FIRSTS: readonly string[] = Object.freeze(["wave", "bow", "cheer", "thanks"]);

/**
 * The player's own emote, as the room showed it back (net/presenceEmoteStore.ts `emoting`): an
 * entry marked self that was not there before. Each press makes a new entry, so identity is enough.
 */
export const newSelfEmote: Reveal<readonly EmoteMark[]> = (was, is) => {
  const fresh = is.find((e) => e.self && !was.includes(e) && EMOTE_FIRSTS.includes(e.emote));
  return fresh ? (fresh.emote as ExplorerFirstId) : null;
};

type LineMark = Readonly<{ key: string; self: boolean }>;

/** The player's own chat line, as the room showed it back (net/presenceChatStore.ts `lines`). */
export const saidSomething: Reveal<readonly LineMark[]> = (was, is) =>
  is.some((l) => l.self && !was.some((w) => w.key === l.key)) ? "chat" : null;

/**
 * Watches one store: each change is compared with the value before it, and a first it reveals is
 * recorded. The value when the watch begins is only the starting point. Returns the unsubscribe.
 */
export function watchStore<T>(
  read: () => T,
  subscribe: (listener: () => void) => () => void,
  reveal: Reveal<T>,
  record: (id: ExplorerFirstId) => void,
): () => void {
  let was = read();
  return subscribe(() => {
    const is = read();
    const id = reveal(was, is);
    was = is;
    if (id !== null) record(id);
  });
}
