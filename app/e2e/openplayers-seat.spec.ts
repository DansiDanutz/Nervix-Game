import { test, expect, type Page } from "@playwright/test";
import { layout, placeOf, player, signInAs, walkIntoOpenPoker, walkTo } from "./helpers/walk";
import { casinoExit, SEAT_SPEC } from "../src/world/seats";
import { CLOSE_GRACE_MS } from "../src/world/openPlayersLauncher";
import { BLOCKED_ANNOUNCEMENT, PLAYING_ANNOUNCEMENT } from "../src/world/tableAnnounce";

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
const liveRegion = (page: Page) => page.getByTestId("live-region");
const seatGap = (p: { x: number; z: number }) => Math.hypot(p.x - SEAT.x, p.z - SEAT.z);
const yawGap = (yaw: number) => Math.abs(Math.atan2(Math.sin(yaw - SEAT.yaw), Math.cos(yaw - SEAT.yaw)));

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
  await expect(liveRegion(page)).toContainText(RETURN_LINE);
  await expect(overlay(page)).toHaveCount(0);
  await expect.poll(async () => {
    const p = await player(page);
    return p ? Math.hypot(p.x - EXIT.x, p.z - EXIT.z) : Infinity;
  }).toBeLessThan(0.5);
}

/** The seat teleport lands on a later frame: poll until the player sits on the chair, facing the table. */
async function expectOnSeat(page: Page) {
  await expect.poll(async () => {
    const p = await player(page);
    return p ? seatGap(p) : Infinity;
  }, { timeout: 20_000 }).toBeLessThan(0.05);
  await expect.poll(async () => yawGap((await player(page))!.yaw), { timeout: 20_000 }).toBeLessThan(0.05);
}

/** The app window lands on the stub, opened with the handle kept (no noopener) so the game can close it. */
async function expectAppWindow(popup: Page) {
  await popup.waitForURL(STUB_URL);
  expect(await popup.evaluate(() => window.name)).toBe("openplayers");
  expect(await popup.evaluate(() => window.opener !== null)).toBe(true);
}

/** Opens the app with a key and waits for its window; the game keeps the handle to see it close. */
async function sitWith(page: Page, key: string) {
  const popupOpened = page.waitForEvent("popup");
  await page.keyboard.press(key);
  const popup = await popupOpened;
  await expectAppWindow(popup);
  await expect(overlay(page)).toHaveAttribute("data-table-state", "playing");
  await expect(liveRegion(page)).toContainText(PLAYING_ANNOUNCEMENT);
  return popup;
}

/** A close this soon after opening reads as a popup blocker, so a player's close comes after the grace period. */
const pastCloseGrace = (page: Page) => page.waitForTimeout(CLOSE_GRACE_MS + 250);

test("E at a free seat sits facing the table and opens OpenPlayers in its own window", async ({ page }) => {
  test.setTimeout(240_000);
  const realHits = await stubOpenPlayers(page);
  await walkToSeat(page);
  const popup = await sitWith(page, "e");
  await expectOnSeat(page);
  expect(realHits).toEqual([]);
  await popup.close();
});

test("closing the OpenPlayers app returns the player to the street outside the casino", async ({ page }) => {
  test.setTimeout(240_000);
  const realHits = await stubOpenPlayers(page);
  await walkToSeat(page);
  const popup = await sitWith(page, "Enter");
  await pastCloseGrace(page);
  await popup.close();
  await expectBackOnStreet(page);
  expect(realHits).toEqual([]);
});

test("Esc while seated leaves the table, closes the app window and returns to the street", async ({ page }) => {
  test.setTimeout(240_000);
  const realHits = await stubOpenPlayers(page);
  await walkToSeat(page);
  const popup = await sitWith(page, "e");
  await page.bringToFront();
  await page.keyboard.press("Escape");
  await expect.poll(() => popup.isClosed()).toBe(true);
  await expectBackOnStreet(page);
  expect(realHits).toEqual([]);
});

/** Frame time (ms) the world must draw with W held: the old fixed 600 ms sleep, measured on drawn frames. */
const HOLD_MS = 600;

/** Holds W until the world has drawn frames for HOLD_MS with it down, then releases it. */
async function holdForward(page: Page) {
  const start = (await player(page))!.t;
  await page.keyboard.down("w");
  await expect.poll(async () => (await player(page))!.t, { timeout: 20_000 }).toBeGreaterThan(start + HOLD_MS);
  await page.keyboard.up("w");
  const released = (await player(page))!.t;
  await expect.poll(async () => (await player(page))!.t, { timeout: 20_000 }).toBeGreaterThan(released);
}

test("a blocked window keeps the player seated and still, and Open OpenPlayers retries it", async ({ page }) => {
  test.setTimeout(240_000);
  const realHits = await stubOpenPlayers(page);
  // The first open is refused like a popup blocker; the retry is let through.
  await page.addInitScript(() => {
    const real = window.open.bind(window);
    window.open = (...args) => ((window as unknown as { __allowOpen?: boolean }).__allowOpen ? real(...args) : null);
  });
  await walkToSeat(page);
  await page.keyboard.press("e");
  await expect(overlay(page)).toHaveAttribute("data-table-state", "blocked");
  await expect(page.getByTestId("open-openplayers")).toBeFocused();
  await expect(liveRegion(page)).toContainText(BLOCKED_ANNOUNCEMENT);
  await expectOnSeat(page);
  const before = (await player(page))!;
  await page.locator("canvas").click({ position: { x: 10, y: 10 } });
  await holdForward(page);
  const after = (await player(page))!;
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(0.01);
  expect((after as unknown as { locked: boolean }).locked).toBe(true);

  await page.evaluate(() => { (window as unknown as { __allowOpen?: boolean }).__allowOpen = true; });
  const popupOpened = page.waitForEvent("popup");
  await page.getByTestId("open-openplayers").click();
  const popup = await popupOpened;
  await expectAppWindow(popup);
  await expect(overlay(page)).toHaveAttribute("data-table-state", "playing");
  await page.bringToFront();
  await expect(page.getByTestId("leave-table")).toBeVisible();
  await page.getByTestId("leave-table").click();
  await expect.poll(() => popup.isClosed()).toBe(true);
  await expectBackOnStreet(page);
  expect(realHits).toEqual([]);
});
