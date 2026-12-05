/**
 * Round 5 of the OpenPlayers Casino salon (pure data and maths: no runtime imports, unit-tested with
 * Node type stripping): dust motes drifting in the sun shafts from the west windows, and champagne
 * on the tables (a coupe at every other seat of each poker table, a bottle and two coupes on the
 * alcove card table). SalonAir.tsx draws them.
 *
 * Runtime frame (salon-local): x right, y up, z toward the entrance; Blender y = -z.
 */

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** One window's lit glass band (salonLook SALON_WINDOWS) and the sun that shines through it. */
export interface Shaft {
  readonly sun: readonly [number, number, number];
  readonly wallX: number;
  readonly centreZ: number;
  readonly width: number;
  readonly sillY: number;
  readonly litTopY: number;
  readonly floorY: number;
}

/**
 * A point inside a sun shaft: a spot on the lit glass (`up` 0 at the sill, 1 at the transom;
 * `across` 0..1 along the window), carried `along` (0 at the glass, 1 on the floor) the sun's ray.
 * Light from the sun's position travels toward the origin, as salonLook.sunPatch draws it.
 */
export function shaftPoint(s: Shaft, up: number, across: number, along: number): Vec3 {
  const [sx, sy, sz] = s.sun;
  const y = s.sillY + up * (s.litTopY - s.sillY);
  const z = s.centreZ + (across - 0.5) * s.width;
  const drop = (y - s.floorY) * along;
  return Object.freeze({ x: s.wallX - (sx / sy) * drop, y: y - drop, z: z - (sz / sy) * drop });
}

export const MOTES = Object.freeze({
  perWindow: 64,
  seed: 0x5a1f,
  /** Kept off the glass and the floor, where a mote would read as a smudge. */
  alongMin: 0.08,
  alongMax: 0.9,
  size: 0.045,
  colour: "#ffe4b8",
  opacity: 0.85,
  /** Drift: a slow sway across the shaft and a gentle rise and fall, each mote at its own pace. */
  sway: 0.05,
  bob: 0.09,
  minPeriodS: 7,
  maxPeriodS: 15,
  /** Brightness swings between these as a mote turns in the light. */
  dimmest: 0.35,
  brightest: 1,
});

export interface Mote {
  readonly up: number;
  readonly across: number;
  readonly along: number;
  readonly phase: number;
  readonly periodS: number;
}

/** mulberry32: the same motes on every visit. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The fixed motes of window `index`. */
export function motesFor(index: number): readonly Mote[] {
  const rnd = seeded(MOTES.seed + index * 7919);
  return Object.freeze(Array.from({ length: MOTES.perWindow }, () => Object.freeze({
    up: rnd(),
    across: 0.1 + rnd() * 0.8,
    along: MOTES.alongMin + rnd() * (MOTES.alongMax - MOTES.alongMin),
    phase: rnd() * Math.PI * 2,
    periodS: MOTES.minPeriodS + rnd() * (MOTES.maxPeriodS - MOTES.minPeriodS),
  })));
}

/** Where a mote is at `timeS` seconds, and how bright (MOTES.dimmest..brightest). */
export function moteAt(s: Shaft, m: Mote, timeS: number): Vec3 & { readonly glow: number } {
  const turn = (timeS / m.periodS) * Math.PI * 2 + m.phase;
  const base = shaftPoint(s, m.up, m.across, m.along);
  const glow = MOTES.dimmest + (MOTES.brightest - MOTES.dimmest) * (0.5 + 0.5 * Math.sin(turn * 1.7));
  return Object.freeze({
    x: base.x + MOTES.sway * Math.sin(turn * 0.8) * 0.5,
    y: base.y + MOTES.bob * Math.sin(turn),
    z: base.z + MOTES.sway * Math.cos(turn * 0.6),
    glow,
  });
}

// ---- champagne ------------------------------------------------------------------------------

/**
 * A champagne coupe as a lathe profile (radius, height) from the foot up the stem to the rim; the
 * wine fills the bowl to `wineY`. About 13 cm tall, 10 cm across the bowl.
 */
export const COUPE = Object.freeze({
  profile: Object.freeze([
    [0.0, 0.0], [0.032, 0.0], [0.034, 0.004], [0.006, 0.012], [0.004, 0.075],
    [0.012, 0.085], [0.04, 0.1], [0.05, 0.125], [0.048, 0.127],
  ].map(([r, y]) => Object.freeze([r, y] as const))),
  footRadius: 0.034,
  wineY: 0.115,
  wineRadius: 0.043,
  /** Toward the rail from the chip stacks, turned off the seat line so it sits beside the player's chips. */
  distance: 0.66,
  turnDeg: 18,
  wine: "#f1cf6b",
});

/** A green bottle in the middle-distance of the alcove table, between its baked chip piles. */
export const BOTTLE = Object.freeze({
  radius: 0.04,
  bodyHeight: 0.2,
  neckHeight: 0.11,
  neckRadius: 0.014,
  foilHeight: 0.05,
  distance: 0.45,
  angleDeg: 180,
  glass: "#1f3d24",
  foil: "#d4ad57",
  label: "#efe4c8",
});

export const FELT_TOP_Y = 0.806;

export interface TableAt {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  /** Blender-frame seat angles: the chair at a is at (x + r cos a, z - r sin a). */
  readonly seatAnglesDeg: readonly number[];
}

const DEG = Math.PI / 180;
const onFelt = (t: { readonly x: number; readonly z: number }, deg: number, d: number): Vec3 =>
  Object.freeze({ x: t.x + d * Math.cos(deg * DEG), y: FELT_TOP_Y, z: t.z - d * Math.sin(deg * DEG) });

/** A coupe beside every other seat, starting with the first. */
export function tableCoupes(t: TableAt): readonly Vec3[] {
  return Object.freeze(t.seatAnglesDeg
    .filter((_, i) => i % 2 === 0)
    .map((deg) => onFelt(t, deg + COUPE.turnDeg, COUPE.distance)));
}

/** The alcove card table: a bottle, and a coupe either side of it. */
export function alcoveChampagne(t: { readonly x: number; readonly z: number }): { readonly bottle: Vec3; readonly coupes: readonly Vec3[] } {
  return Object.freeze({
    bottle: onFelt(t, BOTTLE.angleDeg, BOTTLE.distance),
    coupes: Object.freeze([-30, 30].map((d) => onFelt(t, BOTTLE.angleDeg + d, COUPE.distance - 0.04))),
  });
}
