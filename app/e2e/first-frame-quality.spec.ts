import { test, expect, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { a01Score, downsample2x, medianFps, type Rgba } from "../src/quality/a01Score.ts";
import { boxBlur, clarityFailures, clarityMetrics, contrastNormalized, type ClarityBaseline } from "../src/quality/clarityMetrics.ts";
import { TEXTURE_ANISOTROPY, type AnisotropyStats } from "../src/render/textureAnisotropy.ts";

/**
 * The first untouched frame rule (AGENTS.md): a fresh player enters through the normal game
 * page (no ?cam override, nothing hidden, no input after entering), and the first settled frame
 * is scored against A01 (app/src/quality/a01Score.ts). The score must not fall below the
 * committed baseline minus its tolerance. Also records the median fps over FPS_WINDOW_MS.
 *
 * Record a new baseline only on purpose: NERVIX_RECORD_FIRST_FRAME=1 skips the gate and the
 * run's score is written to the evidence JSON for the baseline file.
 *
 * The gate runs once per renderer backend, each forced through `?renderer=` (a backend choice, not
 * a camera or scene override) and checked against the canvas `data-backend`, and each against its
 * own baseline (baselines/first-frame.json `backends.<backend>`): WebGPU is the default path, WebGL
 * the fallback for browsers without WebGPU and for a failed WebGPU init, so neither may regress.
 * NERVIX_FIRST_FRAME_RENDERER=webgl|webgpu runs one only. The baselines were recorded on the GPU
 * (`gl`, PW_GL=metal): another GL mode (the default SwiftShader run draws the software "low" tier)
 * still records its evidence but skips the gate, and WebGPU skips when the browser has no adapter.
 * Evidence is written per backend: first-frame-<backend>.png and first-frame-score-<backend>.json.
 *
 * Clarity gate (app/src/quality/clarityMetrics.ts): the same frame, at full resolution, must keep
 * each region's Laplacian variance and Tenengrad above its floor (baselines `clarity`, minus the
 * margin) and its mean luma inside the band. A01 alone rewards haze; this stops a blur from passing.
 * Negative control: the frame box-blurred by NEGATIVE_BLUR_RADIUS must fail the clarity gate.
 * NERVIX_FIRST_FRAME_RUNS=3 repeats each backend's test (for recording baselines from 3 runs);
 * runs after the first write their evidence with a -run<n> suffix.
 *
 * Anisotropy probe (clarity A1): the live sampler state of the drawn arrival GLB's image textures
 * (window.__nervixArrival.anisotropy, DEV only) must all be at the shared level clamped to this
 * renderer, which on the GPU runs is TEXTURE_ANISOTROPY (16) on both backends.
 */
const WIDTH = 1672;
const HEIGHT = 941;
const FPS_WINDOW_MS = 3000;
const PROBE_SETTLE_MS = 600;
const SETTLE_STEP_MS = 250;
const SETTLE_STEPS = 40;
const SETTLE_EPSILON_M = 0.001;
const REFERENCE = new URL("../../assets/references/A01-plaza.png", import.meta.url);
const BASELINE = new URL("./baselines/first-frame.json", import.meta.url);
const EVIDENCE = new URL("../../docs/evidence/q1/", import.meta.url);
const ARRIVAL_GLB = new URL("../public/slice/nervix_arrival_square.glb", import.meta.url);

function revision(): string | null {
  try { return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(); }
  catch { return null; }
}

/** Diagnostic only: a missing/invalid baseline still fails through the original gate below. */
function reportedClarityFailures(clarity: ReturnType<typeof clarityMetrics>, backend: BackendName): string[] | null {
  try {
    const baseline: Baselines = JSON.parse(readFileSync(BASELINE, "utf8"));
    const b = baseline.clarity?.backends[backend];
    if (!b || !baseline.clarity || baseline.gl !== GL_MODE || RECORDING) return null;
    return clarityFailures(clarity, { margin: baseline.clarity.margin, ...b });
  } catch { return null; }
}
const RECORDING = process.env.NERVIX_RECORD_FIRST_FRAME === "1";
const BACKENDS = ["webgpu", "webgl"] as const;
type BackendName = (typeof BACKENDS)[number];
const FORCED = BACKENDS.find((b) => b === process.env.NERVIX_FIRST_FRAME_RENDERER) ?? null;
const GL_MODE = process.env.PW_GL ?? "swiftshader";
const RUNS = Math.max(1, Math.floor(Number(process.env.NERVIX_FIRST_FRAME_RUNS) || 1));
/** 3x3 box blur: a softening any real filtering or exposure regression would at least match. */
const NEGATIVE_BLUR_RADIUS = 1;
/** Repeat runs sign up again: wait out the server's sign-up limiter (burst 5, then 1 per minute). */
const REPEAT_SIGNUP_WAIT_MS = 61_000;

type BackendBaseline = { score: number; tier: string };
type ClarityBackend = Pick<ClarityBaseline, "floors" | "luma">;
type Baselines = {
  gl: string;
  tolerance: number;
  backends: Partial<Record<BackendName, BackendBaseline>>;
  clarity?: { margin: number; backends: Partial<Record<BackendName, ClarityBackend>> };
};
type Player = { cx: number; cy: number; cz: number };

// Read-only observers; neither changes the scene, camera or avatar.
const player = (page: Page) => page.evaluate(() => (window as unknown as { __nervixPlayer?: Player }).__nervixPlayer ?? null);
type AnisotropyProbe = AnisotropyStats & { expected: number; rendererMax: number };
const anisotropyProbe = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nervixArrival?: { anisotropy?: AnisotropyProbe } }).__nervixArrival?.anisotropy ?? null);
const arrivalLoaded = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nervixArrival?: { loaded: boolean } }).__nervixArrival?.loaded ?? false);

const decode = (buf: Buffer): Rgba => {
  const png = PNG.sync.read(buf);
  return { width: png.width, height: png.height, data: new Uint8Array(png.data) };
};

/** Fresh player through the normal gate: sign up, verify the demo code, enter. */
async function enterAsFreshPlayer(page: Page, backend: BackendName) {
  await page.goto(`/?renderer=${backend}`);
  await page.getByRole("button", { name: /create an account|sign up|new here/i }).first().click().catch(() => {});
  await page.getByLabel("Email").fill(`firstframe_${Date.now()}@fixture.nervix.invalid`);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  const code = (await page.locator(".gate__hint strong").textContent())?.trim() ?? "";
  await page.getByPlaceholder("6-digit code").fill(code);
  await page.getByRole("button", { name: "Verify" }).click();
}

/** First settled frame: canvas drawn, arrival GLB in, assets idle, camera at rest. */
async function waitFirstSettledFrame(page: Page) {
  await page.locator("canvas").waitFor();
  await expect.poll(() => arrivalLoaded(page), { timeout: 60_000, message: "arrival GLB never appeared" }).toBe(true);
  await page.waitForLoadState("networkidle");
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
  let prev = await player(page);
  for (let i = 0; i < SETTLE_STEPS; i++) {
    await page.waitForTimeout(SETTLE_STEP_MS);
    const cur = await player(page);
    const moved = prev && cur ? Math.abs(cur.cx - prev.cx) + Math.abs(cur.cy - prev.cy) + Math.abs(cur.cz - prev.cz) : Infinity;
    if (moved < SETTLE_EPSILON_M) {
      await page.waitForTimeout(PROBE_SETTLE_MS);
      return;
    }
    prev = cur;
  }
  throw new Error("camera never settled");
}

const frameTimestamps = (page: Page, windowMs: number) =>
  page.evaluate(
    (ms) =>
      new Promise<number[]>((resolve) => {
        const stamps: number[] = [];
        const tick = (t: number) => {
          stamps.push(t);
          if (t - stamps[0] < ms) requestAnimationFrame(tick);
          else resolve(stamps);
        };
        requestAnimationFrame(tick);
      }),
    windowMs,
  );

test.use({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });

for (const wanted of FORCED ? [FORCED] : BACKENDS) for (let run = 1; run <= RUNS; run++) {
  const suffix = run === 1 ? "" : `-run${run}`;
  test(`first untouched frame on ${wanted} scores at least its A01 baseline${RUNS > 1 ? ` (run ${run})` : ""}`, async ({ page }) => {
    if (run > 1) {
      test.setTimeout(test.info().timeout + REPEAT_SIGNUP_WAIT_MS);
      await page.waitForTimeout(REPEAT_SIGNUP_WAIT_MS);
    }
    await enterAsFreshPlayer(page, wanted);
    await waitFirstSettledFrame(page);

    const canvas = page.locator("canvas");
    const backend = await canvas.getAttribute("data-backend");
    const tier = await canvas.getAttribute("data-quality");
    test.skip(wanted === "webgpu" && backend !== "webgpu", `no hardware WebGPU adapter in this browser (drew ${backend})`);
    expect(backend, "the forced renderer backend is the one drawing").toBe(wanted);
    const shot = await canvas.screenshot();
    // Read-only, immediately after the capture; never change the normal arrival frame.
    const capture = await page.evaluate(() => {
      const w = window as unknown as { __nervixFx?: unknown; __nervixPlayer?: unknown; __nervixArrival?: { anisotropy?: unknown } };
      const canvas = document.querySelector("canvas");
      return { player: w.__nervixPlayer ?? null, fx: w.__nervixFx ?? null,
        anisotropy: w.__nervixArrival?.anisotropy ?? null,
        drawingBuffer: canvas ? [canvas.width, canvas.height] : null,
        devicePixelRatio: window.devicePixelRatio };
    });
    const frame = decode(shot);
    expect([frame.width, frame.height], "canvas must fill the fixed viewport").toEqual([WIDTH, HEIGHT]);
    const reference = decode(readFileSync(REFERENCE));
    expect([reference.width, reference.height]).toEqual([WIDTH, HEIGHT]);
    const result = a01Score(downsample2x(reference), downsample2x(frame));
    const fps = medianFps(await frameTimestamps(page, FPS_WINDOW_MS));
    const clarity = clarityMetrics(frame);
    const anisotropy = await anisotropyProbe(page);

    mkdirSync(EVIDENCE, { recursive: true });
    writeFileSync(new URL(`first-frame-${backend}${suffix}.png`, EVIDENCE), shot);
    const report = {
      generated: new Date().toISOString(),
      commit: revision(),
      arrivalGlbSha256: createHash("sha256").update(readFileSync(ARRIVAL_GLB)).digest("hex"),
      capture,
      clarityFailures: reportedClarityFailures(clarity, wanted),
      gl: GL_MODE,
      backend,
      tier,
      size: [WIDTH, HEIGHT],
      metricSize: [WIDTH >> 1, HEIGHT >> 1],
      score: Number(result.score.toFixed(4)),
      ssim: Number(result.ssim.toFixed(4)),
      histDistance: Number(result.histDistance.toFixed(4)),
      medianFps: Number(fps.toFixed(1)),
      fpsWindowMs: FPS_WINDOW_MS,
      method: "0.5 * SSIM(luma, 8x8 windows) + 0.5 * (1 - RGB histogram TV distance, 8 bins/channel)",
      clarity,
      clarityNormalized: Object.fromEntries(
        [["whole", clarity.whole] as const, ...Object.entries(clarity.regions)].map(([name, r]) => [name, contrastNormalized(r)]),
      ),
      anisotropy,
      clarityMethod: "full-resolution Rec. 601 luma: Laplacian variance, Tenengrad (mean squared Sobel), mean luma; regions in clarityMetrics.ts ARRIVAL_REGIONS",
    };
    writeFileSync(new URL(`first-frame-score-${backend}${suffix}.json`, EVIDENCE), `${JSON.stringify(report, null, 2)}\n`);

    expect(anisotropy, "the DEV arrival probe reports texture anisotropy").not.toBeNull();
    expect(anisotropy!.textures, "the drawn arrival GLB has image textures").toBeGreaterThan(0);
    expect([anisotropy!.min, anisotropy!.max], `every arrival texture at the shared level on ${wanted}`).toEqual([anisotropy!.expected, anisotropy!.expected]);
    if (GL_MODE === "metal") expect(anisotropy!.expected, `${wanted} renderer max ${anisotropy!.rendererMax}`).toBe(TEXTURE_ANISOTROPY);

    if (RECORDING) return;
    expect(existsSync(BASELINE), "no app/e2e/baselines/first-frame.json; record one with NERVIX_RECORD_FIRST_FRAME=1").toBe(true);
    const baselines: Baselines = JSON.parse(readFileSync(BASELINE, "utf8"));
    test.skip(GL_MODE !== baselines.gl, `baselines were recorded with PW_GL=${baselines.gl}; this run uses ${GL_MODE} (score ${report.score} recorded, not gated)`);
    const baseline = baselines.backends[wanted];
    expect(baseline, `no ${wanted} baseline in app/e2e/baselines/first-frame.json`).toBeDefined();
    if (!baseline) return;
    expect(tier, `${wanted} must draw the tier its baseline was recorded on`).toBe(baseline.tier);
    expect(result.score, `${wanted} A01 score ${report.score} vs baseline ${baseline.score} - ${baselines.tolerance}`).toBeGreaterThanOrEqual(
      baseline.score - baselines.tolerance,
    );

    const clarityBackend = baselines.clarity?.backends[wanted];
    expect(clarityBackend, `no clarity.backends.${wanted} in app/e2e/baselines/first-frame.json`).toBeDefined();
    if (!baselines.clarity || !clarityBackend) return;
    const gate: ClarityBaseline = { margin: baselines.clarity.margin, ...clarityBackend };
    expect(clarityFailures(clarity, gate), `${wanted} clarity gate`).toEqual([]);
    const blurred = clarityFailures(clarityMetrics(boxBlur(frame, NEGATIVE_BLUR_RADIUS)), gate);
    expect(blurred.length, `negative control: the ${NEGATIVE_BLUR_RADIUS}px-blurred ${wanted} frame must fail the clarity gate`).toBeGreaterThan(0);
  });
}
