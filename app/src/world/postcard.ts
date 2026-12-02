/**
 * Postcards (W5): the photo mode's model. Where a postcard is from, its caption, the size of the
 * saved image, its file name and the mode's states. Nothing about a postcard leaves the browser:
 * the picture is drawn and downloaded locally (ui/postcardCapture.ts).
 *
 * Pure (node --test): no DOM, no three, no clock. The date is passed in, and names (a landmark's
 * from world/landmarks.ts, a house's from its merchant) arrive as arguments and are treated as
 * untrusted text.
 */
import type { Place } from "./place";

export const WORLD_NAME = "Nervix World";
/** What a postcard calls the plaza: the square every landmark's story is told from (world/landmarks.ts). */
export const PLAZA_NAME = "Fountain Square";

/** The longest place or landmark name a caption carries, in characters; longer ones end in an ellipsis. */
const MAX_NAME_CHARS = 48;
const ELLIPSIS = "…";
// Control characters (C0, DEL, C1) and the line and paragraph separators: none belongs in one line of text.
const CONTROL_CHARS = /[\p{Cc}\p{Zl}\p{Zp}]/gu;

/** One tidy line: no control characters, single spaces, cut on whole characters. */
function tidyName(name: string | null | undefined): string {
  const line = (name ?? "").replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim();
  const chars = [...line];
  return chars.length > MAX_NAME_CHARS ? `${chars.slice(0, MAX_NAME_CHARS - 1).join("").trimEnd()}${ELLIPSIS}` : line;
}

/** The name a postcard gives a place: the square, the venue's label, or the house's own (merchant-given) label. */
export function postcardPlaceName(place: Place, venueLabel: string): string {
  if (place.kind === "plaza") return PLAZA_NAME;
  return place.kind === "venue" ? venueLabel : place.door.label;
}

/** "Greetings from The Café, Fountain Square · Nervix World": the landmark the player stands at, then the place. */
export function postcardCaption(place: string, landmark?: string | null): string {
  const placeName = tidyName(place);
  const landmarkName = tidyName(landmark);
  const repeats = landmarkName.toLowerCase() === placeName.toLowerCase();
  const where = [repeats ? "" : landmarkName, placeName].filter((name) => name !== "");
  return where.length === 0 ? `Greetings from ${WORLD_NAME}` : `Greetings from ${where.join(", ")} · ${WORLD_NAME}`;
}

/* The saved image: the canvas's pixels with the caption band under them. */

/** No edge of a saved postcard is longer than this; a larger canvas is scaled down. */
export const MAX_LONG_EDGE_PX = 2560;
/** The caption band's height as a share of the image's width. */
export const BAND_RATIO = 0.06;

export interface PostcardSize {
  readonly width: number;
  readonly height: number;
  /** The 3D view, at the top. */
  readonly picture: Readonly<{ width: number; height: number }>;
  /** The caption band, under the picture and as wide as it. */
  readonly band: Readonly<{ top: number; height: number }>;
}

const isPixelCount = (n: number): boolean => Number.isInteger(n) && n >= 1;

/**
 * The saved image for a canvas of `canvasWidth` x `canvasHeight` device pixels, or null when the
 * canvas has no pixels. Under the cap the picture is the canvas pixel for pixel; above it both
 * shrink together, band included, so the long edge is at most MAX_LONG_EDGE_PX.
 */
export function postcardSize(canvasWidth: number, canvasHeight: number): PostcardSize | null {
  if (!isPixelCount(canvasWidth) || !isPixelCount(canvasHeight)) return null;
  const longEdge = Math.max(canvasWidth, canvasHeight + canvasWidth * BAND_RATIO);
  const scale = Math.min(1, MAX_LONG_EDGE_PX / longEdge);
  const width = Math.max(1, Math.round(canvasWidth * scale));
  const band = Math.max(1, Math.round(width * BAND_RATIO));
  // Rounding the two heights separately can add a pixel: the picture gives it back.
  const pictureHeight = Math.max(1, Math.min(Math.round(canvasHeight * scale), MAX_LONG_EDGE_PX - band));
  return Object.freeze({
    width,
    height: pictureHeight + band,
    picture: Object.freeze({ width, height: pictureHeight }),
    band: Object.freeze({ top: pictureHeight, height: band }),
  });
}

/* The file name. */

const FILE_PREFIX = "nervix-world";
const FILE_EXTENSION = ".png";
const FALLBACK_SLUG = "postcard";
const MAX_SLUG_CHARS = 60;
const COMBINING_MARKS = /\p{M}/gu;

/** Lower-case letters, digits and single hyphens only, whatever the name was. */
function slug(name: string): string {
  const plain = name.normalize("NFKD").replace(COMBINING_MARKS, "").toLowerCase();
  const hyphenated = plain.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return hyphenated.slice(0, MAX_SLUG_CHARS).replace(/-+$/, "") || FALLBACK_SLUG;
}

const two = (n: number): string => String(n).padStart(2, "0");

/** YYYYMMDD-HHMM on the player's own clock, or "" for an invalid date. */
function stamp(at: Date): string {
  if (Number.isNaN(at.getTime())) return "";
  const year = String(at.getFullYear()).padStart(4, "0");
  return `${year}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}`;
}

/**
 * `nervix-world-fountain-square-20261202-0615.png`: the landmark when the player stands at one,
 * else the place, and when the picture was taken. `at` is passed in (no clock is read here).
 */
export function postcardFileName(place: string, at: Date, landmark?: string | null): string {
  const where = tidyName(landmark) || tidyName(place);
  return [FILE_PREFIX, slug(where), stamp(at)].filter((part) => part !== "").join("-") + FILE_EXTENSION;
}

/* Photo-mode states: off -> framing -> saving -> saved | failed, and off again from any of them. */

export type PostcardPhase = "off" | "framing" | "saving" | "saved" | "failed";

/** Why a postcard could not be saved (ui/postcardCapture.ts). */
export type PostcardFailure = "no-canvas" | "no-frame" | "blank" | "encode";

export interface PostcardState {
  readonly phase: PostcardPhase;
  /** The saved file's name (saved) or the PostcardFailure (failed); null otherwise. */
  readonly detail: string | null;
}

const state = (phase: PostcardPhase, detail: string | null = null): PostcardState => Object.freeze({ phase, detail });

export const POSTCARD_OFF: PostcardState = state("off");
const FRAMING: PostcardState = state("framing");
const SAVING: PostcardState = state("saving");

export const isPostcardOn = (s: PostcardState): boolean => s.phase !== "off";
/** A save can start while framing, and again after a save or a failure; never while one is running. */
export const canSavePostcard = (s: PostcardState): boolean => s.phase === "framing" || s.phase === "saved" || s.phase === "failed";

/** P or the menu entry, from off. */
export const enterPostcard = (s: PostcardState): PostcardState => (s.phase === "off" ? FRAMING : s);
/** Esc, Done or P again: off from anywhere. A save still running finishes into the void (postcardSaved ignores it). */
export const leavePostcard = (s: PostcardState): PostcardState => (s.phase === "off" ? s : POSTCARD_OFF);
export const togglePostcard = (s: PostcardState): PostcardState => (s.phase === "off" ? FRAMING : POSTCARD_OFF);
export const startPostcardSave = (s: PostcardState): PostcardState => (canSavePostcard(s) ? SAVING : s);
export const postcardSaved = (s: PostcardState, fileName: string): PostcardState => (s.phase === "saving" ? state("saved", fileName) : s);
export const postcardFailed = (s: PostcardState, reason: PostcardFailure): PostcardState => (s.phase === "saving" ? state("failed", reason) : s);

const FAILURE_MESSAGES: Readonly<Record<PostcardFailure, string>> = Object.freeze({
  "no-canvas": "There is no view to photograph yet. Try again once the world has loaded.",
  "no-frame": "The world did not draw in time. Try again.",
  blank: "The picture came out empty. Try again in a moment.",
  encode: "The postcard could not be saved.",
});

/** A plain sentence for a failure; an unknown reason reads as the general one. */
export function postcardFailureMessage(reason: string | null): string {
  return reason !== null && Object.hasOwn(FAILURE_MESSAGES, reason) ? FAILURE_MESSAGES[reason as PostcardFailure] : FAILURE_MESSAGES.encode;
}

/** The status line (role="status"): empty until a save starts, then Saving, Saved <file> or why it failed. */
export function postcardStatus(s: PostcardState): string {
  if (s.phase === "saving") return "Saving…";
  if (s.phase === "saved") return `Saved ${s.detail ?? ""}`.trimEnd();
  return s.phase === "failed" ? postcardFailureMessage(s.detail) : "";
}

/* The one state the P key, the side-menu entry and the mode itself share. */

export interface PostcardStore {
  readonly get: () => PostcardState;
  /** Applies one of the transitions above; listeners hear only a real change. */
  readonly apply: (transition: (s: PostcardState) => PostcardState) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

export function createPostcardStore(): PostcardStore {
  let current = POSTCARD_OFF;
  let listeners: ReadonlyArray<() => void> = [];
  return Object.freeze({
    get: () => current,
    apply: (transition: (s: PostcardState) => PostcardState) => {
      const next = transition(current);
      if (next === current) return;
      current = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
  });
}
