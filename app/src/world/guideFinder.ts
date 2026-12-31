/**
 * Finding the town guide (world/townGuide.ts). The guide stands behind the arrival camera so the
 * first untouched frame is unchanged, which also means a new player never sees them. Three things
 * point the way, and this module holds what they share:
 *
 * - `guideSpot`: where the guide stands while the figure really is in the scene (GPU tier, spot
 *   clear, kit loaded: scene/TownGuide.tsx writes it). The town map and the compass strip mark the
 *   guide only from this, so nothing points at a guide who is not there.
 * - what this browser remembers: whether the guide has been met and whether the pointer was shown.
 * - the one-time pointer: a single polite line, shown once after the player starts exploring.
 *
 * Immutable and pure (node --test): no runtime imports.
 */

/** A spot on the ground, in district metres. */
export type GuideSpot = Readonly<{ x: number; z: number }>;

export interface ValueStore<T> {
  get: () => T;
  set: (next: T) => void;
  subscribe: (listener: () => void) => () => void;
}

/** One value and its listeners, told only of a real change. */
export function createValueStore<T>(initial: T): ValueStore<T> {
  let value = initial;
  let listeners: ReadonlyArray<() => void> = [];
  return Object.freeze({
    get: () => value,
    set: (next: T) => {
      if (Object.is(next, value)) return;
      value = next;
      listeners.forEach((l) => l());
    },
    subscribe: (listener: () => void) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
  });
}

/** Where the guide stands while the figure is in the scene; null whenever it is not. */
export const guideSpot = createValueStore<GuideSpot | null>(null);
/** The pointer line is on screen. */
export const pointerShowing = createValueStore<boolean>(false);

/** The guide's one line on the town map, shown when their mark or button is chosen. */
export const GUIDE_MAP_HINT = "Walk up for a tip on what to do.";

/** The pointer, with its key between backticks as in a guide tip (ui/handbookModel.ts segmentsOf). */
export const GUIDE_POINTER_LINE = "A town guide is waiting on the arrival street, behind where you came in. Press `M` for the map.";
/** The same line for a finger: there is no key to press. */
export const GUIDE_POINTER_TOUCH_LINE = GUIDE_POINTER_LINE.replace("Press `M` for the map.", "The map is in the Menu.");
/** How long the pointer stays on screen (ms). */
export const GUIDE_POINTER_MS = 12_000;

/** The pointer as read aloud: key marks removed, key names kept. */
export function pointerSpoken(): string {
  return GUIDE_POINTER_LINE.replaceAll("`", "");
}

// --- What this browser remembers ------------------------------------------------------------------

/** localStorage key; the value is `writeGuideMemory`'s and nothing else is accepted back. */
export const GUIDE_FINDER_STORAGE_KEY = "nervix.guideFinder.v1";

export type GuideMemory = Readonly<{
  /** The player has walked up to the guide in this browser. */
  met: boolean;
  /** The pointer has been shown in this browser. */
  pointed: boolean;
}>;

export const NO_GUIDE_MEMORY: GuideMemory = Object.freeze({ met: false, pointed: false });

/** Longer than anything `writeGuideMemory` writes: a longer value is not parsed at all. */
const MAX_STORED_CHARS = 64;
const MEMORY_KEYS: readonly string[] = Object.freeze(["met", "pointed"]);

export function writeGuideMemory(memory: GuideMemory): string {
  return JSON.stringify({ met: memory.met, pointed: memory.pointed });
}

function parsed(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** What storage held, if it is exactly a memory; anything else is nothing remembered. */
export function readGuideMemory(raw: unknown): GuideMemory {
  if (typeof raw !== "string" || raw.length > MAX_STORED_CHARS) return NO_GUIDE_MEMORY;
  const value = parsed(raw);
  if (typeof value !== "object" || value === null || Array.isArray(value)) return NO_GUIDE_MEMORY;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== MEMORY_KEYS.length || !MEMORY_KEYS.every((k) => typeof record[k] === "boolean")) return NO_GUIDE_MEMORY;
  return Object.freeze({ met: record.met === true, pointed: record.pointed === true });
}

/** The memory with `patch` applied: a new frozen record, or the same one when nothing changed. */
export function remember(memory: GuideMemory, patch: Partial<GuideMemory>): GuideMemory {
  const next = { ...memory, ...patch };
  return next.met === memory.met && next.pointed === memory.pointed ? memory : Object.freeze(next);
}

// --- The one-time pointer -------------------------------------------------------------------------

export interface PointerInput {
  /** The player has walked off the arrival spot: never true on the first untouched frame. */
  readonly exploring: boolean;
  readonly atPlaza: boolean;
  /** The guide's figure is in the scene (`guideSpot` holds a spot). */
  readonly guideInScene: boolean;
  readonly memory: GuideMemory;
  /** A seal prompt or a plaque card is up, photo mode is on, or the player sits at a table. */
  readonly busy: boolean;
  /** The menu or a side panel is open. */
  readonly panelOpen: boolean;
}

/** Whether to show the pointer now: once, to a player who explores and has never met the guide, with nothing else up. */
export function pointerDue(input: PointerInput): boolean {
  if (!input.exploring || !input.atPlaza || !input.guideInScene) return false;
  if (input.memory.met || input.memory.pointed) return false;
  return !input.busy && !input.panelOpen;
}

/** Whether a pointer on screen may stay: it gives way to anything else, and to the guide in person. */
export function pointerStays(now: Readonly<{ atPlaza: boolean; busy: boolean; met: boolean }>): boolean {
  return now.atPlaza && !now.busy && !now.met;
}
