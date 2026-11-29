// Run from app/: node --test src/render/textureAnisotropy.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { IMAGE_TEXTURE_SLOTS, TEXTURE_ANISOTROPY, anisotropyLevel, anisotropyStats, rendererMaxAnisotropy, sharpenTextures, type AnisotropyRenderer, type TextureHost } from "./textureAnisotropy.ts";

type FakeTexture = { isTexture: true; anisotropy: number; version: number; needsUpdate?: boolean };
const tex = (anisotropy = 1): FakeTexture => ({ isTexture: true, anisotropy, version: 0 });
const mesh = (material: unknown, children: TextureHost[] = []): TextureHost => ({ isMesh: true, material, children } as unknown as TextureHost);
const group = (children: TextureHost[]): TextureHost => ({ children } as unknown as TextureHost);

test("the shared level is 16, clamped to the renderer's maximum", () => {
  assert.equal(TEXTURE_ANISOTROPY, 16);
  assert.equal(anisotropyLevel(16), 16);
  assert.equal(anisotropyLevel(32), 16);
  assert.equal(anisotropyLevel(8), 8);
  assert.equal(anisotropyLevel(0), 1, "no anisotropic filtering available still means plain filtering");
  assert.equal(anisotropyLevel(Number.NaN), 1);
});

test("the renderer maximum comes from WebGL capabilities or the common (WebGPU) renderer", () => {
  const webgl: AnisotropyRenderer = { capabilities: { getMaxAnisotropy: () => 8 } };
  const webgpu: AnisotropyRenderer = { getMaxAnisotropy: () => 16 };
  assert.equal(rendererMaxAnisotropy(webgl), 8);
  assert.equal(rendererMaxAnisotropy(webgpu), 16);
  assert.equal(rendererMaxAnisotropy({}), 1, "unknown renderer: no anisotropy rather than a guess");
});

test("every image slot of every material in the tree is raised once, shared textures counted once", () => {
  const shared = tex();
  const slots = Object.fromEntries(IMAGE_TEXTURE_SLOTS.map((slot) => [slot, tex()]));
  const a = { ...slots, emissiveMap: shared };
  const b = { map: shared, lightMap: tex(4) };
  const root = group([mesh(a), group([mesh([b, { map: null }])])]);
  const changed = sharpenTextures(root, 16);
  assert.equal(changed, IMAGE_TEXTURE_SLOTS.length - 1 + 1 + 1, "every slot of a (emissiveMap is the shared one), plus b's lightMap; shared counted once");
  for (const slot of IMAGE_TEXTURE_SLOTS) assert.equal((a as Record<string, FakeTexture>)[slot].anisotropy, 16, slot);
  assert.equal(slots.emissiveMap.anisotropy, 1, "a replaced texture is not reached");
  assert.equal(b.lightMap.anisotropy, 16);
  assert.equal(shared.anisotropy, 16);
  assert.equal(shared.needsUpdate, true, "a changed sampler is re-uploaded");
});

test("idempotent, and never lowers a texture that already filters more", () => {
  const high = tex(16);
  const low = tex(2);
  const root = mesh({ map: high, normalMap: low });
  assert.equal(sharpenTextures(root, 8), 1);
  assert.equal(high.anisotropy, 16);
  assert.equal(low.anisotropy, 8);
  assert.equal(sharpenTextures(root, 8), 0, "second pass changes nothing");
  assert.equal(high.needsUpdate, undefined, "an unchanged texture is not re-uploaded");
});

test("lightmaps and roughness are covered (the ground is seen at grazing angles)", () => {
  for (const slot of ["map", "normalMap", "roughnessMap", "metalnessMap", "lightMap", "aoMap", "emissiveMap"]) {
    assert.ok(IMAGE_TEXTURE_SLOTS.includes(slot as (typeof IMAGE_TEXTURE_SLOTS)[number]), slot);
  }
});

test("anisotropyStats reports the live sampler state of every distinct image texture (E2E probe)", () => {
  const shared = tex(16);
  const root = group([mesh({ map: shared, lightMap: tex(4) }), mesh([{ normalMap: shared }, { map: null }])]);
  assert.deepEqual(anisotropyStats(root), { textures: 2, min: 4, max: 16 });
  sharpenTextures(root, 16);
  assert.deepEqual(anisotropyStats(root), { textures: 2, min: 16, max: 16 });
  assert.deepEqual(anisotropyStats(group([])), { textures: 0, min: null, max: null }, "nothing loaded is not a pass");
});
