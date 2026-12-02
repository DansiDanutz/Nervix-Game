/**
 * The arrival's WebGPU post pipeline (webgpu/postPipeline.ts) as a render-loop owner: it takes over
 * drawing (useFrame priority > 0), rebuilds the TSL chain when the tier's post settings change,
 * follows the renderer exposure and re-reads the Cycles-baked share for the AO blend.
 */
import { useLayoutEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { WebGPURenderer } from "three/webgpu";
import { arrivalView, webgpuBloom } from "../scene/postFx";
import { AO_BLEND, BAKE_POLL_S, arrivalBake, publishFx } from "../scene/arrivalFx";
import { arrivalCompile, compileHeld, compileQueueFor, compileRecord, recordCompile, sceneCompiler } from "../scene/arrivalCompile";
import type { PlazaLighting } from "../scene/slice";
import { nodeKit, type NodeKit } from "./nodeKit";
import type { PostSettings } from "./qualityTier";

/** Priority > 0 takes over rendering from R3F for this canvas. */
const RENDER_PRIORITY = 1;

type Pipeline = ReturnType<NodeKit["buildArrivalPipeline"]>;

export function WebGpuPost({ lighting, threshold, post }: { lighting: PlazaLighting; threshold: number; post: PostSettings }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const [chain, setChain] = useState<Pipeline | null>(null);
  const bake = useRef({ since: BAKE_POLL_S, blend: AO_BLEND });
  const view = arrivalView(lighting.view);
  const look = view.toneMapping === "agx" ? view.look : null;

  // A layout effect: the hold must be in place before the frame that follows this commit.
  useLayoutEffect(() => {
    const built = nodeKit().buildArrivalPipeline(gl as unknown as WebGPURenderer, scene, camera, post, { exposure: gl.toneMappingExposure, look }, webgpuBloom(threshold));
    let live = true;
    const startedAt = performance.now();
    // A chain has its own scene pass (target, samples, MRT), so every pipeline is new to it: the
    // canvas holds its frames while they compile, on the first build and on every tier change.
    const unregister = sceneCompiler.set(() => built.compile());
    const held = compileHeld(arrivalCompile, compileQueueFor(gl), () => built.compile(), () => live);
    void held.outcome.then((outcome) => {
      if (!live) return;
      recordCompile(compileRecord("webgpu-chain", outcome, startedAt));
      setChain(built);
    });
    return () => {
      live = false;
      unregister();
      held.release();
      setChain(null);
      // Disposed only once its own compile has settled: a compile must never run on a disposed pass.
      void held.outcome.then(() => built.dispose());
    };
  }, [gl, scene, camera, post, look, threshold]);

  useFrame((_, delta) => {
    // No chain yet, or pipelines still compiling (arrivalCompile.ts): draw nothing. Drawing the scene
    // straight to the canvas here built every pipeline for a target that is never used again, then
    // again for the chain's.
    if (!chain || arrivalCompile.active()) return;
    bake.current.since += delta;
    if (bake.current.since >= BAKE_POLL_S) {
      bake.current.since = 0;
      const stats = arrivalBake(scene);
      bake.current.blend = stats.blend;
      chain.setAoBlend(stats.blend);
      publishFx({ tier: "gpu", backend: "webgpu", level: 0, fps: Math.round(1 / Math.max(delta, 1e-3)), ao: post.ao, bloom: post.bloom, aoBlend: stats.blend, bakedFraction: stats.bakedFraction, detailed: stats.detailed });
    }
    chain.setExposure(gl.toneMappingExposure);
    chain.render();
  }, RENDER_PRIORITY);
  return null;
}
