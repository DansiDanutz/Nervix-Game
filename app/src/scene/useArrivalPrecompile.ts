import { useEffect, useLayoutEffect, useRef } from "react";
import { useThree } from "@react-three/fiber";
import type { Camera, Object3D } from "three";
import { arrivalCompile, compileHeld, compileQueueFor, compileRecord, recordCompile, sceneCompiler, withoutFrustumCulling } from "./arrivalCompile";

/** Both renderers (WebGLRenderer, WebGPURenderer) compile a scene without drawing it. */
interface CompileCapable {
  compileAsync(scene: Object3D, camera: Camera): Promise<unknown>;
}

const NOTHING_HELD = () => undefined;

/**
 * Compiles the scene's pipelines before `root` is first drawn (arrivalCompile.ts). Drawing is
 * held from the layout effect, which runs before the frame that would otherwise stall; the passive
 * effect then starts the compile, by which time the post chain (an earlier sibling) has registered
 * the compiler for its own render target. Without a chain (the software tier) the scene is compiled
 * for the canvas.
 */
export function useArrivalPrecompile(root: Object3D): void {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const untilCompileStarts = useRef<() => void>(NOTHING_HELD);

  useLayoutEffect(() => {
    const release = arrivalCompile.begin();
    untilCompileStarts.current = release;
    return release;
  }, [root]);

  useEffect(() => {
    let wanted = true;
    const startedAt = performance.now();
    const forCanvas = () => withoutFrustumCulling(scene, () => (gl as unknown as CompileCapable).compileAsync(scene, camera));
    // The chain's compiler is looked up when this job's turn comes, not now: a chain rebuilt while
    // the job waited has been disposed, and compiling for it would build pipelines nobody draws.
    const compile = () => (sceneCompiler.get() ?? forCanvas)();
    const held = compileHeld(arrivalCompile, compileQueueFor(gl), compile, () => wanted);
    void held.outcome.then((outcome) => recordCompile(compileRecord("square", outcome, startedAt)));
    // compileHeld holds the draw from here on.
    untilCompileStarts.current();
    return () => {
      wanted = false;
      held.release();
    };
  }, [root, gl, scene, camera]);
}
