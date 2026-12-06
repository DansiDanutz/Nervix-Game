/**
 * The compass strip (W6): what the band at the top of the screen shows for where the player stands
 * and looks. Cardinal letters and ticks slide as the player turns, each landmark in view gets a
 * pip, and the quest's destination is marked out, with an arrow at the strip's edge when it is
 * behind. The district frame has north at -z and east at +x (world/bearing.ts); the look yaw is 0
 * facing north and grows turning left (PlayerController: forward = (-sin yaw, -cos yaw)).
 * Pure (node --test): the maths it shares with the guide is passed in, types only are imported.
 */
import type { PlayerPose } from "../player/poseStore";
import type { Marker } from "../scene/marker";
import type { Landmark } from "./landmarks";

const FULL_TURN_DEG = 360;
const HALF_TURN_DEG = 180;
const DEG_PER_RAD = HALF_TURN_DEG / Math.PI;
/** Hundredths of a degree are plenty for a strip a few hundred pixels wide, and keep 270 at 270. */
const ROUND = 100;

/** How much of the horizon the strip shows: a quarter turn to each side of the centre mark. */
export const STRIP_FOV_DEG = 180;
/** Where the centre mark sits along the strip (0 the left edge, 1 the right): what is there lies dead ahead. */
const CENTRE = 0.5;
/** A tick this often along the strip; the cardinals fall on ticks. */
export const TICK_STEP_DEG = 15;

export const CARDINALS = Object.freeze([
  Object.freeze({ letter: "N", bearing: 0 }),
  Object.freeze({ letter: "E", bearing: 90 }),
  Object.freeze({ letter: "S", bearing: 180 }),
  Object.freeze({ letter: "W", bearing: 270 }),
] as const);

/** A pip label is set in about this many pixels per character (CompassStrip.css, 10 px type). */
const LABEL_CHAR_PX = 6;
/** Clear space kept between two labels, in characters. */
const LABEL_PAD_CHARS = 2;
/** The strip's ruled track on the narrowest screen served (320 px), rounded down. */
const NARROWEST_TRACK_PX = 240;
/** Degrees of strip one label character takes until the strip has been measured. */
export const DEFAULT_CHAR_DEG = (STRIP_FOV_DEG * LABEL_CHAR_PX) / NARROWEST_TRACK_PX;
/** The spoken line (the strip's aria-label) changes no more often than this. */
export const SPOKEN_INTERVAL_MS = 1000;

const ARTICLE = /^The /;

/** The town guide's mark on the strip: one more thing to walk to, drawn with a mark of its own (world/guideFinder.ts). */
export const GUIDE_PIP = Object.freeze({ id: "town-guide", label: "Guide" });

export type ArrowSide = "left" | "right";
export type Point = Readonly<{ x: number; z: number }>;

const wrap = (deg: number) => ((deg % FULL_TURN_DEG) + FULL_TURN_DEG) % FULL_TURN_DEG;
const rounded = (deg: number) => wrap(Math.round(deg * ROUND) / ROUND);

/** The compass heading (degrees clockwise from north, 0 to 360) of a look yaw in radians. */
export function headingFromYaw(yaw: number): number {
  return rounded(-yaw * DEG_PER_RAD);
}

/** The compass bearing (degrees clockwise from north, 0 to 360) from one ground point to another. */
export function bearingTo(from: Point, to: Point): number {
  return rounded(Math.atan2(to.x - from.x, from.z - to.z) * DEG_PER_RAD);
}

/** The shorter turn from one bearing to another: right is positive, -180 (excluded) to 180. */
export function angleDelta(from: number, to: number): number {
  const turn = wrap(to - from);
  return turn > HALF_TURN_DEG ? turn - FULL_TURN_DEG : turn;
}

/** Where a bearing sits along the strip: 0 the left edge, 0.5 the centre mark, 1 the right edge; outside 0..1 it is off the strip. */
export function stripX(heading: number, bearing: number, fov: number = STRIP_FOV_DEG): number {
  return CENTRE + angleDelta(heading, bearing) / fov;
}

const onStrip = (x: number) => x >= 0 && x <= 1;

/** The edge an off-strip bearing is nearer to (the shorter way round to it), or null when it is on the strip. */
export function arrowSide(heading: number, bearing: number, fov: number = STRIP_FOV_DEG): ArrowSide | null {
  const x = stripX(heading, bearing, fov);
  if (onStrip(x)) return null;
  return x < 0 ? "left" : "right";
}

/** Degrees of strip one label character takes on a track this many pixels wide. */
export function labelCharDeg(trackPx: number, fov: number = STRIP_FOV_DEG): number {
  return trackPx > 0 ? (fov * LABEL_CHAR_PX) / trackPx : DEFAULT_CHAR_DEG;
}

/** How long (ms) the spoken line must still wait before it may change again. */
export function spokenWaitMs(lastChangeMs: number, nowMs: number): number {
  return Math.max(0, lastChangeMs + SPOKEN_INTERVAL_MS - nowMs);
}

/** A landmark's name as a pip label: without its article. */
export function shortName(name: string): string {
  return name.replace(ARTICLE, "");
}

/**
 * Up to this window width (px) the caption sits beside the band instead of under it, in two short
 * lines (ui/CompassStrip.css has the same breakpoint): under it the strip would end too low.
 */
export const COMPACT_CAPTION_MAX_PX = 375;

/** A distance and an eight-wind direction, as world/bearing.ts whereFrom writes them: "25 m south-west". */
const DISTANCE_AND_WIND = /^(\d+ m) (north|south|east|west)(?:-(north|south|east|west))?$/;

/** The caption's two parts: the destination's name and where it lies. */
export interface CompassCaption {
  name: string;
  where: string;
}

/**
 * The caption's words for a window `viewportPx` wide: in full ("The Fountain", "15 m west"), or on
 * the narrowest phones without the article and with the wind as its letters ("Fountain", "15 m W").
 * The distance itself is never shortened. A window not measured yet (0) gets the full words.
 */
export function compassCaption(name: string, where: string, viewportPx: number): CompassCaption {
  if (!(viewportPx > 0 && viewportPx <= COMPACT_CAPTION_MAX_PX)) return { name, where };
  const parts = DISTANCE_AND_WIND.exec(where);
  const wind = parts ? [parts[2], parts[3]].filter(Boolean).map((w) => w.charAt(0).toUpperCase()).join("") : "";
  return { name: shortName(name), where: parts ? `${parts[1]} ${wind}` : where };
}

export interface CompassTools {
  distanceTo: (marker: Marker, x: number, z: number) => number;
  whereFrom: (distance: number, dx: number, dz: number) => string;
  wind: (dx: number, dz: number) => string;
  /** Closer than this a place is "here" (bearing.ts HERE_M): it has no direction. */
  hereM: number;
}

export interface CompassInput {
  /** Where the player stands and the look yaw in radians (player/poseStore.ts). */
  pose: PlayerPose;
  landmarks: readonly Landmark[];
  markers: readonly Marker[];
  /** The landmark the quest wants next (questFlow.questDestination), or null. */
  destination: string | null;
  /** Where the town guide stands while the figure is in the scene (guideFinder.ts guideSpot), or null. */
  guide?: Point | null;
  /** The next stop of the walking tour under way (walkingTours.nextStopOf), or null. */
  tourStop?: string | null;
  fov?: number;
  /** Degrees of strip one label character takes at the strip's drawn width (labelCharDeg). */
  charDeg?: number;
}

/** A tick on the strip; the four cardinals carry their letter. */
export type StripMark = Readonly<{ bearing: number; x: number; letter: string | null }>;

export type StripPip = Readonly<{
  id: string;
  x: number;
  label: string;
  /** The label is drawn: it does not run into a label that matters more. */
  labelled: boolean;
  /** The quest's destination: drawn as a different pip. */
  destination: boolean;
  /** The walking tour's next stop: marked in its own way, also on the destination's pip. */
  tourStop: boolean;
}>;

/** The town guide in view: placed like a pip, and labelled by the same rules. */
export type StripGuide = Readonly<{ x: number; label: string; labelled: boolean }>;

export type StripDestination = Readonly<{
  id: string;
  name: string;
  /** "here", or the guide's distance and wind: "25 m south-west". */
  where: string;
  here: boolean;
  /** Its place on the strip, or null when it is off the strip or here. */
  x: number | null;
  /** The edge to pin an arrow at when it is off the strip. */
  arrow: ArrowSide | null;
}>;

export type CompassView = Readonly<{
  heading: number;
  /** The heading as one of eight winds: "north-west". */
  facing: string;
  marks: readonly StripMark[];
  pips: readonly StripPip[];
  destination: StripDestination | null;
  /** The town guide when in view; null when not in the scene, behind the player or right here. */
  guide: StripGuide | null;
  /** The walking tour's next stop, placed and measured as the destination is; null with no tour. */
  tourStop: StripDestination | null;
  /** The strip in words: "Facing north-west. The Café is 25 m south-west." */
  spoken: string;
}>;

const TICK_BEARINGS: readonly number[] = Object.freeze(Array.from({ length: FULL_TURN_DEG / TICK_STEP_DEG }, (_, i) => i * TICK_STEP_DEG));

function marksOn(heading: number, fov: number): readonly StripMark[] {
  return Object.freeze(TICK_BEARINGS.flatMap((bearing) => {
    const x = stripX(heading, bearing, fov);
    if (!onStrip(x)) return [];
    return [Object.freeze({ bearing, x, letter: CARDINALS.find((c) => c.bearing === bearing)?.letter ?? null })];
  }));
}

/** A landmark as seen from the pose. */
type Sighting = Readonly<{ id: string; name: string; label: string; where: string; here: boolean; bearing: number; x: number; wanted: boolean; stop: boolean }>;

function sightings(input: CompassInput, heading: number, fov: number, tools: CompassTools): readonly Sighting[] {
  const { x, z } = input.pose;
  return input.landmarks.flatMap((l) => {
    const marker = input.markers.find((m) => m.id === l.id);
    if (!marker) return [];
    const [mx, , mz] = marker.position;
    const distance = tools.distanceTo(marker, x, z);
    const bearing = bearingTo(input.pose, { x: mx, z: mz });
    return [{
      id: l.id, name: l.name, label: shortName(l.name), bearing,
      where: tools.whereFrom(distance, mx - x, mz - z), here: distance < tools.hereM,
      x: stripX(heading, bearing, fov), wanted: input.destination === l.id, stop: input.tourStop === l.id,
    }];
  });
}

/** The guide as seen from the pose: sighted like a landmark, never the quest's destination. */
function guideSighting(input: CompassInput, heading: number, fov: number, tools: CompassTools): Sighting | null {
  const spot = input.guide;
  if (!spot || !Number.isFinite(spot.x) || !Number.isFinite(spot.z)) return null;
  const [dx, dz] = [spot.x - input.pose.x, spot.z - input.pose.z];
  const distance = Math.hypot(dx, dz);
  const bearing = bearingTo(input.pose, spot);
  return {
    id: GUIDE_PIP.id, name: GUIDE_PIP.label, label: GUIDE_PIP.label, bearing,
    where: tools.whereFrom(distance, dx, dz), here: distance < tools.hereM,
    x: stripX(heading, bearing, fov), wanted: false, stop: false,
  };
}

/**
 * Which pips keep their label: the destination first, then the tour's next stop, then whatever is nearest the centre mark,
 * each only if it stays clear of the labels already kept. A label the strip's edge would cut off
 * is not drawn; the destination holds its place all the same, so no neighbour's name sits under
 * its pip.
 */
function labelledIds(pips: readonly Sighting[], charDeg: number, fov: number): ReadonlySet<string> {
  const offCentre = (s: Sighting) => Math.abs(s.x - CENTRE);
  const order = [...pips].sort((a, b) => Number(b.wanted) - Number(a.wanted) || Number(b.stop) - Number(a.stop) || offCentre(a) - offCentre(b));
  const clear = (a: Sighting, b: Sighting) =>
    Math.abs(a.x - b.x) * fov >= ((a.label.length + b.label.length) / 2 + LABEL_PAD_CHARS) * charDeg;
  const fits = (s: Sighting) => Math.min(s.x, 1 - s.x) * fov >= (s.label.length / 2) * charDeg;
  const placed = order.reduce<readonly Sighting[]>((done, s) => ((s.wanted || fits(s)) && done.every((k) => clear(k, s)) ? [...done, s] : done), []);
  return new Set(placed.filter(fits).map((s) => s.id));
}

function destinationOf(seen: Sighting | undefined, heading: number, fov: number): StripDestination | null {
  if (!seen) return null;
  const visible = !seen.here && onStrip(seen.x);
  return Object.freeze({
    id: seen.id, name: seen.name, where: seen.where, here: seen.here,
    x: visible ? seen.x : null,
    arrow: seen.here ? null : arrowSide(heading, seen.bearing, fov),
  });
}

/** Everything the strip draws and says for a pose: marks, pips, the destination and the spoken line. */
export function compassView(input: CompassInput, tools: CompassTools): CompassView {
  const fov = input.fov ?? STRIP_FOV_DEG;
  const heading = headingFromYaw(input.pose.yaw);
  const rad = heading / DEG_PER_RAD;
  const facing = tools.wind(Math.sin(rad), -Math.cos(rad));
  const seen = sightings(input, heading, fov, tools);
  const inView = seen.filter((s) => !s.here && onStrip(s.x));
  const guideSeen = guideSighting(input, heading, fov, tools);
  const guide = guideSeen && !guideSeen.here && onStrip(guideSeen.x) ? guideSeen : null;
  // The guide's label takes its turn with the landmarks': the destination first, then what is faced.
  const labelled = labelledIds(guide ? [...inView, guide] : inView, input.charDeg ?? DEFAULT_CHAR_DEG, fov);
  const destination = destinationOf(seen.find((s) => s.wanted), heading, fov);
  const tourStop = destinationOf(seen.find((s) => s.stop), heading, fov);
  const spoken = [`Facing ${facing}.`, ...(destination ? [`${destination.name} is ${destination.where}.`] : []), ...(tourStop ? [`Next stop on your walk: ${tourStop.name}, ${tourStop.where}.`] : [])];
  return Object.freeze({
    heading,
    facing,
    marks: marksOn(heading, fov),
    pips: Object.freeze(inView.map((s) => Object.freeze({ id: s.id, x: s.x, label: s.label, labelled: labelled.has(s.id), destination: s.wanted, tourStop: s.stop }))),
    destination,
    guide: guide ? Object.freeze({ x: guide.x, label: guide.label, labelled: labelled.has(guide.id) }) : null,
    tourStop,
    spoken: spoken.join(" "),
  });
}
