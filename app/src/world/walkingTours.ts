/**
 * Walking tours of the square: something to do that strings the landmarks together. A tour is a
 * written leaflet (world/walkingTourLeaflets.ts) of four or five landmark stops. The player starts
 * one from the town map, walks to each stop, reads its passage where they stand and is sent on to
 * the next; the last stop closes the tour and records it as walked.
 *
 * This file holds the rules: that a tour's order is the walkable one, the compass word of every
 * leg (from where the landmarks stand, never from the writer), the walk itself (start, arrive,
 * next, finish, abandon) and the record the browser keeps. The record is a keepsake per signed-in
 * user: nothing is sent anywhere, nothing is granted, and what the browser hands back is checked
 * here before it is used (walksFrom).
 *
 * Pure (node --test): types only are imported. The tours are passed in, and so is the maths it
 * shares with the guide and the compass strip (TourTools); nothing here reads a clock or the page.
 */
import type { Marker } from "../scene/marker";
import type { Landmark } from "./landmarks";
import type { WalkingTour } from "./walkingTourLeaflets";

export type { TourStop, WalkingTour } from "./walkingTourLeaflets";

/** The guide's own measures (scene/marker.ts distanceToMarker, world/bearing.ts whereFrom and wind). */
export interface TourTools {
  distanceTo: (marker: Marker, x: number, z: number) => number;
  whereFrom: (distance: number, dx: number, dz: number) => string;
  wind: (dx: number, dz: number) => string;
}

/** The square a tour is walked in: its landmarks as written and as placed. */
export interface TourWorld {
  readonly tours: readonly WalkingTour[];
  readonly landmarks: readonly Landmark[];
  /** The landmarks as placed (landmarks.ts landmarkMarkers); one with no marker is not measured yet. */
  readonly markers: readonly Marker[];
  readonly tools: TourTools;
}

/** A stop is reached inside the landmark prompt's own reach (PlayerController.tsx INTERACT_DISTANCE; the tests hold the two together). */
export const TOUR_REACH_M = 2.6;
/** Walking on: this far from the stop being read, the tour sets out for the next one. */
export const TOUR_LEAVE_M = 4;
/** The length every passage keeps to, in words. */
export const TOUR_PASSAGE_WORDS = Object.freeze({ min: 35, max: 60 });
const STOPS = Object.freeze({ min: 4, max: 5 });

const NONE: readonly never[] = Object.freeze([]);

export function tourById(tours: readonly WalkingTour[], id: string): WalkingTour | null {
  return tours.find((t) => t.id === id) ?? null;
}

// --- order and directions ------------------------------------------------------------------------------

/** Where a landmark stands: its middle and the ground it covers (a point covers itself). */
export type Spot = Readonly<{ x: number; z: number; minX: number; maxX: number; minZ: number; maxZ: number }>;
export type Spots = Readonly<Record<string, Spot>>;

/** The landmarks as placed (landmarks.ts landmarkMarkers), by id; one not measured yet is absent. */
export function spotsOf(markers: readonly Marker[]): Spots {
  return Object.freeze(Object.fromEntries(markers.map((m) => {
    const [x, , z] = m.position;
    return [m.id, Object.freeze({ x, z, ...(m.footprint ?? { minX: x, maxX: x, minZ: z, maxZ: z }) })];
  })));
}

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);

/** One leg of a walk: from the middle of a stop to the nearest ground of the next (dx east, dz south). */
export function legOffset(from: Spot, to: Spot): Readonly<{ dx: number; dz: number }> {
  return { dx: clamp(from.x, to.minX, to.maxX) - from.x, dz: clamp(from.z, to.minZ, to.maxZ) - from.z };
}

const legMetres = (from: Spot, to: Spot) => {
  const { dx, dz } = legOffset(from, to);
  return Math.hypot(dx, dz);
};

const spotOf = (spots: Spots, id: string): Spot | null => (Object.hasOwn(spots, id) ? spots[id] : null);

/**
 * The walkable order of a set of stops: from the first, always on to the nearest stop not yet
 * seen. Null while one of them has not been measured.
 */
export function nearestFirstOrder(ids: readonly string[], spots: Spots): readonly string[] | null {
  if (ids.some((id) => spotOf(spots, id) === null)) return null;
  const walk = (done: readonly string[], left: readonly string[]): readonly string[] => {
    if (left.length === 0) return done;
    const here = spots[done[done.length - 1]];
    const next = left.reduce((best, id) => (legMetres(here, spots[id]) < legMetres(here, spots[best]) ? id : best));
    return walk([...done, next], left.filter((id) => id !== next));
  };
  return ids.length === 0 ? NONE : Object.freeze(walk([ids[0]], ids.slice(1)));
}

/** The walk between a tour's stops in metres, or null while one has not been measured. */
export function tourLengthM(tour: WalkingTour, spots: Spots): number | null {
  const placed = tour.stops.map((s) => spotOf(spots, s.landmark));
  if (placed.some((s) => s === null)) return null;
  return placed.slice(1).reduce((sum, to, i) => sum + legMetres(placed[i]!, to!), 0);
}

const once = (text: string, token: string) => text.split(token).length === 2;

/** What is wrong with a tour as written, in words; empty when it can be walked. */
export function tourProblems(tour: WalkingTour, landmarkIds: readonly string[]): readonly string[] {
  const ids = tour.stops.map((s) => s.landmark);
  const last = tour.stops.length - 1;
  return [
    ...(tour.stops.length < STOPS.min || tour.stops.length > STOPS.max ? [`${tour.id} needs four or five stops, not ${tour.stops.length}`] : []),
    ...ids.filter((id) => !landmarkIds.includes(id)).map((id) => `${id} is not a landmark`),
    ...ids.filter((id, i) => ids.indexOf(id) !== i).map((id) => `${id} is visited twice`),
    ...tour.stops.flatMap((s, i) => {
      if (i === last) return s.walkOn === null ? [] : [`the last stop (${s.landmark}) walks on nowhere`];
      if (s.walkOn === null) return [`${s.landmark} has no walk-on line`];
      return once(s.walkOn, "{wind}") && once(s.walkOn, "{next}") ? [] : [`the walk-on line at ${s.landmark} needs one {wind} and one {next}`];
    }),
  ];
}

const ARTICLE = /^The /;
/** A landmark's name inside a sentence: "the Fountain". */
const inSentence = (name: string) => name.replace(ARTICLE, "the ");
const nameOf = (landmarks: readonly Landmark[], id: string) => landmarks.find((l) => l.id === id)?.name ?? null;

/**
 * The way from stop `index` to the next, with the compass word of that leg and the next stop's
 * name filled in. Null at the last stop and while either landmark has not been measured.
 */
export function walkOnLine(tour: WalkingTour, index: number, landmarks: readonly Landmark[], spots: Spots, wind: TourTools["wind"]): string | null {
  const [here, next] = [tour.stops[index], tour.stops[index + 1]];
  if (!here?.walkOn || !next) return null;
  const [from, to] = [spotOf(spots, here.landmark), spotOf(spots, next.landmark)];
  const name = nameOf(landmarks, next.landmark);
  if (!from || !to || !name) return null;
  const { dx, dz } = legOffset(from, to);
  return here.walkOn.replace("{wind}", wind(dx, dz)).replace("{next}", inSentence(name));
}

// --- the record: never trusted as typed ---------------------------------------------------------------

const KEY_PREFIX = "nervix.walks.v1";
const MAX_USER_ID_CHARS = 128;
/** A real record is under a hundred characters; anything far longer is not one and is not parsed. */
const MAX_RAW_CHARS = 1024;
const MAX_LIST = 32;

/** Where one user's walks are kept (as world/tally.ts keys its record), or null for nobody. */
export function walksKey(userId: string | null): string | null {
  return typeof userId === "string" && userId !== "" && userId.length <= MAX_USER_ID_CHARS ? `${KEY_PREFIX}:${userId}` : null;
}

export const serialiseWalks = (walked: readonly string[]): string => JSON.stringify({ walked });

/** The known tours a list names, once each, in the tours' order. */
function knownWalks(tours: readonly WalkingTour[], kept: unknown): readonly string[] {
  const list: readonly unknown[] = Array.isArray(kept) ? kept.slice(0, MAX_LIST) : NONE;
  const held = tours.map((t) => t.id).filter((id) => list.includes(id));
  return held.length === 0 ? NONE : Object.freeze(held);
}

/** The walks a kept string names. Nothing kept, or something that is not a record, is none. */
export function walksFrom(raw: string | null, tours: readonly WalkingTour[]): readonly string[] {
  if (typeof raw !== "string" || raw.length > MAX_RAW_CHARS) return NONE;
  try {
    const kept: unknown = JSON.parse(raw);
    const isRecord = typeof kept === "object" && kept !== null && !Array.isArray(kept) && Object.hasOwn(kept, "walked");
    return isRecord ? knownWalks(tours, (kept as { walked: unknown }).walked) : NONE;
  } catch {
    // Not JSON: the same as nothing kept. The record starts again and is written afresh.
    return NONE;
  }
}

/**
 * One record from two copies of the same account's (this tab's and the one in storage): the
 * union, as world/tally.ts mergeTallies joins its lists. A walk taken in either tab stays taken;
 * the answer is the same either way round and safe to repeat. `mine` itself when nothing is added.
 */
export function mergeWalks(mine: readonly string[], theirs: readonly string[], tours: readonly WalkingTour[]): readonly string[] {
  const merged = knownWalks(tours, [...mine, ...theirs]);
  return merged.length === mine.length && merged.every((id, i) => id === mine[i]) ? mine : merged;
}

/** The Tally's line (ui/JournalTally.tsx): the walks taken out of the walks there are. */
export function walksLine(walked: readonly string[], tours: readonly WalkingTour[]): Readonly<{ label: string; value: string; complete: boolean }> {
  const taken = tours.filter((t) => walked.includes(t.id)).length;
  return { label: "Walks taken", value: `${taken} of ${tours.length}`, complete: tours.length > 0 && taken === tours.length };
}

// --- the walk ---------------------------------------------------------------------------------------------

/** walking: on the way to stop `index`. reading: at it, its passage open. finished: at the last stop, the tour recorded. */
export type TourPhase = "walking" | "reading" | "finished";
export type ActiveTour = Readonly<{ tourId: string; index: number; phase: TourPhase }>;

export interface WalksState {
  readonly active: ActiveTour | null;
  /** On the square and off the spawn: no tour starts on the first untouched frame, and none outlasts the square. */
  readonly allowed: boolean;
  /** Whose record is open; null while nobody is signed in, when the walks last for this visit only. */
  readonly userId: string | null;
  /** Ids of the tours walked to the end, in the tours' order. */
  readonly walked: readonly string[];
}

export type WalksEvent =
  | Readonly<{ type: "allow"; allowed: boolean }>
  | Readonly<{ type: "start"; tourId: string }>
  /** How far the player is from the stop under way (stopDistance). */
  | Readonly<{ type: "near"; distance: number }>
  | Readonly<{ type: "next" }>
  | Readonly<{ type: "end" }>
  /** The record of whoever is signed in now, already read through walksFrom. */
  | Readonly<{ type: "open"; userId: string | null; walked: readonly string[] }>
  /** What another tab of the same account wrote, already read through walksFrom. */
  | Readonly<{ type: "merge"; walked: readonly string[] }>;

export const INITIAL_WALKS: WalksState = Object.freeze({ active: null, allowed: false, userId: null, walked: NONE });

const withActive = (state: WalksState, active: ActiveTour | null): WalksState => Object.freeze({ ...state, active: active && Object.freeze(active) });
const setOut = (state: WalksState, tourId: string, index: number): WalksState => withActive(state, { tourId, index, phase: "walking" });

function onward(state: WalksState, active: ActiveTour): WalksState {
  return active.phase === "finished" ? withActive(state, null) : setOut(state, active.tourId, active.index + 1);
}

function near(state: WalksState, active: ActiveTour, tour: WalkingTour, distance: number, tours: readonly WalkingTour[]): WalksState {
  if (!Number.isFinite(distance)) return state;
  if (active.phase !== "walking") return distance > TOUR_LEAVE_M ? onward(state, active) : state;
  if (distance >= TOUR_REACH_M) return state;
  if (active.index < tour.stops.length - 1) return withActive(state, { ...active, phase: "reading" });
  return Object.freeze({ ...state, active: Object.freeze({ ...active, phase: "finished" as const }), walked: mergeWalks(state.walked, [tour.id], tours) });
}

function opened(state: WalksState, userId: string | null, walked: readonly string[], tours: readonly WalkingTour[]): WalksState {
  const key = walksKey(userId);
  // Another player may be signed in now: nothing of the last record is kept, and nobody's is read for a guest.
  const next = key === null ? NONE : mergeWalks(NONE, walked, tours);
  const same = state.userId === (key === null ? null : userId) && next.length === state.walked.length && next.every((id, i) => id === state.walked[i]);
  return same ? state : Object.freeze({ ...state, userId: key === null ? null : userId, walked: next });
}

/** Immutable: every event returns a new frozen state, or the same one when nothing changes. */
export function walksReducer(state: WalksState, event: WalksEvent, tours: readonly WalkingTour[]): WalksState {
  const { active } = state;
  const tour = active ? tourById(tours, active.tourId) : null;
  switch (event.type) {
    case "allow":
      return event.allowed === state.allowed ? state : Object.freeze({ ...state, allowed: event.allowed, active: event.allowed ? active : null });
    case "start":
      return state.allowed && tourById(tours, event.tourId) ? setOut(state, event.tourId, 0) : state;
    case "near":
      return active && tour ? near(state, active, tour, event.distance, tours) : state;
    case "next":
      return active && active.phase !== "walking" ? onward(state, active) : state;
    case "end":
      return active ? withActive(state, null) : state;
    case "open":
      return opened(state, event.userId, event.walked, tours);
    case "merge": {
      const walked = mergeWalks(state.walked, event.walked, tours);
      return walked === state.walked ? state : Object.freeze({ ...state, walked });
    }
  }
}

const stopAt = (active: ActiveTour | null, tours: readonly WalkingTour[], ahead: number) =>
  (active ? tourById(tours, active.tourId)?.stops[active.index + ahead] : undefined) ?? null;

/** The stop to mark on the compass and the map: the one being walked to, or the one the open passage sends the player on to. */
export function nextStopOf(active: ActiveTour | null, tours: readonly WalkingTour[]): string | null {
  if (!active || active.phase === "finished") return null;
  return stopAt(active, tours, active.phase === "walking" ? 0 : 1)?.landmark ?? null;
}

/** Ground metres from `at` to the stop under way, as its prompt measures it; null with no tour or no marker for the stop. */
export function stopDistance(active: ActiveTour | null, world: TourWorld, at: Readonly<{ x: number; z: number }>): number | null {
  const id = stopAt(active, world.tours, 0)?.landmark;
  const marker = world.markers.find((m) => m.id === id);
  return marker ? world.tools.distanceTo(marker, at.x, at.z) : null;
}

// --- what is shown -----------------------------------------------------------------------------------------

export type TourCardView = Readonly<{
  tourId: string;
  title: string;
  phase: TourPhase;
  /** "Stop 2 of 4". */
  count: string;
  /** The landmark of the stop under way. */
  stopId: string;
  stopName: string;
  /** The stop's passage, once the player is there. */
  passage: string | null;
  /** The way on: the walk-on line of the leg being walked or about to be. */
  direction: string | null;
  /** Live: the next stop's distance and wind from where the player stands ("25 m south-west", or "here"). */
  where: string | null;
  /** Said at the last stop. */
  closing: string | null;
  /** The card's main button, or null while walking. */
  action: "Next stop" | "Close" | null;
}>;

function whereTo({ markers, tools }: TourWorld, id: string | null, at: Readonly<{ x: number; z: number }> | null): string | null {
  const marker = markers.find((m) => m.id === id);
  if (!marker || !at) return null;
  return tools.whereFrom(tools.distanceTo(marker, at.x, at.z), marker.position[0] - at.x, marker.position[2] - at.z);
}

/** Everything the tour card shows for the walk under way; null with no tour. */
export function tourCardView(active: ActiveTour | null, world: TourWorld, at: Readonly<{ x: number; z: number }> | null): TourCardView | null {
  const { tours, landmarks, markers, tools } = world;
  const tour = active ? tourById(tours, active.tourId) : null;
  const stop = stopAt(active, tours, 0);
  const stopName = stop ? nameOf(landmarks, stop.landmark) : null;
  if (!active || !tour || !stop || !stopName) return null;
  const spots = spotsOf(markers);
  const { phase, index } = active;
  const arrived = phase !== "walking";
  const walkedOn = index === 0 ? `Make your way to ${inSentence(stopName)}.` : walkOnLine(tour, index - 1, landmarks, spots, tools.wind);
  return Object.freeze({
    tourId: tour.id, title: tour.title, phase,
    count: `Stop ${index + 1} of ${tour.stops.length}`,
    stopId: stop.landmark, stopName,
    passage: arrived ? stop.passage : null,
    direction: phase === "finished" ? null : arrived ? walkOnLine(tour, index, landmarks, spots, tools.wind) : walkedOn,
    where: phase === "finished" ? null : whereTo(world, nextStopOf(active, tours), at),
    closing: phase === "finished" ? tour.closing : null,
    action: phase === "walking" ? null : phase === "reading" ? "Next stop" : "Close",
  });
}

/** Whether the card is drawn: never in photo mode, where a card nobody can see must not hold Esc (as world/plaques.ts). */
export const tourCardShown = (active: ActiveTour | null, photoMode: boolean): boolean => active !== null && !photoMode;

/** What the polite live region says when a stop is reached; null while walking. */
export function tourAnnouncement(active: ActiveTour | null, world: TourWorld): string | null {
  const view = tourCardView(active, world, null);
  if (!view || view.passage === null) return null;
  const tail = view.closing ?? view.direction;
  return [`${view.title}, ${view.count.replace("Stop", "stop")}: ${view.stopName}.`, view.passage, ...(tail ? [tail] : [])].join(" ");
}

export type TourRow = Readonly<{ id: string; title: string; blurb: string; stops: string; walked: boolean; active: boolean; canStart: boolean }>;

/** The map's Walks list: every tour, whether it has been walked, and whether it can be started from here. */
export function tourRows(state: WalksState, tours: readonly WalkingTour[], markers: readonly Marker[]): readonly TourRow[] {
  const placed = new Set(markers.map((m) => m.id));
  return Object.freeze(tours.map((t) => Object.freeze({
    id: t.id, title: t.title, blurb: t.blurb, stops: `${t.stops.length} stops`,
    walked: state.walked.includes(t.id),
    active: state.active?.tourId === t.id,
    canStart: state.allowed && t.stops.every((s) => placed.has(s.landmark)),
  })));
}

// --- the store ------------------------------------------------------------------------------------------

export interface WalksStore {
  get: () => WalksState;
  dispatch: (event: WalksEvent) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createWalksStore(tours: readonly WalkingTour[]): WalksStore {
  let value = INITIAL_WALKS;
  let listeners: ReadonlyArray<() => void> = [];
  return Object.freeze({
    get: () => value,
    dispatch: (event: WalksEvent) => {
      const next = walksReducer(value, event, tours);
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
