/**
 * The round square's walkable first version (DEV only, ?view=square): what blender/scripts/square_plan.py
 * wrote about it, and the live slice manifest with those places put in. The result goes through the
 * game's own manifest parser, so doors, shops, quests and arrival run on the real code.
 *
 * No runtime imports: unit-tested with Node type stripping.
 */
import type { Box } from "../player/cameraRig";
import type { WalkerPlan } from "../scene/plazaWalkers";

export interface SquareFloor { x: number; z: number; rx: number; rz: number; y: number }
interface Spot { x: number; z: number; yaw: number }

export interface SquareFacts {
  /** Which casino stands there: the new front after A06, or today's (blender/scripts/square_plan.py, CASINO). */
  casino: "casino_front" | "casino";
  spawn: Spot;
  fountain: { x: number; z: number; radius: number; top_y: number };
  bounds: Box;
  /** Where the approved corner's own origin stands; every model of the square is in that frame. */
  corner: { x: number; z: number };
  test_builder_door: Spot;
  plots: { id: string; door: number[]; outward: number[]; yaw: number }[];
  obstacles: (Box & { top_y: number })[];
  floors: SquareFloor[];
  /** Ground areas of the landmarks whose objects are merged away in the export. */
  seals: Record<string, Box>;
}

export const squareRequested = (search: string) => new URLSearchParams(search).get("view") === "square";

type Json = Record<string, unknown>;

/** The live manifest with the square's places; every other field stays the live one. */
export function squareManifest(live: unknown, facts: SquareFacts): unknown {
  const manifest = live as Json;
  const layout = manifest.runtime_layout as Json;
  const { spawn, fountain, bounds, test_builder_door, plots, obstacles } = facts;
  return {
    ...manifest,
    runtime_layout: { ...layout, plaza: { ...(layout.plaza as Json), spawn, fountain, bounds, test_builder_door, obstacles }, plots },
  };
}

/** Height of the raised floor under (x, z), or 0. */
export function raisedFloor(floors: readonly SquareFloor[], x: number, z: number): number {
  return floors.reduce((top, f) => (((x - f.x) / f.rx) ** 2 + ((z - f.z) / f.rz) ** 2 <= 1 ? Math.max(top, f.y) : top), 0);
}

/** Where each of today's walkers goes; a walker not named here stays where the live square has them. */
const PATHS: Readonly<Record<string, Pick<WalkerPlan, "path"> & { yaw?: number }>> = Object.freeze({
  fountain_arc: { path: [[-4.4, 9], [-3.6, 12], [-3.8, 15], [-5.2, 18], [-7.6, 20.2]] },
  street_north: { path: [[-2.5, 24.3], [1.1, 20], [2.7, 14.6], [2.3, 9.2]] },
  street_south: { path: [[-27, 13], [-25, 21], [-19, 27]] },
  talk_a: { path: [[-1.6, 4.2]] },
  talk_b: { path: [[-0.9, 4.75]] },
  town_guide: { path: [[-7.2, 33.2]], yaw: Math.PI },
});

export const placeWalker = (plan: WalkerPlan): WalkerPlan => (PATHS[plan.id] ? Object.freeze({ ...plan, ...PATHS[plan.id] }) : plan);
