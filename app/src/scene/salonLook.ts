/**
 * How the OpenPlayers Casino salon is lit and framed in the game (pure data and maths: no runtime
 * imports, unit-tested with Node type stripping). The Blender render lights the hall with a warm
 * sun through the west windows; the game matches it only if that sun actually reaches the floor.
 */
import type { Box } from "../player/cameraRig";

/**
 * Materials that pass light: window glass, the warm window panes and the light fittings. They
 * never cast shadow maps, otherwise every window is a solid wall to the sun and the hall is lit by
 * fill light alone (flat, no sun patches on the floor).
 */
const LIGHT_PASSING_MATERIALS: ReadonlySet<string> = new Set([
  "oc_glass_leaded",
  "oc_window_warm",
  "oc_crystal",
  "oc_candle_glow",
  "oc_lantern_glow",
]);

export function salonCastsShadow(materialName: string): boolean {
  return !LIGHT_PASSING_MATERIALS.has(materialName);
}

/** The window panes' material and the emissive strength they glow with in the salon (Blender: 3.5). */
export const SALON_WINDOW_MATERIAL = "oc_window_warm";
export const SALON_WINDOW_GLOW = 1.4;

/** Warm late-afternoon sun from the west windows; its shadow camera spans the whole hall. */
export const SALON_SUN = Object.freeze({
  position: Object.freeze([-12, 9, 2] as const),
  intensity: 3.6,
  colour: "#ffc98a",
  shadowExtent: 13,
  shadowMapSize: 2048,
  shadowBias: -0.0004,
  shadowNormalBias: 0.03,
});

/** Fill: low, so the sun and the chandeliers give the room its contrast. */
export const SALON_FILL = Object.freeze({ ambient: 0.12, hemisphere: 0.32 });

/** The plaza exit sign over the entrance: readable from the hall, never a billboard across it. */
export const SALON_EXIT_LABEL = Object.freeze({ height: 3.4, distanceFactor: 8, nearDistance: 5 });

/**
 * The boom stops at the hall's walls as well as its furniture (the scene has no wall meshes to
 * raycast). `walls` is cameraRig's roomWalls(bounds), passed in so this module stays import-free.
 */
export function salonCameraBlockers(obstacles: readonly Box[], walls: readonly Box[]): readonly Box[] {
  return Object.freeze([...obstacles, ...walls]);
}

/**
 * The receptionist behind the reception desk (A17: a hostess in plum and gold). She stands on the
 * manifest's reception spot, turned toward the entrance, and greets a player who walks up. Her line
 * is a caption only and promises nothing the server has not decided.
 */
export const RECEPTIONIST = Object.freeze({
  heroId: "a13_merchant",
  name: "Hostess",
  clip: "idle_happy",
  /** Where she looks: the middle of the entrance, so a player coming in meets her eye. */
  faces: Object.freeze({ x: 0, z: 6.4 }),
  /** The camera comes this close (m) before she speaks; she falls silent again past `quietAt`. */
  greetAt: 5.5,
  quietAt: 6.5,
  greeting: "Welcome to the OpenPlayers Casino. The poker tables are just past the stairs: take any free seat.",
});

/** Yaw (three.js, about +y) that turns a figure at `from` to face `to`; 0 faces +z. */
export function yawToward(from: { x: number; z: number }, to: { x: number; z: number }): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

/** Whether she is speaking, with hysteresis so the caption never flickers on the boundary. */
export function receptionistSpeaks(distance: number, speaking: boolean): boolean {
  return speaking ? distance < RECEPTIONIST.quietAt : distance < RECEPTIONIST.greetAt;
}

/**
 * The west windows (blender/scripts/openpoker_reception.py: WINDOW_YS, WINDOW_W, WINDOW_Z0, WALL_X;
 * runtime z = -Blender y). The panes are set in solid wall, so the sun cannot pass them as geometry:
 * the light they let in is drawn as warm patches on the floor (A17's sun streaks across the paving).
 */
export const SALON_WINDOWS = Object.freeze({
  wallX: -7.0,
  centresZ: Object.freeze([3.5, -0.5, -4.5]),
  width: 1.6,
  sillY: 0.9,
  /** The lit band of glass that throws the patch (m above the floor): sill to the top transom. */
  litTopY: 4.2,
});

/** Strength of the floor patches (additive) and the faint shafts above them. */
export const SUN_PATCH = Object.freeze({ colour: "#ffcf8f", floorOpacity: 0.55, shaftOpacity: 0.07, lift: 0.015 });

export type Corner = readonly [x: number, z: number];

/**
 * Where the lit band of one window lands on the floor: a parallelogram, ordered wall-low,
 * wall-high, far-high, far-low. Light from SALON_SUN.position travels toward the origin; a point of
 * glass at height h drops onto the floor shifted by h times the sun's horizontal run per metre of fall.
 */
export function sunPatch(centreZ: number): readonly Corner[] {
  const [sx, sy, sz] = SALON_SUN.position;
  const runX = -sx / sy;
  const runZ = -sz / sy;
  const { wallX, width, sillY, litTopY } = SALON_WINDOWS;
  const at = (h: number, dz: number): Corner => Object.freeze([wallX + runX * h, centreZ + dz + runZ * h] as const);
  const half = width / 2;
  return Object.freeze([at(sillY, -half), at(sillY, half), at(litTopY, half), at(litTopY, -half)]);
}

/**
 * Daylight beyond the entrance: the salon GLB ends at the doorway, so without it the way back to
 * the plaza reads as a black hole. A warm sky-lit backdrop just past the threshold (behind the wall).
 */
export const EXIT_DAYLIGHT = Object.freeze({ z: 8.4, width: 3.4, height: 4.2, top: "#ffe7c4", bottom: "#f2b27a" });
