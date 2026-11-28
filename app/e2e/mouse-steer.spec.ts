import { test, expect, type Page } from "@playwright/test";
import { dragLook, layout, player, signInAs, walkRoute } from "./helpers/walk";

/**
 * Mouse steering while walking (input/mouseSteer.ts, docs/CONTROLS.md): with W held, the cursor's
 * horizontal offset from the view centre turns the player. Keyboard and mouse only, fixture sessions
 * on the throwaway E2E database. Every leg starts on a clear line west along the plaza, so turning
 * is measured on the look yaw and never depends on collision.
 */
const START = Object.freeze({ x: 12.5, z: 5 });
const WEST = Math.PI / 2;
const HOLD_MS = 1500;
/** Yaw drift below this (rad) over a leg counts as walking straight. */
const STRAIGHT = 0.01;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

async function canvasPoint(page: Page, offset: number) {
  const box = (await page.locator("canvas").boundingBox())!;
  return { x: box.x + box.width / 2 + (offset * box.width) / 2, y: box.y + box.height / 2 };
}

/** Move the cursor (no button) to `offset` half-widths right of the canvas centre. */
async function pointAt(page: Page, offset: number) {
  const p = await canvasPoint(page, offset);
  await page.mouse.move(p.x, p.y, { steps: 4 });
}

/** Stand at the start of the clear line, facing west, cursor centred. */
async function readyOnTheStreet(page: Page) {
  const L = await layout(page);
  await walkRoute(page, START.x, START.z, 0.6, L);
  const at = (await player(page))!;
  const diff = wrap(WEST - at.yaw);
  if (Math.abs(diff) > 0.01) await dragLook(page, -diff / 0.005);
  await page.waitForTimeout(300);
}

/** Yaw change (rad, + = left) while holding W for `ms`, then back to the start line. */
async function turnWhileWalking(page: Page, ms = HOLD_MS) {
  const before = (await player(page))!.yaw;
  await page.keyboard.down("w");
  await page.waitForTimeout(ms);
  await page.keyboard.up("w");
  await page.waitForTimeout(300);
  return wrap((await player(page))!.yaw - before);
}

test("a cursor a little right of centre curves gently right; further right turns faster; left turns left", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  await readyOnTheStreet(page);
  await pointAt(page, 0.2);
  const gentle = await turnWhileWalking(page);
  expect(gentle, "20% right turns right (yaw decreases)").toBeLessThan(-0.03);
  expect(gentle, "and only gently").toBeGreaterThan(-0.3);

  await readyOnTheStreet(page);
  await pointAt(page, 0.6);
  const sharp = await turnWhileWalking(page);
  expect(sharp).toBeLessThan(3 * gentle);

  await readyOnTheStreet(page);
  await pointAt(page, -0.4);
  expect(await turnWhileWalking(page), "40% left turns left").toBeGreaterThan(0.1);
});

test("in the dead zone near the centre the player walks straight", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  await readyOnTheStreet(page);
  await pointAt(page, 0.08);
  const from = (await player(page))!;
  expect(Math.abs(await turnWhileWalking(page))).toBeLessThan(STRAIGHT);
  const to = (await player(page))!;
  expect(Math.abs(to.z - from.z), "a straight line west").toBeLessThan(0.05);
  expect(from.x - to.x).toBeGreaterThan(4);
});

test("over the HUD, with the menu open or with a button held it does not steer", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  await readyOnTheStreet(page);
  // The Menu button sits at the top right: as a canvas offset it would be a hard right turn.
  await page.getByTestId("side-menu").hover();
  expect(Math.abs(await turnWhileWalking(page)), "hovering the HUD").toBeLessThan(STRAIGHT);

  await page.getByTestId("side-menu").click();
  // Left of centre, clear of the menu column: the cursor is on the world, but a menu is open.
  await pointAt(page, -0.6);
  expect(Math.abs(await turnWhileWalking(page)), "the side menu is open").toBeLessThan(STRAIGHT);
  await page.getByTestId("side-menu").click();
  await expect(page.getByTestId("side-menu")).toHaveAttribute("aria-expanded", "false");

  await readyOnTheStreet(page);
  await pointAt(page, 0.6);
  await page.mouse.down();
  expect(Math.abs(await turnWhileWalking(page)), "a held button belongs to drag-look").toBeLessThan(STRAIGHT);
  await page.mouse.up();
});

test("drag-look still orbits the camera, and steering resumes from the cursor afterwards", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  await readyOnTheStreet(page);
  const before = (await player(page))!.yaw;
  const centre = await canvasPoint(page, 0);
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(centre.x + (200 * i) / 8, centre.y, { steps: 2 });
  await page.mouse.up();
  expect(wrap(before - (await player(page))!.yaw), "200 px right drag = 1.0 rad right").toBeCloseTo(1.0, 1);
  // The cursor was released 200 px right of centre (31% of the half-width): walking now steers right.
  expect(await turnWhileWalking(page)).toBeLessThan(-0.05);
});

test("the Controls setting turns steering off, and the choice survives a reload", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  await expect(page.getByTestId("place-hint")).toContainText("mouse steers");
  await page.getByTestId("side-menu").click();
  await page.getByRole("button", { name: "Controls and accessibility" }).click();
  const toggle = page.getByTestId("control-mouse-steer");
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  if ((await page.getByTestId("side-menu").getAttribute("aria-expanded")) === "true") await page.getByTestId("side-menu").click();
  await expect(page.getByTestId("side-menu")).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("place-hint")).not.toContainText("mouse steers");

  await readyOnTheStreet(page);
  await pointAt(page, 0.6);
  expect(Math.abs(await turnWhileWalking(page)), "setting off").toBeLessThan(STRAIGHT);

  await page.reload();
  await page.locator("canvas").waitFor();
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
  await page.getByTestId("side-menu").click();
  await page.getByRole("button", { name: "Controls and accessibility" }).click();
  await expect(page.getByTestId("control-mouse-steer")).not.toBeChecked();
});
