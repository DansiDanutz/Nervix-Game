/**
 * Round 6 of the OpenPlayers Casino salon (pure data and maths: no runtime imports, unit-tested with
 * Node type stripping): candlelight. The salon GLB gives every chandelier candle and wall lantern an
 * emissive flame, but in the game they read as flat dots. Here each flame gets a soft halo that
 * flickers, every chandelier throws a warm pool of light onto the plaster ceiling above it, and every
 * lantern a scallop of light up and down the wall behind it. SalonGlow.tsx draws them.
 *
 * Every position here is the salon GLB's own (oc_candle_glow and oc_lantern_glow vertices, runtime
 * frame: x right, y up, z toward the entrance); salonGlowModel.test.ts checks them against the file.
 */

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A chandelier: two rings of candles round its centre. Angles are runtime xz (x = cos, z = sin). */
export interface Chandelier {
  readonly x: number;
  readonly z: number;
}

export const CHANDELIERS: readonly Chandelier[] = Object.freeze([
  Object.freeze({ x: -2.6, z: 3.4 }),
  Object.freeze({ x: 2.6, z: 3.4 }),
  Object.freeze({ x: 0, z: -1.2 }),
]);

interface CandleRing {
  readonly count: number;
  readonly radius: number;
  readonly y: number;
  readonly startDeg: number;
  readonly stepDeg: number;
}

/** Eight candles on the lower ring, six on the upper (openpoker_kit chandelier). */
export const CANDLE_RINGS: readonly CandleRing[] = Object.freeze([
  Object.freeze({ count: 8, radius: 1.0, y: 6.23, startDeg: 0, stepDeg: -45 }),
  Object.freeze({ count: 6, radius: 0.554, y: 6.63, startDeg: -16.8, stepDeg: -60 }),
]);

const DEG = Math.PI / 180;

/** Every candle flame of one chandelier, lower ring first. */
export function candleFlames(c: Chandelier): readonly Vec3[] {
  return Object.freeze(CANDLE_RINGS.flatMap((ring) => Array.from({ length: ring.count }, (_, k) => {
    const a = (ring.startDeg + k * ring.stepDeg) * DEG;
    return Object.freeze({ x: c.x + ring.radius * Math.cos(a), y: ring.y, z: c.z + ring.radius * Math.sin(a) });
  })));
}

/** Which wall a lantern hangs on, and the plane of that wall's inner face. */
export type LanternWall = "west" | "east" | "back";

export interface Lantern extends Vec3 {
  readonly wall: LanternWall;
}

/** The glass lanterns' centres (the candle inside each). */
export const LANTERNS: readonly Lantern[] = Object.freeze([
  Object.freeze({ x: -6.64, y: 2.33, z: 5.4, wall: "west" as const }),
  Object.freeze({ x: 6.64, y: 2.33, z: -0.9, wall: "east" as const }),
  Object.freeze({ x: 6.64, y: 2.33, z: -6.4, wall: "east" as const }),
  Object.freeze({ x: 2.65, y: 2.18, z: -8.64, wall: "back" as const }),
  Object.freeze({ x: 6.15, y: 2.18, z: -8.64, wall: "back" as const }),
]);

export const WALL_FACES = Object.freeze({ west: -7, east: 7, back: -9 });

/** Halo and wash sizes (metres), strengths and colours. */
export const GLOW = Object.freeze({
  candle: Object.freeze({ size: 0.36, colour: "#ffc77a", strength: 2.6 }),
  lantern: Object.freeze({ size: 0.8, colour: "#ffb866", strength: 2.2 }),
  /** The pool on the ceiling: inside the chandelier's coffer (2.6 x 2.3 m), clear of its ribs. */
  ceiling: Object.freeze({ radius: 1.05, y: 7.595, colour: "#ffc27a", strength: 1.4 }),
  /** The scallop on the wall behind a lantern: taller than wide, brightest just above the lantern. */
  scallop: Object.freeze({ width: 1.3, height: 2.4, lift: 0.25, gap: 0.01, colour: "#ffb35e", strength: 1.5 }),
});

/** Where the wall scallop of a lantern sits, and which way the plane faces (yaw, radians). */
export function scallopFor(l: Lantern): Vec3 & { readonly yaw: number } {
  const { gap, lift } = GLOW.scallop;
  const y = l.y + lift;
  if (l.wall === "west") return Object.freeze({ x: WALL_FACES.west + gap, y, z: l.z, yaw: Math.PI / 2 });
  if (l.wall === "east") return Object.freeze({ x: WALL_FACES.east - gap, y, z: l.z, yaw: -Math.PI / 2 });
  return Object.freeze({ x: l.x, y, z: WALL_FACES.back + gap, yaw: 0 });
}

// ---- flicker --------------------------------------------------------------------------------

/**
 * Candle flicker: three sines at unrelated rates, each flame with its own phases, so no two flames
 * pulse together and the whole never repeats visibly. The result stays within 1 ± amplitude.
 */
export const FLICKER = Object.freeze({
  candleAmplitude: 0.18,
  lanternAmplitude: 0.1,
  ceilingAmplitude: 0.05,
  ratesHz: Object.freeze([1.3, 2.9, 7.1] as const),
  weights: Object.freeze([0.5, 0.3, 0.2] as const),
});

export type Phases = readonly [number, number, number];

/** A flame's fixed phases, from its index (golden-ratio spread, so neighbours differ). */
export function phasesFor(index: number): Phases {
  const golden = 0.618033988749895;
  const turn = (k: number) => (((index + 1) * golden * (k + 1) * 7.3) % 1) * Math.PI * 2;
  return Object.freeze([turn(0), turn(1), turn(2)] as const);
}

export function flicker(phases: Phases, amplitude: number, timeS: number): number {
  const wobble = FLICKER.ratesHz.reduce(
    (sum, hz, k) => sum + FLICKER.weights[k] * Math.sin(2 * Math.PI * hz * timeS + phases[k]),
    0,
  );
  return 1 + amplitude * wobble;
}
