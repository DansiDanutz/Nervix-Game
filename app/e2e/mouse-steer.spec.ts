import { test, expect, type Page } from "@playwright/test";
import { dragLook, layout, player, signInAs, walkRoute } from "./helpers/walk";
import { freshPose, nextFrame, standStill, type FramePose } from "./helpers/frames";

/**
 * Mouse steering while walking (input/mouseSteer.ts, docs/CONTROLS.md): with W held, moving the
 * cursor turns the player toward the spot it points at, and the turn settles there. Only real cursor
 * movement steers: a cursor resting off centre, or released there after a drag-look, walks straight.
 * Keyboard and mouse only, fixture sessions on the throwaway E2E database. Every leg starts on a
 * clear line west along the plaza, so turning is measured on the look yaw and never depends on
 * collision.
 */
const START = Object.freeze({ x: 12.5, z: 5 });
const WEST = Math.PI / 2;
const HOLD_MS = 1500;
/** Yaw drift below this (rad) over a leg counts as walking straight. */
const STRAIGHT = 0.01;
/** The camera's vertical fov (SceneView) and mouseSteer.ts DEAD_ZONE, for the expected turn. */
const FOV_DEG = 55;
const DEAD_ZONE = 0.05;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const heading = (x: number) => (Math.abs(x) <= DEAD_ZONE ? 0 : Math.sign(x) * Math.min(1, (Math.abs(x) - DEAD_ZONE) / (1 - DEAD_ZONE)));

/** The yaw change (rad, + = left) of moving the cursor from the centre to `offset`, once settled. */
async function expectedTurn(page: Page, offset: number) {
  const box = (await page.locator("canvas").boundingBox())!;
  const halfFov = Math.atan(Math.tan((FOV_DEG * Math.PI) / 360) * (box.width / box.height));
  return -heading(offset) * halfFov;
}

async function canvasPoint(page: Page, offset: number) {
  const box = (await page.locator("canvas").boundingBox())!;
  return { x: box.x + box.width / 2 + (offset * box.width) / 2, y: box.y + box.height / 2 };
}

/** Move the cursor (no button) to `offset` half-widths right of the canvas centre. */
async function pointAt(page: Page, offset: number) {
  const p = await canvasPoint(page, offset);
  await page.mouse.move(p.x, p.y, { steps: 4 });
}

/** Yaw still allowed off west before a run (rad), drag-look sensitivity (rad per px), drag corrections tried. */
const ALIGNED = 0.01;
const LOOK_RAD_PER_PX = 0.005;
const ALIGN_TRIES = 4;
const westOff = (pose: FramePose) => wrap(WEST - pose.yaw);

/** Stand still at the start of the clear line, facing west, read from fresh frames. */
async function readyOnTheStreet(page: Page) {
  const L = await layout(page);
  await walkRoute(page, START.x, START.z, 0.6, L);
  await standStill(page);
  for (let tries = 0; tries < ALIGN_TRIES && Math.abs(westOff(await freshPose(page))) > ALIGNED; tries++) {
    await dragLook(page, -westOff(await freshPose(page)) / LOOK_RAD_PER_PX);
  }
  expect(Math.abs(westOff(await freshPose(page))), "faces west before the run").toBeLessThan(ALIGNED);
  await standStill(page);
}

const yaw = async (page: Page) => (await player(page))!.yaw;

/** Yaw change (rad, + = left) while holding W for `ms`, doing `during` (cursor moves) once W is down. */
async function turnWhileWalking(page: Page, during: () => Promise<void> = async () => {}, ms = HOLD_MS) {
  const before = await yaw(page);
  await page.keyboard.down("w");
  await page.waitForTimeout(150);
  await during();
  await page.waitForTimeout(ms);
  await page.keyboard.up("w");
  await page.waitForTimeout(300);
  return wrap((await yaw(page)) - before);
}

test("moving the cursor right while walking turns right toward where it points; further turns further; left turns left", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  for (const offset of [0.2, 0.6, -0.4]) {
    await readyOnTheStreet(page);
    await pointAt(page, 0);
    const turn = await turnWhileWalking(page, () => pointAt(page, offset));
    const want = await expectedTurn(page, offset);
    expect(Math.sign(turn), `offset ${offset}: right turns right (yaw decreases), left turns left`).toBe(Math.sign(want));
    expect(Math.abs(turn - want), `offset ${offset}: turned ${turn.toFixed(3)} rad, the cursor pointed ${want.toFixed(3)} rad away`).toBeLessThan(0.04);
  }
});

test("a cursor held still at 0.3 settles facing the spot it pointed at instead of circling", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  await readyOnTheStreet(page);
  await pointAt(page, 0);
  const before = await yaw(page);
  await page.keyboard.down("w");
  await page.waitForTimeout(150);
  await pointAt(page, 0.3);
  await page.waitForTimeout(2500);
  const settled = await yaw(page);
  await page.waitForTimeout(1500);
  const later = await yaw(page);
  await page.keyboard.up("w");
  const want = await expectedTurn(page, 0.3);
  expect(Math.abs(wrap(settled - before) - want), "the turn is bounded by where the cursor pointed").toBeLessThan(0.04);
  expect(Math.abs(wrap(later - settled)), "and then it walks straight: no constant turn rate").toBeLessThan(0.005);
});

test("a cursor resting off centre walks straight, and so does a cursor in the dead zone", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  await readyOnTheStreet(page);
  // After a door, the HUD or a drag the cursor rests anywhere: holding W must still walk straight.
  await pointAt(page, 0.6);
  expect(Math.abs(await turnWhileWalking(page)), "resting at 0.6").toBeLessThan(STRAIGHT);

  await readyOnTheStreet(page);
  await pointAt(page, 0);
  const from = await freshPose(page);
  expect(Math.abs(await turnWhileWalking(page, () => pointAt(page, 0.04))), "a small move near the centre").toBeLessThan(STRAIGHT);
  const to = await standStill(page);
  expect(Math.abs(to.z - from.z), "a straight line west").toBeLessThan(0.05);
  expect(from.x - to.x).toBeGreaterThan(4);
});

test("letting go of W stops the turn at once", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  await readyOnTheStreet(page);
  await pointAt(page, 0);
  await page.keyboard.down("w");
  await page.waitForTimeout(150);
  await pointAt(page, 0.8);
  await page.waitForTimeout(120);
  await page.keyboard.up("w");
  await nextFrame(page);
  const stopped = await yaw(page);
  await page.waitForTimeout(700);
  expect(Math.abs(wrap((await yaw(page)) - stopped)), "standing still: no drift after W is released").toBeLessThan(0.002);
  expect((await player(page)) as unknown as { steer: number }).toMatchObject({ steer: 0 });
});

test("over the HUD, with the menu open or with a button held it does not steer", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  await readyOnTheStreet(page);
  await pointAt(page, 0);
  // The Menu button sits at the top right: as a canvas offset it would be a hard right turn.
  const hud = await turnWhileWalking(page, () => page.getByTestId("side-menu").hover());
  expect(Math.abs(hud), "moving onto the HUD").toBeLessThan(STRAIGHT);

  await page.getByTestId("side-menu").click();
  // Left of centre, clear of the menu column: the cursor is on the world, but a menu is open.
  const menu = await turnWhileWalking(page, async () => { await pointAt(page, -0.2); await pointAt(page, -0.7); });
  expect(Math.abs(menu), "the side menu is open").toBeLessThan(STRAIGHT);
  await page.getByTestId("side-menu").click();
  await expect(page.getByTestId("side-menu")).toHaveAttribute("aria-expanded", "false");

  await readyOnTheStreet(page);
  await pointAt(page, 0);
  await page.mouse.down();
  // The held button orbits the camera: measured as the orbit only (dragging right 0.6 half-widths).
  const box = (await page.locator("canvas").boundingBox())!;
  const held = await turnWhileWalking(page, () => pointAt(page, 0.6));
  await page.mouse.up();
  const orbit = (-(0.6 * box.width) / 2) * 0.005;
  expect(Math.abs(held - orbit), "a held button belongs to drag-look, with no steering on top").toBeLessThan(0.03);
});

test("drag-look still orbits the camera, and walking after the drag goes straight", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  await readyOnTheStreet(page);
  const before = await yaw(page);
  const centre = await canvasPoint(page, 0);
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(centre.x + (200 * i) / 8, centre.y, { steps: 2 });
  await page.mouse.up();
  expect(wrap(before - (await yaw(page))), "200 px right drag = 1.0 rad right").toBeCloseTo(1.0, 1);
  // The cursor was released 200 px right of centre: that is the new neutral, so W keeps the chosen heading.
  expect(Math.abs(await turnWhileWalking(page, async () => {}, 4000)), "no overshoot past the dragged heading").toBeLessThan(STRAIGHT);
});

test("steering keeps working with the cursor over a merchant door label", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  await page.waitForTimeout(3000);
  // Door labels are faded out at the spawn, and a faded label is hidden and takes no pointer
  // events (scene/WorldLabel): walk up the street until the nearest one shows.
  await page.keyboard.down("w");
  await page.waitForFunction(() => [...document.querySelectorAll(".door-label")].some((l) => getComputedStyle(l).visibility === "visible"), undefined, { polling: "raf" });
  await page.keyboard.up("w");
  await standStill(page);
  const canvas = (await page.locator("canvas").boundingBox())!;
  const labels = page.locator(".door-label");
  const centreOf = async (i: number) => {
    // Only a label that is shown: a hidden one has a box but is not under the cursor.
    const bb = (await labels.nth(i).isVisible()) ? await labels.nth(i).boundingBox() : null;
    if (!bb) return null;
    const x = bb.x + bb.width / 2, y = bb.y + bb.height / 2;
    return { x, y, offset: (x - (canvas.x + canvas.width / 2)) / (canvas.width / 2) };
  };
  let index = -1;
  for (let i = 0; i < (await labels.count()) && index < 0; i++) {
    const c = await centreOf(i);
    if (c && c.y > canvas.y + 60 && c.y < canvas.y + canvas.height - 60 && Math.abs(c.offset) > 0.25 && Math.abs(c.offset) < 0.9) index = i;
  }
  expect(index, "a shown door label in view up the street from the spawn").toBeGreaterThanOrEqual(0);
  await page.mouse.move(canvas.x + canvas.width / 2, (await centreOf(index))!.y, { steps: 2 });
  await page.waitForTimeout(200);
  const before = await yaw(page);
  await page.evaluate(() => {
    window.addEventListener("pointermove", (e) => {
      // On an in-world overlay (WorldLabel, portalled into R3F's canvas wrapper), not the canvas itself.
      const canvasEl = document.querySelector("canvas")!;
      const onLabel = e.target !== canvasEl && !!canvasEl.parentElement?.parentElement?.contains(e.target as Node);
      (window as unknown as { __steerOnLabel?: boolean }).__steerOnLabel = onLabel;
    });
  });
  await page.keyboard.down("w");
  await page.waitForTimeout(50);
  // The label drifts a little as the player walks: aim at where it is now, in one quick move.
  const t = (await centreOf(index))!;
  await page.mouse.move(t.x, t.y, { steps: 2 });
  // Whether the move ended on the label (read from the move itself: the view starts turning straight away).
  const hovered = await page.evaluate(() => (window as unknown as { __steerOnLabel?: boolean }).__steerOnLabel === true);
  await page.waitForTimeout(1500);
  await page.keyboard.up("w");
  await page.waitForTimeout(300);
  expect(hovered, "the cursor ended on the door label, over the canvas").toBe(true);
  const want = await expectedTurn(page, t.offset);
  const turn = wrap((await yaw(page)) - before);
  expect(Math.abs(turn - want), `turned ${turn.toFixed(3)} rad toward the label at ${t.offset.toFixed(2)} (${want.toFixed(3)} rad)`).toBeLessThan(0.05);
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
  await pointAt(page, 0);
  expect(Math.abs(await turnWhileWalking(page, () => pointAt(page, 0.6))), "setting off").toBeLessThan(STRAIGHT);

  await page.reload();
  await page.locator("canvas").waitFor();
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
  await page.getByTestId("side-menu").click();
  await page.getByRole("button", { name: "Controls and accessibility" }).click();
  await expect(page.getByTestId("control-mouse-steer")).not.toBeChecked();
});
