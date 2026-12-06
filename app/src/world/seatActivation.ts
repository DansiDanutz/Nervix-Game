/**
 * What activating a target does, and the side effects of sitting down. Pure:
 * App.tsx passes the effects in, so the order is unit-tested.
 */
import type { Seat } from "./seats.ts";
import type { MarketSeat } from "./marketRoom.ts";
import type { Target } from "./targets.ts";

export type Activation = "none" | "sit" | "go";

const isSeat = (t: Target | null): boolean => t?.kind === "seat" || t?.kind === "market-seat";

/** Nothing is on offer while seated (locked); a seat (poker or Market Corner) sits, every other target is a door. */
export function activationOf(t: Target | null, locked: boolean): Activation {
  if (!t || locked) return "none";
  return isSeat(t) ? "sit" : "go";
}

export const SEAT_ACTION_LABEL = "Take a seat";
export const DOOR_ACTION_LABEL = "Enter";

/** The touch pad's action button says what E would do. */
export const actionLabelOf = (t: Target | null): string => (isSeat(t) ? SEAT_ACTION_LABEL : DOOR_ACTION_LABEL);

export interface SitEffects {
  /** Opens the app window: first, while the click or key gesture still allows a popup. */
  readonly sit: (seat: Seat) => void;
  readonly teleport: (seat: Seat) => void;
  /** Presence: other players must see this player on the chair, so the seat counts as taken. */
  readonly sendMove: (x: number, z: number) => void;
}

export function sitDown(seat: Seat, fx: SitEffects): void {
  fx.sit(seat);
  fx.teleport(seat);
  fx.sendMove(seat.x, seat.z);
}

export interface MarketSitEffects {
  /** Onto the seat, turned to face the screen. */
  readonly teleport: (seat: MarketSeat) => void;
  /** Presence: other players see this player on the seat, so it counts as taken. */
  readonly sendMove: (x: number, z: number) => void;
  /** Seated: walking and looking locked, the avatar lowered (world/useMarketSeat.ts). */
  readonly seat: (seat: MarketSeat) => void;
}

/** Sitting at the Market Corner: no app window and no chip check, so nothing has to happen inside the gesture first. */
export function sitAtMarket(seat: MarketSeat, fx: MarketSitEffects): void {
  fx.teleport(seat);
  fx.sendMove(seat.x, seat.z);
  fx.seat(seat);
}
