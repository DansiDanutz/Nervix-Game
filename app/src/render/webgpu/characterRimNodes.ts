/**
 * The character rim light (world3d/characterRim.ts) for WebGPU: a MeshStandardNodeMaterial copy of
 * a body material whose emissive node adds a view fresnel rim, scaled down on light albedo, the node twin of withRimShader.
 * Skinning is untouched (the renderer skins any node material on a SkinnedMesh). The source
 * material is not modified; the caller owns and disposes the copy.
 */
import type * as THREE from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { clamp, diffuseColor, dot, materialEmissive, normalView, positionViewDirection, pow, vec3 } from "three/tsl";
import { BOUNCE_COLOR, BOUNCE_INTENSITY, RIM_BRIGHT_SCALE, RIM_COLOR, RIM_INTENSITY, RIM_LUMA, RIM_POWER } from "../../world3d/characterRim";
import type { Tsl } from "./agxNode";

export function characterRimNodeMaterial(source: THREE.MeshStandardMaterial): THREE.Material {
  const copy = source.clone();
  const m = new MeshStandardNodeMaterial();
  // The same per-key copy three's NodeLibrary uses to convert a classic material.
  for (const key of Object.keys(copy)) (m as unknown as Record<string, unknown>)[key] = (copy as unknown as Record<string, unknown>)[key];
  m.name = source.name;
  m.userData = { ...source.userData, characterRim: true };
  const facing: Tsl = clamp(dot(normalView, positionViewDirection), 0, 1);
  const albedo: Tsl = (diffuseColor as Tsl).rgb;
  const luma: Tsl = clamp(dot(albedo, vec3(RIM_LUMA.r, RIM_LUMA.g, RIM_LUMA.b)), 0, 1);
  const albedoScale: Tsl = luma.mul(RIM_BRIGHT_SCALE - 1).add(1);
  const bounce: Tsl = albedo.mul(vec3(BOUNCE_COLOR.r, BOUNCE_COLOR.g, BOUNCE_COLOR.b)).mul(BOUNCE_INTENSITY);
  const rim: Tsl = vec3(RIM_COLOR.r, RIM_COLOR.g, RIM_COLOR.b).mul(pow(facing.oneMinus(), RIM_POWER).mul(albedoScale).mul(RIM_INTENSITY));
  m.emissiveNode = (materialEmissive as Tsl).add(bounce).add(rim);
  return m;
}
