/**
 * Openings that look like doors but do not lead anywhere. They are drawn shut
 * (closedOpenings.tsx) so a player is not invited through them.
 *
 * Real doors are not in this list: the casino's two entrances, the merchant
 * plot doors (runtime_layout.plots), the salon exit and the salon merchant door.
 * Coordinates mirror blender/scripts/arrival_street.py, arrival_frontage.py.
 * Runtime (x, z) = (blender x, -blender y).
 */
export interface ClosedOpening {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  /** Yaw of the gate. 0: the leaf spans x and is thin in z. */
  readonly yaw: number;
  readonly width: number;
}

const DOOR_COL_WIDTH = 2.7;
const LEFT_FRONT = -4;
const RIGHT_FRONT = 4;
const LEFT_ROW: readonly (readonly [number, number])[] = [
  [22.8, 30], [30, 37.5], [37.5, 46], [46, 54], [54, 62], [62, 72],
];
const RIGHT_ROW: readonly (readonly [number, number])[] = [
  [19.2, 22.4], [22.4, 29.5], [29.5, 38], [38, 45.5], [45.5, 54], [54, 62], [62, 72],
];
const RIGHT_IDX_OFFSET = 3;

/** Plaza walk bounds: a door past these is never reached. */
const BOUNDS = Object.freeze({ minX: -42, maxX: 34, minZ: -13, maxZ: 13 });

function groundBays(x0: number, x1: number, idx: number): { xs: number[]; doorCol: number } {
  const w = x1 - x0;
  const cols = Math.max(2, Math.floor(w / DOOR_COL_WIDTH));
  return {
    xs: Array.from({ length: cols }, (_, k) => x0 + (k + 0.5) * w / cols),
    doorCol: idx % cols,
  };
}

function inBounds(x: number, z: number): boolean {
  return x > BOUNDS.minX + 0.5 && x < BOUNDS.maxX - 0.5 && z > BOUNDS.minZ + 0.5 && z < BOUNDS.maxZ - 0.5;
}

/** One decorative street door, just proud of the facade, facing the street. */
function streetDoor(id: string, x0: number, x1: number, fy: number, face: number, idx: number): ClosedOpening | null {
  const { xs, doorCol } = groundBays(x0, x1, idx);
  const x = xs[doorCol];
  const by = fy + face * 0.18;
  const z = -by;
  if (!inBounds(x, z)) return null;
  return { id, x, z, yaw: 0, width: 1.4 };
}

const streetDoors: ClosedOpening[] = [];
LEFT_ROW.forEach(([x0, x1], i) => {
  const door = streetDoor(`street_left_${i + 1}`, x0, x1, LEFT_FRONT, 1, i);
  if (door) streetDoors.push(door);
});
RIGHT_ROW.forEach(([x0, x1], i) => {
  const door = streetDoor(`street_right_${i + 1}`, x0, x1, RIGHT_FRONT, -1, i + RIGHT_IDX_OFFSET);
  if (door) streetDoors.push(door);
});
const corner = streetDoor("corner_left", 3.4, 13.6, -10.5, 1, 1);
if (corner) streetDoors.push(corner);

/** Cafe front: three open arches (arrival_frontage._cafe), none of them a door. */
const CAFE_X0 = -8.5;
const CAFE_X1 = 3.4;
const CAFE_BAYS = 3;
const cafeStep = (CAFE_X1 - CAFE_X0) / CAFE_BAYS;
const cafeArches: ClosedOpening[] = Array.from({ length: CAFE_BAYS }, (_, i) => ({
  id: `cafe_arch_${i + 1}`,
  x: CAFE_X0 + (i + 0.5) * cafeStep,
  z: -(-10.5 + 0.2),
  yaw: 0,
  width: 2.2,
}));

/** Arcade shop bays with no merchant plot. Bays 3..7 are slot-18..slot-13. */
const ARCADE_X0 = -42;
const ARCADE_BAYS = 8;
const ARCADE_STEP = (-8.5 - ARCADE_X0) / ARCADE_BAYS;
const arcadeClosed: ClosedOpening[] = [0, 1, 2].map((i) => ({
  id: `arcade_bay_${i}`,
  x: ARCADE_X0 + (i + 0.5) * ARCADE_STEP,
  z: 10.15,
  yaw: 0,
  width: 2.4,
}));

/** The salon's inner spade doors open onto a hall the player cannot enter. */
export const SALON_INNER_DOOR = Object.freeze({ x: 4.4, z: -9.05, width: 2.15 });

/** Solid leaf in that opening, so a player who reaches it stops. */
export const SALON_INNER_OBSTACLE = Object.freeze({
  minX: SALON_INNER_DOOR.x - SALON_INNER_DOOR.width / 2,
  maxX: SALON_INNER_DOOR.x + SALON_INNER_DOOR.width / 2,
  minZ: -9.25,
  maxZ: -8.85,
});

export const CLOSED_OPENINGS: readonly ClosedOpening[] = Object.freeze([
  ...streetDoors,
  ...cafeArches,
  ...arcadeClosed,
]);
