/**
 * Where a seated player comes back to after the table app.
 *
 * The launch URL carries `return` so OpenPlayers can send the browser back.
 * This page restores on `?resume=seat` from the server row, with a same-browser
 * copy as the fallback. Nothing here is a credential.
 */
import { SEAT_SPEC, type Seat } from "./seats.ts";

export const RETURN_KEY = "nervix.seatReturn";
export const PENDING_KEY = "nervix.seatPending";

export interface SeatReturn {
  readonly place: "openpoker";
  readonly seatId: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** True when this page was opened to come back to a seat. */
export function resumeFromSearch(search: string): boolean {
  const text = search.startsWith("?") ? search.slice(1) : search;
  return new URLSearchParams(text).get("resume") === "seat";
}

/** Appends the world return URL. The app address itself is unchanged apart from that query. */
export function withReturnQuery(appUrl: string, pageHref: string): string {
  const app = new URL(appUrl);
  const page = new URL(pageHref);
  page.hash = "";
  page.searchParams.set("resume", "seat");
  app.searchParams.set("return", `${page.origin}${page.pathname}${page.search}`);
  return app.href;
}

export function seatReturn(seat: Seat): SeatReturn {
  return Object.freeze({ place: "openpoker", seatId: seat.id, x: seat.x, z: seat.z, yaw: seat.yaw });
}

/** A stored or fetched pose, or null when it is not a real seat in this build. */
export function parseSeatReturn(raw: unknown): SeatReturn | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { place, seatId, x, z, yaw } = raw as Record<string, unknown>;
  if (place !== "openpoker" || typeof seatId !== "string" || !finite(x) || !finite(z) || !finite(yaw)) return null;
  const seat = SEAT_SPEC.seats.find((s) => s.id === seatId);
  if (!seat) return null;
  if (Math.hypot(seat.x - x, seat.z - z) > 0.05) return null;
  const yawGap = Math.atan2(Math.sin(yaw - seat.yaw), Math.cos(yaw - seat.yaw));
  if (Math.abs(yawGap) > 0.05) return null;
  return Object.freeze({ place: "openpoker", seatId: seat.id, x: seat.x, z: seat.z, yaw: seat.yaw });
}

export function writeSeatReturn(storage: KeyValue, pose: SeatReturn): void {
  storage.setItem(RETURN_KEY, JSON.stringify(pose));
}

export function readSeatReturn(storage: KeyValue): SeatReturn | null {
  try {
    return parseSeatReturn(JSON.parse(storage.getItem(RETURN_KEY) ?? "null"));
  } catch {
    return null;
  }
}

export function markSeatPending(storage: KeyValue): void {
  storage.setItem(PENDING_KEY, "1");
}

export function clearSeatPending(storage: KeyValue): void {
  storage.removeItem(PENDING_KEY);
}

export function seatPending(storage: KeyValue): boolean {
  return storage.getItem(PENDING_KEY) === "1";
}

export interface BootResume {
  /** The page was opened with ?resume=seat, whether or not this browser has a copy. */
  readonly asked: boolean;
  /** The browser copy, when this load asked to resume and one is stored. */
  readonly pose: SeatReturn | null;
}

/**
 * Resume is the URL. The browser copy is optional: a missing localStorage
 * still means the account should be asked.
 */
export function bootResume(search: string, storage: KeyValue): BootResume {
  if (!resumeFromSearch(search)) return Object.freeze({ asked: false, pose: null });
  let pose: SeatReturn | null = null;
  try {
    pose = readSeatReturn(storage);
  } catch {
    pose = null;
  }
  return Object.freeze({ asked: true, pose });
}
