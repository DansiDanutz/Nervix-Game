/** The round square's files, by section and by detail. DEV only: they live in the repo's assets, outside app/. */
import lightText from "../../../assets/models/square/light.json?raw";
import backdropText from "../../../assets/textures/square/backdrop.json?raw";
import type { Detail } from "./squareDetail";

export type Section = "ground" | "heart" | "north" | "houses" | "casino_front";

const MODELS = import.meta.glob<string>("../../../assets/models/square/*.{glb,webp}", { query: "?url", import: "default", eager: true });
const PICTURES = import.meta.glob<string>("../../../assets/textures/corner/{,light/}*.{jpg,png,webp}", { query: "?url", import: "default", eager: true });
const BACKDROP = import.meta.glob<string>("../../../assets/textures/square/*.webp", { query: "?url", import: "default", eager: true });

function found(files: Record<string, string>, end: string): string {
  const key = Object.keys(files).find((k) => k.endsWith(end));
  if (!key) throw new Error(`round square: ${end} is missing; run blender/scripts/square_export.py`);
  return files[key];
}

const suffix = (detail: Detail) => (detail === "light" ? "_light" : "");
export const modelUrl = (name: Section | "casino", detail: Detail) => found(MODELS, `/square/${name}${suffix(detail)}.glb`);
export const lightUrl = (name: Section, detail: Detail) => found(MODELS, `/square/${name}${suffix(detail)}.webp`);
export const backdropUrl = (name: "sky_first" | "sky" | "hills", detail: Detail = "full") => found(BACKDROP, `/square/${name}${suffix(detail)}.webp`);
/** How much brighter than its file each painting is. */
export const BACKDROP_LIGHT = Object.freeze(JSON.parse(backdropText) as { sky: number; hills: number });
export const lightScale = (name: Section): number => (JSON.parse(lightText) as Record<Section, number>)[name];

/** Pictures by the material name Blender gave them; everything not named here is a colour with the soft mottle. */
const PICTURE_OF: Readonly<Record<string, string>> = Object.freeze({
  stone: "wall", plaster: "plaster", roof: "roof", canvas: "canvas", fan_paving: "paving", paving: "floor", bougainvillea: "bougainvillea", olive_branch: "olive",
});
const RELIEF = new Set(["wall", "plaster", "roof", "canvas", "paving"]);
export const CUTOUTS: ReadonlySet<string> = new Set(["bougainvillea", "olive"]);
const NAMES = Object.freeze(["mottle", ...Object.values(PICTURE_OF)]);

export const pictureOf = (material: string) => PICTURE_OF[material.replace(/^corner_game_/, "").replace(/\.\d+$/, "")] ?? "mottle";

/** File of every shared picture: small WebP copies without relief for the light square. */
export function pictureUrls(detail: Detail): Record<string, string> {
  if (detail === "light") return Object.fromEntries(NAMES.map((n) => [n, found(PICTURES, `/light/${n}.webp`)]));
  const colour = NAMES.map((n) => [n, found(PICTURES, `/corner/${n}.${CUTOUTS.has(n) ? "png" : "jpg"}`)]);
  const relief = [...RELIEF].map((n) => [`${n}_normal`, found(PICTURES, `/corner/${n}_normal.jpg`)]);
  return Object.fromEntries([...colour, ...relief]);
}
