/**
 * Poker-seat holds and the return pose for the OpenPlayers table app.
 *
 * Holds live in the server process (one player per seat, one seat per player).
 * A hold goes stale after SEAT_HOLD_MS without a fresh claim, so a closed browser
 * does not keep a chair forever. The return pose is the seat from the contract:
 * a client coordinate is never stored.
 */

import { readFileSync } from "node:fs";

const SEATS_URL = new URL("../../shared/contracts/venues/openpoker_seats.json", import.meta.url);

/** A hold with no fresh claim is free for someone else. */
export const SEAT_HOLD_MS = 90_000;

export class SeatError extends Error {
  constructor(name, message) {
    super(message);
    this.name = name;
  }
}

const DEG = Math.PI / 180;

/** Seat records from the contract: id, table and the canonical pose. */
export function seatCatalog(raw = JSON.parse(readFileSync(SEATS_URL, "utf8"))) {
  const radius = raw.chair_radius;
  const seats = [];
  for (const table of raw.tables) {
    const prefix = String(table.id).replace(/^hall_table_/, "t");
    const [cx, cz] = table.center;
    for (const deg of table.seat_angles_deg) {
      const a = deg * DEG;
      seats.push(Object.freeze({
        id: `${prefix}_s${deg}`,
        tableId: table.id,
        x: cx + radius * Math.cos(a),
        z: cz - radius * Math.sin(a),
        yaw: Math.atan2(Math.cos(a), -Math.sin(a)),
      }));
    }
  }
  return Object.freeze(seats);
}

export const SEAT_CATALOG = seatCatalog();

const byId = new Map(SEAT_CATALOG.map((seat) => [seat.id, seat]));

export const seatById = (id) => (typeof id === "string" ? byId.get(id) ?? null : null);

/**
 * In-process holds. `now` is injectable so a test can expire a hold without waiting.
 * claim is synchronous: two requests cannot interleave inside it.
 */
export function createSeatHolds(now = Date.now) {
  let rows = [];
  const fresh = (t) => rows.filter((row) => t - row.at < SEAT_HOLD_MS);
  return Object.freeze({
    claim(userId, seatId) {
      const t = now();
      const others = fresh(t).filter((row) => row.userId !== userId);
      if (others.some((row) => row.seatId === seatId)) return null;
      rows = [...others.filter((row) => row.seatId !== seatId), { seatId, userId, at: t }];
      return seatId;
    },
    release(userId) {
      rows = rows.filter((row) => row.userId !== userId);
    },
    /** Seat ids currently held, dropping stale rows as it goes. */
    list() {
      rows = fresh(now());
      return Object.freeze(rows.map((row) => row.seatId));
    },
  });
}

/** The pose stored for a seat id. Unknown ids throw; client x/z/yaw are ignored. */
export function returnPoseForSeat(seatId) {
  const seat = seatById(seatId);
  if (!seat) throw new SeatError("invalid_return", "unknown seat");
  return Object.freeze({ place: "openpoker", seatId: seat.id, x: seat.x, z: seat.z, yaw: seat.yaw });
}

/** A stored row the client may restore. Null when there is nothing to restore. */
export function returnView(row) {
  if (!row) return null;
  const seat = seatById(row.seatId);
  if (!seat) return null;
  return Object.freeze({
    place: "openpoker",
    seatId: seat.id,
    x: seat.x,
    z: seat.z,
    yaw: seat.yaw,
  });
}
