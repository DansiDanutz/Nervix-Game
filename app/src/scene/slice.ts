/**
 * First playable slice: plaza → OpenPoker → the salon merchant house → plaza,
 * plus the independent merchant house on the plaza.
 *
 * Geometry anchors (door positions, salon spawn, obstacles, the arrival square)
 * come from the Blender export manifest (/slice/manifest.json). Merchant
 * identity never comes from here: houses carry only a propertyId and load their
 * owner at runtime.
 *
 * No runtime imports: this module is unit-tested with Node type stripping.
 */
import type { Box } from "../player/cameraRig";
import type { HouseDoor } from "./HouseDoors";
import type { ToneMappingName } from "./postFx";
import type { AgxLook } from "./agxLook";
import type { SlicePlot } from "../world/houseDirectory";

export interface Anchor {
  x: number;
  z: number;
  yaw?: number;
}

export interface SalonLightPoint {
  x: number;
  y: number;
  z: number;
}

export interface PlazaLighting {
  background: string;
  fog: { color: string; near: number; far: number };
  /** Runtime frame (x, y, z), y up. */
  sun: { position: [number, number, number]; color: string; intensity: number };
  hemisphere: { sky: string; ground: string; intensity: number };
  /** Optional Blender world gradient stops (lighting.sky_gradient); the client defaults the zenith. */
  skyGradient?: { horizon: string; mid?: string; zenith: string };
  /** Optional low bounce light opposite the sun (lighting.fill); the client has a default. */
  fill?: { color: string; intensity: number };
  /**
   * Optional view transform the bake was graded under (lighting.view: {tone_mapping, exposure, look}).
   * Absent fields fall back to the client default (ACES; AgX implies Blender's Punchy look, see postFx.ts).
   */
  view?: { toneMapping?: ToneMappingName; exposure?: number; look?: AgxLook };
}

/** Blender arrival square (A01): one GLB in the district frame, fountain at the origin. */
export interface PlazaLayout {
  /** File name inside the district asset folder (DEFAULT_SLICE_BASE for the default district). */
  glb: string;
  spawn: Anchor;
  fountain: { x: number; z: number; radius: number; topY: number };
  bounds: Box;
  obstacles: Box[];
  /** Plaza-side threshold of the plaza merchant house door; stepping back = +sin(yaw), +cos(yaw). */
  testBuilderDoor: Required<Anchor>;
  /** District chunks the arrival square supersedes; never drawn together with it. */
  replacesChunks: string[];
  lighting: PlazaLighting;
  /** Raised oval floors (m), such as a cafe terrace. Only the DEV round square has any (square/). */
  floors?: readonly { x: number; z: number; rx: number; rz: number; y: number }[];
  /** This plaza's own models hold the casino front and `floors` its steps, so the live ones are left out; both doors stay. */
  ownCasino?: boolean;
}

export interface SliceLayout {
  /** Plaza-side threshold of the OpenPoker doors and the yaw that faces them. */
  facadeDoor: Anchor;
  salon: {
    spawn: Anchor;
    exit: Anchor;
    openplayersDoor: Anchor;
    bounds: Box;
    obstacles: Box[];
    /** Where the receptionist stands behind the desk (absent in manifests before the round-3 reception). */
    reception?: Anchor;
    /** Threshold of the inner spade doors that lead on to the poker hall. */
    innerDoors?: Anchor;
    /** Reception chandelier bulbs, salon-local runtime (x, y, z), y up; [] when not exported. */
    chandeliers: readonly SalonLightPoint[];
  };
  /** Present only once the Blender arrival square is exported. */
  plaza?: PlazaLayout;
  /** B2 door plots (runtime_layout.plots[]); absent in manifests that predate B2. */
  plots?: readonly SlicePlot[];
  source: string;
}

export type Place =
  | { kind: "plaza" }
  | { kind: "venue"; id: "openpoker" }
  | { kind: "house"; door: HouseDoor; from: "plaza" | "openpoker" };

/**
 * The independent plaza merchant house stays on the plaza, untouched by the slice.
 * This is the legacy free-standing door; with the arrival square its position
 * comes from the manifest (see testBuilderDoor). The label is a placeholder:
 * the world directory (useWorldDirectory) replaces it with the merchant name.
 */
export const FALLBACK_DOOR_LABEL = "Merchant house";

export const TEST_BUILDER_DOOR: HouseDoor = {
  id: "bld_test", propertyId: "prop_test", owner: "usr_test", label: FALLBACK_DOOR_LABEL,
  position: [6, 0, 4], colour: "#2f6f6a", trim: "#b5486b",
};

/** The plaza merchant door for this layout: the Blender house's threshold when the arrival square exists. */
export function testBuilderDoor(layout: SliceLayout | null): HouseDoor {
  const d = layout?.plaza?.testBuilderDoor;
  if (!d) return TEST_BUILDER_DOOR;
  return { ...TEST_BUILDER_DOOR, position: [d.x, 0, d.z], yaw: d.yaw };
}

/** The salon merchant house is reached from inside OpenPoker; its identity and label load from the server. */
export function openplayersDoor(layout: SliceLayout): HouseDoor {
  return {
    id: "bld_openplayers", propertyId: "prop_openplayers", owner: "usr_openplayers", label: FALLBACK_DOOR_LABEL,
    position: [layout.salon.openplayersDoor.x, 0, layout.salon.openplayersDoor.z], colour: "#5b3a5e", trim: "#c9a441",
  };
}

/**
 * Arrival: on the east street (district street_ew, runtime x 13..22), outside
 * Fountain Square, facing west toward the fountain at the origin. yaw π/2 puts
 * the camera on +x looking along -x.
 */
export const STREET_SPAWN: Anchor = { x: 19, z: 0.6, yaw: Math.PI / 2 };

/** Where a fresh player arrives: the Blender camera study's spawn when exported. */
export function streetSpawn(layout: SliceLayout | null, fallback: Anchor = STREET_SPAWN): Anchor {
  return layout?.plaza?.spawn ?? fallback;
}

export const DOOR_REACH = 2.4;
const STEP_BACK = 2.6;

export function near(a: Anchor, x: number, z: number, reach = DOOR_REACH) {
  return Math.hypot(a.x - x, a.z - z) < reach;
}

/** Step back from a door threshold along its facing direction (away from the door). */
export function stepBack(a: Anchor, back = STEP_BACK): Anchor {
  const yaw = a.yaw ?? 0;
  return { x: a.x + Math.sin(yaw) * back, z: a.z + Math.cos(yaw) * back, yaw };
}

/** Where a place-change puts the player. Exiting the salon house returns to the plaza at OpenPoker. */
export function arrival(next: Place, prev: Place, layout: SliceLayout): Anchor {
  if (next.kind === "venue") return layout.salon.spawn;
  if (next.kind === "house") return { x: 0, z: 3.2, yaw: 0 };
  // Any plaza house (the fallback plaza door or a manifest plot door): back out of its own threshold.
  if (prev.kind === "house" && prev.from === "plaza") {
    const [x, , z] = prev.door.position;
    return prev.door.yaw === undefined ? { x, z: z + 2.8, yaw: 0 } : stepBack({ x, z, yaw: prev.door.yaw });
  }
  return stepBack(layout.facadeDoor);
}

/* ------------------------------------------------------------------ parsing */

interface SliceManifest {
  schema_version: number;
  district?: unknown;
  runtime_layout?: {
    facade_door: Anchor;
    salon: {
      spawn: Anchor; exit: Anchor; openplayers_door: Anchor; bounds: Box; obstacles: Box[];
      reception?: unknown; inner_doors?: unknown; chandeliers?: unknown;
    };
    plaza?: unknown;
    plots?: unknown;
  };
}

type Obj = Record<string, unknown>;

const HEX = /^#[0-9a-f]{6}$/i;
const GLB_NAME = /^[\w.-]+\.glb$/;

class ManifestError extends Error {}

/** Field readers that throw a ManifestError naming the offending path. */
function reader(base: string) {
  const fail = (path: string, problem: string): never => {
    throw new ManifestError(`${base}.${path} ${problem}`);
  };
  const obj = (v: unknown, path: string): Obj =>
    v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : fail(path, "must be an object");
  const num = (v: unknown, path: string): number =>
    typeof v === "number" && Number.isFinite(v) ? v : fail(path, "must be a finite number");
  const hex = (v: unknown, path: string): string =>
    typeof v === "string" && HEX.test(v) ? v : fail(path, 'must be a "#rrggbb" colour');
  const box = (v: unknown, path: string): Box => {
    const o = obj(v, path);
    const b = { minX: num(o.minX, `${path}.minX`), maxX: num(o.maxX, `${path}.maxX`), minZ: num(o.minZ, `${path}.minZ`), maxZ: num(o.maxZ, `${path}.maxZ`) };
    if (b.minX > b.maxX || b.minZ > b.maxZ) fail(path, "has min greater than max");
    return b;
  };
  const anchor = (v: unknown, path: string): Required<Anchor> => {
    const o = obj(v, path);
    return { x: num(o.x, `${path}.x`), z: num(o.z, `${path}.z`), yaw: num(o.yaw, `${path}.yaw`) };
  };
  /** A collision box with an optional top_y (m): the camera boom passes over boxes lower than the ray. */
  const obstacle = (v: unknown, path: string): Box => {
    const b = box(v, path);
    const top = (v as Obj).top_y;
    if (top === undefined) return b;
    const topY = num(top, `${path}.top_y`);
    return topY > 0 ? { ...b, topY } : fail(`${path}.top_y`, "must be > 0");
  };
  return { fail, obj, num, hex, box, anchor, obstacle };
}

function inside(b: Box, x: number, z: number) {
  return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
}

const TONE_MAPPINGS: readonly ToneMappingName[] = ["aces", "agx", "neutral"];
const MAX_EXPOSURE = 8;
/** Mirrors AGX_LOOKS in agxLook.ts (kept local: this module has no runtime imports). */
const AGX_LOOKS: readonly AgxLook[] = ["none", "punchy"];

function parseView(v: Obj, r: ReturnType<typeof reader>): NonNullable<PlazaLighting["view"]> {
  const tm = v.tone_mapping;
  if (tm !== undefined && !TONE_MAPPINGS.includes(tm as ToneMappingName)) r.fail("lighting.view.tone_mapping", `must be one of ${TONE_MAPPINGS.join(", ")}`);
  let exposure: number | undefined;
  if (v.exposure !== undefined) {
    exposure = r.num(v.exposure, "lighting.view.exposure");
    if (exposure <= 0 || exposure > MAX_EXPOSURE) r.fail("lighting.view.exposure", `must be in (0, ${MAX_EXPOSURE}]`);
  }
  const look = v.look;
  if (look !== undefined && !AGX_LOOKS.includes(look as AgxLook)) r.fail("lighting.view.look", `must be one of ${AGX_LOOKS.join(", ")}`);
  return {
    ...(tm !== undefined && { toneMapping: tm as ToneMappingName }),
    ...(exposure !== undefined && { exposure }),
    ...(look !== undefined && { look: look as AgxLook }),
  };
}

function parseLighting(v: unknown, r: ReturnType<typeof reader>): PlazaLighting {
  const l = r.obj(v, "lighting");
  const fog = r.obj(l.fog, "lighting.fog");
  const sun = r.obj(l.sun, "lighting.sun");
  const hemi = r.obj(l.hemisphere, "lighting.hemisphere");
  const pos = Array.isArray(sun.position) && sun.position.length === 3 ? sun.position : r.fail("lighting.sun.position", "must be [x, y, z]");
  const near = r.num(fog.near, "lighting.fog.near");
  const far = r.num(fog.far, "lighting.fog.far");
  if (near < 0 || far <= near) r.fail("lighting.fog", "needs 0 <= near < far");
  const nonNegative = (x: unknown, path: string) => {
    const n = r.num(x, path);
    return n >= 0 ? n : r.fail(path, "must be >= 0");
  };
  const gradient = l.sky_gradient === undefined ? undefined : r.obj(l.sky_gradient, "lighting.sky_gradient");
  const fill = l.fill === undefined ? undefined : r.obj(l.fill, "lighting.fill");
  const view = l.view === undefined ? undefined : parseView(r.obj(l.view, "lighting.view"), r);
  return {
    ...(view && { view }),
    ...(gradient && {
      skyGradient: {
        horizon: r.hex(gradient.horizon, "lighting.sky_gradient.horizon"),
        ...(gradient.mid !== undefined && { mid: r.hex(gradient.mid, "lighting.sky_gradient.mid") }),
        zenith: r.hex(gradient.zenith, "lighting.sky_gradient.zenith"),
      },
    }),
    ...(fill && {
      fill: { color: r.hex(fill.color, "lighting.fill.color"), intensity: nonNegative(fill.intensity, "lighting.fill.intensity") },
    }),
    background: r.hex(l.background, "lighting.background"),
    fog: { color: r.hex(fog.color, "lighting.fog.color"), near, far },
    sun: {
      position: [r.num(pos[0], "lighting.sun.position[0]"), r.num(pos[1], "lighting.sun.position[1]"), r.num(pos[2], "lighting.sun.position[2]")],
      color: r.hex(sun.color, "lighting.sun.color"),
      intensity: nonNegative(sun.intensity, "lighting.sun.intensity"),
    },
    hemisphere: {
      sky: r.hex(hemi.sky, "lighting.hemisphere.sky"),
      ground: r.hex(hemi.ground, "lighting.hemisphere.ground"),
      intensity: nonNegative(hemi.intensity, "lighting.hemisphere.intensity"),
    },
  };
}

/** runtime_layout.plaza: absent = undefined (App shows the missing-arrival error); malformed = readable error. */
export function parsePlaza(raw: unknown, source: string): PlazaLayout | undefined {
  if (raw === undefined || raw === null) return undefined;
  const r = reader(`slice manifest ${source}: runtime_layout.plaza`);
  const p = r.obj(raw, "(root)");
  const glb = typeof p.glb === "string" && GLB_NAME.test(p.glb) ? p.glb : r.fail("glb", "must be a .glb file name inside the district asset folder");
  const spawn = r.anchor(p.spawn, "spawn");
  const f = r.obj(p.fountain, "fountain");
  const fountain = { x: r.num(f.x, "fountain.x"), z: r.num(f.z, "fountain.z"), radius: r.num(f.radius, "fountain.radius"), topY: r.num(f.top_y, "fountain.top_y") };
  if (fountain.radius <= 0) r.fail("fountain.radius", "must be > 0");
  if (fountain.topY <= 0) r.fail("fountain.top_y", "must be > 0");
  const bounds = r.box(p.bounds, "bounds");
  if (!Array.isArray(p.obstacles)) r.fail("obstacles", "must be an array");
  const obstacles = (p.obstacles as unknown[]).map((o, i) => r.obstacle(o, `obstacles[${i}]`));
  if (!inside(bounds, spawn.x, spawn.z)) r.fail("spawn", "is outside bounds");
  if (obstacles.some((o) => inside(o, spawn.x, spawn.z))) r.fail("spawn", "is inside an obstacle");
  const testBuilderDoor = r.anchor(p.test_builder_door, "test_builder_door");
  const chunks = p.replaces_chunks;
  if (!Array.isArray(chunks) || chunks.some((c) => typeof c !== "string" || c.length === 0)) {
    r.fail("replaces_chunks", "must be an array of chunk ids");
  }
  return {
    glb,
    spawn,
    fountain,
    bounds,
    obstacles,
    testBuilderDoor,
    replacesChunks: [...(chunks as string[])],
    lighting: parseLighting(p.lighting, r),
  };
}

const PLOT_ID = /^[\w-]{1,64}$/;
const SIZE_CLASSES: readonly string[] = ["small", "medium", "large"];
const UNIT_TOLERANCE = 1e-3;

function parsePlot(v: unknown, i: number, r: ReturnType<typeof reader>, seen: ReadonlySet<string>, plaza: PlazaLayout | undefined): SlicePlot {
  const at = `plots[${i}]`;
  const p = r.obj(v, at);
  const id = typeof p.id === "string" && PLOT_ID.test(p.id) ? p.id : r.fail(`${at}.id`, "must be a plot id ([A-Za-z0-9_-], 1-64 chars)");
  if (seen.has(id)) r.fail(`${at}.id`, `duplicates ${id}`);
  const district = typeof p.district === "string" && p.district.length > 0 ? p.district : r.fail(`${at}.district`, "must be a non-empty string");
  const sizeClass = SIZE_CLASSES.includes(p.sizeClass as string) ? (p.sizeClass as string) : r.fail(`${at}.sizeClass`, `must be one of ${SIZE_CLASSES.join(", ")}`);
  const door = Array.isArray(p.door) && p.door.length === 3 ? p.door : r.fail(`${at}.door`, "must be [x, y, z]");
  const [x, , z] = door.map((n, k) => r.num(n, `${at}.door[${k}]`));
  const out = Array.isArray(p.outward) && p.outward.length === 2 ? p.outward : r.fail(`${at}.outward`, "must be [x, z]");
  const [ox, oz] = out.map((n, k) => r.num(n, `${at}.outward[${k}]`));
  if (Math.abs(Math.hypot(ox, oz) - 1) > UNIT_TOLERANCE) r.fail(`${at}.outward`, "must be a unit vector");
  const yaw = r.num(p.yaw, `${at}.yaw`);
  if (p.built !== undefined && typeof p.built !== "boolean") r.fail(`${at}.built`, "must be a boolean");
  if (plaza && !inside(plaza.bounds, x, z)) r.fail(`${at}.door`, "is outside the plaza bounds");
  if (plaza?.obstacles.some((o) => inside(o, x, z))) r.fail(`${at}.door`, "is inside an obstacle");
  // B2 exports door empties on facades Blender already modelled; only built: false marks an empty lot.
  const built = p.built !== false;
  return Object.freeze({ id, district, sizeClass, door: Object.freeze({ x, z, yaw }), outward: Object.freeze({ x: ox, z: oz }), built });
}

/** runtime_layout.plots: absent = undefined (pre-B2); malformed = readable error. Doors are checked against the plaza. */
export function parsePlots(raw: unknown, source: string, plaza: PlazaLayout | undefined): readonly SlicePlot[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  const r = reader(`slice manifest ${source}: runtime_layout`);
  if (!Array.isArray(raw)) r.fail("plots", "must be an array");
  const plots = (raw as unknown[]).reduce<readonly SlicePlot[]>((acc, v, i) => [...acc, parsePlot(v, i, r, new Set(acc.map((p) => p.id)), plaza)], []);
  return Object.freeze(plots);
}

export const SLICE_SCHEMA_VERSION = 1;

/** schema_version must be the one this app reads; the district id is checked only when one is expected. */
function checkManifestHeader(m: SliceManifest, source: string, expectedDistrict?: string): void {
  if (m.schema_version !== SLICE_SCHEMA_VERSION) {
    throw new Error(`slice manifest ${source} has schema_version ${String(m.schema_version)}; this app reads schema_version ${SLICE_SCHEMA_VERSION} only`);
  }
  if (expectedDistrict === undefined || m.district === expectedDistrict) return;
  const got = typeof m.district === "string" ? m.district : "(none)";
  throw new Error(`slice manifest ${source} is for district "${got}", not "${expectedDistrict}"`);
}

/** Maximum reception chandelier lights the client draws: the interior point-light budget. */
export const MAX_SALON_CHANDELIERS = 4;

/** Optional round-3 reception fields: receptionist spot, inner spade doors and chandelier bulbs. */
export function parseSalonExtras(salon: { reception?: unknown; inner_doors?: unknown; chandeliers?: unknown }, source: string) {
  const { obj, num, fail } = reader(`slice manifest ${source}: runtime_layout.salon`);
  const point = (v: unknown, path: string): Anchor => {
    const o = obj(v, path);
    return { x: num(o.x, `${path}.x`), z: num(o.z, `${path}.z`) };
  };
  const raw = salon.chandeliers ?? [];
  if (!Array.isArray(raw)) fail("chandeliers", "must be an array");
  const list = raw as unknown[];
  if (list.length > MAX_SALON_CHANDELIERS) fail("chandeliers", `has ${list.length} lights; the interior budget is ${MAX_SALON_CHANDELIERS}`);
  const chandeliers = list.map((c, i) => {
    const o = obj(c, `chandeliers[${i}]`);
    return { x: num(o.x, `chandeliers[${i}].x`), y: num(o.y, `chandeliers[${i}].y`), z: num(o.z, `chandeliers[${i}].z`) };
  });
  return {
    chandeliers,
    ...(salon.reception !== undefined ? { reception: point(salon.reception, "reception") } : {}),
    ...(salon.inner_doors !== undefined ? { innerDoors: point(salon.inner_doors, "inner_doors") } : {}),
  };
}

/** Parses the Blender slice manifest. Throws a readable error when it is missing or incomplete. */
export function parseSliceManifest(raw: unknown, source: string, expectedDistrict?: string): SliceLayout {
  const m = raw as SliceManifest;
  const r = m?.runtime_layout;
  if (!r?.facade_door || !r.salon?.spawn || !r.salon.exit || !r.salon.openplayers_door || !r.salon.bounds) {
    throw new Error(`slice manifest ${source} has no runtime_layout; re-run the Blender slice export`);
  }
  checkManifestHeader(m, source, expectedDistrict);
  const plaza = parsePlaza(r.plaza, source);
  const plots = parsePlots(r.plots, source, plaza);
  return {
    facadeDoor: r.facade_door,
    salon: {
      spawn: r.salon.spawn,
      exit: r.salon.exit,
      openplayersDoor: r.salon.openplayers_door,
      bounds: r.salon.bounds,
      obstacles: r.salon.obstacles ?? [],
      ...parseSalonExtras(r.salon, source),
    },
    ...(plaza ? { plaza } : {}),
    ...(plots ? { plots } : {}),
    source,
  };
}

/** Asset folder of the default district (the Blender slice export). */
export const DEFAULT_SLICE_BASE = "/slice/";

/** URL of a file inside a district's asset folder; base ends with "/". */
export const districtAssetUrl = (base: string, file: string): string => `${base}${file}`;

export interface SliceSource {
  /** District asset folder, ending with "/". */
  base?: string;
  /** Expected manifest district id; unchecked when absent. */
  district?: string;
}

export async function loadSliceLayout({ base = DEFAULT_SLICE_BASE, district }: SliceSource = {}): Promise<SliceLayout> {
  const url = districtAssetUrl(base, "manifest.json");
  const res = await fetch(url);
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.includes("json")) {
    throw new Error(`OpenPoker venue not exported yet: run the Blender slice export (app/public${url} is missing).`);
  }
  return parseSliceManifest(await res.json(), url, district);
}
