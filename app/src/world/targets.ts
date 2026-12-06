/** What the player can interact with from where they stand (the place hint text: placeLabel.ts). */
import type { HouseDoor } from "../scene/HouseDoors";
import { near, type Anchor, type Place, type SliceLayout } from "../scene/slice";
import { nearCasinoEntrance } from "../player/groundHeight";
import { VENUE_LABEL } from "./place";
import { nearestFreeSeat, SEAT_SPEC, type Seat } from "./seats";
import { MARKET_ROOM, nearestFreeMarketSeat, type MarketSeat } from "./marketRoom";

export type Target =
  | { kind: "venue"; label: string }
  | { kind: "house"; door: HouseDoor; label: string }
  | { kind: "exit"; label: string }
  | { kind: "seat"; seat: Seat; label: string }
  /** A seat at the Market Corner on the square, facing its big screen (world/marketRoom.ts). */
  | { kind: "market-seat"; seat: MarketSeat; label: string };

export const POKER_TABLE_LABEL = "Poker table";
export const MARKET_SEAT_LABEL = "Market Corner";
const NO_SEATS_TAKEN: ReadonlySet<string> = new Set();

/** The open merchant doors per place, labelled from the world directory (useWorldDirectory). */
export interface OpenDoors {
  readonly plazaDoors: readonly HouseDoor[];
  readonly salonDoors: readonly HouseDoor[];
}

const ROOM_EXIT: Anchor = Object.freeze({ x: 0, z: 4.3 });
const ROOM_BACK_EXIT: Anchor = Object.freeze({ x: 0, z: -4.0 });
const SALON_DOOR_REACH = 2.4;
const PLAZA_DOOR_REACH = 2.8;

const doorAnchor = (d: HouseDoor): Anchor => ({ x: d.position[0], z: d.position[2] });

function houseTargetNear(doors: readonly HouseDoor[], x: number, z: number, reach: number): Target | null {
  const door = doors.find((d) => near(doorAnchor(d), x, z, reach));
  return door ? { kind: "house", door, label: door.label } : null;
}

/**
 * `occupied` holds the seats another player sits on (casino and Market Corner ids are distinct):
 * a taken seat is never offered.
 */
export function targetAt(
  place: Place, layout: SliceLayout | null, x: number, z: number, doors: OpenDoors, occupied: ReadonlySet<string> = NO_SEATS_TAKEN,
): Target | null {
  if (place.kind === "house") {
    return near(ROOM_EXIT, x, z, 2.2) || near(ROOM_BACK_EXIT, x, z, 2.2) ? { kind: "exit", label: "Plaza" } : null;
  }
  if (!layout) return null;
  if (place.kind === "venue") {
    const house = houseTargetNear(doors.salonDoors, x, z, SALON_DOOR_REACH);
    if (house) return house;
    const seat = nearestFreeSeat(SEAT_SPEC, x, z, occupied);
    if (seat) return { kind: "seat", seat, label: POKER_TABLE_LABEL };
    if (near(layout.salon.exit, x, z)) return { kind: "exit", label: "Plaza" };
    return null;
  }
  if (nearCasinoEntrance(layout.facadeDoor, x, z)) return { kind: "venue", label: VENUE_LABEL };
  const house = houseTargetNear(doors.plazaDoors, x, z, PLAZA_DOOR_REACH);
  if (house || !layout.plaza) return house;
  // The Market Corner is drawn on the arrival square (scene/MarketScreen.tsx): its seats are offered there only.
  const seat = nearestFreeMarketSeat(MARKET_ROOM, x, z, occupied);
  return seat ? { kind: "market-seat", seat, label: MARKET_SEAT_LABEL } : null;
}

/** The place a target leads to, given where the player is now. A seat keeps the player where they are. */
export function destinationOf(t: Target, current: Place): Place {
  if (t.kind === "seat" || t.kind === "market-seat") return current;
  if (t.kind === "venue") return { kind: "venue", id: "openpoker" };
  if (t.kind === "house") return { kind: "house", door: t.door, from: current.kind === "venue" ? "openpoker" : "plaza" };
  return { kind: "plaza" };
}
