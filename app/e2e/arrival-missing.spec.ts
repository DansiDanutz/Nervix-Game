import { test, expect, type Page } from "@playwright/test";
import { signUpThroughGate } from "./helpers/newVisitor";

/**
 * E1: there is no legacy CityScene to fall back to. A district manifest without
 * runtime_layout.plaza shows an error alert over a plain dark room: no root
 * /manifest.json, no legacy district GLBs and no arrival square are fetched.
 */

const SLICE_MANIFEST = "**/slice/manifest.json";
/** SceneView's plain dark room (interiors, and a plaza with no arrival square). */
const DARK_ROOM = "#2a1d1a";

/** Serve the real slice manifest with runtime_layout.plaza removed. */
async function stripArrivalSquare(page: Page) {
  await page.route(SLICE_MANIFEST, async (route) => {
    const res = await route.fetch();
    const manifest = await res.json();
    expect(manifest?.runtime_layout?.plaza, "the fixture needs a manifest that has a plaza to strip").toBeTruthy();
    const { plaza: _plaza, ...layout } = manifest.runtime_layout;
    await route.fulfill({ response: res, json: { ...manifest, runtime_layout: layout } });
  });
}

/** Root-level legacy world requests (the retired /manifest.json and its district GLBs), plus any .glb at all. */
function watchWorldRequests(page: Page) {
  const legacy: string[] = [];
  const glbs: string[] = [];
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname;
    if (path === "/manifest.json" || /^\/[^/]+\.glb$/.test(path)) legacy.push(path);
    if (path.endsWith(".glb")) glbs.push(path);
  });
  return { legacy, glbs };
}

const sceneBackground = (page: Page) =>
  page.evaluate(() => {
    const hook = (window as unknown as { __nervixScene?: { scene: { background?: { getHexString?: () => string } | null } } }).__nervixScene;
    const bg = hook?.scene.background;
    return bg && typeof bg.getHexString === "function" ? `#${bg.getHexString()}` : null;
  });

test("a district without an arrival square shows an error alert over a dark room, not a legacy scene", async ({ page }) => {
  test.setTimeout(180_000);
  await stripArrivalSquare(page);
  const seen = watchWorldRequests(page);

  await signUpThroughGate(page, "noarrival");

  const alert = page.getByTestId("arrival-missing");
  await expect(alert).toBeVisible({ timeout: 60_000 });
  await expect(alert).toHaveAttribute("role", "alert");
  await expect(alert).toContainText("no arrival square");
  await expect(alert).toContainText("runtime_layout.plaza");
  await expect(alert).not.toContainText(/legacy/i);
  await expect(page.getByTestId("arrival-loading")).toHaveCount(0);

  await expect(page.locator("canvas")).toHaveCount(1, { timeout: 30_000 });
  await expect.poll(() => sceneBackground(page), { timeout: 30_000 }).toBe(DARK_ROOM);
  await page.waitForLoadState("networkidle");

  expect(seen.legacy, "the retired /manifest.json and root district GLBs are never fetched").toEqual([]);
  expect(seen.glbs.filter((p) => p.includes("arrival_square")), "no arrival square is fetched").toEqual([]);
});
