import { expect, type Page } from "@playwright/test";

/** How long a world page may take to run the frame that writes window.__nervixPlayer. */
const SPAWN_WAIT_MS = 30_000;

type BootState = { backend: string | null; scene: boolean };

/**
 * Where a world page got to: canvas.dataset.backend is set once the renderer exists
 * (createRenderer.ts), window.__nervixScene once a frame has run (SceneView.tsx).
 */
const bootState = (page: Page): Promise<BootState> =>
  page.evaluate(() => ({
    backend: document.querySelector("canvas")?.dataset.backend ?? null,
    scene: !!(window as unknown as { __nervixScene?: unknown }).__nervixScene,
  }));

const describeBoot = async (page: Page): Promise<string> => {
  const state = await bootState(page).catch((e: unknown) => ({ error: String(e) }));
  return JSON.stringify(state);
};

/**
 * Wait until the player is spawned (the frame loop wrote window.__nervixPlayer). On a timeout the
 * error names the boot state, so a renderer that was never created (no backend) is told apart from
 * one that never ran a frame (backend, no scene).
 */
export async function expectSpawned(page: Page): Promise<void> {
  const read = () => page.evaluate(() => (window as unknown as { __nervixPlayer?: unknown }).__nervixPlayer ?? null);
  try {
    await expect.poll(read, { timeout: SPAWN_WAIT_MS }).not.toBeNull();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`player never spawned; boot state ${await describeBoot(page)}\n${detail}`, { cause: error });
  }
}
