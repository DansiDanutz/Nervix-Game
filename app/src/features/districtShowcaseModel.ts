/**
 * Pure model for the District Showcase ("Open Shops on Fountain Square"):
 * ranks live open merchant houses by distance from the player, computes compass
 * bearings, filters by search query, and resolves the merchant-onboarding CTA.
 *
 * No runtime imports: unit-tested with Node type stripping.
 */
import type { BoardDoor } from "../world/noticeBoard";

export interface ShowcaseRow {
  readonly id: string;
  readonly name: string;
  readonly distanceM: number;
  readonly bearing: string;
  readonly summary: string;
}

export interface ShowcaseCta {
  readonly label: string;
  readonly hint: string;
  readonly targetPanel: "deed" | "account";
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

/** 8-point compass bearing from player (x, z) to door (dx, dz) in runtime coordinates (+x east, -z north). */
export function compassBearing(dx: number, dz: number): string {
  const angleRad = Math.atan2(dx, -dz);
  const deg = ((angleRad * 180) / Math.PI + 360) % 360;
  return COMPASS[Math.round(deg / 45) % 8];
}

/** Build nearest-first showcase rows for live open merchant doors on the square. */
export function buildShowcaseRows(
  doors: readonly BoardDoor[],
  playerPos: Readonly<{ x: number; z: number }>,
  query = "",
): readonly ShowcaseRow[] {
  const q = query.trim().toLowerCase();
  const rows: ShowcaseRow[] = [];
  for (const door of doors) {
    const name = door.label.trim();
    if (!name) continue;
    if (q && !name.toLowerCase().includes(q) && !door.id.toLowerCase().includes(q)) continue;
    const dx = door.position[0] - playerPos.x;
    const dz = door.position[2] - playerPos.z;
    const distanceM = Math.max(0, Math.round(Math.hypot(dx, dz)));
    const bearing = compassBearing(dx, dz);
    const summary = distanceM <= 2 ? "Right beside you" : `${distanceM} m ${bearing}`;
    rows.push({ id: door.id, name, distanceM, bearing, summary });
  }
  rows.sort((a, b) => a.distanceM - b.distanceM || a.name.localeCompare(b.name));
  return Object.freeze(rows);
}

/** Clear conversion CTA turning visitors into merchants via the existing Deed / Auth flow. */
export function showcaseCta(signedIn: boolean): ShowcaseCta {
  if (signedIn) {
    return {
      label: "Claim a plot & build your shop",
      hint: "Accept payments directly with NervixPay on Fountain Square.",
      targetPanel: "deed",
    };
  }
  return {
    label: "Sign in to open your own shop",
    hint: "Own a storefront in this open-source district and earn via NervixPay.",
    targetPanel: "account",
  };
}
