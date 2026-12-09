/**
 * The OpenPlayers casino reception (server/src/routes/casino.mjs): GET
 * /casino/entry answers whether the session user holds enough OpenPlayers
 * chips to go past the desk. Chips are play money and the server's adapter is
 * a labelled demo. The body is external data: anything malformed or
 * self-contradicting parses to null, which the desk treats as "can't check",
 * never as admission. No runtime imports: unit-tested with Node type stripping.
 */
import type { Call } from "./http";
import { parseSeatReturn, type SeatReturn } from "../../world/returnPoint.ts";

export type CasinoEntryStatus = "admitted" | "short" | "sign_in";

export interface CasinoEntry {
  readonly status: CasinoEntryStatus;
  /** null when no one is signed in. */
  readonly chips: number | null;
  readonly minimum: number;
  readonly demo: boolean;
}

const chipCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** Admission must agree with itself: an "admitted" answer below the minimum is refused here too. */
function consistent(status: unknown, admitted: unknown, chips: unknown, minimum: number): status is CasinoEntryStatus {
  if (status === "sign_in") return admitted === false && chips === null;
  if (!chipCount(chips)) return false;
  if (status === "admitted") return admitted === true && chips >= minimum;
  if (status === "short") return admitted === false && chips < minimum;
  return false;
}

export function parseCasinoEntry(body: unknown): CasinoEntry | null {
  if (typeof body !== "object" || body === null) return null;
  const { status, admitted, chips, minimum, demo } = body as Record<string, unknown>;
  if (!chipCount(minimum) || !consistent(status, admitted, chips, minimum)) return null;
  return Object.freeze({ status, chips: chips as number | null, minimum, demo: demo !== false });
}

const seatId = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9_]{1,40}$/.test(v);

/** Seat ids the server says are taken. Anything else in the body is dropped. */
export function parseSeatList(body: unknown): readonly string[] {
  if (typeof body !== "object" || body === null) return Object.freeze([]);
  const seats = (body as { seats?: unknown }).seats;
  if (!Array.isArray(seats)) return Object.freeze([]);
  return Object.freeze(seats.filter(seatId));
}

export function parseReturnPoint(body: unknown): SeatReturn | null {
  if (typeof body !== "object" || body === null) return null;
  return parseSeatReturn((body as { return?: unknown }).return);
}

export const casinoEndpoints = (call: Call) => ({
  casinoEntry: async (): Promise<CasinoEntry | null> => parseCasinoEntry(await call<unknown>("/casino/entry")),
  casinoSeats: async (): Promise<readonly string[]> => parseSeatList(await call<unknown>("/casino/seats")),
  claimSeat: (seatId: string) => call<{ seatId: string }>("/casino/seats/claim", { seatId }),
  releaseSeat: () => call<{ released: boolean }>("/casino/seats/release", {}),
  myReturn: async (): Promise<SeatReturn | null> => parseReturnPoint(await call<unknown>("/me/return")),
  saveReturn: (id: string) => call<{ return: SeatReturn | null }>("/me/return", { seatId: id }, "PUT"),
});
