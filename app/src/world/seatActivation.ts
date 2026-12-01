/**
 * What activating a target does, and the side effects of sitting down. Pure:
 * App.tsx passes the effects in, so the order is unit-tested.
 */
import type { Seat } from "./seats.ts";
import type { Target } from "./targets.ts";

export type Activation = "none" | "sit" | "go";

/** Nothing is on offer while seated (locked); a seat sits, every other target is a door. */
export function activationOf(t: Target | null, locked: boolean): Activation {
  if (!t || locked) return "none";
  return t.kind === "seat" ? "sit" : "go";
}

export const SEAT_ACTION_LABEL = "Take a seat";
export const DOOR_ACTION_LABEL = "Enter";

/** The touch pad's action button says what E would do. */
export const actionLabelOf = (t: Target | null): string => (t?.kind === "seat" ? SEAT_ACTION_LABEL : DOOR_ACTION_LABEL);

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
