// Run: node --test app/src/world3d/characterRim.test.ts (Node type stripping; three core only)
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { BOUNCE_COLOR, BOUNCE_INTENSITY, RIM_BRIGHT_SCALE, RIM_CACHE_KEY, RIM_COLOR, RIM_INTENSITY, RIM_POWER, rimAlbedoScale, rimEnabled, rimFragment, withRimShader } from "./characterRim.ts";

test("the rim and bounce are warm golden-hour tones with balanced intensity", () => {
  assert.ok(RIM_COLOR.r >= RIM_COLOR.g && RIM_COLOR.g >= RIM_COLOR.b, "warm: red >= green >= blue");
  assert.ok(RIM_COLOR.b > 0.5, "cream-gold, not neon orange");
  assert.ok(RIM_INTENSITY >= 0.12 && RIM_INTENSITY <= 0.30, `intensity ${RIM_INTENSITY} gives clear golden-hour separation without glowing`);
  assert.ok(RIM_POWER >= 2.5 && RIM_POWER <= 4.5, `power ${RIM_POWER} keeps a smooth sculpted wrap`);
  assert.ok(BOUNCE_COLOR.r >= BOUNCE_COLOR.g && BOUNCE_COLOR.g >= BOUNCE_COLOR.b, "warm sandstone bounce");
  assert.ok(BOUNCE_INTENSITY >= 0.08 && BOUNCE_INTENSITY <= 0.22, "gentle albedo-tinted shadow lift");
  assert.ok(Object.isFrozen(RIM_COLOR) && Object.isFrozen(BOUNCE_COLOR));
});

test("the rim scales with inverse albedo luminance: full on black, RIM_BRIGHT_SCALE on white, monotonic between", () => {
  assert.equal(rimAlbedoScale({ r: 0, g: 0, b: 0 }), 1);
  assert.ok(Math.abs(rimAlbedoScale({ r: 1, g: 1, b: 1 }) - RIM_BRIGHT_SCALE) < 1e-9);
  assert.ok(RIM_BRIGHT_SCALE > 0 && RIM_BRIGHT_SCALE < 0.6);
  let prev = 2;
  for (let v = 0; v <= 1.0001; v += 0.1) {
    const scale = rimAlbedoScale({ r: v, g: v, b: v });
    assert.ok(scale < prev, `scale did not fall at albedo ${v}`);
    prev = scale;
  }
  assert.ok(rimAlbedoScale({ r: 0, g: 1, b: 0 }) < rimAlbedoScale({ r: 0, g: 0, b: 1 }), "green weighs more than blue");
  assert.equal(rimAlbedoScale({ r: 4, g: 4, b: 4 }), RIM_BRIGHT_SCALE, "clamped above white");
  assert.ok(RIM_INTENSITY * rimAlbedoScale({ r: 0.8, g: 0.75, b: 0.65 }) < 0.15, "a pale tunic gets a restrained rim");
});

test("the rim draws on Medium and above, never on Low", () => {
  assert.equal(rimEnabled("low"), false);
  for (const tier of ["medium", "high", "ultra"] as const) assert.equal(rimEnabled(tier), true);
});

test("the rim is added to the emissive of three's standard fragment shader", () => {
  const out = rimFragment(THREE.ShaderLib.physical.fragmentShader);
  assert.match(out, /uniform vec3 uRimColor;/);
  assert.match(out, /totalEmissiveRadiance \+= uRimColor/);
  assert.match(out, /uniform float uRimBrightScale;/);
  assert.match(out, /dot\(diffuseColor\.rgb, vec3\(0\.2126, 0\.7152, 0\.0722\)\)/);
  assert.ok(out.indexOf("totalEmissiveRadiance += uRimColor") > out.indexOf("#include <normal_fragment_begin>"), "after the view normal exists");
  assert.throws(() => rimFragment("void main() {}"), /missing/);
});

test("withRimShader patches a copy and never the shared source material", () => {
  const source = new THREE.MeshStandardMaterial({ name: "k1_tunic", color: 0x884422 });
  const rim = withRimShader(source);
  assert.notEqual(rim, source);
  assert.equal(rim.name, "k1_tunic", "the rim copy keeps the GLB material name that colour lookups use");
  assert.equal(rim.color.getHex(), 0x884422);
  assert.equal(rim.customProgramCacheKey(), RIM_CACHE_KEY);
  assert.equal(rim.userData.characterRim, true);
  assert.equal(source.customProgramCacheKey(), new THREE.MeshStandardMaterial().customProgramCacheKey());
  assert.equal(source.userData.characterRim, undefined);

  const shader = { uniforms: {}, fragmentShader: THREE.ShaderLib.physical.fragmentShader, vertexShader: "" } as unknown as THREE.WebGLProgramParametersWithUniforms;
  rim.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  const uniforms = shader.uniforms as Record<string, { value: unknown }>;
  assert.equal(uniforms.uRimIntensity.value, RIM_INTENSITY);
  assert.equal(uniforms.uRimPower.value, RIM_POWER);
  assert.equal(uniforms.uRimBrightScale.value, RIM_BRIGHT_SCALE);
  assert.match(shader.fragmentShader, /pow\(1\.0 - rimFacing, uRimPower\)/);
  rim.dispose();
  source.dispose();
});
