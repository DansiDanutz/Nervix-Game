import { test, expect, type Page } from "@playwright/test";
import { CLICK_ARRIVAL_RADIUS, CLICK_WALK_RING_NAME } from "../src/player/clickToMove";
import { signInAs } from "./helpers/sliceWalk";
import { freshPose, standStill } from "./helpers/frames";

/**
 * Click-to-move on the square (player/clickToMove.ts): a left-click on the ground walks the avatar
 * there under a destination ring, and a text field taking the keyboard (T opens the chat) stops the
 * walk, so typing never moves the avatar. Reads the DEV hooks `window.__nervixPlayer` (pose) and
 * `window.__nervixScene` (the ring), and never moves the camera.
 */
type Pt = { x: number; z: number };

/** Arrival is measured on the player's pose; braking after the last step may carry it a hair further. */
const ARRIVAL_SLACK_M = 0.15;
/** The pose has visibly left the spawn: the click-walk is under way, not merely accepted. */
const WALKING_M = 0.3;
/** Stopped well short of the clicked point: more than CT6 braking from walking speed (about 0.5 m) away. */
const SHORT_OF_TARGET_M = 1.0;
/** Wall-clock hold of W in the chat field, as in player-chat.spec.ts. */
const TYPING_HOLD_MS = 800;
/** A standing avatar moves no further than this between two reads (m). */
const STANDING_M = 0.01;
/** A walk to a clicked point a few metres away, with a generous margin for a loaded machine. */
const WALK_WAIT_MS = 15_000;

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

/** The click-walk destination ring's ground position, or null when no walk is active. */
const ringTarget = (page: Page) =>
  page.evaluate((name) => {
    type Obj = { position: { x: number; z: number } };
    const hook = (window as unknown as { __nervixScene?: { scene: { getObjectByName(n: string): Obj | undefined } } }).__nervixScene;
    if (!hook) throw new Error("window.__nervixScene (DEV) is missing");
    const ring = hook.scene.getObjectByName(name);
    return ring ? { x: ring.position.x, z: ring.position.z } : null;
  }, CLICK_WALK_RING_NAME);

/**
 * Where on the canvas to click, as fractions of its size: from the spawn this is open paving about
 * 8 m ahead, short of the fountain basin (the middle of the view lands on the fountain itself, where
 * a click-walk stops at the basin rim instead of arriving).
 */
const OPEN_PAVING = { x: 0.5, y: 0.625 };

/** Left-click the open paving ahead of the avatar and return the destination ring's target. */
async function clickToWalk(page: Page): Promise<Pt> {
  const canvas = page.locator("canvas");
  const box = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: box.width * OPEN_PAVING.x, y: box.height * OPEN_PAVING.y } });
  await expect.poll(() => ringTarget(page)).not.toBeNull();
  return (await ringTarget(page))!;
}

test("clicking the ground walks the avatar to that point, then the ring goes", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  const start = await freshPose(page);
  const target = await clickToWalk(page);
  expect(dist(start, target), "the click lands a walk away, not under the avatar").toBeGreaterThan(CLICK_ARRIVAL_RADIUS + WALKING_M);

  await expect.poll(async () => dist(await freshPose(page), target), { timeout: WALK_WAIT_MS })
    .toBeLessThan(CLICK_ARRIVAL_RADIUS + ARRIVAL_SLACK_M);
  await expect.poll(() => ringTarget(page)).toBeNull();
  const arrived = await standStill(page);
  expect(dist(arrived, target)).toBeLessThan(CLICK_ARRIVAL_RADIUS + ARRIVAL_SLACK_M);
});

test("opening the chat stops a click-walk, and typing w there keeps the avatar still", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  const start = await freshPose(page);
  const target = await clickToWalk(page);
  await expect.poll(async () => dist(await freshPose(page), start)).toBeGreaterThan(WALKING_M);

  await page.keyboard.press("t");
  await expect(page.getByTestId("player-chat-input")).toBeFocused();
  await page.keyboard.down("w");
  await page.waitForTimeout(TYPING_HOLD_MS);
  await page.keyboard.up("w");

  const stopped = await standStill(page);
  expect(await ringTarget(page), "the destination ring goes with the walk").toBeNull();
  expect(dist(stopped, target), "stopped where the chat opened, not at the clicked point").toBeGreaterThan(SHORT_OF_TARGET_M);
  await page.waitForTimeout(TYPING_HOLD_MS);
  expect(dist(await freshPose(page), stopped)).toBeLessThan(STANDING_M);
  await expect(page.getByTestId("player-chat-input")).toHaveValue(/w/);
});
