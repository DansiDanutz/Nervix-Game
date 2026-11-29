/**
 * The AV2 hero kit manifest (app/public/kits/av2/manifest.json): the A13 merchant and A15 traveler
 * bodies (Hyper3D Rodin, from the Nervix reference sheets) that the local player and the near
 * merchant NPCs wear. Each hero names its GLB, its K1 stand-in preset (drawn while the GLB loads and
 * beyond the LOD distance) and the ground speed each gait clip was authored at, so playback follows
 * the stride. Validated at the boundary and frozen. No runtime imports: unit-tested with Node type
 * stripping.
 */

export interface HeroClip {
  readonly name: string;
  readonly durationS: number;
  /** Ground speed the clip was authored at, m/s (0 for idles). */
  readonly speedMps: number;
}

export interface Hero {
  readonly id: string;
  readonly label: string;
  /** File name inside the kit directory. */
  readonly glb: string;
  readonly heightM: number;
  /** K1 preset drawn while the hero GLB loads, if it fails, and beyond the LOD distance. */
  readonly k1Preset: string;
  readonly clips: readonly HeroClip[];
}

export interface HeroKit {
  /** Beyond this camera distance a hero figure is drawn as its K1 stand-in (m). */
  readonly lodDistanceM: number;
  readonly heroes: readonly Hero[];
}

type Obj = Record<string, unknown>;
const ID = /^[a-z][a-z0-9_]*$/;
/** A bare file name in the kit directory: no path, no scheme, .glb only. */
const GLB_FILE = /^[a-z0-9][a-z0-9_-]*\.glb$/i;
const GAIT_CLIPS = ["walk", "run"] as const;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function fail(path: string, rule: string): never {
  throw new Error(`av2 manifest: ${path} ${rule}`);
}

function str(v: unknown, path: string): string {
  return typeof v === "string" && v ? v : fail(path, "must be a non-empty string");
}

function num(v: unknown, path: string, positive: boolean): number {
  const ok = typeof v === "number" && Number.isFinite(v) && (positive ? v > 0 : v >= 0);
  return ok ? v : fail(path, positive ? "must be a number > 0" : "must be a number >= 0");
}

function objects(v: unknown, path: string): Obj[] {
  if (!Array.isArray(v) || v.length === 0) fail(path, "must be a non-empty array");
  return v.map((x, i) => (isObj(x) ? x : fail(`${path}[${i}]`, "must be an object")));
}

function parseClip(c: Obj, path: string): HeroClip {
  return Object.freeze({
    name: str(c.name, `${path}.name`),
    durationS: num(c.duration_s, `${path}.duration_s`, true),
    speedMps: num(c.speed_mps ?? 0, `${path}.speed_mps`, false),
  });
}

function parseHero(h: Obj, i: number): Hero {
  const path = `heroes[${i}]`;
  const id = str(h.id, `${path}.id`);
  if (!ID.test(id)) fail(`${path}.id`, "must match [a-z][a-z0-9_]*");
  const glb = str(h.glb, `${path}.glb`);
  if (!GLB_FILE.test(glb)) fail(`${path}.glb`, "must be a bare .glb file name");
  const clips = objects(h.clips, `${path}.clips`).map((c, j) => parseClip(c, `${path}.clips[${j}]`));
  const names = clips.map((c) => c.name);
  const dupClip = names.find((n, j) => names.indexOf(n) !== j);
  if (dupClip) fail(`${path}.clips`, `has a duplicate clip: ${dupClip}`);
  if (!clips.some((c) => c.name === "idle")) fail(`${path}.clips`, "must include idle");
  for (const gait of GAIT_CLIPS) {
    const clip = clips.find((c) => c.name === gait);
    if (!clip || !(clip.speedMps > 0)) fail(`${path}.clips`, `must include ${gait} with speed_mps > 0`);
  }
  return Object.freeze({
    id,
    label: str(h.label, `${path}.label`),
    glb,
    heightM: num(h.height_m, `${path}.height_m`, true),
    k1Preset: str(h.k1_preset, `${path}.k1_preset`),
    clips: Object.freeze(clips),
  });
}

export function parseHeroKit(json: unknown): HeroKit {
  if (!isObj(json)) throw new Error("av2 manifest: not an object");
  const heroes = objects(json.heroes, "heroes").map(parseHero);
  const ids = heroes.map((h) => h.id);
  const dup = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dup) fail("heroes", `has a duplicate id: ${dup}`);
  return Object.freeze({ lodDistanceM: num(json.lod_distance_m, "lod_distance_m", true), heroes: Object.freeze(heroes) });
}

/** The hero with this body id, or null (k1, unknown or inherited property names). */
export function heroById(kit: HeroKit, id: string): Hero | null {
  return kit.heroes.find((h) => h.id === id) ?? null;
}

export function isHeroBody(kit: HeroKit, id: string): boolean {
  return heroById(kit, id) !== null;
}

/** Ground speed of the hero's walk and run clips (m/s): the stride the playback rate follows. */
export function heroClipSpeeds(hero: Hero): { readonly walk: number; readonly run: number } {
  const speed = (name: string) => hero.clips.find((c) => c.name === name)?.speedMps ?? 0;
  return Object.freeze({ walk: speed("walk"), run: speed("run") });
}

/** A GLB clip length may differ from the manifest's by this much (one frame at 30 fps, s). */
const CLIP_DURATION_TOLERANCE_S = 1 / 30 + 1e-4;

/**
 * Why the loaded GLB's clips cannot drive this hero, or null when every manifest clip is there at
 * its stated length. A renamed or missing clip would leave the hero frozen in its bind pose, so the
 * caller falls back to K1 instead (and says why).
 */
export function heroClipProblem(hero: Hero, glbClips: readonly { readonly name: string; readonly duration: number }[]): string | null {
  for (const clip of hero.clips) {
    const found = glbClips.find((c) => c.name === clip.name);
    if (!found) return `${hero.id}: clip ${clip.name} is missing from ${hero.glb}`;
    if (!(Math.abs(found.duration - clip.durationS) <= CLIP_DURATION_TOLERANCE_S)) {
      return `${hero.id}: clip ${clip.name} lasts ${found.duration.toFixed(3)} s in ${hero.glb}, manifest says ${clip.durationS} s`;
    }
  }
  return null;
}

/** A hero past the LOD distance turns back into K1 only this much further out (m). */
export const HERO_LOD_HYSTERESIS_M = 2;

/** Should a figure at `distanceM` from the camera draw its hero body? Invalid distances say no (K1). */
export function heroInRange(wasHero: boolean, distanceM: number, lodDistanceM: number): boolean {
  if (!Number.isFinite(distanceM) || distanceM < 0) return false;
  return distanceM < lodDistanceM + (wasHero ? HERO_LOD_HYSTERESIS_M : 0);
}
