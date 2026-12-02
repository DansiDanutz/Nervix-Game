import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { agxOutputPass } from "./agxToneMapping";
import { BLOOM, FPS_GUARD_START, bloomThreshold, capPlan, fxPlan, stepFpsGuard, type FpsGuard } from "./postFx";
import { gpuTierOf } from "../render/gpuTier";
import { isNodeRenderer } from "../render/nodeKit";
import { useQuality } from "../render/qualityStore";
import type { PostSettings } from "../render/qualityTier";
import { WebGpuPost } from "../render/WebGpuPost";
import { arrivalRig } from "./arrivalLighting";
import { AO_BLEND, BAKE_POLL_S, arrivalBake, publishFx } from "./arrivalFx";
import { arrivalCompile, sceneCompiler } from "./arrivalCompile";
import type { PlazaLighting } from "./slice";

/**
 * Arrival post-processing, GPU tier only (renderTier.ts): soft ground-truth ambient occlusion (GTAO)
 * for contact shadows on treads, basins and wall/ground junctions, and bloom so lanterns and glowing
 * glass halo like A01. The composer's OutputPass applies the renderer's tone mapping and sRGB, so the
 * frame matches the non-composited path apart from the effects.
 *
 * A frame-rate guard (postFx.ts) sheds AO samples, then AO, then bloom when the smoothed rate stays
 * under 50 fps, within what the quality tier allows (capPlan); screen-space AO fades as more of the
 * export carries Cycles-baked AO. On WebGPU the TSL pipeline (render/WebGpuPost.tsx) replaces it.
 */
const AO = Object.freeze({ radius: 0.6, distanceExponent: 1.5, thickness: 1, scale: 1, distanceFallOff: 1, screenSpaceRadius: false });
const DENOISE = Object.freeze({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
const MSAA_SAMPLES = 4;
/** Priority > 0 takes over rendering from R3F for this canvas. */
const RENDER_PRIORITY = 1;

interface Chain {
  composer: EffectComposer;
  ao: GTAOPass;
  bloom: UnrealBloomPass;
  /** Follows the renderer exposure each frame (AgX - Punchy output pass only). */
  sync: (gl: THREE.WebGLRenderer) => void;
}

function buildChain(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, threshold: number): Chain {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: MSAA_SAMPLES });
  const composer = new EffectComposer(gl, target);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, 1, 1);
  ao.updateGtaoMaterial({ ...AO, samples: fxPlan("gpu", 0).aoSamples });
  ao.updatePdMaterial({ ...DENOISE });
  ao.blendIntensity = AO_BLEND;
  composer.addPass(ao);
  // UnrealBloomPass downsamples internally (first mip at half size); the threshold is in linear HDR.
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM.strength, BLOOM.radius, threshold);
  composer.addPass(bloom);
  // CustomToneMapping is the AgX - Punchy view (agxToneMapping.ts); the output pass applies it itself.
  if (gl.toneMapping === THREE.CustomToneMapping) {
    const output = agxOutputPass();
    composer.addPass(output);
    return { composer, ao, bloom, sync: output.sync };
  }
  composer.addPass(new OutputPass());
  return { composer, ao, bloom, sync: () => undefined };
}

function PostChain({ threshold, cap }: { threshold: number; cap: PostSettings }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  // Built in an effect (not a memo) so StrictMode's mount/unmount/mount never renders a disposed composer.
  const [chain, setChain] = useState<Chain | null>(null);
  const guard = useRef<FpsGuard>(FPS_GUARD_START);
  const applied = useRef("");
  const bake = useRef({ since: BAKE_POLL_S, blend: AO_BLEND });

  useEffect(() => {
    const built = buildChain(gl, scene, camera, threshold);
    setChain(built);
    applied.current = "";
    // The scene is drawn into the composer's linear target, not the canvas: programs differ by
    // output (colour space, tone mapping), so the precompile must run against that target.
    const unregister = sceneCompiler.set(() => {
      const previous = gl.getRenderTarget();
      gl.setRenderTarget(built.composer.renderTarget1);
      try {
        return gl.compileAsync(scene, camera);
      } finally {
        gl.setRenderTarget(previous);
      }
    });
    return () => {
      unregister();
      for (const pass of built.composer.passes) pass.dispose();
      built.composer.dispose();
    };
  }, [gl, scene, camera, threshold]);
  useEffect(() => {
    if (!chain) return;
    chain.composer.setPixelRatio(gl.getPixelRatio());
    chain.composer.setSize(size.width, size.height);
  }, [chain, gl, size.width, size.height]);

  useFrame((_, delta) => {
    // No chain yet (it is built in an effect), or programs still compiling (arrivalCompile.ts): draw
    // nothing. Drawing the scene straight to the canvas here compiled every program for the canvas
    // output, then again for the composer's target.
    if (!chain || arrivalCompile.active()) return;
    const g = (guard.current = stepFpsGuard(guard.current, delta));
    const plan = capPlan(fxPlan("gpu", g.level), cap);
    const key = `${plan.ao}:${plan.aoSamples}:${plan.bloom}`;
    if (applied.current !== key) {
      applied.current = key;
      chain.ao.enabled = plan.ao;
      if (plan.ao) chain.ao.updateGtaoMaterial({ samples: plan.aoSamples });
      chain.bloom.enabled = plan.bloom;
    }
    bake.current.since += delta;
    if (bake.current.since >= BAKE_POLL_S) {
      bake.current.since = 0;
      const stats = arrivalBake(scene);
      bake.current.blend = stats.blend;
      chain.ao.blendIntensity = bake.current.blend;
      publishFx({
        tier: "gpu",
        level: g.level,
        fps: Math.round(g.fps),
        ao: plan.ao,
        bloom: plan.bloom,
        aoBlend: bake.current.blend,
        bakedFraction: stats.bakedFraction,
        detailed: stats.detailed,
      });
    }
    chain.sync(gl);
    if (plan.ao || plan.bloom) chain.composer.render(delta);
    else gl.render(scene, camera);
  }, RENDER_PRIORITY);
  return null;
}

/**
 * Plain rendering for software rasterisers, as the fiber would do it by itself, except that it
 * draws nothing while the square's programs compile (arrivalCompile.ts).
 */
function PlainArrivalRender() {
  useFrame(({ gl, scene, camera }) => {
    if (!arrivalCompile.active()) gl.render(scene, camera);
  }, RENDER_PRIORITY);
  return null;
}

/** Mounts the post chain only on hardware GPUs; software rasterisers keep plain rendering. */
export function ArrivalAmbientOcclusion({ lighting }: { lighting: PlazaLighting }) {
  const gl = useThree((s) => s.gl);
  const tier = useMemo(() => gpuTierOf(gl), [gl]);
  const post = useQuality().settings.post;
  const rig = arrivalRig(lighting);
  const threshold = bloomThreshold(rig.sun.intensity, rig.hemisphere.intensity);
  useEffect(() => {
    if (tier !== "gpu") publishFx({ tier, level: 0, fps: 0, ao: false, bloom: false, aoBlend: 0 });
  }, [tier]);
  if (isNodeRenderer(gl)) return <WebGpuPost lighting={lighting} threshold={threshold} post={post} />;
  return tier === "gpu" ? <PostChain threshold={threshold} cap={post} /> : <PlainArrivalRender />;
}
