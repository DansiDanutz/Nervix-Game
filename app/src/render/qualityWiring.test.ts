// Run from app/: node --test src/render/qualityWiring.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("the canvas renderer comes from the backend-picking factory", () => {
  assert.match(read("scene/SceneView.tsx"), /gl=\{createRenderer\}/);
  assert.match(read("render/createRenderer.ts"), /dataset\.backend = backend/);
});

test("the governor publishes the tier on the canvas for tests", () => {
  assert.match(read("render/QualityGovernor.tsx"), /dataset\.quality = quality\.tier/);
});

test("GLSL-only materials are never built for the WebGPU renderer", () => {
  const materials = read("scene/arrivalMaterials.ts");
  assert.match(materials, /nodes \? nodeKit\(\)\.waterNodeMaterial/);
  assert.match(materials, /if \(!nodes\) return withBakedDetail/);
  assert.match(read("scene/ArrivalSquare.tsx"), /isNodeRenderer\(gl\) \? nodeKit\(\)\.skyNodeMaterial/);
  assert.match(read("scene/ArrivalAmbientOcclusion.tsx"), /if \(isNodeRenderer\(gl\)\) return <WebGpuPost/);
});

test("the quality override reaches storage only through the guarded model", () => {
  for (const rel of ["render/qualityStore.ts", "ui/GraphicsQuality.tsx"]) {
    assert.doesNotMatch(read(rel), /localStorage\.(getItem|setItem)/, rel);
  }
  assert.match(read("ui/ControlSettings.tsx"), /<GraphicsQuality \/>/);
});

test("a remounted governor (new place) never raises the guard the store already lowered", () => {
  const governor = read("render/QualityGovernor.tsx");
  assert.match(governor, /lowestTier\(/);
  assert.doesNotMatch(governor, /tier: detected \}/);
  assert.match(read("render/qualityStore.ts"), /setGuard\(guard: QualityTier\) \{\s*const next = lowestTier\(state\.guard, guard\)/);
});

test("the WebGPU renderer keeps R3F's MSAA default for places drawn without the post pipeline", () => {
  assert.doesNotMatch(read("render/createRenderer.ts"), /antialias: false/);
  assert.match(read("render/createRenderer.ts"), /antialias: defaults\.antialias/);
});

test("the sky dome follows the tier's far plane from props, not the un-notified camera.far", () => {
  const square = read("scene/ArrivalSquare.tsx");
  assert.doesNotMatch(square, /s\.camera as THREE\.PerspectiveCamera\)\.far/);
  assert.match(read("scene/SceneView.tsx"), /<ArrivalLighting lighting=\{plaza\.lighting\} far=\{/);
});
