import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { FRAME_GAP_FLOOR_MS, longestGap, type FrameGap } from "../src/quality/frameGaps.ts";

/**
 * Q1-rest: entering the square must not freeze the page. Before the precompile
 * (scene/arrivalCompile.ts) the square's first draw built every material's pipeline on the main
 * thread in one frame: a multi-second freeze with the loading bar stopped.
 *
 * A fresh player enters through the normal gate, per renderer backend (`?renderer=`, checked
 * against the canvas `data-backend`). A requestAnimationFrame recorder installed before the page
 * loads keeps every frame gap above FRAME_GAP_FLOOR_MS; the gate is the longest gap between the
 * canvas appearing and the square being drawn and settled.
 *
 * The limit is a GPU number (PW_GL=metal): SwiftShader compiles and draws on the CPU, so that run
 * records its evidence and skips the gate, as first-frame-quality.spec.ts does.
 * Evidence: docs/evidence/q1/first-draw-stall-<backend>.json.
 */
const BACKENDS = ["webgpu", "webgl"] as const;
type BackendName = (typeof BACKENDS)[number];
const GL_MODE = process.env.PW_GL ?? "swiftshader";
const EVIDENCE = new URL("../../docs/evidence/q1/", import.meta.url);
/**
 * Longest frozen frame allowed while entering, on the GPU at CPU_SLOWDOWN. Measured on the Studio
 * (M-series, PW_GL=metal, 4x):
 *   WebGPU  2683 ms before the precompile, 950-1150 ms after (four runs);
 *   WebGL   1100 ms before, 900-1070 ms after.
 * What is left on WebGPU is the first real frame: the shadow pass, which three does not precompile
 * (ShadowNode skips it), and the per-object setup of that frame. On WebGL most of it is GL calls,
 * not JavaScript. Both limits sit about a third above the measured range and well under the old
 * WebGPU stall; tighten them when the shadow pass is staged.
 */
const MAX_ENTRY_GAP_MS: Record<BackendName, number> = { webgpu: 1500, webgl: 1500 };
/** Main-thread slowdown (DevTools CPU throttling): the Studio's CPU is several times a laptop's or a phone's. */
const CPU_SLOWDOWN = Number(process.env.NERVIX_STALL_CPU) || 4;
/**
 * Frames watched after the square is first drawn: the first frames still build what three cannot
 * precompile (the shadow pass). Kept under the quality governor's warm-up (WARMUP_S, 3 s): at this
 * slowdown the governor then steps the tier down, and that hitch is a different one (not gated here).
 */
const AFTER_DRAWN_MS = 1000;

type Recorder = { gaps: FrameGap[]; canvasAt: number | null };

/** Runs in the page before any script: one rAF loop that keeps the long gaps and when the canvas appeared. */
function installRecorder(floorMs: number) {
  const rec: { gaps: { at: number; ms: number }[]; canvasAt: number | null } = { gaps: [], canvasAt: null };
  let last = performance.now();
  const tick = (now: number) => {
    const ms = now - last;
    if (ms > floorMs) rec.gaps.push({ at: Math.round(now), ms: Math.round(ms) });
    last = now;
    if (rec.canvasAt === null && document.querySelector("canvas")) rec.canvasAt = Math.round(now);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  Object.assign(window, { __nervixFrameGaps: rec });
}

const recorder = (page: Page) => page.evaluate(() => (window as unknown as { __nervixFrameGaps: Recorder }).__nervixFrameGaps);
type CompileRecord = { source: string; outcome: string; ms: number; endedAt: number };
const compiles = (page: Page) => page.evaluate(() => (window as unknown as { __nervixCompile?: CompileRecord[] }).__nervixCompile ?? []);
const arrivalLoaded = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nervixArrival?: { loaded: boolean } }).__nervixArrival?.loaded ?? false);

async function enterAsFreshPlayer(page: Page, backend: BackendName) {
  await page.goto(`/?renderer=${backend}`);
  await page.getByRole("button", { name: /new here/i }).click();
  await page.getByLabel("Email").fill(`stall_${backend}_${Date.now()}@fixture.nervix.invalid`);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  const code = (await page.locator(".gate__hint strong").textContent())?.trim() ?? "";
  await page.getByPlaceholder("6-digit code").fill(code);
  await page.getByRole("button", { name: "Verify" }).click();
}

for (const wanted of BACKENDS) {
  test(`entering the square never freezes the page on ${wanted}`, async ({ page }) => {
    await page.addInitScript(installRecorder, FRAME_GAP_FLOOR_MS);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_SLOWDOWN });
    await enterAsFreshPlayer(page, wanted);
    await page.locator("canvas").waitFor();
    await expect.poll(() => arrivalLoaded(page), { timeout: 60_000, message: "arrival GLB never appeared" }).toBe(true);
    const backend = await page.locator("canvas").getAttribute("data-backend");
    test.skip(wanted === "webgpu" && backend !== "webgpu", `no hardware WebGPU adapter in this browser (drew ${backend})`);
    expect(backend, "the forced renderer backend is the one drawing").toBe(wanted);
    // Drawn, not just loaded: the square's precompile is over and the frame loop runs again.
    await expect
      .poll(async () => (await compiles(page)).some((c) => c.source === "square" && c.outcome === "compiled"), { timeout: 60_000, message: "the square was never precompiled" })
      .toBe(true);
    await expect.poll(() => page.evaluate(() => !!(window as unknown as { __nervixPlayer?: unknown }).__nervixPlayer), { timeout: 30_000 }).toBe(true);
    await page.waitForTimeout(AFTER_DRAWN_MS);

    const rec = await recorder(page);
    expect(rec.canvasAt, "the recorder saw the canvas appear").not.toBeNull();
    const precompiles = await compiles(page);
    // The canvas draws again the moment the square's compile ends (page clock, not the poll's).
    const drawnAt = precompiles.findLast((c) => c.source === "square" && c.outcome === "compiled")!.endedAt;
    const entry = longestGap(rec.gaps, rec.canvasAt!, drawnAt + AFTER_DRAWN_MS);
    const report = {
      generated: new Date().toISOString(),
      gl: GL_MODE,
      backend,
      tier: await page.locator("canvas").getAttribute("data-quality"),
      canvasAtMs: rec.canvasAt,
      drawnAtMs: drawnAt,
      longestGapMs: entry?.ms ?? 0,
      limitMs: MAX_ENTRY_GAP_MS[wanted],
      cpuSlowdown: CPU_SLOWDOWN,
      precompiles,
      gaps: rec.gaps.filter((g) => g.at >= rec.canvasAt!),
      method: `requestAnimationFrame gaps above ${FRAME_GAP_FLOOR_MS} ms, from the canvas appearing until ${AFTER_DRAWN_MS} ms after the square is drawn`,
    };
    mkdirSync(EVIDENCE, { recursive: true });
    writeFileSync(new URL(`first-draw-stall-${backend}.json`, EVIDENCE), `${JSON.stringify(report, null, 2)}\n`);

    test.skip(GL_MODE !== "metal", `the limit is a GPU number; this ${GL_MODE} run only records evidence (${report.longestGapMs} ms)`);
    expect(report.longestGapMs, `longest frozen frame while entering on ${backend}: ${JSON.stringify(report.gaps)}`).toBeLessThan(MAX_ENTRY_GAP_MS[wanted]);
  });
}
