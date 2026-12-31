/**
 * Which way each corner material is drawn, by the name Blender gave it.
 * No runtime imports: unit-tested with Node type stripping.
 */
import type { SurfaceDetail } from "../scene/bakedDetail";

export type SurfaceKind = "baked" | "metal" | "pool" | "stream" | "foam" | "lamp" | "as exported";

const PREFIX = /^corner_game_/;
const BY_NAME: Readonly<Record<string, SurfaceKind>> = Object.freeze({ pool: "pool", stream: "stream", foam: "foam", glow: "lamp" });

const short = (name: string) => name.replace(PREFIX, "").replace(/\.\d+$/, "");

export function surfaceKind(name: string, metal: boolean, hasLight: boolean): SurfaceKind {
  const known = BY_NAME[short(name)];
  if (known) return known;
  if (metal) return "metal";
  return hasLight ? "baked" : "as exported";
}

/** Fine relief the light picture is too coarse to hold, and a glaze on pottery. */
const GRAIN: SurfaceDetail = Object.freeze({ relief: 0.5, cavity: 0.3, macro: 0, glaze: 0 });
const CLOTH: SurfaceDetail = Object.freeze({ relief: 0.4, cavity: 0.2, macro: 0, glaze: 0 });
const GLAZED: SurfaceDetail = Object.freeze({ relief: 0, cavity: 0, macro: 0, glaze: 0.6 });
const DETAIL: Readonly<Record<string, SurfaceDetail>> = Object.freeze({
  stone: GRAIN, plaster: GRAIN, roof: GRAIN, fan_paving: GRAIN, canvas: CLOTH, glaze: GLAZED,
});

export const bakedSurface = (name: string): SurfaceDetail | null => DETAIL[short(name)] ?? null;
