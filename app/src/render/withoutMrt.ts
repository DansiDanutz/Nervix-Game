/**
 * Runs `draw` with the renderer's multiple-render-target (MRT) setup cleared, then puts it back
 * (pure: no runtime imports, unit-tested with Node type stripping).
 *
 * The WebGPU post pipeline's scene pass sets an MRT (colour, normal, metal/roughness) on the renderer,
 * and PassNode.compileAsync leaves it set until the compile resolves. A render made in that window
 * that is not the scene pass (the PMREM reflection map in metalReflection.ts) inherits it: its
 * single-target render context then builds fragment shaders with no outputs, WebGPU rejects them
 * ("structures must have at least one member"), and the reflection map comes out empty, so the
 * gilded metals lose their sky. The WebGL renderer has no MRT state and runs `draw` unchanged.
 */
export interface MrtState {
  getMRT?: () => unknown;
  setMRT?: (mrt: unknown) => unknown;
}

export function withoutMrt<T>(renderer: MrtState, draw: () => T): T {
  if (typeof renderer.getMRT !== "function" || typeof renderer.setMRT !== "function") return draw();
  const before = renderer.getMRT();
  renderer.setMRT(null);
  try {
    return draw();
  } finally {
    renderer.setMRT(before);
  }
}
