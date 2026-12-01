/**
 * A soft warm rim light on the local player's figure: a view fresnel term added to the emissive, so
 * the silhouette reads against the sunlit plaza the way the ref3 character lineup's rim-lit figures
 * do. It is applied only to the local player's own cloned body materials (SkinnedAvatar), on Medium
 * tier and above; shared GLTF materials are never touched.
 *
 * The rim is faint (RIM_INTENSITY) and scaled down on light albedo (rimAlbedoScale): a pale tunic
 * already reads against the plaza, so the rim only lifts the dark hair, skin and leather edges
 * instead of haloing the whole figure.
 *
 * The WebGL path patches a MeshStandardMaterial copy through onBeforeCompile (withRimShader); the
 * WebGPU path builds a MeshStandardNodeMaterial copy (render/webgpu/characterRimNodes.ts) from the
 * same constants. No runtime imports: unit-tested with Node type stripping (characterRim.test.ts).
 */
import type { MeshStandardMaterial, WebGLProgramParametersWithUniforms } from "three";
import type { QualityTier } from "../render/qualityTier";

/** Warm cream-gold (linear RGB), the late-afternoon bounce off the sandstone. */
export const RIM_COLOR = Object.freeze({ r: 1, g: 0.86, b: 0.64 });
/** Peak emissive added at a grazing silhouette edge on a black albedo. */
export const RIM_INTENSITY = 0.22;
/** Rim scale left on a white albedo; the scale falls linearly with albedo luminance from 1 at black. */
export const RIM_BRIGHT_SCALE = 0.4;
/** Rec. 709 luminance weights (linear RGB). */
export const RIM_LUMA = Object.freeze({ r: 0.2126, g: 0.7152, b: 0.0722 });
/** Fresnel exponent: soft golden-hour wrap along shoulders, hair and robes without haloing flat faces. */
export const RIM_POWER = 3.2;
/** Warm sandstone indirect bounce lifted proportionally to albedo so shaded backs keep texture and colour. */
export const BOUNCE_COLOR = Object.freeze({ r: 1, g: 0.88, b: 0.72 });
/** Indirect albedo-tinted fill strength: lifts crushed shadows without washing out fabrics or skin. */
export const BOUNCE_INTENSITY = 0.14;
/** Tiers that draw the rim (Low skips it). */
export const RIM_TIERS: ReadonlySet<QualityTier> = new Set<QualityTier>(["medium", "high", "ultra"]);

export function rimEnabled(tier: QualityTier): boolean {
  return RIM_TIERS.has(tier);
}

/** Rim multiplier for a linear albedo: 1 on black, RIM_BRIGHT_SCALE on white (the shaders' formula). */
export function rimAlbedoScale(albedo: { r: number; g: number; b: number }): number {
  const luma = Math.min(1, Math.max(0, albedo.r * RIM_LUMA.r + albedo.g * RIM_LUMA.g + albedo.b * RIM_LUMA.b));
  return 1 - (1 - RIM_BRIGHT_SCALE) * luma;
}

/** The program cache key shared by every rim-patched material. */
export const RIM_CACHE_KEY = `character-rim:${RIM_POWER}:${RIM_BRIGHT_SCALE}:${BOUNCE_INTENSITY}`;

/**
 * Fresnel rim + albedo-tinted warm bounce, after the emissive map: `normal` and `vViewPosition`
 * are view space there and `diffuseColor` already holds the mapped albedo.
 */
export const RIM_GLSL = `#include <emissivemap_fragment>
{
  float rimFacing = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
  float rimLuma = clamp(dot(diffuseColor.rgb, vec3(${RIM_LUMA.r}, ${RIM_LUMA.g}, ${RIM_LUMA.b})), 0.0, 1.0);
  float rimAlbedo = 1.0 - (1.0 - uRimBrightScale) * rimLuma;
  totalEmissiveRadiance += diffuseColor.rgb * uBounceColor * uBounceIntensity;
  totalEmissiveRadiance += uRimColor * (uRimIntensity * rimAlbedo * pow(1.0 - rimFacing, uRimPower));
}`;

const RIM_DECL = `#include <common>
uniform vec3 uRimColor;
uniform float uRimIntensity;
uniform float uRimPower;
uniform float uRimBrightScale;
uniform vec3 uBounceColor;
uniform float uBounceIntensity;`;

/** The fragment shader with the rim declared and added; throws if three's chunks moved. */
export function rimFragment(fragmentShader: string): string {
  for (const chunk of ["#include <common>", "#include <emissivemap_fragment>"]) {
    if (!fragmentShader.includes(chunk)) throw new Error(`character rim: ${chunk} missing from the fragment shader`);
  }
  return fragmentShader.replace("#include <common>", RIM_DECL).replace("#include <emissivemap_fragment>", RIM_GLSL);
}

/**
 * A copy of `source` with the rim patched in (WebGL). `source` is not modified; the caller owns and
 * disposes the copy.
 */
export function withRimShader(source: MeshStandardMaterial): MeshStandardMaterial {
  const copy = source.clone();
  copy.name = source.name;
  copy.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, {
      uRimColor: { value: { ...RIM_COLOR, isColor: true } },
      uRimIntensity: { value: RIM_INTENSITY },
      uRimPower: { value: RIM_POWER },
      uRimBrightScale: { value: RIM_BRIGHT_SCALE },
      uBounceColor: { value: { ...BOUNCE_COLOR, isColor: true } },
      uBounceIntensity: { value: BOUNCE_INTENSITY },
    });
    shader.fragmentShader = rimFragment(shader.fragmentShader);
  };
  copy.customProgramCacheKey = () => RIM_CACHE_KEY;
  copy.userData = { ...source.userData, characterRim: true };
  return copy;
}
