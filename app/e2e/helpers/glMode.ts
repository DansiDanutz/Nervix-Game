/**
 * Which GL the E2E browser renders with. PW_GL=metal runs ANGLE on Metal (the real GPU, the mode the
 * GPU E2E and its evidence are recorded in); anything else is the portable SwiftShader CPU rasteriser.
 * Erasable TypeScript only, so playwright.config, specs and `node --test` share it.
 */
type Env = Readonly<Record<string, string | undefined>>;

export function hasHardwareGl(env: Env): boolean {
  return env.PW_GL === "metal";
}
