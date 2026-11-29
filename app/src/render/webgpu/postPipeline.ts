/**
 * Arrival post-processing on WebGPU, built from TSL nodes (three's RenderPipeline):
 *   scene pass (MRT: colour, view normal, metal/rough as the tier needs)
 *   -> SSR on the fountain pool (it tags itself in the MRT), traced on the beauty pass
 *   -> GTAO (ground-truth ambient occlusion), blended by the share of the export not baked in Cycles
 *   -> bloom (half-res mips, threshold above sunlit diffuse, like the WebGL chain)
 *   -> AgX - Punchy + sRGB (agxNode.ts), the Blender view the bake was graded under
 *   -> SMAA (Ultra/High) or FXAA (Medium) on the display-referred image; Low multisamples the scene.
 * Tier settings (qualityTier.ts) decide which stages exist; the chain is rebuilt when they change.
 */
import type * as THREE from "three";
import { RenderPipeline, type WebGPURenderer } from "three/webgpu";
import { float, mix, mrt, normalView, output, packNormalToRGB, pass, renderOutput, sample, screenUV, uniform, unpackRGBToNormal, vec2, vec4 } from "three/tsl";
import { ao } from "three/examples/jsm/tsl/display/GTAONode.js";
import { ssr } from "three/examples/jsm/tsl/display/SSRNode.js";
import { bloom } from "three/examples/jsm/tsl/display/BloomNode.js";
import { smaa } from "three/examples/jsm/tsl/display/SMAANode.js";
import { fxaa } from "three/examples/jsm/tsl/display/FXAANode.js";
import type { PostSettings } from "../qualityTier";
import type { AgxLook } from "../../scene/agxLook";
import type { BloomSettings } from "../../scene/postFx";
import { agxOutput, type Tsl } from "./agxNode";

const MSAA_SAMPLES = 4;
/** Default MRT tag: not a screen-space reflector. */
const NO_SSR = Object.freeze({ metalness: 0, roughness: 1 });
/** GTAO, matched to the WebGL GTAOPass settings (ArrivalAmbientOcclusion.tsx). */
const AO = Object.freeze({ radius: 0.6, distanceExponent: 1.5, thickness: 1, scale: 1 });
/** SSR: half resolution, short rays (the square, not the street), soft edges. */
const SSR = Object.freeze({ resolutionScale: 0.5, maxDistance: 12, thickness: 0.12, quality: 0.5, intensity: 0.85 });

export interface PipelineView {
  exposure: number;
  /** AgX look for the custom output; null keeps the renderer's own tone mapping. */
  look: AgxLook | null;
}

export interface ArrivalPipeline {
  render(): void;
  setAoBlend(blend: number): void;
  setExposure(exposure: number): void;
  dispose(): void;
}

/**
 * Adds SSR over the frame: its colour times its alpha, inside the full-resolution opt-in mask (the
 * pool's metalness). SSRNode's alpha is spread (blurred) well past the pixels its rays hit, where
 * its colour is black: the rays under the transparent pool, which has no depth of its own, and the
 * misses. Composited over the frame by that alpha (blendColor), the reflection replaced the lit
 * fountain with black on Ultra (e2e avatar-look fountain luma check, 8 against 108 without SSR).
 * Added, a reflection can only brighten the water, as a Fresnel highlight does.
 */
function blendReflections(lit: Tsl, reflections: Tsl, reflective: Tsl): Tsl {
  return vec4(lit.rgb.add(reflections.rgb.mul(reflections.a).mul(reflective)), lit.a);
}

function sceneTargets(post: PostSettings) {
  const targets: Record<string, Tsl> = { output };
  if (post.ao || post.ssr) targets.normal = packNormalToRGB(normalView);
  // Only surfaces that opt in (the fountain pool's mrtNode) reflect: on the baked metals SSR misses
  // went black where the PMREM sky reflection already reads right.
  if (post.ssr) targets.metalrough = vec2(NO_SSR.metalness, NO_SSR.roughness);
  return targets;
}

export function buildArrivalPipeline(
  renderer: WebGPURenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  post: PostSettings,
  view: PipelineView,
  bloomSettings: BloomSettings,
): ArrivalPipeline {
  const pipeline = new RenderPipeline(renderer);
  // Without a post anti-aliaser the scene pass multisamples itself (cheap on tiled GPUs).
  const scenePass: Tsl = pass(scene, camera, { samples: post.aa === "none" ? MSAA_SAMPLES : 0 });
  const targets = sceneTargets(post);
  if (Object.keys(targets).length > 1) scenePass.setMRT(mrt(targets));
  const color: Tsl = scenePass.getTextureNode("output");
  const depth: Tsl = scenePass.getTextureNode("depth");
  const aoBlend: Tsl = uniform(1);
  const exposure: Tsl = uniform(view.exposure);
  const disposables: { dispose(): void }[] = [];

  let lit: Tsl = color;
  let bloomNode: Tsl = null;
  const normalTex: Tsl = targets.normal ? scenePass.getTextureNode("normal") : null;
  const normal: Tsl = normalTex ? sample((uv: Tsl) => unpackRGBToNormal(normalTex.sample(uv))) : null;
  if (post.ssr) {
    const metalRough: Tsl = scenePass.getTextureNode("metalrough");
    const reflections: Tsl = ssr(color, depth, normal, { metalnessNode: metalRough.r, roughnessNode: metalRough.g, camera });
    reflections.resolutionScale = SSR.resolutionScale;
    reflections.maxDistance.value = SSR.maxDistance;
    reflections.thickness.value = SSR.thickness;
    reflections.quality.value = SSR.quality;
    reflections.intensity.value = SSR.intensity;
    disposables.push(reflections);
    // Full-resolution opt-in mask: the half-resolution SSR alpha bleeds past the pool edge.
    lit = blendReflections(lit, reflections, metalRough.r);
  }
  if (post.ao) {
    const aoNode: Tsl = ao(depth, normal, camera);
    aoNode.resolutionScale = post.aoScale;
    aoNode.samples.value = post.aoSamples;
    aoNode.radius.value = AO.radius;
    aoNode.distanceExponent.value = AO.distanceExponent;
    aoNode.thickness.value = AO.thickness;
    aoNode.scale.value = AO.scale;
    disposables.push(aoNode);
    const occlusion: Tsl = aoNode.getTextureNode().sample(screenUV).r;
    lit = vec4(lit.rgb.mul(mix(float(1), occlusion, aoBlend)), lit.a);
  }
  if (post.bloom) {
    const glow: Tsl = bloom(lit, bloomSettings.strength, bloomSettings.radius, bloomSettings.threshold);
    disposables.push(glow);
    bloomNode = glow;
    lit = lit.add(glow);
  }
  let out: Tsl = view.look ? agxOutput(lit, exposure, view.look) : renderOutput(lit);
  if (post.aa === "smaa" || post.aa === "fxaa") {
    const smoothed: Tsl = post.aa === "smaa" ? smaa(out) : fxaa(out);
    disposables.push(smoothed);
    out = smoothed;
  }
  if (import.meta.env.DEV) Object.assign(window, { __nervixPost: { bloom: bloomNode, exposure, aoBlend } });
  pipeline.outputColorTransform = false;
  pipeline.outputNode = out;

  return {
    render: () => pipeline.render(),
    setAoBlend: (blend) => {
      aoBlend.value = blend;
    },
    setExposure: (value) => {
      exposure.value = value;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
      scenePass.dispose();
      pipeline.dispose();
    },
  };
}
