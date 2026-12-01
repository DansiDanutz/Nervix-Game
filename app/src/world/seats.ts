/**
 * Poker seats in the OpenPlayers Casino salon and the street point the player
 * returns to. SEAT_SOURCE is a TypeScript copy of
 * shared/contracts/venues/openpoker_seats.json (seats.test.ts checks drift).
 * No runtime imports: unit-tested with Node type stripping.
 */
import type { Anchor } from "../scene/slice";

export interface Seat {
  readonly id: string;
  readonly tableId: string;
  readonly x: number;
  readonly z: number;
  /** Faces the table centre: forward is (-sin yaw, -cos yaw). */
  readonly yaw: number;
}

export interface SeatSpec {
  readonly seats: readonly Seat[];
  readonly reach: number;
  readonly seatHeight: number;
  readonly casinoExit: Readonly<Required<Anchor>>;
}

export interface Positioned {
  readonly x: number;
  readonly z: number;
}

export const SEAT_SOURCE = {
  version: 1,
  note: "Poker seats and the street return point for the OpenPlayers Casino. Runtime frame: x right, z toward the salon entrance (Blender y = -z). Table centres, seat angles and chair radius mirror HALL_TABLES and CHAIR_R in blender/scripts/openpoker_reception.py; a chair at angle a (degrees, Blender frame) sits at (cx + r cos a, cz - r sin a).",
  chair_radius: 1.25,
  seat_reach: 1.3,
  seat_height: 0.47,
  tables: [
    { id: "hall_table_1", center: [-3.6, 4.3], seat_angles_deg: [30, 90, 150, 210, 330] },
    { id: "hall_table_2", center: [-4.0, 0.7], seat_angles_deg: [30, 90, 150, 210, 270, 330] },
  ],
  casino_exit: {
    marker: "casino_exit",
    runtime: { x: 0, z: -6.6, yaw: 3.141593 },
    note: "Plaza street point in front of the casino facade door, outside the door's 3.0 m reach, facing away from the door.",
  },
};

/** Another player standing this close to a seat holds it. */
export const OCCUPIED_RADIUS = 0.4;

const DEG = Math.PI / 180;

/** The yaw for a chair at Blender angle `deg` around its table, turned to face the table. */
export function seatYawFacing(deg: number): number {
  const a = deg * DEG;
  return Math.atan2(Math.cos(a), -Math.sin(a));
}

function fail(what: string): never {
  throw new Error(`openpoker_seats.json: ${what}`);
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

function positive(raw: Record<string, unknown>, key: string): number {
  const v = raw[key];
  if (!isNum(v) || v <= 0) fail(`${key} must be a positive number`);
  return v;
}

function tableSeats(raw: unknown, radius: number): Seat[] {
  if (!isObj(raw) || typeof raw.id !== "string") fail("each table needs an id");
  const { id, center, seat_angles_deg: angles } = raw;
  if (!Array.isArray(center) || center.length !== 2 || !center.every(isNum)) fail(`${id}.center must be [x, z]`);
  if (!Array.isArray(angles) || angles.length === 0 || !angles.every(isNum)) fail(`${id}.seat_angles_deg must list angles`);
  const [cx, cz] = center as number[];
  const prefix = id.replace(/^hall_table_/, "t");
  return (angles as number[]).map((deg) =>
    Object.freeze({
      id: `${prefix}_s${deg}`,
      tableId: id,
      x: cx + radius * Math.cos(deg * DEG),
      z: cz - radius * Math.sin(deg * DEG),
      yaw: seatYawFacing(deg),
    }),
  );
}

function parseExit(raw: unknown): Readonly<Required<Anchor>> {
  const rt = isObj(raw) ? raw.runtime : undefined;
  if (!isObj(rt) || !isNum(rt.x) || !isNum(rt.z) || !isNum(rt.yaw)) fail("casino_exit.runtime must be {x, z, yaw}");
  return Object.freeze({ x: rt.x, z: rt.z, yaw: rt.yaw });
}

export function parseSeatSpec(raw: unknown): SeatSpec {
  if (!isObj(raw) || raw.version !== 1) fail("version must be 1");
  const radius = positive(raw, "chair_radius");
  if (!Array.isArray(raw.tables) || raw.tables.length === 0) fail("tables must be a non-empty array");
  const seats = raw.tables.flatMap((t) => tableSeats(t, radius));
  return Object.freeze({
    seats: Object.freeze(seats),
    reach: positive(raw, "seat_reach"),
    seatHeight: positive(raw, "seat_height"),
    casinoExit: parseExit(raw.casino_exit),
  });
}

export const SEAT_SPEC: SeatSpec = parseSeatSpec(SEAT_SOURCE);

/** The closest free seat within reach of (x, z), or null. */
export function nearestFreeSeat(spec: SeatSpec, x: number, z: number, occupied: ReadonlySet<string>): Seat | null {
  let best: Seat | null = null;
  let bestDist = spec.reach;
  for (const s of spec.seats) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d <= bestDist && !occupied.has(s.id)) {
      best = s;
      bestDist = d;
    }
  }
  return best;
}

/** Seats another player is sitting on (standing within OCCUPIED_RADIUS). */
export function occupiedSeats(spec: SeatSpec, players: readonly Positioned[]): ReadonlySet<string> {
  const taken = spec.seats.filter((s) => players.some((p) => Math.hypot(p.x - s.x, p.z - s.z) <= OCCUPIED_RADIUS));
  return new Set(taken.map((s) => s.id));
}

/** The plaza street point outside the casino where a player lands after the app closes. */
export const casinoExit = (spec: SeatSpec = SEAT_SPEC): Readonly<Required<Anchor>> => spec.casinoExit;
