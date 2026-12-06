/**
 * Casino floor dressing inside the OpenPlayers salon: slot cabinets, the
 * tournament desk, and where the dealer and host stand. CASINO_FLOOR_SOURCE
 * mirrors shared/contracts/venues/casino_floor.json (casinoFloor.test.ts).
 */
import type { Box } from "../player/cameraRig.ts";

export interface FloorSpot {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw?: number;
}

export interface CasinoFloor {
  readonly slots: readonly FloorSpot[];
  readonly organiser: FloorSpot;
  readonly dealer: FloorSpot;
  readonly host: FloorSpot;
  readonly obstacles: readonly Box[];
}

export const CASINO_FLOOR_SOURCE = {
  version: 1,
  slots: [
    { id: "slot_w1", x: -5.85, z: 3.05, yaw: -1.570796 },
    { id: "slot_w2", x: -5.85, z: 3.9, yaw: -1.570796 },
    { id: "slot_w3", x: -5.85, z: 4.75, yaw: -1.570796 },
    { id: "slot_e1", x: 6.05, z: 3.35, yaw: 1.570796 },
    { id: "slot_e2", x: 6.05, z: 4.2, yaw: 1.570796 },
  ],
  organiser: { id: "tournament_desk", x: 1.8, z: 4.5, yaw: 3.141593 },
  dealer: { id: "dealer_hall_1", tableId: "hall_table_1", x: -3.6, z: 5.55 },
  host: { id: "tournament_host", x: 1.8, z: 3.82 },
  obstacles: [
    { id: "slot_w1", minX: -6.2, maxX: -5.5, minZ: 2.69, maxZ: 3.41 },
    { id: "slot_w2", minX: -6.2, maxX: -5.5, minZ: 3.54, maxZ: 4.26 },
    { id: "slot_w3", minX: -6.2, maxX: -5.5, minZ: 4.39, maxZ: 5.11 },
    { id: "slot_e1", minX: 5.72, maxX: 6.38, minZ: 2.99, maxZ: 3.71 },
    { id: "slot_e2", minX: 5.72, maxX: 6.38, minZ: 3.84, maxZ: 4.56 },
    { id: "tournament_desk", minX: 0.95, maxX: 2.65, minZ: 4.15, maxZ: 4.9 },
  ],
};

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function spot(raw: unknown, what: string): FloorSpot {
  if (typeof raw !== "object" || raw === null) throw new Error(`casino_floor.json: ${what}`);
  const { id, x, z, yaw } = raw as Record<string, unknown>;
  if (typeof id !== "string" || !isNum(x) || !isNum(z)) throw new Error(`casino_floor.json: ${what}`);
  if (yaw !== undefined && !isNum(yaw)) throw new Error(`casino_floor.json: ${what} yaw`);
  return Object.freeze({ id, x, z, yaw: isNum(yaw) ? yaw : undefined });
}

function box(raw: unknown): Box {
  if (typeof raw !== "object" || raw === null) throw new Error("casino_floor.json: obstacle");
  const { minX, maxX, minZ, maxZ } = raw as Record<string, unknown>;
  if (![minX, maxX, minZ, maxZ].every(isNum) || (minX as number) >= (maxX as number) || (minZ as number) >= (maxZ as number)) {
    throw new Error("casino_floor.json: obstacle");
  }
  return Object.freeze({ minX: minX as number, maxX: maxX as number, minZ: minZ as number, maxZ: maxZ as number });
}

export function parseCasinoFloor(raw: unknown): CasinoFloor {
  if (typeof raw !== "object" || raw === null) throw new Error("casino_floor.json: missing");
  const body = raw as Record<string, unknown>;
  if (body.version !== 1 || !Array.isArray(body.slots) || body.slots.length === 0) throw new Error("casino_floor.json: version");
  return Object.freeze({
    slots: Object.freeze(body.slots.map((s, i) => spot(s, `slots[${i}]`))),
    organiser: spot(body.organiser, "organiser"),
    dealer: spot(body.dealer, "dealer"),
    host: spot(body.host, "host"),
    obstacles: Object.freeze((Array.isArray(body.obstacles) ? body.obstacles : []).map(box)),
  });
}

export const CASINO_FLOOR: CasinoFloor = parseCasinoFloor(CASINO_FLOOR_SOURCE);

/** How fast each reel turns (rad/s). Neighbouring reels differ so the bank does not spin as one. */
export function reelSpeed(index: number): number {
  return 0.7 + (index % 3) * 0.45;
}
