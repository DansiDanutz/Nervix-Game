/**
 * The measured ground footprints of the objects landmarks are anchored to (world/landmarks.ts),
 * keyed by object name. Written from inside the canvas once the arrival square is loaded
 * (useLandmarkFootprints.ts), read by the shell to place the guide's markers. Empty until then
 * and again when the square is gone. Pure apart from the module store; no three import.
 */
import type { Footprint } from "../world/landmarks";

export type Footprints = Readonly<Record<string, Footprint>>;

export const NO_FOOTPRINTS: Footprints = Object.freeze({});

export interface FootprintStore {
  get: () => Footprints;
  set: (next: Footprints) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createFootprintStore(): FootprintStore {
  let value = NO_FOOTPRINTS;
  let listeners: ReadonlyArray<() => void> = [];
  return Object.freeze({
    get: () => value,
    set: (next: Footprints) => {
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

export const landmarkFootprints = createFootprintStore();

/** Centimetres are plenty for "is the player near the café", and keep the numbers readable. */
const ROUND = 100;
const round = (n: number) => Math.round(n * ROUND) / ROUND;

/** A footprint from a bounding box's corners (three's Box3 min/max; y is dropped). */
export function footprintFromBox(min: { x: number; z: number }, max: { x: number; z: number }): Footprint {
  return Object.freeze({ minX: round(min.x), maxX: round(max.x), minZ: round(min.z), maxZ: round(max.z) });
}
