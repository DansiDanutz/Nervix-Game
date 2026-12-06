/**
 * Explorer firsts, client model: the first time this browser did each small thing in the town
 * (waved, made a wish, opened the map, stepped through a door). It is kept in local storage
 * only, per browser, and is a keepsake: nothing is granted from it, here or on the server.
 * Landmarks found belong to the journal (world/journal.ts), which the server keeps; this list
 * never repeats them, and leaves reading plaques, townsfolk and the guide to their own features.
 *
 * This module holds the catalogue, records a first, lists the panel's rows and reads back what the
 * browser kept, which is untrusted text. Pure (node --test): no imports, every time is passed in,
 * and nothing here reads the clock or the browser (shell/explorerFirstsStore.ts does).
 */

/** One first the town can notice. The hint stands in for the title and line until it is found. */
export type ExplorerFirst = Readonly<{ id: string; title: string; line: string; hint: string }>;

const first = (id: string, title: string, line: string, hint: string): ExplorerFirst => Object.freeze({ id, title, line, hint });

/** The firsts, in the order the panel lists them. Titles never start "A first": the toast says that. */
export const EXPLORER_FIRSTS: readonly ExplorerFirst[] = Object.freeze([
  first("wave", "A hand raised", "You waved to whoever was near. It is the oldest hello there is.", "There is a way to say hello without a single word."),
  first("bow", "A small bow", "You bowed to the square, slow and polite. Good manners carry a long way here.", "Some greetings are older than words, and a little lower."),
  first("cheer", "A cheer in the square", "You cheered out loud, and for a moment the square felt brighter.", "Some moments ask for more than a quiet nod."),
  first("thanks", "Thanks said aloud", "You said thank you where everyone could see. It costs nothing and is always remembered.", "Gratitude has a gesture of its own here."),
  first("wish", "A wish in the water", "You made a wish at the fountain. What you asked for stays between you and the water.", "Some water in the square listens more closely than the rest."),
  first("map", "The lay of the land", "You unfolded the town map and saw the district whole for the first time.", "The streets are easier to read from above, on paper."),
  first("walk", "Setting out on a walk", "You set out on a walking tour and let the town choose the way for a while.", "Someone has drawn a few good walks across the town."),
  first("notices", "News from the board", "You read the town notice board. Every town keeps its small news somewhere.", "The town pins up its news for anyone who stops to read."),
  first("photo", "Through the viewfinder", "You framed the town for a photograph and saw it the way a visitor would.", "The town looks different when you frame it like a picture."),
  first("postcard", "A postcard kept", "You kept a postcard of the town. A picture of this place now goes wherever you do.", "A view worth framing is a view worth keeping."),
  first("door", "Over a threshold", "You stepped through a door off the square. Every building here is somebody's idea of a place.", "Not every door on the square is only for looking at."),
  first("chat", "A word in the square", "You said something to the square, and anyone else here could read it.", "The square listens, if you have something to say."),
]);

export type ExplorerFirstId = "wave" | "bow" | "cheer" | "thanks" | "wish" | "map" | "walk" | "notices" | "photo" | "postcard" | "door" | "chat";

/** One first this browser has done, and when (an ISO instant). */
export type FoundFirst = Readonly<{ id: ExplorerFirstId; at: string }>;

/** What is kept: the found firsts, once each, in the catalogue's order. */
export type ExplorerFirstsState = Readonly<{ found: readonly FoundFirst[] }>;

/** One row of the panel. A locked row has no title or line, so it cannot spoil one by mistake. */
export type FirstEntry =
  | Readonly<{ id: string; found: true; title: string; line: string; at: string }>
  | Readonly<{ id: string; found: false; hint: string }>;

export type FirstsCount = Readonly<{ found: number; total: number }>;

/** Where this browser keeps its firsts. The version moves if the kept shape ever changes. */
export const FIRSTS_STORAGE_KEY = "nervix.explorerFirsts.v1";

/** The words of the panel. None of them promises anything for filling it in. */
export const FIRSTS_COPY = Object.freeze({
  heading: "Explorer firsts",
  intro: "The first time you did each small thing in town, kept in this browser as a keepsake.",
  empty: "Nothing here yet. The first time you try something in town, it is written down here.",
  notFound: "Not found yet",
  close: "Close explorer firsts",
  list: "Your explorer firsts",
  toast: "A first:",
});

const NONE: readonly FoundFirst[] = Object.freeze([]);

export const EMPTY_FIRSTS: ExplorerFirstsState = Object.freeze({ found: NONE });

const ORDER: readonly string[] = Object.freeze(EXPLORER_FIRSTS.map((f) => f.id));

export const isFirstId = (value: unknown): value is ExplorerFirstId => typeof value === "string" && ORDER.includes(value);

/** An instant as Date#toISOString writes it (whole seconds allowed), and a real one. */
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const isInstant = (value: unknown): value is string => typeof value === "string" && ISO_INSTANT.test(value) && !Number.isNaN(Date.parse(value));

export const hasFirst = (state: ExplorerFirstsState, id: string): boolean => state.found.some((f) => f.id === id);

const inOrder = (found: readonly FoundFirst[]): readonly FoundFirst[] =>
  Object.freeze([...found].sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id)));

/**
 * The state with `id` found at `at`. An id the catalogue does not know, a first already found (it
 * keeps its first time) or a time that is not an ISO instant change nothing: the same state comes
 * back. The state given is never changed.
 */
export function recordFirst(state: ExplorerFirstsState, id: string, at: string): ExplorerFirstsState {
  if (!isFirstId(id) || !isInstant(at) || hasFirst(state, id)) return state;
  return Object.freeze({ found: inOrder([...state.found, Object.freeze({ id, at })]) });
}

/** The panel's rows in the catalogue's order. */
export function firstEntries(state: ExplorerFirstsState): readonly FirstEntry[] {
  return Object.freeze(
    EXPLORER_FIRSTS.map((f): FirstEntry => {
      const found = state.found.find((k) => k.id === f.id);
      return found
        ? Object.freeze({ id: f.id, found: true, title: f.title, line: f.line, at: found.at })
        : Object.freeze({ id: f.id, found: false, hint: f.hint });
    }),
  );
}

/** How many of the catalogue's firsts are found. The total is the catalogue's own. */
export const firstsCount = (state: ExplorerFirstsState): FirstsCount =>
  Object.freeze({ found: EXPLORER_FIRSTS.filter((f) => hasFirst(state, f.id)).length, total: EXPLORER_FIRSTS.length });

export const firstsCountLabel = ({ found, total }: FirstsCount): string => `${found} of ${total} found`;

/** The toast's words for a first just found, or null for an id the catalogue does not know. */
export function firstToastText(id: string): string | null {
  const known = EXPLORER_FIRSTS.find((f) => f.id === id);
  return known ? `${FIRSTS_COPY.toast} ${known.title}` : null;
}

/**
 * Two copies of the same browser's firsts (this tab's and the one in storage, which another tab
 * may have written since): everything found in either, each at the earlier of its two times. The
 * same answer in either order; `mine` itself when `theirs` adds or moves nothing.
 */
export function mergeFirsts(mine: ExplorerFirstsState, theirs: ExplorerFirstsState): ExplorerFirstsState {
  const earlier = theirs.found.filter((t) => {
    const kept = mine.found.find((m) => m.id === t.id);
    return !kept || Date.parse(t.at) < Date.parse(kept.at);
  });
  if (earlier.length === 0) return mine;
  const rest = mine.found.filter((m) => !earlier.some((t) => t.id === m.id));
  return Object.freeze({ found: inOrder([...rest, ...earlier]) });
}

// --- What the browser kept: never trusted as typed ---

/** A real record is well under a kilobyte; anything far longer is not one and is not parsed. */
const MAX_RAW_CHARS = 4096;
const MAX_KEPT = 64;

export const serialiseFirsts = (state: ExplorerFirstsState): string =>
  JSON.stringify({ found: state.found.map(({ id, at }) => ({ id, at })) });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function parsed(raw: string | null): unknown {
  if (typeof raw !== "string" || raw.length > MAX_RAW_CHARS) return null;
  try {
    return JSON.parse(raw);
  } catch {
    // Not JSON: the same as nothing kept. The firsts start again and are written afresh.
    return null;
  }
}

/**
 * The state a kept string holds. Only `found` is read, and of it only entries with a known id and
 * a real ISO time; a repeated id keeps its first entry. Nothing kept, or something that is not a
 * firsts record, is the empty state.
 */
export function firstsFrom(raw: string | null): ExplorerFirstsState {
  const kept = parsed(raw);
  if (!isRecord(kept) || !Array.isArray(kept.found)) return EMPTY_FIRSTS;
  return kept.found
    .slice(0, MAX_KEPT)
    .filter(isRecord)
    .reduce<ExplorerFirstsState>((state, entry) => recordFirst(state, String(entry.id), String(entry.at)), EMPTY_FIRSTS);
}

// --- The store ---

/** The first found most recently in this tab, numbered so the toast can tell a new one from an old. */
export type FirstsLatest = Readonly<{ id: ExplorerFirstId; seq: number }>;

/** What the panel and the toast read. `latest` is null until this tab finds something new. */
export type FirstsSnapshot = Readonly<{ firsts: ExplorerFirstsState; latest: FirstsLatest | null }>;

/** The browser's storage for the one key, and the clock: passed in, so the store stays testable. */
export interface FirstsStoreDeps {
  readonly read: () => string | null;
  readonly write: (raw: string) => void;
  /** The current time as an ISO instant. */
  readonly now: () => string;
}

export interface FirstsStore {
  get: () => FirstsSnapshot;
  subscribe: (listener: () => void) => () => void;
  /** Records a first if it is new here and in storage; true when it was, and only then is it news. */
  record: (id: string) => boolean;
  /** Takes in what another tab wrote (a storage event's new value). Never news, never written back. */
  sync: (raw: string | null) => void;
}

/**
 * The firsts of the running page. What was kept is read the first time anything asks, not when the
 * store is made. Before a new first is written, storage is read again and merged, so two tabs never
 * write over each other's firsts.
 */
export function createFirstsStore(deps: FirstsStoreDeps): FirstsStore {
  let snapshot: FirstsSnapshot | null = null;
  let listeners: ReadonlyArray<() => void> = [];
  const current = (): FirstsSnapshot => {
    snapshot ??= Object.freeze({ firsts: firstsFrom(deps.read()), latest: null });
    return snapshot;
  };
  const set = (firsts: ExplorerFirstsState, latest: FirstsLatest | null) => {
    const was = current();
    if (firsts === was.firsts && latest === was.latest) return;
    snapshot = Object.freeze({ firsts, latest });
    listeners.forEach((l) => l());
  };

  const record = (id: string): boolean => {
    const was = current();
    if (!isFirstId(id) || hasFirst(was.firsts, id)) return false;
    const merged = mergeFirsts(was.firsts, firstsFrom(deps.read()));
    const next = recordFirst(merged, id, deps.now());
    if (next === merged) {
      set(merged, was.latest);
      return false;
    }
    deps.write(serialiseFirsts(next));
    set(next, Object.freeze({ id, seq: (was.latest?.seq ?? 0) + 1 }));
    return true;
  };

  return Object.freeze({
    get: current,
    subscribe: (listener: () => void) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
    record,
    sync: (raw: string | null) => set(mergeFirsts(current().firsts, firstsFrom(raw)), current().latest),
  });
}
