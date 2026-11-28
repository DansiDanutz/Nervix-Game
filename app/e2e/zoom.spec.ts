import { test, expect, type Page } from "@playwright/test";
import { signInAs } from "./helpers/walk";
import { WHEEL_ZOOM_PER_PX } from "../src/input/zoom.ts";

/**
 * CT6 camera zoom: the wheel over the canvas zooms, Z and a double-click reset,
 * R (turn right) keeps the zoom, and Z typed into the chat never resets. Reads the DEV-only
 * `window.__nervixPlayer.zoom` (the target zoom level; 1 is the judged camera).
 * The wheel is multiplicative: deltaY px scales the level by e^(WHEEL_ZOOM_PER_PX * px).
 * Fixture sessions on the throwaway E2E database.
 */
type ZoomDebug = { zoom?: number; cy: number };

const debug = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nervixPlayer?: ZoomDebug }).__nervixPlayer ?? null);
/** The level after wheeling `px` from the default. */
const wheeled = (px: number) => Math.exp(WHEEL_ZOOM_PER_PX * px);
const zoomOf = async (page: Page) => (await debug(page))?.zoom ?? null;
const chatInput = (page: Page) => page.getByTestId("player-chat-input");

async function wheelOverCanvas(page: Page, deltaY: number) {
  const box = (await page.locator("canvas").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, deltaY);
}

test("arrival is at the default zoom; the wheel over the canvas zooms out and in", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  expect(await zoomOf(page)).toBe(1);
  const ground = (await debug(page))!.cy;
  await wheelOverCanvas(page, 300);
  await expect.poll(() => zoomOf(page)).toBeCloseTo(wheeled(300), 5);
  // The camera rises as the boom lengthens and lifts.
  await expect.poll(async () => (await debug(page))!.cy).toBeGreaterThan(ground + 0.5);
  await wheelOverCanvas(page, -500);
  await expect.poll(() => zoomOf(page)).toBeCloseTo(wheeled(-200), 5);
  expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
});

test("Z and a double-click reset the zoom; turning with R keeps it", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  await wheelOverCanvas(page, 400);
  await expect.poll(() => zoomOf(page)).toBeCloseTo(wheeled(400), 5);
  await page.locator("canvas").click({ position: { x: 10, y: 10 } }); // focus the world, off any button
  await page.keyboard.press("r");
  await page.waitForTimeout(200);
  expect(await zoomOf(page)).toBeCloseTo(wheeled(400), 5);
  await page.keyboard.press("z");
  await expect.poll(() => zoomOf(page)).toBe(1);
  await wheelOverCanvas(page, 200);
  await expect.poll(() => zoomOf(page)).toBeCloseTo(wheeled(200), 5);
  await page.locator("canvas").dblclick({ position: { x: 10, y: 10 } });
  await expect.poll(() => zoomOf(page)).toBe(1);
});

test("Z typed into the chat does not reset the zoom", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  await expect(page.getByTestId("player-chat")).toBeVisible();
  await wheelOverCanvas(page, 300);
  await expect.poll(() => zoomOf(page)).toBeCloseTo(wheeled(300), 5);
  await page.locator("canvas").click({ position: { x: 10, y: 10 } });
  await page.keyboard.press("t");
  await expect(chatInput(page)).toBeFocused();
  await page.keyboard.type("zzz");
  await page.waitForTimeout(300);
  expect(await zoomOf(page)).toBeCloseTo(wheeled(300), 5);
  await expect(chatInput(page)).toHaveValue("zzz");
});
