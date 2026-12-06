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

/** How many boxes each sloping flight is cut into for the camera (finer hugs the treads closer). */
const FLIGHT_SEGMENTS = 6;
/** Boxes stop this far under the treads, so a camera just above the stair is never "inside" it. */
const TREAD_CLEARANCE = 0.05;

/** A rising flight (runtime frame) as boxes whose tops follow the treads at each box's low end. */
function flightBoxes(minX: number, maxX: number, lowZ: number, highZ: number, lowY: number, highY: number): Box[] {
  return Array.from({ length: FLIGHT_SEGMENTS }, (_, i) => {
    const a = lowZ + ((highZ - lowZ) * i) / FLIGHT_SEGMENTS;
    const b = lowZ + ((highZ - lowZ) * (i + 1)) / FLIGHT_SEGMENTS;
    const topY = lowY + ((highY - lowY) * i) / FLIGHT_SEGMENTS - TREAD_CLEARANCE;
    return { minX, maxX, minZ: Math.min(a, b), maxZ: Math.max(a, b), topY };
  }).filter((b) => b.topY > 0);
}

/**
 * The imperial staircase is solid underneath (player/groundHeight.ts salonGroundY gives its treads):
 * the central flight (|x| <= 1.85, z 1.0 -> -1.6, 0 -> 2.1 m), the half landing (|x| <= 3.45,
 * z -1.6 -> -3.0, 2.1 m) and the side flights (|x| 1.85..3.45, z -3.0 -> -5.5, 2.1 -> 4.2 m).
 * The collision boxes leave it out because the player walks on it; without these the boom swings
 * into the landing block and the frame fills with the stair's sides.
 */
export const SALON_STAIR_SOLIDS: readonly Box[] = Object.freeze([
  ...flightBoxes(-1.85, 1.85, 1.0, -1.6, 0, 2.1),
  { minX: -3.45, maxX: 3.45, minZ: -3.0, maxZ: -1.6, topY: 2.1 - TREAD_CLEARANCE },
  ...flightBoxes(-3.45, -1.85, -3.0, -5.5, 2.1, 4.2),
  ...flightBoxes(1.85, 3.45, -3.0, -5.5, 2.1, 4.2),
].map((b) => Object.freeze(b)));

/** Balustrade height above the tread (openpoker_stair.RAIL_H) and the half-thickness kept round a rail line. */
const RAIL_H = 0.95;
const RAIL_HALF = 0.08;

/** A rail line at `x` from (lowZ, lowY) to (highZ, highY), as thin boxes up to the handrail over each segment. */
function railBoxes(x: number, lowZ: number, highZ: number, lowY: number, highY: number): Box[] {
  return Array.from({ length: FLIGHT_SEGMENTS }, (_, i) => {
    const a = lowZ + ((highZ - lowZ) * i) / FLIGHT_SEGMENTS;
    const b = lowZ + ((highZ - lowZ) * (i + 1)) / FLIGHT_SEGMENTS;
    const topY = lowY + ((highY - lowY) * (i + 1)) / FLIGHT_SEGMENTS + RAIL_H;
    return { minX: x - RAIL_HALF, maxX: x + RAIL_HALF, minZ: Math.min(a, b), maxZ: Math.max(a, b), topY };
  });
}

/**
 * The stair's balustrades (openpoker_stair._balustrades, Blender y = runtime -z): both sides of the central
 * flight, the landing's front and outer edges, and both sides of each side flight. Without them the boom
 * passes over the treads and through the balusters, and the player disappears behind them.
 */
export const SALON_STAIR_RAILS: readonly Box[] = Object.freeze(
  [-1, 1].flatMap((sx) => [
    ...railBoxes(sx * 1.72, 0.95, -1.6, 0, 2.1),
    { minX: Math.min(sx * 1.8, sx * 3.32), maxX: Math.max(sx * 1.8, sx * 3.32), minZ: -1.68 - RAIL_HALF, maxZ: -1.68 + RAIL_HALF, topY: 2.1 + RAIL_H },
    { minX: sx * 3.32 - RAIL_HALF, maxX: sx * 3.32 + RAIL_HALF, minZ: -3.0, maxZ: -1.68, topY: 2.1 + RAIL_H },
    ...railBoxes(sx * 1.98, -3.0, -5.5, 2.1, 4.2),
    ...railBoxes(sx * 3.32, -3.0, -5.5, 2.1, 4.2),
  ]).map((b) => Object.freeze(b)),
);

/** Half-width (m) of the camera's keep-out round a wall lantern (glass 0.34 m across, plus the bracket). */
const LANTERN_KEEP_OUT = 0.3;
/** Top of a lantern's keep-out (m): over the finial and the bracket. */
const LANTERN_TOP_Y = 2.9;

/** The hall's glass lanterns (the salon GLB's oc_lantern_glow; salonGlowModel.LANTERNS draws their halos). */
export const SALON_LANTERNS: readonly { readonly x: number; readonly z: number }[] = Object.freeze([
  { x: -6.64, z: 5.4 }, { x: 6.64, z: -0.9 }, { x: 6.64, z: -6.4 }, { x: 2.65, z: -8.64 }, { x: 6.15, z: -8.64 },
].map((p) => Object.freeze(p)));

/**
 * Wall props the camera must not enter, though the player can never reach them: the lanterns stand
 * out from the walls inside the room bounds, and the lemon tree by the spade doors spreads well past
 * its pot (the pot alone is the collision box).
 */
export const SALON_CAMERA_PROPS: readonly Box[] = Object.freeze([
  ...SALON_LANTERNS.map((l) => ({
    minX: l.x - LANTERN_KEEP_OUT, maxX: l.x + LANTERN_KEEP_OUT, minZ: l.z - LANTERN_KEEP_OUT, maxZ: l.z + LANTERN_KEEP_OUT, topY: LANTERN_TOP_Y,
  })),
  { minX: 5.55, maxX: 7.0, minZ: -9.0, maxZ: -6.9 },
].map((b) => Object.freeze(b)));

/**
 * The boom stops at the hall's walls as well as its furniture, the solid staircase and the wall props
 * (the scene has no wall meshes to raycast). `walls` is cameraRig's roomWalls(bounds), passed in so
 * this module stays import-free.
 */
export function salonCameraBlockers(obstacles: readonly Box[], walls: readonly Box[]): readonly Box[] {
  return Object.freeze([...obstacles, ...walls, ...SALON_STAIR_SOLIDS, ...SALON_STAIR_RAILS, ...SALON_CAMERA_PROPS]);
}

/**
 * The receptionist behind the reception desk (A17: a hostess in plum and gold). She stands on the
 * manifest's reception spot, turned toward the entrance, and speaks to a player who walks up. What
 * she says comes from the server's chip check (receptionDesk.ts), never from the client.
 */
export const RECEPTIONIST = Object.freeze({
  heroId: "a13_merchant",
  name: "Hostess",
  /** Standing clip. SkinnedAvatar plays this, and idle_happy only while she is talking. */
  clip: "idle",
  /** Where she looks: the middle of the entrance, so a player coming in meets her eye. */
  faces: Object.freeze({ x: 0, z: 6.4 }),
  /** The camera comes this close (m) before she speaks; she falls silent again past `quietAt`. */
  greetAt: 5.5,
  quietAt: 6.5,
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
