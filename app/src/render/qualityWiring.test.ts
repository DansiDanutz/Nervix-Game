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
