// Run from app/: node --test src/render/webgpu/ssrComposite.test.ts
// Regression for the black, red and flickering fountain pool on WebGPU Ultra (2026-11 walk report).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(`./${rel}`, import.meta.url), "utf8");

test("SSR is added to the beauty pass, never alpha-blended with its hit distance", () => {
  const src = read("postPipeline.ts");
  // three 0.187 SSRNode writes the hit distance (metres) into alpha: NormalBlending with it
  // extrapolates base + d * (reflection - base), clamping to black or blowing out to red.
  assert.doesNotMatch(src, /blendColor\(\s*lit\s*,\s*reflections\s*\)/);
  assert.match(src, /lit = vec4\(lit\.rgb\.add\(reflections\.rgb\), lit\.a\)/);
});

test("the pool writes its own depth, so SSR traces from the water surface, not the basin floor", () => {
  const src = read("waterNodes.ts");
  const pool = src.slice(src.indexOf("function poolMaterial"), src.indexOf("function streamMaterial"));
  assert.match(pool, /transparent: true, depthWrite: true/);
});
