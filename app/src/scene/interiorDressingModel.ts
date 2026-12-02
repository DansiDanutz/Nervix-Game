/**
 * Pure Mediterranean cafe interior layout & palette specification (A07 reference).
 *
 * Every decorative prop (arched left window & cushioned bench, bistro tables, amphorae,
 * right-wall arched shelf alcove, wall sconces, counter props) is placed in room coordinates
 * (`ROOM_FRAME`: 12 x 9 x 4.2 m, x in [-6, 6], z in [-4.5, 4.5]) strictly outside the K2
 * furniture/display zone (`|x| <= 2.9`) and central walking aisle to the front & back exits.
 *
 * Pure (no Three.js imports): unit-tested with Node type stripping.
 */
import type { Vec3 } from "../world/interiorTemplate";

export interface BistroTableSpec {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  /** Chair angles (radians) around the table centre. */
  readonly chairAngles: readonly number[];
}

export interface WallPropSpec {
  readonly id: string;
  readonly position: Vec3;
  readonly rotY: number;
}

export const A07_PALETTE = Object.freeze({
  sandstoneBase: "#dec094",
  sandstoneMortar: "#9c7c58",
  stoneTrim: "#e8d2ab",
  travertineTop: "#e6d2b0",
  walnut: "#5c361e",
  walnutDark: "#412413",
  walnutLight: "#7c4d2c",
  tealFabric: "#2e7a78",
  tealDeep: "#205a5c",
  plumPillow: "#7a2c4a",
  creamPillow: "#eadcc4",
  brass: "#d4a546",
  goldTrim: "#e8be5c",
  terracotta: "#c26c42",
  terracottaLight: "#d88a5c",
  oliveLeaf: "#5a7640",
  ivyLeaf: "#4a6c34",
  glassTint: "#eef4f6",
  pastryGold: "#d48c3e",
  coffeeBean: "#3b2314",
  lanternGlow: "#ffbe6b",
  sunbeamGlow: "#ffe2a8",
});

/** Grand arched sunlit window bay & cushioned bench on the left wall (x = -6). */
export const WINDOW_BAY = Object.freeze({
  wallX: -5.88,
  centerZ: -1.65,
  width: 3.4,
  sillY: 0.72,
  archSpringY: 2.35,
  archRadius: 1.55,
  benchX: -5.42,
  benchHeight: 0.56,
  benchDepth: 0.78,
  benchLength: 3.6,
});

/** Right-wall arched stone shelving alcove (x = +6) stocked with Mediterranean cafe ware. */
export const RIGHT_ALCOVE = Object.freeze({
  wallX: 5.88,
  centerZ: -1.1,
  width: 2.4,
  baseY: 1.05,
  archSpringY: 2.45,
  archRadius: 1.12,
  shelfYs: Object.freeze([1.42, 1.98, 2.52] as const),
});

/** Intimate walnut bistro tables & teal-cushioned chairs along the sunlit left side (clear of |x| <= 3.1). */
export const BISTRO_TABLES: readonly BistroTableSpec[] = Object.freeze([
  Object.freeze({ id: "bistro_north", x: -4.15, z: -2.25, chairAngles: Object.freeze([0.35, Math.PI - 0.35]) }),
  Object.freeze({ id: "bistro_south", x: -4.15, z: 0.35, chairAngles: Object.freeze([0.25, Math.PI + 0.35]) }),
]);

/** Hand-painted terracotta olive amphorae tucked into the far corners (clear of walking paths). */
export const AMPHORAE: readonly { readonly id: string; readonly x: number; readonly z: number; readonly scale: number }[] = Object.freeze([
  Object.freeze({ id: "amphora_nw", x: -5.05, z: -3.85, scale: 1.05 }),
  Object.freeze({ id: "amphora_ne", x: 5.1, z: -3.65, scale: 1.0 }),
  Object.freeze({ id: "amphora_sw", x: -5.15, z: 2.65, scale: 0.85 }),
]);

/** Ornate wrought-iron & brass wall sconces flanking the back arch and left window. */
export const WALL_SCONCES: readonly WallPropSpec[] = Object.freeze([
  Object.freeze({ id: "sconce_back_left", position: Object.freeze([-1.95, 2.45, -4.34]) as Vec3, rotY: 0 }),
  Object.freeze({ id: "sconce_back_right", position: Object.freeze([1.95, 2.45, -4.34]) as Vec3, rotY: 0 }),
  Object.freeze({ id: "sconce_left_north", position: Object.freeze([-5.84, 2.45, -3.25]) as Vec3, rotY: Math.PI / 2 }),
  Object.freeze({ id: "sconce_right_north", position: Object.freeze([5.84, 2.45, -2.85]) as Vec3, rotY: -Math.PI / 2 }),
]);

/** Warm ceiling cross-beam z-positions (matching existing CafeShellDressing + extra front/back rhythm). */
export const CEILING_BEAMS_Z: readonly number[] = Object.freeze([-3.4, -1.6, 0.2, 2.0, 3.6]);

/** Clear central aisle half-width (m): no side furniture may intrude closer to x = 0 than this. */
export const CLEAR_AISLE_HALF_X = 3.1;
