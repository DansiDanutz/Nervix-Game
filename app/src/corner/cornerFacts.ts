/**
 * What Blender wrote about the corner look test (assets/models/nervix_corner.json, written by
 * blender/scripts/corner_export.py): the baked light's scale, the afternoon sun, where a player may
 * walk. DEV only; nothing in the production build reads it.
 *
 * No runtime imports: unit-tested with Node type stripping.
 */
import type { Box } from "../player/cameraRig";

export type Triple = readonly [number, number, number];

export interface CornerObstacle extends Box {
  /** Walls: these also stop the camera. */
  tall?: boolean;
}

/** An oval raised floor (metres). */
export interface CornerFloor {
  x: number;
  z: number;
  rx: number;
  rz: number;
  y: number;
}

export interface CornerFacts {
  /** Texel x scale is the light a surface receives (the contract of scene/bakedLighting.ts). */
  light: { scale: number; encoding: "srgb" };
  exposure: number;
  fountain: { x: number; z: number };
  /** Linear colour and Blender strength (W/m2, the same number three's directional light takes). */
  sun: { toward: Triple; colour: Triple; strength: number };
  /** Linear sky radiance. */
  sky: { horizon: Triple; zenith: Triple };
  bounds: Box;
  obstacles: CornerObstacle[];
  floors: CornerFloor[];
}

/** The in-game camera of the corner's evidence pictures: over the shoulder of a player standing here. */
export const CORNER_SPAWN = Object.freeze({ x: -0.1, z: 14.62, yaw: 0 });

export const cornerRequested = (search: string) => new URLSearchParams(search).get("view") === "corner";

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isTriple = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(isNumber);
const isBox = (v: unknown) => {
  const b = v as Box | undefined;
  return !!b && [b.minX, b.maxX, b.minZ, b.maxZ].every(isNumber) && b.minX < b.maxX && b.minZ < b.maxZ;
};

/** Parses and checks the file; a wrong one is refused rather than drawn wrongly. */
export function parseCornerFacts(text: string): CornerFacts {
  const f = JSON.parse(text) as CornerFacts;
  const checks: Record<string, boolean> = {
    light: isNumber(f.light?.scale) && f.light.scale > 0 && f.light.encoding === "srgb",
    exposure: isNumber(f.exposure) && f.exposure > 0,
    fountain: isNumber(f.fountain?.x) && isNumber(f.fountain?.z),
    sun: isTriple(f.sun?.toward) && isTriple(f.sun?.colour) && isNumber(f.sun?.strength),
    sky: isTriple(f.sky?.horizon) && isTriple(f.sky?.zenith),
    bounds: isBox(f.bounds),
    obstacles: Array.isArray(f.obstacles) && f.obstacles.every(isBox),
    floors: Array.isArray(f.floors) && f.floors.every((o) => [o.x, o.z, o.rx, o.rz, o.y].every(isNumber)),
  };
  const wrong = Object.keys(checks).filter((k) => !checks[k]);
  if (wrong.length) throw new Error(`corner facts: bad or missing ${wrong.join(", ")}`);
  return f;
}

/** Height of the floor under (x, z): a raised floor, or 0 on the paving. */
export function floorAt(floors: readonly CornerFloor[], x: number, z: number): number {
  const under = floors.filter((f) => ((x - f.x) / f.rx) ** 2 + ((z - f.z) / f.rz) ** 2 <= 1).map((f) => f.y);
  return Math.max(0, ...under);
}

export const tallObstacles = (facts: CornerFacts): Box[] => facts.obstacles.filter((o) => o.tall);
