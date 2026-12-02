/**
 * The traveller's tally: small goals that give the town's existing things a reason to be done.
 * Five lines in the Journal panel (landmarks visited, plaques read, townsfolk heard, distance
 * walked, postcards saved), each with a short written title once it is complete.
 *
 * It is a keepsake and nothing more. The browser keeps it, per signed-in user; the server never
 * hears of it and nothing is granted from it. What the browser hands back is untrusted input, so
 * every field is checked here before it is used (tallyFrom). The landmarks line is not kept at
 * all: it reads the journal's own count.
 *
 * Pure (node --test): types only from its siblings; what the town holds (its plaques, its roles)
 * is passed in, and nothing here reads a clock or the page.
 */
import type { JournalCount } from "./journal";
import type { TownsfolkRole } from "./townsfolkLines";

export type TallyLineId = "landmarks" | "plaques" | "townsfolk" | "distance" | "postcards";
export type TallyTitleId = "landmarks" | "plaques" | "townsfolk" | "walk-500" | "walk-2000" | "walk-5000" | "postcard-1" | "postcard-5";

/** What the town holds that a tally can count: the landmarks with a plaque, and the roles that speak. */
export interface TallyWorld {
  readonly plaques: readonly Readonly<{ id: string; name: string }>[];
  readonly roles: readonly TownsfolkRole[];
}

/** What the browser keeps for one user. The landmarks are the journal's and are not here. */
export interface TallyRecord {
  /** Ids of the plaques read, in the town's order. */
  readonly plaques: readonly string[];
  readonly roles: readonly TownsfolkRole[];
  /** Metres walked on the square. */
  readonly walkedM: number;
  readonly postcards: number;
  /** Titles already announced (or held on arrival): none is announced twice. */
  readonly announced: readonly TallyTitleId[];
}

const NONE: readonly never[] = Object.freeze([]);
export const EMPTY_TALLY: TallyRecord = Object.freeze({ plaques: NONE, roles: NONE, walkedM: 0, postcards: 0, announced: NONE });

// --- counting ---------------------------------------------------------------------------------------

/**
 * The longest single step that counts (m). Poses arrive about ten a second, so a real step is well
 * under a metre; anything longer is a teleport, a seat or a change of place, and is not walking.
 */
export const MAX_STEP_M = 3;
const MAX_WALKED_M = 10_000_000;
const MAX_POSTCARDS = 1_000_000;

export type GroundPose = Readonly<{ x: number; z: number }>;

/** In `order`'s order, so a list reads the same however it was filled. */
const inOrder = <T>(order: readonly T[], held: readonly T[]): readonly T[] => Object.freeze(order.filter((item) => held.includes(item)));

/** The plaque `id` has been read. The same record when the town has no such plaque or it is already counted. */
export function readPlaque(record: TallyRecord, id: string, world: TallyWorld): TallyRecord {
  const ids = world.plaques.map((p) => p.id);
  if (!ids.includes(id) || record.plaques.includes(id)) return record;
  return Object.freeze({ ...record, plaques: inOrder(ids, [...record.plaques, id]) });
}

/** One of the townsfolk of `role` has spoken to the player. */
export function heardRole(record: TallyRecord, role: string, world: TallyWorld): TallyRecord {
  const known = world.roles.find((r) => r === role);
  if (!known || record.roles.includes(known)) return record;
  return Object.freeze({ ...record, roles: inOrder(world.roles, [...record.roles, known]) });
}

/** The ground distance of one step (m), or 0 when it is not a step: no start, a bad number, a jump. */
export function stepMetres(from: GroundPose | null, to: GroundPose): number {
  if (!from) return 0;
  const metres = Math.hypot(to.x - from.x, to.z - from.z);
  return Number.isFinite(metres) && metres <= MAX_STEP_M ? metres : 0;
}

/** Adds one step. The same record for anything that is not a positive, capped number of metres. */
export function walked(record: TallyRecord, metres: number): TallyRecord {
  if (!Number.isFinite(metres) || metres <= 0 || metres > MAX_STEP_M) return record;
  return Object.freeze({ ...record, walkedM: Math.min(MAX_WALKED_M, record.walkedM + metres) });
}

export function savedPostcard(record: TallyRecord): TallyRecord {
  return Object.freeze({ ...record, postcards: Math.min(MAX_POSTCARDS, record.postcards + 1) });
}

/** The two differ, and only in the distance: such a change may wait to be written. */
export function onlyWalkDiffers(a: TallyRecord, b: TallyRecord): boolean {
  return a.walkedM !== b.walkedM && a.plaques === b.plaques && a.roles === b.roles && a.postcards === b.postcards && a.announced === b.announced;
}

// --- the titles and the lines -------------------------------------------------------------------------

export interface TallyTitle {
  readonly id: TallyTitleId;
  readonly line: TallyLineId;
  readonly name: string;
  /** For the counted lines: the amount that completes it (metres, postcards). */
  readonly at?: number;
}

/** In line order, and within a line from the nearest goal to the furthest. */
export const TALLY_TITLES: readonly TallyTitle[] = Object.freeze([
  { id: "landmarks", line: "landmarks", name: "Knows the square" },
  { id: "plaques", line: "plaques", name: "Well-read" },
  { id: "townsfolk", line: "townsfolk", name: "Good listener" },
  { id: "walk-500", line: "distance", name: "Stretched your legs", at: 500 },
  { id: "walk-2000", line: "distance", name: "Seasoned walker", at: 2000 },
  { id: "walk-5000", line: "distance", name: "Wayfarer", at: 5000 },
  { id: "postcard-1", line: "postcards", name: "Keen eye", at: 1 },
  { id: "postcard-5", line: "postcards", name: "Album keeper", at: 5 },
] as const);

const amountOf = (record: TallyRecord, world: TallyWorld, landmarks: JournalCount): Readonly<Record<TallyLineId, { have: number; of: number }>> => ({
  landmarks: { have: landmarks.found, of: landmarks.total },
  plaques: { have: record.plaques.length, of: world.plaques.length },
  townsfolk: { have: record.roles.length, of: world.roles.length },
  distance: { have: record.walkedM, of: 0 },
  postcards: { have: record.postcards, of: 0 },
});

/** The titles the record holds now, in TALLY_TITLES order. An empty list (nothing to find) completes nothing. */
export function earnedTitles(record: TallyRecord, world: TallyWorld, landmarks: JournalCount): readonly TallyTitleId[] {
  const amounts = amountOf(record, world, landmarks);
  const earned = TALLY_TITLES.filter((title) => {
    const { have, of } = amounts[title.line];
    return title.at === undefined ? of > 0 && have >= of : have >= title.at;
  });
  return Object.freeze(earned.map((t) => t.id));
}

const KM_M = 1000;

/** "340 m" below a kilometre, then "1.2 km"; rounded down, so the line never says more than was walked. */
export function distanceLabel(metres: number): string {
  const m = Number.isFinite(metres) && metres > 0 ? metres : 0;
  return m < KM_M ? `${Math.floor(m)} m` : `${(Math.floor(m / 100) / 10).toFixed(1)} km`;
}

export interface TallyLine {
  readonly id: TallyLineId;
  readonly label: string;
  readonly value: string;
  /** The furthest title reached on this line, or null. */
  readonly title: string | null;
  /** A second line of words: for the plaques, the ones still to read. */
  readonly note: string | null;
}

const LINE_LABELS: Readonly<Record<TallyLineId, string>> = Object.freeze({
  landmarks: "Landmarks visited",
  plaques: "Plaques read",
  townsfolk: "Townsfolk heard",
  distance: "Distance walked",
  postcards: "Postcards saved",
});
const LINE_ORDER: readonly TallyLineId[] = Object.freeze(["landmarks", "plaques", "townsfolk", "distance", "postcards"]);

function valueOf(id: TallyLineId, have: number, of: number): string {
  if (id === "distance") return distanceLabel(have);
  return id === "postcards" ? String(have) : `${have} of ${of}`;
}

/** The five lines of the Tally section, in their fixed order. */
export function tallyLines(record: TallyRecord, world: TallyWorld, landmarks: JournalCount): readonly TallyLine[] {
  const amounts = amountOf(record, world, landmarks);
  const earned = earnedTitles(record, world, landmarks);
  const unread = world.plaques.filter((p) => !record.plaques.includes(p.id)).map((p) => p.name);
  return Object.freeze(
    LINE_ORDER.map((id): TallyLine => {
      const title = TALLY_TITLES.filter((t) => t.line === id && earned.includes(t.id)).at(-1)?.name ?? null;
      const note = id === "plaques" && unread.length > 0 ? `Still to read: ${unread.join(", ")}` : null;
      return Object.freeze({ id, label: LINE_LABELS[id], value: valueOf(id, amounts[id].have, amounts[id].of), title, note });
    }),
  );
}

/** "New in your tally: Well-read", or null when there is no such title. */
export function tallyNoticeText(id: TallyTitleId | null): string | null {
  const name = TALLY_TITLES.find((t) => t.id === id)?.name;
  return name ? `New in your tally: ${name}` : null;
}

// --- what the browser kept: never trusted as typed ---------------------------------------------------------

const KEY_PREFIX = "nervix.tally.v1";
const MAX_USER_ID_CHARS = 128;
/** A real record is a few hundred characters; anything far longer is not one and is not parsed. */
const MAX_RAW_CHARS = 4096;
const MAX_LIST = 64;

/** Where one user's tally is kept, or null for nobody: a tally is never shared between accounts. */
export function tallyKey(userId: string | null): string | null {
  return typeof userId === "string" && userId !== "" && userId.length <= MAX_USER_ID_CHARS ? `${KEY_PREFIX}:${userId}` : null;
}

export const serialiseTally = (record: TallyRecord): string =>
  JSON.stringify({ plaques: record.plaques, roles: record.roles, walkedM: record.walkedM, postcards: record.postcards, announced: record.announced });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The known items a kept list names, once each, in the town's order. */
const knownOf = <T extends string>(known: readonly T[], kept: unknown): readonly T[] => {
  const list: readonly unknown[] = Array.isArray(kept) ? kept.slice(0, MAX_LIST * 2) : NONE;
  const held = known.filter((item) => list.includes(item));
  return held.length === 0 ? NONE : Object.freeze(held);
};

const amount = (kept: unknown, max: number): number => (typeof kept === "number" && Number.isFinite(kept) && kept > 0 ? Math.min(max, kept) : 0);

function parsed(raw: string | null): unknown {
  if (typeof raw !== "string" || raw.length > MAX_RAW_CHARS) return null;
  try {
    return JSON.parse(raw);
  } catch {
    // Not JSON: the same as nothing kept. The tally starts again and is written afresh.
    return null;
  }
}

/**
 * The record a kept string holds. Only the five known fields are read: plaques and roles the town
 * does not have are dropped, repeats count once, and a number that is not a sensible amount is 0.
 * Nothing kept, or something that is not a tally, is an empty one.
 */
export function tallyFrom(raw: string | null, world: TallyWorld): TallyRecord {
  const kept = parsed(raw);
  if (!isRecord(kept)) return EMPTY_TALLY;
  return Object.freeze({
    plaques: knownOf(world.plaques.map((p) => p.id), kept.plaques),
    roles: knownOf(world.roles, kept.roles),
    walkedM: amount(kept.walkedM, MAX_WALKED_M),
    postcards: Math.floor(amount(kept.postcards, MAX_POSTCARDS)),
    announced: knownOf(TALLY_TITLES.map((t) => t.id), kept.announced),
  });
}

// --- two tabs, one account ---------------------------------------------------------------------------------

const TITLE_IDS: readonly TallyTitleId[] = Object.freeze(TALLY_TITLES.map((t) => t.id));

/** `merged` when it holds more than `mine`, else `mine` itself: an unchanged list keeps its identity. */
const grown = <T>(mine: readonly T[], merged: readonly T[]): readonly T[] => (merged.length === mine.length && merged.every((item, i) => item === mine[i]) ? mine : merged);

/**
 * One tally from two copies of the same account's (this tab's and the one in storage, which
 * another tab may have written since). The rule:
 *
 * - plaques, roles and announced titles: the union. Something read, heard or announced in either
 *   tab stays so, and a title one tab announced is never announced again by the other.
 * - distance and postcards: the larger of the two. Not the sum: every tab merges on each write and
 *   on each write it hears of, so the same snapshot is merged many times, and a sum would count it
 *   again each time. The larger value is safe to repeat (idempotent), gives the same answer in
 *   either order, and never takes away from either side. Because a tab takes in the other's writes
 *   as they land, its next postcard or step counts on from the merged value; only two counts made
 *   in the same few seconds, before either write is heard, collapse into one. For a keepsake that
 *   grants nothing, that small undercount is the honest price of never double counting.
 *
 * `theirs` is checked again here (known items only, sensible amounts), so nothing unknown gets in
 * even from a record that skipped tallyFrom. Returns `mine` itself when `theirs` adds nothing.
 */
export function mergeTallies(mine: TallyRecord, theirs: TallyRecord, world: TallyWorld): TallyRecord {
  const merged: TallyRecord = {
    plaques: grown(mine.plaques, knownOf(world.plaques.map((p) => p.id), [...mine.plaques, ...theirs.plaques])),
    roles: grown(mine.roles, knownOf(world.roles, [...mine.roles, ...theirs.roles])),
    walkedM: Math.max(mine.walkedM, amount(theirs.walkedM, MAX_WALKED_M)),
    postcards: Math.max(mine.postcards, Math.floor(amount(theirs.postcards, MAX_POSTCARDS))),
    announced: grown(mine.announced, knownOf(TITLE_IDS, [...mine.announced, ...theirs.announced])),
  };
  const same = merged.plaques === mine.plaques && merged.roles === mine.roles && merged.announced === mine.announced
    && merged.walkedM === mine.walkedM && merged.postcards === mine.postcards;
  return same ? mine : Object.freeze(merged);
}

// --- the state ------------------------------------------------------------------------------------------

export interface TallyState {
  /** Whose tally is open; null while nobody is signed in and entered, when nothing is counted. */
  readonly userId: string | null;
  readonly record: TallyRecord;
  /** Titles waiting for their notice; the first is the one showing. */
  readonly notices: readonly TallyTitleId[];
}

export type TallyEvent =
  | Readonly<{ type: "open"; userId: string; record: TallyRecord }>
  | Readonly<{ type: "close" }>
  | Readonly<{ type: "plaque"; id: string }>
  | Readonly<{ type: "role"; role: string }>
  | Readonly<{ type: "walk"; metres: number }>
  | Readonly<{ type: "postcard" }>
  /** What another tab of the same account wrote, already read through tallyFrom. */
  | Readonly<{ type: "merge"; record: TallyRecord }>
  /** The titles the tally holds now. `quiet`: held on arrival, so remembered without a notice. */
  | Readonly<{ type: "titles"; earned: readonly TallyTitleId[]; quiet: boolean }>
  | Readonly<{ type: "notice-done" }>;

export const INITIAL_TALLY: TallyState = Object.freeze({ userId: null, record: EMPTY_TALLY, notices: NONE });

const withRecord = (state: TallyState, record: TallyRecord): TallyState => (record === state.record ? state : Object.freeze({ ...state, record }));

function titled(state: TallyState, earned: readonly TallyTitleId[], quiet: boolean): TallyState {
  const due = TALLY_TITLES.map((t) => t.id).filter((id) => earned.includes(id) && !state.record.announced.includes(id));
  if (due.length === 0) return state;
  // In the titles' own order, so every tab writes the same words for the same tally.
  const record = Object.freeze({ ...state.record, announced: knownOf(TITLE_IDS, [...state.record.announced, ...due]) });
  return Object.freeze({ ...state, record, notices: quiet ? state.notices : Object.freeze([...state.notices, ...due]) });
}

/** Immutable: every event returns a new frozen state, or the same one when nothing changes. */
export function tallyReducer(state: TallyState, event: TallyEvent, world: TallyWorld): TallyState {
  if (event.type === "open") {
    // Another player may be signed in now: nothing of the last tally is kept.
    return tallyKey(event.userId) === null ? INITIAL_TALLY : Object.freeze({ userId: event.userId, record: event.record, notices: NONE });
  }
  if (state.userId === null) return state;
  switch (event.type) {
    case "close":
      return INITIAL_TALLY;
    case "plaque":
      return withRecord(state, readPlaque(state.record, event.id, world));
    case "role":
      return withRecord(state, heardRole(state.record, event.role, world));
    case "walk":
      return withRecord(state, walked(state.record, event.metres));
    case "postcard":
      return withRecord(state, savedPostcard(state.record));
    case "merge":
      return withRecord(state, mergeTallies(state.record, event.record, world));
    case "titles":
      return titled(state, event.earned, event.quiet);
    case "notice-done":
      return state.notices.length === 0 ? state : Object.freeze({ ...state, notices: Object.freeze(state.notices.slice(1)) });
  }
}

// --- the store ------------------------------------------------------------------------------------------

export interface TallyStore {
  get: () => TallyState;
  dispatch: (event: TallyEvent) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createTallyStore(world: TallyWorld): TallyStore {
  let value = INITIAL_TALLY;
  let listeners: ReadonlyArray<() => void> = [];
  return Object.freeze({
    get: () => value,
    dispatch: (event: TallyEvent) => {
      const next = tallyReducer(value, event, world);
      if (next === value) return;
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
