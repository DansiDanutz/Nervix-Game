import { test, expect, type Locator, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";
import { layout, placeOf, player, walkIntoOpenPoker, walkTo } from "./helpers/walk";

/**
 * Q1: the places after the plaza draw on both renderer backends. Per backend (forced through
 * `?renderer=`, as in first-frame-quality.spec.ts), a fixture visitor walks into the OpenPoker
 * venue and then DanGG's merchant house, and in each place:
 * - the canvas `data-backend` is the forced backend (WebGPU skips when the browser has no adapter);
 * - the renderer has MSAA on, read through the DEV-only `window.__nervix` (the R3F renderer,
 *   set by SceneView's onCreated for every place's canvas): WebGPURenderer `samples` > 0, or the
 *   WebGL context's `antialias` attribute;
 * - the frame is not blank: the luma standard deviation of the canvas pixels alone (HTML overlays
 *   hidden for the capture) is above MIN_LUMA_STDDEV, and a negative control holds: with the scene
 *   hidden (clear colour only) the same capture stays below it;
 * - no console error or uncaught page error was logged on the way, apart from KNOWN_ERRORS.
 * Screenshots go to docs/evidence/fx/<backend>-<place>.png. Fixture sessions on the throwaway E2E database.
 */
const BACKENDS = ["webgpu", "webgl"] as const;
type BackendName = (typeof BACKENDS)[number];
const EVIDENCE = new URL("../../docs/evidence/fx/", import.meta.url);
/** A blank canvas (a flat clear colour) has ~0; a drawn room has tens of luma levels of spread. */
const MIN_LUMA_STDDEV = 8;
const DRAWN_TIMEOUT_MS = 30_000;
const SETTLE_MS = 1500;
/** Frames to let the render loop present after the negative control hides the scene. */
const BLANK_SETTLE_MS = 500;
/**
 * locator.screenshot() captures the composited page in the canvas's box, so the HTML overlays drawn
 * over the full-screen canvas (panels, hints, buttons, drei <Html> labels) would count as "drawn".
 * Hide everything but the canvas for the capture; visibility can be overridden on a descendant.
 */
const CANVAS_ONLY_STYLE = "* { visibility: hidden !important } canvas { visibility: visible !important }";

/** A screenshot of the canvas pixels only (no HTML overlays). */
const frameShot = (canvas: Locator) => canvas.screenshot({ style: CANVAS_ONLY_STYLE });

/** Test-only toggle of the DEV `window.__nervixScene` scene: hidden, the frame is the clear colour only. */
const setSceneVisible = (page: Page, visible: boolean) =>
  page.evaluate((v) => {
    const s = (window as unknown as { __nervixScene?: { scene: { visible: boolean } } }).__nervixScene;
    if (!s) throw new Error("window.__nervixScene (DEV) is missing");
    s.scene.visible = v;
  }, visible);

type Antialias = { kind: "webgpu"; samples: number } | { kind: "webgl"; antialias: boolean };

/** Read-only: the current canvas's renderer MSAA state. */
const antialiasOf = (page: Page) =>
  page.evaluate((): Antialias | null => {
    const gl = (window as unknown as { __nervix?: Record<string, unknown> }).__nervix;
    if (!gl) return null;
    if (gl.isWebGPURenderer) return { kind: "webgpu", samples: Number(gl.samples) };
    const ctx = (gl.getContext as () => WebGL2RenderingContext)();
    return { kind: "webgl", antialias: ctx.getContextAttributes()?.antialias ?? false };
  });

/** Standard deviation of the luma (0-255) of a PNG. */
function lumaStdDev(png: Buffer): number {
  const { data } = PNG.sync.read(png);
  let sum = 0;
  let sumSq = 0;
  const n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const y = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    sum += y;
    sumSq += y * y;
  }
  const mean = sum / n;
  return Math.sqrt(Math.max(0, sumSq / n - mean * mean));
}

/**
 * Errors that are known and not this spec's subject. Each entry names its source; remove it when
 * the source is fixed. Anything else logged as an error fails the test.
 */
const KNOWN_ERRORS: readonly { why: string; match: RegExp }[] = Object.freeze([
  // useWorldSession asks to provision a property for every session; a visitor gets 403 by design and
  // the app catches it, but Chromium still logs the failed request.
  { why: "visitor provision probe (403 by design)", match: /^console: Failed to load resource: .* 403 .*\/api\/merchants\/provision:/ },
  // drei 10.7.9 <Html> unmounts its own React root in a layout-effect cleanup while the keyed
  // per-place Canvas unmounts; React 19 warns. Upstream (vendored) code, harmless.
  { why: "drei Html root unmount on place change", match: /^console: Attempted to synchronously unmount a root while React was already rendering/ },
  // SkinnedAvatar.tsx plays a clip on a mixer whose bindings were already released (AnimationMixer
  // _lendBinding). Avatar lane; open finding, remove once fixed there.
  { why: "SkinnedAvatar AnimationMixer _cacheIndex (open, avatar lane)", match: /^pageerror: Cannot set properties of undefined \(setting '_cacheIndex'\)\n\s+at AnimationMixer\._lendBinding[\s\S]*SkinnedAvatar\.tsx/ },
]);
const unexpected = (errors: readonly string[]) => errors.filter((e) => !KNOWN_ERRORS.some((k) => k.match.test(e)));

/** Every console error and uncaught page error, tagged with where it was raised (URL or top stack frames). */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const at = msg.location();
    errors.push(`console: ${msg.text()} (${at.url}:${at.lineNumber})`);
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}\n${(error.stack ?? "").split("\n").slice(1, 6).join("\n")}`));
  return errors;
}

/** Asserts the place the player stands in draws on `backend` with MSAA and a non-blank frame. */
async function checkPlace(page: Page, backend: BackendName, place: string, shotName: string) {
  await expect.poll(() => placeOf(page)).toBe(place);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(SETTLE_MS);
  const canvas = page.locator("canvas");
  expect(await canvas.getAttribute("data-backend"), `${place} draws on the forced backend`).toBe(backend);
  const aa = await antialiasOf(page);
  expect(aa, "window.__nervix (DEV) holds the place's renderer").not.toBeNull();
  expect(aa!.kind).toBe(backend);
  if (aa!.kind === "webgpu") expect(aa!.samples, `${place}: WebGPURenderer MSAA samples`).toBeGreaterThan(0);
  else expect(aa!.antialias, `${place}: WebGL context antialias`).toBe(true);
  let shot = Buffer.alloc(0);
  await expect
    .poll(async () => {
      shot = await frameShot(canvas);
      return lumaStdDev(shot);
    }, { timeout: DRAWN_TIMEOUT_MS, message: `${place} on ${backend} stays blank` })
    .toBeGreaterThan(MIN_LUMA_STDDEV);
  // Negative control: the threshold separates a blank frame from a drawn one.
  await setSceneVisible(page, false);
  try {
    await page.waitForTimeout(BLANK_SETTLE_MS);
    const blank = lumaStdDev(await frameShot(canvas));
    expect(blank, `${place} on ${backend}: a clear-colour frame measures as blank`).toBeLessThan(MIN_LUMA_STDDEV);
  } finally {
    await setSceneVisible(page, true);
  }
  mkdirSync(EVIDENCE, { recursive: true });
  writeFileSync(new URL(`${backend}-${shotName}.png`, EVIDENCE), shot);
}

for (const backend of BACKENDS) {
  test(`the OpenPoker venue and a merchant house draw on ${backend} with MSAA and no console errors`, async ({ page }) => {
    test.setTimeout(180_000);
    const errors = watchErrors(page);
    await page.context().addCookies([{ name: "nervix_session", value: "sess_fixture_visitor", domain: "127.0.0.1", path: "/" }]);
    await page.goto(`/?renderer=${backend}`);
    await page.locator("canvas").waitFor();
    await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
    const drawn = await page.locator("canvas").getAttribute("data-backend");
    test.skip(backend === "webgpu" && drawn !== "webgpu", `no hardware WebGPU adapter in this browser (drew ${drawn})`);
    expect(drawn, "the forced renderer backend draws the plaza").toBe(backend);

    const L = await layout(page);
    await walkIntoOpenPoker(page, L);
    await checkPlace(page, backend, "venue", "venue-openpoker");

    await walkTo(page, L.salon.dangg_door.x, L.salon.dangg_door.z, 1.4);
    await expect(page.getByTestId("place-hint")).toContainText("Enter DanGG");
    await page.keyboard.press("Enter");
    await checkPlace(page, backend, "house:bld_dangg", "house-dangg");

    expect(unexpected(errors), "no console errors or page errors beyond KNOWN_ERRORS").toEqual([]);
  });
}
