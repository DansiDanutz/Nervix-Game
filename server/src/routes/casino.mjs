/**
 * The OpenPlayers casino: the hostess's chip check (GET /casino/entry), one player
 * per poker seat, and the seat the table app returns the player to.
 * Identity is the session. A body userId is ignored. Seat coordinates come from
 * the contract, never from the request.
 */

import { CASINO_ENTRY_DEFAULTS, decideCasinoEntry } from "../casino-entry.mjs";
import { createSeatHolds, returnPoseForSeat, returnView, seatById, SeatError } from "../casino-seats.mjs";
import { AccessError } from "../entitlement.mjs";
import { clientKey, createClientLimiter } from "../client-limiter.mjs";
import { resolveUser } from "./guards.mjs";

/** Sitting, standing and the heartbeat that keeps a hold fresh. */
export const CASINO_SEAT_RATE = Object.freeze({ burst: 30, perSecond: 2 });
/** Saving the return seat. */
export const CASINO_RETURN_RATE = Object.freeze({ burst: 10, perSecond: 1 });

const signedOut = () => new AccessError("sign in to take a seat", "unauthorized");

function seatIdOf(body) {
  const id = body && typeof body === "object" ? body.seatId : undefined;
  if (typeof id !== "string" || !seatById(id)) throw new SeatError("unknown_seat", "unknown seat");
  return id;
}

/** Per-client budget: the hostess asks once each time a player walks up to the desk. */
export const CASINO_ENTRY_RATE = Object.freeze({ burst: 10, perSecond: 1 });

export function createCasinoRoutes(ctx) {
  const now = ctx?.clock?.now ?? Date.now;
  const limit = createClientLimiter(CASINO_ENTRY_RATE, now, "too many reception checks, retry shortly");
  const seatLimit = createClientLimiter(CASINO_SEAT_RATE, now, "too many seat requests, retry shortly");
  const returnLimit = createClientLimiter(CASINO_RETURN_RATE, now, "too many return saves, retry shortly");
  const config = ctx?.casinoEntryConfig ?? CASINO_ENTRY_DEFAULTS;
  const holds = ctx?.seatHolds ?? createSeatHolds(now);
  const store = ctx?.db?.store;
  return {
    "GET /casino/entry": async (_body, params) => {
      limit(clientKey(params));
      return decideCasinoEntry(await resolveUser(ctx, params), config);
    },

    "GET /casino/seats": async () => ({ seats: holds.list() }),

    "POST /casino/seats/claim": async (body, params) => {
      seatLimit(clientKey(params));
      const user = await resolveUser(ctx, params);
      if (!user) throw signedOut();
      const entry = decideCasinoEntry(user, config);
      if (!entry.admitted) {
        holds.release(user.id);
        throw new SeatError("not_admitted", "check in at reception before taking a seat");
      }
      const seatId = seatIdOf(body);
      const held = holds.claim(user.id, seatId);
      if (!held) throw new SeatError("seat_taken", "that seat is taken");
      return { seatId: held };
    },

    "POST /casino/seats/release": async (_body, params) => {
      seatLimit(clientKey(params));
      const user = await resolveUser(ctx, params);
      if (!user) throw signedOut();
      holds.release(user.id);
      return { released: true };
    },

    "GET /me/return": async (_body, params) => {
      const user = await resolveUser(ctx, params);
      if (!user || !store?.getReturnPoint) return { return: null };
      return { return: returnView(await store.getReturnPoint(user.id)) };
    },

    "PUT /me/return": async (body, params) => {
      returnLimit(clientKey(params));
      const user = await resolveUser(ctx, params);
      if (!user) throw signedOut();
      const pose = returnPoseForSeat(seatIdOf(body));
      const saved = await store.saveReturnPoint(user.id, pose);
      if (!saved) throw signedOut();
      return { return: returnView(saved) };
    },
  };
}
