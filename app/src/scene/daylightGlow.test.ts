// Run from app/: node --test src/scene/daylightGlow.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { arrivalRig } from "./arrivalLighting.ts";
import { DAYLIGHT_GLOW_CAP, glowStrength } from "./daylightGlow.ts";
import { bloomThreshold } from "./postFx.ts";

type GlbMaterial = { name: string; emissiveFactor?: number[]; extensions?: { KHR_materials_emissive_strength?: { emissiveStrength: number } } };
const slice = (file: string) => readFileSync(new URL(`../../public/slice/${file}`, import.meta.url));
/** The materials in the shipped square: a GLB's first chunk is its JSON. */
function shippedMaterials(): GlbMaterial[] {
  const glb = slice("nervix_arrival_square.glb");
  return JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12))).materials;
}

test("by day no lamp or lit window of the shipped square is bright enough to bloom", () => {
  const { sun, hemisphere } = arrivalRig(JSON.parse(slice("manifest.json").toString("utf8")).runtime_layout.plaza.lighting);
  const threshold = bloomThreshold(sun.intensity, hemisphere.intensity);
  const materials = shippedMaterials();
  for (const name of Object.keys(DAYLIGHT_GLOW_CAP)) {
    const m = materials.find((x) => x.name === name);
    assert.ok(m?.emissiveFactor, `${name} is in the square`);
    const [r, g, b] = m.emissiveFactor;
    const strength = glowStrength(name, m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1, "golden");
    const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) * strength;
    assert.ok(luminance < threshold, `${name} at ${luminance.toFixed(3)} blooms from ${threshold}`);
  }
});

test("by day lamps and lit windows are capped, so their bloom does not haze over the buildings", () => {
  assert.equal(glowStrength("ar_lantern_glow", 7.5, "golden"), DAYLIGHT_GLOW_CAP.ar_lantern_glow);
  assert.equal(glowStrength("ar_window_glow", 2.98, "golden"), DAYLIGHT_GLOW_CAP.ar_window_glow);
});

test("a weaker export is never brightened, and other materials are untouched", () => {
  assert.equal(glowStrength("ar_lantern_glow", 2, "golden"), 2);
  assert.equal(glowStrength("ar_flower_magenta", 1, "golden"), 1);
});

test("Festival Night keeps the export's own glow", () => {
  assert.equal(glowStrength("ar_lantern_glow", 7.5, "night"), 7.5);
});
