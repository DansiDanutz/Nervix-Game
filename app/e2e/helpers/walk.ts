import { expect, type Page } from "@playwright/test";
import { worldReady } from "./frames";
import { expectSpawned } from "./spawn";

/**
 * Keyboard-and-mouse walking for specs other than route.spec.ts (which keeps
 * its own copy; the lead may switch it to these helpers). Fixture sessions only.
 */
export type Player = {
  x: number; z: number; yaw: number; cx: number; cy: number; cz: number; lookY: number;
  /** Frame time (ms) this pose reflects, whether walking is held, and cumulative simulated seconds of Q/R turning and walking. */
  t: number; held: boolean; turnS: number; walkS: number;
};
export type Box = { minX: number; maxX: number; minZ: number; maxZ: number };
export type Pt = { x: number; z: number };
export type Door = Pt & { yaw: number };
export type Layout = {
  facade_door: Pt & { yaw?: number };
  salon: { spawn: Pt; exit: Pt; openplayers_door: Pt };
  plaza?: { spawn: Door; bounds: Box; obstacles: Box[]; test_builder_door: Door };
};

/** Mouse sensitivity in PlayerController (rad per px). */
const LOOK_SENSITIVITY = 0.005;
const PAD = 0.35 + 0.2;
const CLEAR = 1.1;

export const player = (page: Page) => page.evaluate(() => (window as unknown as { __nervixPlayer?: Player }).__nervixPlayer ?? null);
export const placeOf = (page: Page) => page.getByTestId("place-hint").getAttribute("data-place");

export async function signInAs(page: Page, session: string) {
  await page.context().addCookies([{ name: "nervix_session", value: session, domain: "127.0.0.1", path: "/" }]);
  await page.goto("/");
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  await worldReady(page);
}

export async function layout(page: Page) {
  return page.evaluate(async () => (await (await fetch("/slice/manifest.json")).json()).runtime_layout) as Promise<Layout>;
}

/** Drag on the canvas by dx px (right drag turns right: yaw decreases). */
export async function dragLook(page: Page, dx: number, dy = 0) {
  const box = (await page.locator("canvas").boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  const steps = 8;
  for (let i = 1; i <= steps; i++) await page.mouse.move(cx + (dx * i) / steps, cy + (dy * i) / steps, { steps: 2 });
  await page.mouse.up();
}

/** Turn on the spot until the player faces `yaw` (0 faces -z). */
export async function faceYaw(page: Page, yaw: number) {
  for (let i = 0; i < 4; i++) {
    const p = (await player(page))!;
    const diff = Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw));
    if (Math.abs(diff) < 0.05) return;
    await dragLook(page, -diff / LOOK_SENSITIVITY);
    await page.waitForTimeout(150);
  }
}

export async function walkTo(page: Page, tx: number, tz: number, reach = 1.6) {
  for (let leg = 0; leg < 12; leg++) {
    const p = (await player(page))!;
    if (Math.hypot(tx - p.x, tz - p.z) < reach) return p;
    const want = Math.atan2(-(tx - p.x), -(tz - p.z));
    const diff = Math.atan2(Math.sin(want - p.yaw), Math.cos(want - p.yaw));
    if (Math.abs(diff) > 0.05) await dragLook(page, -diff / LOOK_SENSITIVITY);
    await page.keyboard.down("w");
    let last = Math.hypot(tx - p.x, tz - p.z);
    for (let t = 0; t < 40; t++) {
      await page.waitForTimeout(50);
      const q = (await player(page))!;
      const d = Math.hypot(tx - q.x, tz - q.z);
      if (d < reach * 0.7 || d > last + 0.05) break;
      last = d;
    }
    await page.keyboard.up("w");
    await page.waitForTimeout(120);
  }
  const p = (await player(page))!;
  throw new Error(`could not reach (${tx}, ${tz}); stuck at (${p.x}, ${p.z})`);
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

export async function walkRoute(page: Page, tx: number, tz: number, reach: number, L: Layout) {
  const p = (await player(page))!;
  const obstacles = L.plaza?.obstacles ?? [];
  const route = planRoute({ x: p.x, z: p.z }, { x: tx, z: tz }, obstacles);
  for (const wp of route.slice(0, -1)) await walkTo(page, wp.x, wp.z, 0.9);
  return walkTo(page, tx, tz, reach);
}

/** Stand at the plaza side of the Test Builder door, with its prompt showing. */
export async function walkToTestBuilderDoor(page: Page, L: Layout) {
  const d = L.plaza?.test_builder_door;
  const at = d ? { x: d.x + Math.sin(d.yaw) * 1.2, z: d.z + Math.cos(d.yaw) * 1.2 } : { x: 6, z: 6.2 };
  await walkRoute(page, at.x, at.z, 1.0, L);
  await expect(page.getByTestId("place-hint")).toContainText("Enter Test Builder");
}

/**
 * Open floor in front of the reception desk (x 0.25..3.75, z 1.55..3.35). The salon spawn stands
 * beside the desk, so a walk from it to the OpenPlayers door goes round the front of the desk first.
 */
export const SALON_FRONT_OF_DESK: Readonly<Pt> = Object.freeze({ x: 0.6, z: 4.4 });

/**
 * From the front of the desk, the way east to the OpenPlayers door is one lane: between the reception
 * desk (z up to 3.35) and the alcove arch's front pier (alcove_plate_pier_front, x 4.2..4.8, z 4.5..5.0,
 * a column behind it). A player's centre (radius 0.35) clears both only at z 3.70..4.15 there; a straight
 * walk at the pier's west face from higher up pins the player in the corner of pier and column. So the
 * walk enters the lane level from the west and leaves it east of the pier, held a little toward the desk,
 * whose long face slides the player on east instead of stopping it.
 */
export const SALON_DESK_PIER_LANE: readonly Readonly<Pt>[] = Object.freeze([
  Object.freeze({ x: 3.0, z: 3.88 }),
  Object.freeze({ x: 5.6, z: 3.88 }),
]);

export async function walkIntoOpenPoker(page: Page, L: Layout) {
  const fx = L.facade_door.x + Math.sin(L.facade_door.yaw ?? 0) * 2;
  const fz = L.facade_door.z + Math.cos(L.facade_door.yaw ?? 0) * 2;
  await walkRoute(page, fx, fz, 1.0, L);
  await expect(page.getByTestId("place-hint")).toContainText("Enter OpenPlayers Casino");
  await page.keyboard.press("e");
  await expect.poll(() => placeOf(page)).toBe("venue");
}
