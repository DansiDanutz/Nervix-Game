/**
 * Golden Hour <-> Festival Night mood state and lighting rig transform.
 *
 * Defaults to "golden" so the First Untouched Frame and A01 rubric baseline stay untouched.
 * Players can toggle Festival Night with the N key or load directly via ?mood=night,
 * pairing this rig with the Runpod Cycles-baked ar_lightmap_night.jpg atlas.
 *
 * No runtime imports: unit-tested with Node type stripping.
 */
import type { ArrivalRig } from "./arrivalLighting";

export type DistrictMood = "golden" | "night";

export const NIGHT_LIGHTMAP_FILE = "ar_lightmap_night.jpg";
export const NIGHT_LIGHTMAP_META_FILE = "ar_lightmap_night.json";
export const NIGHT_BACKGROUND = "#091029";
export const DEFAULT_NIGHT_LIGHTMAP_INTENSITY = 2.6;

/** Parse ?mood=night from a URL search string; anything else stays on Golden Hour. */
export function parseDistrictMood(search: string): DistrictMood {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  return params.get("mood")?.toLowerCase() === "night" ? "night" : "golden";
}

/** Transform a Golden Hour rig into the Festival Night Mediterranean rig. */
export function festivalNightRig(dayRig: ArrivalRig): ArrivalRig {
  return {
    sky: { horizon: "#2B223C", mid: "#111A3A", zenith: "#050919" },
    fog: { color: "#181F3D", near: dayRig.fog.near, far: dayRig.fog.far },
    hemisphere: { sky: "#243462", ground: "#4A3426", intensity: 0.42 },
    sun: { position: dayRig.sun.position, color: "#8EB2FF", intensity: 1.15 },
    fill: { position: dayRig.fill.position, color: "#FFA844", intensity: 0.95 },
  };
}

/** Whether a keyboard event should toggle district mood (plain N key outside text inputs). */
export function isMoodToggleKey(e: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: { tagName?: string; isContentEditable?: boolean } | null;
}): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (e.key !== "n" && e.key !== "N") return false;
  const tag = e.target?.tagName?.toUpperCase() ?? "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable) return false;
  return true;
}

type Listener = (mood: DistrictMood) => void;

export function createDistrictMoodStore(initial: DistrictMood = "golden") {
  let current: DistrictMood = initial;
  const listeners = new Set<Listener>();
  return {
    get: (): DistrictMood => current,
    set: (next: DistrictMood): void => {
      if (next === current) return;
      current = next;
      for (const fn of listeners) fn(current);
    },
    toggle: (): DistrictMood => {
      const next: DistrictMood = current === "golden" ? "night" : "golden";
      current = next;
      for (const fn of listeners) fn(current);
      return current;
    },
    subscribe: (fn: Listener): (() => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

const initialMood: DistrictMood =
  typeof globalThis !== "undefined" && "location" in globalThis && typeof globalThis.location?.search === "string"
    ? parseDistrictMood(globalThis.location.search)
    : "golden";

export const districtMoodStore = createDistrictMoodStore(initialMood);
