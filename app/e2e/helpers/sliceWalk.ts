import { expect, test, type Page } from "@playwright/test";
import { freshPose, worldReady } from "./frames";
import { expectSpawned } from "./spawn";
import { SALON_DESK_PIER_LANE, SALON_FRONT_OF_DESK } from "./walk";

/**
 * Keyboard-and-mouse walking for slice specs: sign in with a fixture cookie,
 * turn by dragging, hold W, detour around plaza obstacles, and walk the
 * street → OpenPoker → OpenPlayers route. Mirrors the private helpers in
 * route.spec.ts (that file is not edited by C3; the lead may switch it to
 * import from here).
 */
type Player = { x: number; z: number; yaw: number };
type Box = { minX: number; maxX: number; minZ: number; maxZ: number };
type Pt = { x: number; z: number };
export type Layout = {
  facade_door: Pt & { yaw?: number };
  salon: { spawn: Pt; exit: Pt; openplayers_door: Pt; obstacles?: Box[] };
  plaza?: { obstacles: Box[] };
};

const DRAG_SENSITIVITY = 0.005;
const PAD = 0.35 + 0.2; // player radius + margin
const CLEAR = 1.1; // how far outside an obstacle corner a detour waypoint sits
/** Wall-clock gap between distance polls while W is held; each poll also waits for a fresh frame. */
const POLL_MS = 50;
/** A poll only counts as progress when the player is at least this much closer than ever before (m). */
const MIN_GAIN = 0.05;
/** Polls in a row (each on a new frame) with no distance gain before walkTo gives up as stuck. */
const NO_PROGRESS_POLLS = 40;
/** How far the distance may grow within one leg before W is released and the player turns again (m). */
const DRIFT = 0.05;
/** Pause after releasing W so braking settles before the next turn. */
const SETTLE_MS = 120;
/** How close (m) a pose must be to the salon spawn anchor to count as the salon teleport having landed. */
const SPAWN_EPS = 0.5;
/**
 * The salon GLB load can block the page's main thread for tens of seconds under SwiftShader with a
 * second page live (seen: 19 s between two pose reads), the same bound frames.ts gives the arrival
 * world. A wait for a condition, not a test timeout.
 */
const SALON_WAIT_MS = 60_000;

export const player = (page: Page) => page.evaluate(() => (window as unknown as { __nervixPlayer?: Player }).__nervixPlayer ?? null);
export const placeOf = (page: Page) => page.getByTestId("place-hint").getAttribute("data-place");

export async function signInAs(page: Page, session: string) {
  await page.context().addCookies([{ name: "nervix_session", value: session, domain: "127.0.0.1", path: "/" }]);
  await page.goto("/");
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  await worldReady(page);
}

export async function layout(page: Page): Promise<Layout> {
  return page.evaluate(async () => (await (await fetch("/slice/manifest.json")).json()).runtime_layout);
}

async function turnToward(page: Page, p: Player, tx: number, tz: number) {
  const want = Math.atan2(-(tx - p.x), -(tz - p.z));
  const diff = Math.atan2(Math.sin(want - p.yaw), Math.cos(want - p.yaw));
  if (Math.abs(diff) <= 0.05) return;
  const box = (await page.locator("canvas").boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const dx = -diff / DRAG_SENSITIVITY;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  const steps = 8;
  for (let i = 1; i <= steps; i++) await page.mouse.move(cx + (dx * i) / steps, cy, { steps: 2 });
  await page.mouse.up();
}

type Progress = { best: number; stalled: number };

const distanceTo = (p: Pt, tx: number, tz: number) => Math.hypot(tx - p.x, tz - p.z);

/** The next progress state after a poll at distance `d`: a real gain resets the stall count. */
const track = (prev: Progress, d: number): Progress =>
  d < prev.best - MIN_GAIN ? { best: d, stalled: 0 } : { best: prev.best, stalled: prev.stalled + 1 };

/** Hold W toward the target until it is reached, the player drifts away, or progress stops. */
async function holdForward(page: Page, tx: number, tz: number, reach: number, start: Progress, from: number) {
  await page.keyboard.down("w");
  try {
    let progress = start;
    let last = from;
    while (progress.stalled < NO_PROGRESS_POLLS) {
      await page.waitForTimeout(POLL_MS);
      const d = distanceTo(await freshPose(page), tx, tz);
      progress = track(progress, d);
      if (d < reach * 0.7 || d > last + DRIFT) break;
      last = d;
    }
    return progress;
  } finally {
    await page.keyboard.up("w");
  }
}

/**
 * Turn with the mouse until facing the target, then hold W until near it. The budget is progress,
 * not time: a slow but moving walk keeps going, and NO_PROGRESS_POLLS polls without getting closer fail fast.
 */
export async function walkTo(page: Page, tx: number, tz: number, reach = 1.6) {
  let progress: Progress = { best: Infinity, stalled: 0 };
  while (progress.stalled < NO_PROGRESS_POLLS) {
    const p = (await player(page))!;
    const d = distanceTo(p, tx, tz);
    if (d < reach) return p;
    await turnToward(page, p, tx, tz);
    progress = await holdForward(page, tx, tz, reach, track(progress, d), d);
    await page.waitForTimeout(SETTLE_MS);
  }
  const p = (await player(page))!;
  throw new Error(
    `could not reach (${tx}, ${tz}): no progress in ${NO_PROGRESS_POLLS} polls; stuck at (${p.x}, ${p.z}), closest ${progress.best.toFixed(2)} m`,
  );
}

const inside = (p: Pt, b: Box, pad: number) => p.x > b.minX - pad && p.x < b.maxX + pad && p.z > b.minZ - pad && p.z < b.maxZ + pad;

function crosses(a: Pt, b: Pt, box: Box, pad: number) {
  let t0 = 0;
  let t1 = 1;
  const d = { x: b.x - a.x, z: b.z - a.z };
  for (const [p, dp, lo, hi] of [[a.x, d.x, box.minX - pad, box.maxX + pad], [a.z, d.z, box.minZ - pad, box.maxZ + pad]] as const) {
    if (Math.abs(dp) < 1e-9) {
      if (p <= lo || p >= hi) return false;
      continue;
    }
    const ta = (lo - p) / dp;
    const tb = (hi - p) / dp;
    t0 = Math.max(t0, Math.min(ta, tb));
    t1 = Math.min(t1, Math.max(ta, tb));
    if (t0 >= t1) return false;
  }
  return true;
}

function planRoute(from: Pt, to: Pt, obstacles: Box[], depth = 0): Pt[] {
  const hit = obstacles.find((o) => crosses(from, to, o, PAD));
  if (!hit || depth > 3) return [to];
  const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);
  const corners: Pt[] = [
    { x: hit.minX - CLEAR, z: hit.minZ - CLEAR }, { x: hit.maxX + CLEAR, z: hit.minZ - CLEAR },
    { x: hit.minX - CLEAR, z: hit.maxZ + CLEAR }, { x: hit.maxX + CLEAR, z: hit.maxZ + CLEAR },
  ]
    .filter((c) => !obstacles.some((o) => inside(c, o, PAD)))
    .filter((c) => !crosses(from, c, hit, PAD) && !crosses(c, to, hit, PAD))
    .sort((a, b) => dist(from, a) + dist(a, to) - (dist(from, b) + dist(b, to)));
  if (corners.length === 0) return [to];
  return [...planRoute(from, corners[0], obstacles, depth + 1), ...planRoute(corners[0], to, obstacles, depth + 1)];
}

export async function walkRoute(page: Page, tx: number, tz: number, reach: number, obstacles: Box[]) {
  const p = (await player(page))!;
  const route = planRoute({ x: p.x, z: p.z }, { x: tx, z: tz }, obstacles);
  for (const wp of route.slice(0, -1)) await walkTo(page, wp.x, wp.z, 0.9);
  return walkTo(page, tx, tz, reach);
}

/** The point 2 m in front of the OpenPoker facade door, where its "Enter OpenPlayers Casino" prompt shows. */
const openPokerApproach = (L: Layout): Pt => ({
  x: L.facade_door.x + Math.sin(L.facade_door.yaw ?? 0) * 2,
  z: L.facade_door.z + Math.cos(L.facade_door.yaw ?? 0) * 2,
});

/** Street → the OpenPoker facade door, around the plaza obstacles, by keyboard and mouse only. */
export async function walkToOpenPokerDoor(page: Page, L: Layout) {
  await test.step("walk to OpenPoker door", async () => {
    const door = openPokerApproach(L);
    await walkRoute(page, door.x, door.z, 1.0, L.plaza?.obstacles ?? []);
    await expect(page.getByTestId("place-hint")).toContainText("Enter OpenPlayers Casino");
  });
}

/** The salon places the player on its spawn anchor; until then the pose is still the plaza one. */
const atSalonSpawn = (p: Pt | null, L: Layout) => p !== null && distanceTo(p, L.salon.spawn.x, L.salon.spawn.z) < SPAWN_EPS;

/** From the OpenPoker door (walking back to it if the player moved off) → salon → OpenPlayers's house. */
export async function enterOpenPlayersFromOpenPokerDoor(page: Page, L: Layout) {
  await test.step("enter OpenPlayers from the OpenPoker door", async () => {
    const door = openPokerApproach(L);
    await walkTo(page, door.x, door.z, 1.0);
    await expect(page.getByTestId("place-hint")).toContainText("Enter OpenPlayers Casino");
    await page.keyboard.press("e");
    await expect.poll(() => placeOf(page)).toBe("venue");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1500);
    // The salon teleport can land after "venue" under load: plan the route from the salon spawn, not the plaza pose.
    await expect.poll(async () => atSalonSpawn(await player(page), L), { timeout: SALON_WAIT_MS }).toBe(true);
    // Round the front of the reception desk (the spawn stands beside it), east through the lane between the
    // desk and the alcove pier (the planner finds no corner round the pier there), then around the tables.
    await walkTo(page, SALON_FRONT_OF_DESK.x, SALON_FRONT_OF_DESK.z, 0.5);
    for (const wp of SALON_DESK_PIER_LANE) await walkTo(page, wp.x, wp.z, 0.5);
    await walkRoute(page, L.salon.openplayers_door.x, L.salon.openplayers_door.z, 1.4, L.salon.obstacles ?? []);
    await expect(page.getByTestId("place-hint")).toContainText("Enter OpenPlayers");
    await page.keyboard.press("Enter");
    await expect.poll(() => placeOf(page)).toBe("house:bld_openplayers");
  });
}

/** Street → OpenPoker doors → salon → OpenPlayers's house, by keyboard and mouse only. */
export async function walkIntoOpenPlayers(page: Page, L: Layout) {
  await walkToOpenPokerDoor(page, L);
  await enterOpenPlayersFromOpenPokerDoor(page, L);
}
