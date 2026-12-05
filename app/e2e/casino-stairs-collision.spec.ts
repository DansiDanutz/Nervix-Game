import { test, expect, type Page } from "@playwright/test";
import { layout } from "./helpers/walk";

/**
 * Regression E2E for:
 *   1. Walking smoothly UP the east canted red-carpet casino staircase (y 0 -> 0.75 m) and entering
 *      the OpenPlayers Casino from that entrance.
 *   2. Walking smoothly UP the salon's imperial grand staircase (y 0 -> 2.1 m).
 *   3. Walking smoothly UP the main front casino staircase (y 0 -> 0.6 m) right into the reveal
 *      and entering the casino from the front doors as well.
 *   4. Solid collision blocking players from walking through the casino doors/walls, east portal
 *      body, and arcade shop counters.
 */
type Player = { x: number; y: number; z: number; yaw: number; cx: number; cy: number; cz: number; lookY: number; t: number };

/** Where leaving the casino puts the player: 2.6 m back from the front doors (0, -9.7), see arrival() in scene/slice.ts. */
const CASINO_EXIT = { x: 0, z: -7.1 };

const player = (page: Page) => page.evaluate(() => (window as unknown as { __nervixPlayer?: Player }).__nervixPlayer ?? null);
const placeOf = (page: Page) => page.getByTestId("place-hint").getAttribute("data-place");

async function signInAs(page: Page, session: string) {
  await page.context().addCookies([{ name: "nervix_session", value: session, domain: "127.0.0.1", path: "/" }]);
  await page.goto("/");
  await page.locator("canvas").waitFor();
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
}

async function turnTo(page: Page, tx: number, tz: number) {
  const box = (await page.locator("canvas").boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const p = (await player(page))!;
  const want = Math.atan2(-(tx - p.x), -(tz - p.z));
  let diff = want - p.yaw;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  if (Math.abs(diff) <= 0.04) return;
  const dx = -diff / 0.005;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  const steps = 8;
  for (let i = 1; i <= steps; i++) await page.mouse.move(cx + (dx * i) / steps, cy, { steps: 2 });
  await page.mouse.up();
}

async function walkTo(page: Page, tx: number, tz: number, reach = 0.75) {
  for (let leg = 0; leg < 14; leg++) {
    const p = (await player(page))!;
    if (Math.hypot(tx - p.x, tz - p.z) < reach) return p;
    await turnTo(page, tx, tz);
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
    await page.waitForTimeout(100);
  }
  const p = (await player(page))!;
  throw new Error(`could not reach (${tx}, ${tz}); stuck at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`);
}

async function pushToward(page: Page, tx: number, tz: number, holdMs = 1200) {
  await turnTo(page, tx, tz);
  await page.keyboard.down("w");
  await page.waitForTimeout(holdMs);
  await page.keyboard.up("w");
  await page.waitForTimeout(120);
  return (await player(page))!;
}

test("east red-carpet casino stairs climb smoothly and enter the salon; salon grand stair climbs too", async ({ page }) => {
  test.setTimeout(150_000);
  await signInAs(page, "sess_fixture_visitor");

  const start = (await player(page))!;
  expect(start.y).toBeCloseTo(0, 2);

  // Approach the canted east red-carpet runner cleanly from spawn, clearing plaza_planter_right.
  await walkTo(page, 14.5, -2.5, 1.0);
  await walkTo(page, 12.6, -5.3, 0.8);
  const foot = (await player(page))!;
  expect(foot.y).toBeLessThan(0.15);

  // Climb all 5 red-carpet steps up to the top landing (y = 0.75 m).
  await walkTo(page, 10.05, -7.9, 0.55);
  await expect.poll(async () => (await player(page))!.y, { timeout: 5_000 }).toBeGreaterThanOrEqual(0.68);
  const landing = (await player(page))!;
  expect(landing.y).toBeLessThanOrEqual(0.78);
  expect(landing.cy).toBeGreaterThan(start.cy + 0.5);

  if (process.env.STAIR_SHOT) {
    await page.screenshot({ path: process.env.STAIR_SHOT });
  }

  // Attempting to push straight through the closed east portal wall stops cleanly on the landing.
  const againstWall = await pushToward(page, 8.5, -9.5, 900);
  const u = ((againstWall.x - 7.8) + (-againstWall.z - 6.6)) * Math.SQRT1_2;
  const v = ((againstWall.x - 7.8) - (-againstWall.z - 6.6)) * Math.SQRT1_2;
  expect(u).toBeGreaterThan(0.5);
  expect(v).toBeGreaterThan(0.2); // never clips behind v = 0 into the pavilion wall

  // Enter the OpenPlayers Casino from the east red-carpet entrance via E.
  await expect(page.getByTestId("place-hint")).toContainText("Enter OpenPlayers Casino");
  await page.keyboard.press("e");
  await expect.poll(() => placeOf(page), { timeout: 15_000 }).toBe("venue");
  // Landed on the salon spawn (beside the reception desk), not still on the plaza steps.
  const spawn = (await layout(page)).salon.spawn;
  await expect.poll(async () => {
    const p = await player(page);
    return p ? Math.hypot(p.x - spawn.x, p.z - spawn.z) : 99;
  }, { timeout: 15_000 }).toBeLessThan(0.5);

  // Inside the salon, walk left around the reception desk (x 0.25..3.75, z 1.55..3.35), then climb
  // the imperial grand staircase onto the half landing (y = 2.1 m).
  await walkTo(page, -1.2, 2.2, 0.7);
  await walkTo(page, -0.4, 0.8, 0.7);
  await walkTo(page, 0, -2.2, 0.7);
  await expect.poll(async () => (await player(page))!.y, { timeout: 5_000 }).toBeGreaterThanOrEqual(1.9);
});

test("main front casino stairs enter cleanly and buildings/arcade counters block walking through", async ({ page }) => {
  test.setTimeout(150_000);
  await signInAs(page, "sess_fixture_visitor");

  // Walk past the east planter and fountain to the foot of the main front casino stairs, then climb to the reveal.
  await walkTo(page, 13.0, -1.0, 1.0);
  await walkTo(page, 6.5, -2.2, 1.0);
  await walkTo(page, 3.8, -5.4, 0.9);
  await walkTo(page, 0.0, -5.6, 0.9);
  await walkTo(page, 0.0, -8.5, 0.6);
  await expect.poll(async () => (await player(page))!.y, { timeout: 5_000 }).toBeGreaterThanOrEqual(0.55);

  // Pushing into the closed front casino doors stops before the sunburst leaf (z = -9.2).
  const atDoors = await pushToward(page, 0.0, -11.0, 900);
  expect(atDoors.z).toBeGreaterThan(-9.05);

  // Enter the casino from the main front doors via E, then step back out onto the plaza.
  await expect(page.getByTestId("place-hint")).toContainText("Enter OpenPlayers Casino");
  await page.keyboard.press("e");
  await expect.poll(() => placeOf(page), { timeout: 15_000 }).toBe("venue");

  // Return to plaza and verify solid collision blocks walking through an arcade shop counter.
  const beforeLeaving = (await player(page))!;
  await page.keyboard.press("Escape");
  await expect.poll(() => placeOf(page), { timeout: 15_000 }).toBe("plaza");
  await expect.poll(async () => (await player(page))?.z ?? 0, { timeout: 15_000 }).toBeLessThan(-5.5);
  // The square compiles its shaders before its first draw and takes no input until then, and the
  // DEV pose hook keeps the last pose of the previous canvas meanwhile (at the doors, z = -8.85,
  // which also passes the check above). Wait for the pose of the new canvas: the step back from
  // the front doors, facing them, on the top landing.
  await expect
    .poll(async () => { const p = await player(page); return p ? Math.hypot(p.x - CASINO_EXIT.x, p.z - CASINO_EXIT.z) : null; },
      { timeout: 30_000, message: "the player never arrived back outside the front doors" })
    .toBeLessThan(0.05);
  const outside = (await player(page))!;
  expect(outside.t, "the pose comes from the square's own canvas, not the one left behind").not.toBe(beforeLeaving.t);
  expect(outside.yaw).toBeCloseTo(0, 2);
  expect(outside.y).toBeGreaterThanOrEqual(0.55);

  await walkTo(page, -6.5, -2.0, 1.2);
  await walkTo(page, -14.5, 5.0, 1.2);
  await walkTo(page, -15.5, 9.8, 0.8);
  const atCounter = await pushToward(page, -15.5, 13.0, 1100);
  // Arcade shop counter starts at z = 11.0 -> player (r = 0.35) must stop before z = 10.95.
  expect(atCounter.z).toBeLessThan(10.95);
});
