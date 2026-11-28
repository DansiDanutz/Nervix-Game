/**
 * Surface detail over the Cycles bake (bakedDetail.ts) as a TSL MeshBasicNodeMaterial for WebGPU,
 * the node twin of bakedDetailShader.ts. The bake stays the lighting: the colour node is
 * albedo x lightmap, modulated by relief (normal map against the sun, darker grooves), world-space
 * macro variation and, on glazed ceramics, a sun highlight plus a sky fresnel rim. No runtime light
 * is evaluated, so the material keeps lightMap empty and does the lightmap product itself.
 */
import * as THREE from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import {
  cameraViewMatrix, clamp, dot, floor, fract, luminance, materialColor, max, mix, normalMap, normalViewGeometry, faceDirection, normalize, positionViewDirection, positionWorld, pow, sin,
  smoothstep, texture, vec2, vec3, vec4,
} from "three/tsl";
import { GLAZE, MACRO_PERIODS, RELIEF_MAX, RELIEF_MIN, SUNLIT_HIGH, SUNLIT_LOW, type SurfaceDetail } from "../../scene/bakedDetail";
import type { Tsl } from "./agxNode";

export interface DetailSharedLike {
  uDetailSun: { value: THREE.Vector3 };
  uDetailSunColor: { value: THREE.Color };
  uDetailSky: { value: THREE.Color };
}

const MACRO_OFFSET = 17;

const hash3 = (p: Tsl): Tsl => fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453));

function noise3(p: Tsl): Tsl {
  const i: Tsl = floor(p);
  const f0: Tsl = fract(p);
  const u: Tsl = f0.mul(f0).mul(f0.mul(-2).add(3));
  const h = (x: number, y: number, z: number): Tsl => hash3(i.add(vec3(x, y, z)));
  return mix(mix(mix(h(0, 0, 0), h(1, 0, 0), u.x), mix(h(0, 1, 0), h(1, 1, 0), u.x), u.y), mix(mix(h(0, 0, 1), h(1, 0, 1), u.x), mix(h(0, 1, 1), h(1, 1, 1), u.x), u.y), u.z);
}

const vec3Of = (v: THREE.Vector3 | THREE.Color): Tsl => ("isColor" in v ? vec3(v.r, v.g, v.b) : vec3(v.x, v.y, v.z));

/**
 * A detailed copy of a lightmapped MeshBasicMaterial (the material is not mutated), or the material
 * itself when the detail has nothing to add.
 */
export function bakedDetailNodeMaterial(
  source: THREE.MeshBasicMaterial,
  detail: SurfaceDetail,
  shared: DetailSharedLike,
  normalTex: THREE.Texture | null,
  normalScale: THREE.Vector2 | null,
): THREE.Material {
  const relief = !!normalTex && (detail.relief > 0 || detail.cavity > 0);
  const macro = detail.macro > 0;
  const glaze = detail.glaze > 0;
  const lightMap = source.lightMap;
  if (!(relief || macro || glaze) || !lightMap) return source;

  const texel: Tsl = texture(lightMap).rgb;
  const level: Tsl = luminance(texel).mul(source.lightMapIntensity / Math.PI);
  const sunlit: Tsl = smoothstep(SUNLIT_LOW, SUNLIT_HIGH, level);
  const n: Tsl = normalize(normalViewGeometry).mul(faceDirection);
  const l: Tsl = normalize(cameraViewMatrix.mul(vec4(vec3Of(shared.uDetailSun.value), 0)).xyz);
  const scale = normalScale ?? new THREE.Vector2(1, 1);
  const p: Tsl = relief && normalTex ? normalize(normalMap(texture(normalTex), vec2(scale.x, scale.y))) : n;

  let factor: Tsl = vec3(1);
  if (relief) {
    const sunTerm: Tsl = sunlit.mul(detail.relief).mul(max(dot(p, l), 0).sub(max(dot(n, l), 0)));
    const groove: Tsl = clamp(dot(p, n), 0, 1).oneMinus().mul(detail.cavity);
    factor = factor.mul(clamp(sunTerm.add(1).sub(groove), RELIEF_MIN, RELIEF_MAX));
  }
  if (macro) {
    const m: Tsl = noise3(positionWorld.div(MACRO_PERIODS[0])).mul(0.6).add(noise3(positionWorld.div(MACRO_PERIODS[1]).add(MACRO_OFFSET)).mul(0.4));
    const v: Tsl = m.sub(0.5).mul(2 * detail.macro);
    // Warmer where lighter, cooler where darker, like weathered sandstone.
    factor = factor.mul(vec3(v.mul(1.1).add(1), v.add(1), v.mul(0.8).add(1)));
  }
  const albedo: Tsl = materialColor;
  let rgb: Tsl = albedo.rgb.mul(texel.mul(source.lightMapIntensity / Math.PI)).mul(factor);
  if (glaze) {
    const view: Tsl = positionViewDirection;
    const h: Tsl = normalize(l.add(view));
    const spec: Tsl = pow(max(dot(p, h), 0), GLAZE.shininess).mul(GLAZE.highlight).mul(sunlit);
    const rim: Tsl = pow(max(dot(p, view), 0).oneMinus(), 5).mul(GLAZE.rim);
    const sheen: Tsl = vec3Of(shared.uDetailSunColor.value).mul(spec).add(vec3Of(shared.uDetailSky.value).mul(rim).mul(max(level, 0.35)));
    rgb = rgb.add(sheen.mul(detail.glaze));
  }

  const m = new MeshBasicNodeMaterial({
    name: source.name,
    color: source.color.clone(),
    map: source.map,
    alphaMap: source.alphaMap,
    transparent: source.transparent,
    opacity: source.opacity,
    alphaTest: source.alphaTest,
    side: source.side,
    vertexColors: source.vertexColors,
  });
  m.colorNode = vec4(rgb, albedo.a);
  m.userData = { ...source.userData, bakedDetail: true };
  return m;
}
