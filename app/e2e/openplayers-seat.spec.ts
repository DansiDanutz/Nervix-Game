import { test, expect, type Page } from "@playwright/test";
import { layout, placeOf, player, signInAs, walkIntoOpenPoker, walkTo } from "./helpers/walk";
import { casinoExit, SEAT_SPEC } from "../src/world/seats";

/**
 * The OpenPlayers seat flow: take a seat at a casino poker table, the
 * OpenPlayers app opens in its own window (a stub here: VITE_OPENPLAYERS_URL
 * in playwright.config.ts), and closing it lands the player on the street
 * outside the casino. The real https://dangg.live is never contacted.
 */
const VISITOR = "sess_fixture_visitor";
const STUB_URL = "https://openplayers.e2e.test/play";
/** Table 2, chair at 330 degrees: reachable from the open floor at STAND without squeezing between chairs. */
const SEAT = SEAT_SPEC.seats.find((s) => s.id === "t2_s330")!;
const STAND = { x: -2.25, z: 1.75 };
/** At most 0.79 + 0.45 = 1.24 m from the seat: inside the 1.3 m seat reach wherever walkTo stops. */
const STAND_REACH = 0.45;
const EXIT = casinoExit();
const RETURN_LINE = "Back on the street outside the OpenPlayers Casino";
const overlay = (page: Page) => page.getByTestId("table-overlay");

/** Stub the OpenPlayers app and record any attempt to reach the real one. */
async function stubOpenPlayers(page: Page) {
  const realHits: string[] = [];
  await page.context().route("https://openplayers.e2e.test/**", (r) =>
    r.fulfill({ contentType: "text/html", body: "<!doctype html><title>OpenPlayers stub</title><p>stub table</p>" }));
  await page.context().route("https://dangg.live/**", (r) => {
    realHits.push(r.request().url());
    return r.abort();
  });
  return realHits;
}

async function walkToSeat(page: Page) {
  await signInAs(page, VISITOR);
  await walkIntoOpenPoker(page, await layout(page));
  await walkTo(page, STAND.x, STAND.z, STAND_REACH);
  await expect(page.getByTestId("place-hint")).toContainText("Take a seat");
}

async function expectBackOnStreet(page: Page) {
  await expect.poll(() => placeOf(page), { timeout: 10_000 }).toBe("plaza");
  await expect(page.getByTestId("live-region")).toContainText(RETURN_LINE);
  await expect(page.getByTestId("table-overlay")).toHaveCount(0);
  await expect.poll(async () => {
    const p = await player(page);
    return p ? Math.hypot(p.x - EXIT.x, p.z - EXIT.z) : Infinity;
  }).toBeLessThan(0.5);
}

test("E at a free seat sits facing the table and opens OpenPlayers in its own window", async ({ page }) => {
  test.setTimeout(240_000);
  const realHits = await stubOpenPlayers(page);
  await walkToSeat(page);
  const popupOpened = page.waitForEvent("popup");
  await page.keyboard.press("e");
  const popup = await popupOpened;
  await popup.waitForLoadState();
  expect(popup.url()).toBe(STUB_URL);
  expect(await popup.evaluate(() => window.name)).toBe("openplayers");
  // The handle is kept (no noopener), so the game can tell when the app closes.
  expect(await popup.evaluate(() => window.opener !== null)).toBe(true);
  await expect(overlay(page)).toHaveAttribute("data-table-state", "playing");
  const p = (await player(page))!;
  expect(Math.hypot(p.x - SEAT.x, p.z - SEAT.z)).toBeLessThan(0.05);
  expect(Math.abs(Math.atan2(Math.sin(p.yaw - SEAT.yaw), Math.cos(p.yaw - SEAT.yaw)))).toBeLessThan(0.05);
  expect(realHits).toEqual([]);
  await popup.close();
});

test("closing the OpenPlayers app returns the player to the street outside the casino", async ({ page }) => {
  test.setTimeout(240_000);
  await stubOpenPlayers(page);
  await walkToSeat(page);
  const popupOpened = page.waitForEvent("popup");
  await page.keyboard.press("e");
  const popup = await popupOpened;
  await popup.close();
  await expectBackOnStreet(page);
});

test("Esc while seated leaves the table, closes the app window and returns to the street", async ({ page }) => {
  test.setTimeout(240_000);
  await stubOpenPlayers(page);
  await walkToSeat(page);
  const popupOpened = page.waitForEvent("popup");
  await page.keyboard.press("e");
  const popup = await popupOpened;
  await expect(overlay(page)).toHaveAttribute("data-table-state", "playing");
  await page.bringToFront();
  await page.keyboard.press("Escape");
  await expect.poll(() => popup.isClosed()).toBe(true);
  await expectBackOnStreet(page);
});

test("a blocked window offers Open OpenPlayers and Leave table, and the seated player cannot walk", async ({ page }) => {
  test.setTimeout(240_000);
  await stubOpenPlayers(page);
  await page.addInitScript(() => { window.open = () => null; });
  await walkToSeat(page);
  await page.keyboard.press("e");
  await expect(overlay(page)).toHaveAttribute("data-table-state", "blocked");
  await expect(page.getByTestId("open-openplayers")).toBeVisible();
  // Wait for the seat teleport to land before measuring, so only walking can move the player.
  await expect.poll(async () => {
    const p = await player(page);
    return p ? Math.hypot(p.x - SEAT.x, p.z - SEAT.z) : Infinity;
  }, { timeout: 20_000 }).toBeLessThan(0.05);
  const before = (await player(page))!;
  await page.locator("canvas").click({ position: { x: 10, y: 10 } });
  await page.keyboard.down("w");
  await page.waitForTimeout(600);
  await page.keyboard.up("w");
  // Measure on a frame drawn after the key was held (software GL draws about one frame a second).
  const released = (await player(page))!.t;
  await expect.poll(async () => (await player(page))!.t, { timeout: 20_000 }).toBeGreaterThan(released);
  const after = (await player(page))!;
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(0.01);
  expect((after as unknown as { locked: boolean }).locked).toBe(true);
  await page.getByTestId("leave-table").click();
  await expectBackOnStreet(page);
});
