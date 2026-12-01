import { test, expect, type CDPSession, type Page } from "@playwright/test";
import { writeFileSync, mkdirSync } from "node:fs";
import { PNG } from "pngjs";
import { dragLook, layout, player, walkRoute } from "./helpers/walk";
import { standStill, worldReady } from "./helpers/frames";
import { waitForFrames } from "./helpers/frameWait";
import { hasHardwareGl } from "./helpers/glMode";
import { colourProblems, RED_LIMITS, REGIONS, START_LIMITS, regionStats, type RegionStats } from "./helpers/frameRegions";

const { pool: POOL, sky: SKY, middle: MIDDLE } = REGIONS;

/**
 * Regression for Dan's 2026-11 report ("a lot of inconsistency in the walking on the street"; "the
 * middle weather is red, dark, and flickering"). Per backend (forced through `?renderer=`):
 *
 * 1. Pool: walk 3 s from the spawn toward the fountain (the pose of the diagnosis stills), then the
 *    fountain pool in the middle of a canvas-only frame must be neither dark nor red nor flickering
 *    (on main, WebGPU Ultra drew it 56% black with red patches). frameRegions.test.ts is the negative
 *    control: the same check fails on the main-branch frame.
 * 2. Street: from (12.5, 5) walk west for 10 s, sampling every presented frame (rAF after the R3F
 *    loop): steady player and camera speed, camera-to-player distance constant, no per-frame jumps,
 *    no quality tier change, and the sky band and middle of every canvas-only frame clean.
 *
 * Fixture sessions on the throwaway E2E database. Evidence: docs/evidence/ws/street-walk-<backend>.json.
 *
 * GPU only (PW_GL=metal). Every check here is per presented frame at a real frame rate (60 fps on the
 * Studio). SwiftShader draws this district at about 1-2 fps (1,374 draw calls, 328k triangles at the
 * pool pose, measured 2026-12-01; hiding the whole fountain only lifts it from 1.0 to 1.3 fps), so it
 * cannot present 10 pool frames or a steady walk, and the spec skips there with that reason.
 */
const BACKENDS = ["webgpu", "webgl"] as const;
const EVIDENCE = new URL("../../docs/evidence/ws/", import.meta.url);
/** Hide every HTML overlay so screencast frames are the canvas pixels only. */
const CANVAS_ONLY_STYLE = "* { visibility: hidden !important } canvas { visibility: visible !important }";
/**
 * The pool is checked over at least 1 s of presented frames and more than POOL_FRAMES_ABOVE of them, so
 * flicker shows across frames. A loaded machine presents fewer frames per second, so the capture waits
 * for the frames (bounded) instead of stopping after a fixed second.
 */
const POOL_FRAMES_ABOVE = 10;
const POOL_CAPTURE = Object.freeze({ minMs: 1000, minFrames: POOL_FRAMES_ABOVE + 1, timeoutMs: 15_000, pollMs: 50 });
/** A straight, obstacle-free line west along the plaza (manifest collision, radius 0.35). */
const STREET_START = Object.freeze({ x: 12.5, z: 5 });
const WALK_MS = 10_000;
/** Ignore the first second: the velocity eases in at 9/s. */
const WARMUP_MS = 1000;

const LIMITS = Object.freeze({
  /** Per-presented-frame speed spread (main: player 6.9%, camera 5.4%). */
  speedCv: 0.02,
  /** Frame-to-frame speed change (m/s) for the player and the camera. */
  speedStep: 0.3,
  /** Camera-to-player horizontal distance: spread while walking and difference from standing (m). */
  distanceSd: 0.03,
  distanceVsIdle: 0.1,
  /** Avatar screen jitter, frame to frame (px, 95th percentile). */
  avatarJitterPx: 1.5,
});

type Row = { ts: number; tier: string | null; px: number; pz: number; cx: number; cy: number; cz: number; sx: number };

async function enter(page: Page, backend: (typeof BACKENDS)[number]) {
  await page.context().addCookies([{ name: "nervix_session", value: "sess_fixture_visitor", domain: "127.0.0.1", path: "/" }]);
  await page.goto(`/?renderer=${backend}`);
  await page.locator("canvas").waitFor();
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
  const drawn = await page.locator("canvas").getAttribute("data-backend");
  test.skip(backend === "webgpu" && drawn !== "webgpu", `no hardware WebGPU adapter in this browser (drew ${drawn})`);
  expect(drawn).toBe(backend);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __nervixArrival?: { loaded: boolean } }).__nervixArrival?.loaded ?? false), { timeout: 60_000 }).toBe(true);
  await worldReady(page);
  await page.waitForTimeout(2500);
}

/** One sample per presented frame, registered after the R3F loop so it reads this frame's values. */
const startSampler = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as Record<string, unknown> & { __walkRows?: unknown[]; __walkOn?: boolean };
    w.__walkRows = [];
    w.__walkOn = true;
    const tick = (ts: number) => {
      if (!w.__walkOn) return;
      const s = w.__nervixScene as { scene: { getObjectByName(n: string): { position: { x: number; z: number; clone(): { y: number; project(c: unknown): { x: number } } } } | undefined }; camera: { position: { x: number; y: number; z: number }; updateMatrixWorld(): void } } | undefined;
      const pl = s?.scene.getObjectByName("player");
      if (s && pl) {
        const v = pl.position.clone();
        v.y = 1;
        s.camera.updateMatrixWorld();
        const sx = v.project(s.camera).x;
        const c = s.camera.position;
        w.__walkRows!.push({ ts, tier: document.querySelector("canvas")?.dataset.quality ?? null, px: pl.position.x, pz: pl.position.z, cx: c.x, cy: c.y, cz: c.z, sx });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

const stopSampler = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __walkRows: unknown[]; __walkOn: boolean };
    w.__walkOn = false;
    return w.__walkRows;
  }) as Promise<Row[]>;

/** Canvas-only PNG frames from the compositor (every presented frame, scaled to `width`). */
/** Hides the HTML overlays and waits until a canvas-only frame has been composited, so the
 * first screencast frame never shows a toast or HUD that was still on screen. */
async function hideOverlays(page: Page) {
  const style = await page.addStyleTag({ content: CANVAS_ONLY_STYLE });
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  await page.waitForTimeout(100);
  return style;
}

async function screencast(cdp: CDPSession, width: number) {
  const frames: Buffer[] = [];
  const onFrame = (f: { data: string; sessionId: number }) => {
    frames.push(Buffer.from(f.data, "base64"));
    void cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => undefined);
  };
  cdp.on("Page.screencastFrame", onFrame);
  await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1, maxWidth: width, maxHeight: Math.round((width * 9) / 16) });
  const stop = async () => {
    await cdp.send("Page.stopScreencast");
    cdp.off("Page.screencastFrame", onFrame);
    return frames.map((png) => PNG.sync.read(png));
  };
  return Object.assign(stop, { count: () => frames.length });
}

const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const sd = (v: readonly number[]) => Math.sqrt(mean(v.map((x) => (x - mean(v)) ** 2)));
const p95 = (v: readonly number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length * 0.95)];

function walkMetrics(rows: readonly Row[], idleDistance: number, widthPx: number) {
  const pairs = rows.slice(1).map((b, i) => ({ a: rows[i], b, dt: (b.ts - rows[i].ts) / 1000 })).filter((p) => p.dt > 0);
  const player = pairs.map(({ a, b, dt }) => Math.hypot(b.px - a.px, b.pz - a.pz) / dt);
  const camera = pairs.map(({ a, b, dt }) => Math.hypot(b.cx - a.cx, b.cy - a.cy, b.cz - a.cz) / dt);
  const distance = rows.map((r) => Math.hypot(r.cx - r.px, r.cz - r.pz));
  const steps = (v: readonly number[]) => v.slice(1).map((x, i) => Math.abs(x - v[i]));
  return {
    frames: rows.length,
    playerSpeed: { mean: mean(player), cv: sd(player) / mean(player), maxStep: Math.max(...steps(player)) },
    cameraSpeed: { mean: mean(camera), cv: sd(camera) / mean(camera), maxStep: Math.max(...steps(camera)) },
    distance: { mean: mean(distance), sd: sd(distance), idle: idleDistance },
    avatarJitterPx: p95(steps(rows.map((r) => (r.sx * widthPx) / 2))),
    tiers: [...new Set(rows.map((r) => r.tier))],
  };
}

/**
 * The diagnosis stills were taken after 3 s of W from the spawn (x 19 -> about 6.6). Wall-clock holds
 * overshoot on a loaded machine (the pose is a frame stale, a frame can walk up to 250 ms, and the
 * key-up arrives frames later), so the walk is driven in the page: W is let go from a rAF callback
 * once the walk passes POOL_APPROACH_X, then short pulses whose key edges are stamped exactly
 * pulse-length apart close in on POOL_TARGET_X. A pulse can only be shortened (catch-up limit),
 * never lengthened, so it cannot overshoot.
 */
const POOL_APPROACH_X = 10.5;
const POOL_TARGET_X = 6.75;
/** Close enough to the target: the pool pose is checked against 6 < x < 7.5. */
const POOL_CLOSE_X = 7.3;
const PULSE_MAX_S = 0.1;
const MAX_PULSES = 40;
/** CT6 easing (PlayerController travelStep): WALK_SPEED m/s, accelerating at 9/s and braking at 18/s. */
const WALK_SPEED = 4.2, EASE_IN = 9, EASE_OUT = 18;
/** Metres walked from a standstill by a W pulse of `s` simulated seconds, braking included. */
const pulseDistance = (s: number) => WALK_SPEED * (s - (1 - Math.exp(-EASE_IN * s)) / EASE_OUT);
/** The longest pulse (s, at most PULSE_MAX_S) that walks no further than `metres` (bisection). */
function pulseFor(metres: number) {
  if (pulseDistance(PULSE_MAX_S) <= metres) return PULSE_MAX_S;
  const solve = (lo: number, hi: number, n: number): number =>
    n === 0 ? lo : pulseDistance((lo + hi) / 2) <= metres ? solve((lo + hi) / 2, hi, n - 1) : solve(lo, (lo + hi) / 2, n - 1);
  return solve(0, PULSE_MAX_S, 20);
}

async function walkToPool(page: Page) {
  await page.keyboard.down("w");
  await page.evaluate((stopX) => new Promise<void>((done) => {
    const watch = () => {
      const p = (window as unknown as { __nervixPlayer?: { x: number } }).__nervixPlayer;
      if (p && p.x <= stopX) {
        window.dispatchEvent(new KeyboardEvent("keyup", { key: "w" }));
        done();
      } else requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  }), POOL_APPROACH_X);
  await page.keyboard.up("w");
  for (let pulses = 0, at = await standStill(page); at.x > POOL_CLOSE_X && pulses < MAX_PULSES; pulses++) {
    await pulseW(page, pulseFor(at.x - POOL_TARGET_X) * 1000);
    at = await standStill(page);
  }
}

/** Hold W for exactly `ms` inside one rAF callback: both edges are stamped `ms` apart. */
const pulseW = (page: Page, ms: number) =>
  page.evaluate((hold) => new Promise<void>((done) => requestAnimationFrame(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "w" }));
    const until = performance.now() + hold;
    while (performance.now() < until);
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "w" }));
    done();
  })), ms);

for (const backend of BACKENDS) {
  test(`walking the street on ${backend} is steady and the sky and middle never go dark, red or flicker`, async ({ page }) => {
    test.skip(!hasHardwareGl(process.env), "per-presented-frame checks need the GPU (PW_GL=metal); SwiftShader draws this district at 1-2 fps");
    test.setTimeout(180_000);
    await enter(page, backend);
    const box = (await page.locator("canvas").boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const tierAtStart = await page.locator("canvas").getAttribute("data-quality");

    // 1. The fountain pool, at the diagnosis pose, cursor centred (mouse-steer dead zone).
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await walkToPool(page);
    const pose = await standStill(page);
    expect(pose.x, "the pool pose matches the diagnosis stills").toBeGreaterThan(6);
    expect(pose.x).toBeLessThan(7.5);
    const style = await hideOverlays(page);
    const poolStop = await screencast(cdp, 1280);
    await waitForFrames(poolStop.count, POOL_CAPTURE);
    const poolFrames = await poolStop();
    const pool: RegionStats[] = poolFrames.map((f) => regionStats(f, POOL));
    expect(poolFrames.length, "pool frames captured").toBeGreaterThan(POOL_FRAMES_ABOVE);
    expect(colourProblems(pool, RED_LIMITS.pool), "fountain pool (middle of the view)").toEqual([]);
    await style.evaluate((el) => el.remove());

    // 2. The street: to the start of a clear line, face west, then 10 s of W.
    const L = await layout(page);
    await walkRoute(page, STREET_START.x, STREET_START.z, 0.6, L);
    const at = (await player(page))!;
    const diff = Math.atan2(Math.sin(Math.PI / 2 - at.yaw), Math.cos(Math.PI / 2 - at.yaw));
    if (Math.abs(diff) > 0.01) await dragLook(page, -diff / 0.005);
    await page.waitForTimeout(1500);
    const still = (await player(page))!;
    const idleDistance = Math.hypot(still.cx - still.x, still.cz - still.z);

    await hideOverlays(page);
    // The still start pose is the same every run: its sky and middle are held to the clean reference.
    const startStop = await screencast(cdp, 1280);
    await page.waitForTimeout(600);
    const startFrames = await startStop();
    expect(startFrames.length, "start pose frames captured").toBeGreaterThan(3);
    const startSky = startFrames.map((f) => regionStats(f, SKY));
    const startMiddle = startFrames.map((f) => regionStats(f, MIDDLE));
    writeFileSync(new URL(`street-start-${backend}.png`, EVIDENCE), PNG.sync.write(startFrames.at(-1) as PNG));
    await startSampler(page);
    const streetStop = await screencast(cdp, 320);
    const t0 = await page.evaluate(() => document.timeline.currentTime as number);
    await page.keyboard.down("w");
    await page.waitForTimeout(WALK_MS);
    await page.keyboard.up("w");
    const t1 = await page.evaluate(() => document.timeline.currentTime as number);
    const streetFrames = await streetStop();
    const rows = await stopSampler(page);
    const walking = rows.filter((r) => r.ts >= t0 + WARMUP_MS && r.ts <= t1 - 50);

    const m = walkMetrics(walking, idleDistance, box.width);
    const sky = streetFrames.map((f) => regionStats(f, SKY));
    const middle = streetFrames.map((f) => regionStats(f, MIDDLE));
    const maxRed = (v: readonly RegionStats[]) => Math.max(...v.map((f) => f.red));
    const maxWarmth = (v: readonly RegionStats[]) => Math.max(...v.map((f) => f.warmth));
    const report = {
      backend, tier: tierAtStart, pose, pool: { frames: pool.length, worst: pool.reduce((w, s) => (s.dark > w.dark ? s : w), pool[0]) }, street: m,
      maxRed: { pool: maxRed(pool), sky: maxRed(sky), middle: maxRed(middle) },
      maxWarmth: { pool: maxWarmth(pool), sky: maxWarmth(sky), middle: maxWarmth(middle) },
      start: { red: { sky: maxRed(startSky), middle: maxRed(startMiddle) }, warmth: { sky: maxWarmth(startSky), middle: maxWarmth(startMiddle) } },
      screencastFrames: streetFrames.length,
    };
    mkdirSync(EVIDENCE, { recursive: true });
    writeFileSync(new URL(`street-walk-${backend}.json`, EVIDENCE), `${JSON.stringify(report, null, 2)}\n`);
    // The frame whose middle is darkest, for review next to the numbers.
    const darkest = middle.reduce((best, s, i) => (s.dark > middle[best].dark ? i : best), 0);
    writeFileSync(new URL(`street-walk-darkest-middle-${backend}.png`, EVIDENCE), PNG.sync.write(streetFrames[darkest] as PNG));

    expect(walking.length, "presented frames sampled while walking").toBeGreaterThan(400);
    expect(m.playerSpeed.mean).toBeGreaterThan(4);
    expect(m.playerSpeed.cv, "player speed per presented frame is steady").toBeLessThan(LIMITS.speedCv);
    expect(m.cameraSpeed.cv, "camera speed per presented frame is steady").toBeLessThan(LIMITS.speedCv);
    expect(m.playerSpeed.maxStep, "no player lurch between frames (m/s)").toBeLessThan(LIMITS.speedStep);
    expect(m.cameraSpeed.maxStep, "no camera jump between frames (m/s)").toBeLessThan(LIMITS.speedStep);
    expect(m.distance.sd, "camera-to-player distance holds while walking").toBeLessThan(LIMITS.distanceSd);
    expect(Math.abs(m.distance.mean - idleDistance), "walking frames the avatar like standing").toBeLessThan(LIMITS.distanceVsIdle);
    expect(m.avatarJitterPx, "avatar screen jitter (px, p95)").toBeLessThan(LIMITS.avatarJitterPx);
    expect(m.tiers, "no quality tier change while walking").toEqual([tierAtStart]);
    expect(await page.locator("canvas").getAttribute("data-quality")).toBe(tierAtStart);
    expect(streetFrames.length, "street frames captured").toBeGreaterThan(100);
    expect(colourProblems(startSky, START_LIMITS.sky), "sky band at the start pose").toEqual([]);
    expect(colourProblems(startMiddle, START_LIMITS.middle), "middle of the view at the start pose").toEqual([]);
    expect(colourProblems(sky, RED_LIMITS.sky), "sky band").toEqual([]);
    expect(colourProblems(middle, RED_LIMITS.middle), "middle of the view").toEqual([]);
  });
}
