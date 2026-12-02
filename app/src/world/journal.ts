/**
 * The traveller's journal (W4), client model: which of the district's landmarks the signed-in
 * player has found. The server keeps the list and validates every id (GET/POST /me/journal,
 * server/src/routes/journal.mjs). It does not check that the player stood there, so the journal is
 * a keepsake: nothing is granted from it, here or on the server.
 *
 * This module joins the server's list with the landmarks for the panel, says when the landmark in
 * reach is worth recording, and holds the journal's state. Pure (node --test): types only from its
 * siblings; the landmark list and every time are passed in, and nothing here reads the clock.
 */
import type { JournalFound } from "../net/api/types";
import type { Landmark } from "./landmarks";

/** What the journal reads of a landmark (world/landmarks.ts). */
export type JournalLandmark = Pick<Landmark, "id" | "name" | "hint" | "story">;

/** One row of the journal. An unfound landmark has no story field, so it cannot be shown by mistake. */
export type JournalEntry =
  | Readonly<{ id: string; name: string; found: true; foundAt: string; story: string }>
  | Readonly<{ id: string; name: string; found: false; hint: string }>;

export type JournalCount = Readonly<{ found: number; total: number }>;

/** The words of the panel. The journal is a keepsake: none of them promises anything for filling it. */
export const JOURNAL_COPY = Object.freeze({
  intro: "The landmarks you have walked up to, kept with your account as a keepsake.",
  empty: "Nothing here yet. Walk up to a landmark and it is added to your journal.",
  notFound: "Not found yet",
  signedOut:
    "Sign in to keep a journal. It is saved with your account, so the landmarks you find are still here on your next visit. " +
    "You can sign in from this menu.",
  loading: "Opening your journal…",
  unavailable: "Your journal cannot be opened right now. Try again later.",
});

/**
 * The journal's rows in the game's order (the order of `landmarks`), whatever order they were
 * found in. A found id the game does not list is left out; a repeated id keeps its first time.
 */
export function journalEntries(landmarks: readonly JournalLandmark[], found: readonly JournalFound[]): readonly JournalEntry[] {
  return Object.freeze(
    landmarks.map((l): JournalEntry => {
      const entry = found.find((f) => f.id === l.id);
      return entry
        ? Object.freeze({ id: l.id, name: l.name, found: true, foundAt: entry.foundAt, story: l.story })
        : Object.freeze({ id: l.id, name: l.name, found: false, hint: l.hint });
    }),
  );
}

/** How many of the listed landmarks are found. The total is the list's own, so it always matches the rows. */
export function journalCount(landmarks: readonly Pick<Landmark, "id">[], found: readonly JournalFound[]): JournalCount {
  return Object.freeze({ found: landmarks.filter((l) => found.some((f) => f.id === l.id)).length, total: landmarks.length });
}

export const countLabel = ({ found, total }: JournalCount): string => `${found} of ${total} found`;

const DATE_PARTS: Intl.DateTimeFormatOptions = Object.freeze({ day: "numeric", month: "long", year: "numeric" });

/**
 * The day an entry was found, for a reader: "2 December 2026" in en-GB. The server's time is UTC;
 * the day is the one in `timeZone` (the reader's own zone when left out). Null when `iso` is not a
 * time, or the locale or zone is unknown: no date is better than a wrong one.
 */
export function foundDate(iso: string, locale: string, timeZone?: string): string | null {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return null;
  try {
    return new Intl.DateTimeFormat(locale, { ...DATE_PARTS, timeZone }).format(time);
  } catch {
    return null;
  }
}

/** "Added to your journal: The Café", or null when there is nothing new or the landmark is not listed. */
export function noticeText(landmarks: readonly Pick<Landmark, "id" | "name">[], newest: JournalFound | null): string | null {
  const name = newest ? landmarks.find((l) => l.id === newest.id)?.name : undefined;
  return name ? `Added to your journal: ${name}` : null;
}

// --- What the server sent: never trusted as typed -------------------------------------------------

/** The server holds one row per landmark; a longer answer is cut here before it is searched. */
const MAX_ROWS = 64;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** A row the journal can use: an id and a time, both strings. Only those two fields are kept. */
function foundRow(value: unknown): JournalFound | null {
  if (!isRecord(value)) return null;
  const { id, foundAt } = value;
  return typeof id === "string" && id !== "" && typeof foundAt === "string" ? Object.freeze({ id, foundAt }) : null;
}

/** The found list of a GET /me/journal answer, in the server's order; anything malformed is dropped. */
export function foundFrom(answer: unknown): readonly JournalFound[] {
  const journal = isRecord(answer) ? answer.journal : null;
  const sent = isRecord(journal) && Array.isArray(journal.found) ? journal.found.slice(0, MAX_ROWS) : [];
  const rows = sent.map(foundRow).filter((row): row is JournalFound => row !== null);
  return Object.freeze(rows.filter((row, i) => rows.findIndex((r) => r.id === row.id) === i));
}

/**
 * The entry of a POST /me/journal answer, when it is the landmark that was asked for. `created` is
 * true only for a literal true, so nothing else can raise the "added" notice.
 */
export function recordedFrom(answer: unknown, landmark: string): Readonly<{ entry: JournalFound; created: boolean }> | null {
  if (!isRecord(answer)) return null;
  const entry = foundRow(answer.entry);
  return entry && entry.id === landmark ? Object.freeze({ entry, created: answer.created === true }) : null;
}

/** Why a read or a write did not go through, which decides whether and when it is tried again. */
export type JournalFailure = "signed-out" | "busy" | "refused" | "unreachable";

const HTTP_UNAUTHORIZED = 401;
const HTTP_TOO_MANY = 429;
const HTTP_CLIENT_ERRORS = Object.freeze({ from: 400, below: 500 });

/**
 * Sorts a refusal by its HTTP status (null: no answer at all). 401 means nobody is signed in and
 * 429 that the write budget is spent. Any other 4xx refuses this very request (unknown_landmark,
 * journal_full, a route that is not there), so repeating it cannot help. The rest may pass.
 */
export function failureReason(status: number | null): JournalFailure {
  if (status === HTTP_UNAUTHORIZED) return "signed-out";
  if (status === HTTP_TOO_MANY) return "busy";
  return status !== null && status >= HTTP_CLIENT_ERRORS.from && status < HTTP_CLIENT_ERRORS.below ? "refused" : "unreachable";
}

// --- The journal's state ---------------------------------------------------------------------------

/** How long a failed read or write waits before it is tried again (ms). */
export const RETRY_MS = 20_000;
/** After 429 cap_reached. The server names no retry-after; its budget refills one write a second, and this waits well past that. */
export const RETRY_BUSY_MS = 60_000;

export type JournalStatus = "signedOut" | "loading" | "loaded" | "failed";

export interface JournalState {
  readonly status: JournalStatus;
  /** Counts the reads started. An answer names the read it belongs to and is dropped once a newer one began. */
  readonly epoch: number;
  /** As the server lists them: in found order. */
  readonly found: readonly JournalFound[];
  /** Landmarks with a write in flight. */
  readonly recording: readonly string[];
  /** The earliest next try for a landmark whose last write failed (ms since the epoch; Infinity: never). */
  readonly failures: readonly Readonly<{ id: string; retryAt: number }>[];
  /** The earliest next try for a failed read, in the same terms; null unless `status` is "failed". */
  readonly loadRetryAt: number | null;
  /** The entry just added, while its notice shows. */
  readonly newest: JournalFound | null;
}

export type JournalEvent =
  | Readonly<{ type: "signed-out" }>
  | Readonly<{ type: "load" }>
  | Readonly<{ type: "loaded"; epoch: number; found: readonly JournalFound[] }>
  | Readonly<{ type: "load-failed"; epoch: number; at: number; reason: JournalFailure }>
  | Readonly<{ type: "record"; id: string }>
  | Readonly<{ type: "recorded"; epoch: number; entry: JournalFound; created: boolean }>
  | Readonly<{ type: "record-failed"; epoch: number; id: string; at: number; reason: JournalFailure }>
  | Readonly<{ type: "notice-done"; id: string }>;

const NONE: readonly never[] = Object.freeze([]);

export const INITIAL_JOURNAL: JournalState = Object.freeze({
  status: "signedOut", epoch: 0, found: NONE, recording: NONE, failures: NONE, loadRetryAt: null, newest: null,
});

/** Nothing of the last journal is kept; the epoch stays, so its late answers are still told apart. */
const signedOut = (epoch: number): JournalState => Object.freeze({ ...INITIAL_JOURNAL, epoch });

const copyOf = ({ id, foundAt }: JournalFound): JournalFound => Object.freeze({ id, foundAt });

function retryAfter(at: number, reason: JournalFailure): number {
  if (reason === "refused") return Number.POSITIVE_INFINITY;
  return at + (reason === "busy" ? RETRY_BUSY_MS : RETRY_MS);
}

/** A write for `id` is in flight in the journal this answer belongs to. */
const awaits = (state: JournalState, epoch: number, id: string) =>
  state.status === "loaded" && state.epoch === epoch && state.recording.includes(id);

const settled = (state: JournalState, id: string) => ({
  recording: Object.freeze(state.recording.filter((r) => r !== id)),
  failures: Object.freeze(state.failures.filter((f) => f.id !== id)),
});

function loadFailed(state: JournalState, event: Extract<JournalEvent, { type: "load-failed" }>): JournalState {
  if (state.status !== "loading" || state.epoch !== event.epoch) return state;
  if (event.reason === "signed-out") return signedOut(state.epoch);
  return Object.freeze({ ...state, status: "failed", loadRetryAt: retryAfter(event.at, event.reason) });
}

function record(state: JournalState, id: string): JournalState {
  if (state.status !== "loaded" || state.recording.includes(id) || state.found.some((f) => f.id === id)) return state;
  return Object.freeze({ ...state, recording: Object.freeze([...state.recording, id]) });
}

function recorded(state: JournalState, event: Extract<JournalEvent, { type: "recorded" }>): JournalState {
  const entry = copyOf(event.entry);
  if (!awaits(state, event.epoch, entry.id)) return state;
  return Object.freeze({
    ...state,
    ...settled(state, entry.id),
    found: Object.freeze([...state.found, entry]),
    // Only an entry the server made just now is news; one it already held joins quietly.
    newest: event.created ? entry : state.newest,
  });
}

function recordFailed(state: JournalState, event: Extract<JournalEvent, { type: "record-failed" }>): JournalState {
  if (!awaits(state, event.epoch, event.id)) return state;
  if (event.reason === "signed-out") return signedOut(state.epoch);
  const { recording, failures } = settled(state, event.id);
  const failure = Object.freeze({ id: event.id, retryAt: retryAfter(event.at, event.reason) });
  return Object.freeze({ ...state, recording, failures: Object.freeze([...failures, failure]) });
}

/** Immutable: every event returns a new frozen state, or the same one when nothing changes. */
export function journalReducer(state: JournalState, event: JournalEvent): JournalState {
  switch (event.type) {
    case "signed-out":
      return state.status === "signedOut" ? state : signedOut(state.epoch);
    case "load":
      // A fresh read forgets the journal it replaces: another player may be signed in now.
      return Object.freeze({ ...INITIAL_JOURNAL, status: "loading", epoch: state.epoch + 1 });
    case "loaded":
      if (state.status !== "loading" || state.epoch !== event.epoch) return state;
      return Object.freeze({ ...state, status: "loaded", found: Object.freeze(event.found.map(copyOf)) });
    case "load-failed":
      return loadFailed(state, event);
    case "record":
      return record(state, event.id);
    case "recorded":
      return recorded(state, event);
    case "record-failed":
      return recordFailed(state, event);
    case "notice-done":
      return state.newest?.id === event.id ? Object.freeze({ ...state, newest: null }) : state;
  }
}

const retryAtOf = (state: JournalState, id: string): number | null => state.failures.find((f) => f.id === id)?.retryAt ?? null;

/** Standing at `id`, a write for it could be sent, the back-off aside: the journal is read and does not hold it. */
const recordable = (state: JournalState, id: string, landmarks: readonly Pick<Landmark, "id">[]) =>
  state.status === "loaded" && landmarks.some((l) => l.id === id) && !state.found.some((f) => f.id === id) && !state.recording.includes(id);

/**
 * The landmark to record now, or null: the player stands at one (`standingAt`, the landmark in
 * reach once exploring), the journal has been read and does not hold it, no write for it is in
 * flight, and its last write did not fail within the back-off window.
 */
export function landmarkToRecord(
  state: JournalState, standingAt: string | null, landmarks: readonly Pick<Landmark, "id">[], now: number,
): string | null {
  if (standingAt === null || !recordable(state, standingAt, landmarks)) return null;
  const retryAt = retryAtOf(state, standingAt);
  return retryAt !== null && now < retryAt ? null : standingAt;
}

/**
 * How long until something may be tried again (ms, never negative), or null when there is nothing
 * to wait for: a failed read, or the failed write of the landmark the player still stands at. A
 * refusal for good is never waited on.
 */
export function nextAttemptIn(state: JournalState, standingAt: string | null, now: number): number | null {
  const writeRetryAt = state.status === "loaded" && standingAt !== null && !state.recording.includes(standingAt) ? retryAtOf(state, standingAt) : null;
  const retryAt = state.status === "failed" ? state.loadRetryAt : writeRetryAt;
  return retryAt === null || !Number.isFinite(retryAt) ? null : Math.max(0, retryAt - now);
}

// --- The store ---------------------------------------------------------------------------------------

export interface JournalStore {
  get: () => JournalState;
  dispatch: (event: JournalEvent) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createJournalStore(): JournalStore {
  let value = INITIAL_JOURNAL;
  let listeners: ReadonlyArray<() => void> = [];
  return Object.freeze({
    get: () => value,
    dispatch: (event: JournalEvent) => {
      const next = journalReducer(value, event);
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

/** This page's journal: written by shell/useJournal.ts, read by the Journal panel and its notice. */
export const journalStore = createJournalStore();
