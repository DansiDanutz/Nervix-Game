// Run from app/: node --test src/render/backend.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { backendOverride, isSoftwareGpu, pickBackend } from "./backend.ts";

const APPLE = { vendor: "apple", architecture: "metal-3", description: "", isFallbackAdapter: false };

test("a hardware WebGPU adapter picks WebGPU", () => {
  assert.equal(pickBackend({ hasNavigatorGpu: true, adapter: APPLE, override: null }), "webgpu");
});

test("no navigator.gpu or no adapter falls back to WebGL", () => {
  assert.equal(pickBackend({ hasNavigatorGpu: false, adapter: null, override: null }), "webgl");
  assert.equal(pickBackend({ hasNavigatorGpu: true, adapter: null, override: null }), "webgl");
});

test("a fallback or software adapter (SwiftShader) keeps WebGL", () => {
  assert.equal(pickBackend({ hasNavigatorGpu: true, adapter: { ...APPLE, isFallbackAdapter: true }, override: null }), "webgl");
  assert.equal(pickBackend({ hasNavigatorGpu: true, adapter: { vendor: "google", architecture: "swiftshader", description: "SwiftShader", isFallbackAdapter: false }, override: null }), "webgl");
});

test("an explicit webgl override always wins; a webgpu override still needs an adapter", () => {
  assert.equal(pickBackend({ hasNavigatorGpu: true, adapter: APPLE, override: "webgl" }), "webgl");
  assert.equal(pickBackend({ hasNavigatorGpu: false, adapter: null, override: "webgpu" }), "webgl");
  assert.equal(pickBackend({ hasNavigatorGpu: true, adapter: { ...APPLE, isFallbackAdapter: true }, override: "webgpu" }), "webgpu");
});

test("software detection reads vendor, architecture and description", () => {
  assert.equal(isSoftwareGpu(APPLE), false);
  assert.equal(isSoftwareGpu({ vendor: "", architecture: "", description: "llvmpipe (LLVM 15)", isFallbackAdapter: false }), true);
  assert.equal(isSoftwareGpu(null), true);
});

test("the ?renderer= query parses to an override, anything else is null", () => {
  assert.equal(backendOverride("?renderer=webgl"), "webgl");
  assert.equal(backendOverride("?x=1&renderer=webgpu"), "webgpu");
  assert.equal(backendOverride("?renderer=vulkan"), null);
  assert.equal(backendOverride(""), null);
});
