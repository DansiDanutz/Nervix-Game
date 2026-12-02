import { test, expect, type Locator, type Page } from "@playwright/test";
import { freshPose, worldReady } from "./helpers/frames";
import { signUpThroughGate, walkOffSpawn } from "./helpers/newVisitor";
import { layout, walkRoute } from "./helpers/sliceWalk";
import { expectSpawned } from "./helpers/spawn";
import { faceYaw } from "./helpers/walk";
import type { TownGuideProbeState } from "../src/scene/TownGuide";
import { TOWN_GUIDE } from "../src/scene/plazaWalkers";
import { GUIDE_FINDER_STORAGE_KEY, GUIDE_MAP_HINT, GUIDE_POINTER_LINE, GUIDE_POINTER_MS } from "../src/world/guideFinder";
import { GUIDE_ENTER_M, GUIDE_NAME } from "../src/world/townGuide";

/**
 * Finding the town guide, the ordinary way. The guide stands behind the arrival camera (the first
 * untouched frame rule, AGENTS.md), so a brand-new visitor who signs up at the gate is shown where
 * to look:
 *
 * 1. Untouched arrival: no pointer, no strip, nothing remembered.
 * 2. The first steps bring one polite line, once, clear of the rest of the HUD.
 * 3. The compass strip marks the guide when the player turns to face up the arrival street.
 * 4. The town map (M) shows the guide's own mark, a legend line and a real button with its hint.
 * 5. Arriving again never shows the line a second time; walking up to the guide is remembered.
 *
 * Off the GPU tier there is no guide figure, so nothing may point at one (the second test).
 * Reads DEV probes only (__nervixPlayer, __nervixTownGuide); never changes game state.
 */
const GPU = process.env.PW_GL === "metal";
const [GUIDE_X, GUIDE_Z] = TOWN_GUIDE.path[0];
const LINE = GUIDE_POINTER_LINE.replaceAll("`", "");
/** The kits and the figure's GLB load after the square is drawn. */
const FIGURE_WAIT_MS = 60_000;
/** How long an arrival, or a second visit, is watched for a line that must not come. */
const WATCH_MS = 2_500;
const STEP_WAIT_MS = 10_000;
/** Look yaw 0 faces north and grows turning left (PlayerController): east is -90°, west +90°. */
const EAST = -Math.PI / 2;
const WEST = Math.PI / 2;
const PHONE = { width: 390, height: 844 };
const TEST_TIMEOUT_MS = 240_000;

type Rect = { x: number; y: number; width: number; height: number };
const intersects = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const pointer = (page: Page) => page.getByTestId("guide-pointer");
const pointerLine = (page: Page) => pointer(page).locator(".guide-pointer__text");
const strip = (page: Page) => page.getByTestId("compass-strip");
const stripGuide = (page: Page) => page.getByTestId("compass-guide");
const mapPanel = (page: Page) => page.getByTestId("town-map");
const remembered = (page: Page) => page.evaluate((key) => window.localStorage.getItem(key), GUIDE_FINDER_STORAGE_KEY);
const guideProbe = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nervixTownGuide?: TownGuideProbeState }).__nervixTownGuide ?? null);
const boxOf = async (target: Locator) => {
  const box = await target.boundingBox();
  if (!box) throw new Error(`no box for ${target}`);
  return box;
};

async function arrive(page: Page) {
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  await worldReady(page);
}

/** The line is on screen whole, inside the viewport, and over none of the HUD pieces that are showing. */
async function expectLineClear(page: Page, viewport: { width: number; height: number }) {
  const line = await boxOf(pointerLine(page));
  expect(line.x, "left edge").toBeGreaterThanOrEqual(0);
  expect(line.x + line.width, "right edge").toBeLessThanOrEqual(viewport.width);
  expect(line.y, "top edge").toBeGreaterThanOrEqual(0);
  expect(line.y + line.height, "bottom edge").toBeLessThanOrEqual(viewport.height);
  const around = ['[data-testid="compass-strip"]', '[data-testid="quest"]', '[data-testid="landmark-prompt"]', ".journal-notice__text", '[data-testid="hint-stack"]', '[data-testid="name-chip"]', ".player-chat"];
  for (const selector of around) {
    const piece = page.locator(selector).first();
    if (!(await piece.isVisible())) continue;
    expect(intersects(line, await boxOf(piece)), `the line covers ${selector} at ${viewport.width}px`).toBe(false);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "the page does not scroll sideways").toBeLessThanOrEqual(0);
}

test("a new visitor is pointed to the town guide once, and finds them on the compass strip and the map", async ({ page }) => {
  test.skip(!GPU, "the town guide exists only on the GPU tier: run with PW_GL=metal");
  test.setTimeout(TEST_TIMEOUT_MS);
  await signUpThroughGate(page, "findguide");
  await arrive(page);
  const spawn = await freshPose(page);

  await test.step("on the untouched arrival nothing points anywhere", async () => {
    await expect.poll(() => guideProbe(page), { timeout: FIGURE_WAIT_MS, message: "the guide's figure never appeared" }).not.toBeNull();
    await expect(pointer(page)).toHaveAttribute("role", "status");
    await page.waitForTimeout(WATCH_MS);
    await expect(pointer(page)).toHaveText("");
    await expect(pointer(page)).toBeHidden();
    await expect(strip(page)).toHaveCount(0);
    await expect(stripGuide(page)).toHaveCount(0);
    await expect(mapPanel(page)).toHaveCount(0);
    expect(await remembered(page), "nothing is remembered before anything is shown").toBeNull();
    const still = await freshPose(page);
    expect({ x: still.x, z: still.z }, "the arrival was watched with no input").toEqual({ x: spawn.x, z: spawn.z });
  });

  await test.step("the first steps bring the line once, as text in a polite region, clear of the HUD", async () => {
    await walkOffSpawn(page);
    await expect(pointer(page)).toHaveText(LINE, { timeout: STEP_WAIT_MS });
    await expect(pointerLine(page).locator("kbd")).toHaveText(["M"]);
    await expect(page.locator("[role=alert]:visible")).toHaveCount(0);
    expect(await remembered(page)).toBe('{"met":false,"pointed":true}');
    const desktop = page.viewportSize()!;
    await expectLineClear(page, desktop);
    await page.setViewportSize(PHONE);
    await expectLineClear(page, PHONE);
    await page.setViewportSize(desktop);
  });

  await test.step("the compass strip marks the guide when the player looks back up the arrival street", async () => {
    await expect(strip(page)).toBeVisible();
    // Arriving, the player faces the square: the guide is behind and off the strip.
    await faceYaw(page, WEST);
    await expect(stripGuide(page)).toHaveCount(0);
    const radius = (dot: Locator) => dot.evaluate((el) => getComputedStyle(el).borderRadius);
    const landmarkRadius = await radius(strip(page).locator('[data-testid="compass-pip"] .compass__dot').first());
    await faceYaw(page, EAST);
    await expect(stripGuide(page)).toBeVisible();
    await expect(stripGuide(page)).toHaveText("Guide");
    const band = await boxOf(strip(page).locator(".compass__track"));
    const mark = await boxOf(stripGuide(page).locator(".compass__dot"));
    const along = (mark.x + mark.width / 2 - band.x) / band.width;
    expect(Math.abs(along - 0.5), `the guide is nearly dead ahead, at ${along.toFixed(2)} of the band`).toBeLessThan(0.15);
    // A round mark; the landmarks' are diamonds.
    expect(await radius(stripGuide(page).locator(".compass__dot"))).toBe("50%");
    expect(landmarkRadius, "a landmark's pip is not round").not.toBe("50%");
    await expect(strip(page), "still one image, with nothing to focus").toHaveAttribute("role", "img");
  });

  await test.step("the map shows the guide's own mark, says what it is, and lists the guide as a button", async () => {
    await page.keyboard.press("m");
    const map = mapPanel(page);
    await expect(map).toBeVisible();
    await expect(pointerLine(page), "an open panel has the player's attention").toBeHidden();
    const mark = map.getByTestId("town-map-guide");
    await expect(mark).toBeVisible();
    await expect(mark.locator("rect")).toHaveCount(1);
    await expect(mark.locator("text")).toHaveText("G");
    await expect(map.getByTestId("town-map-guide-key")).toHaveText(`${GUIDE_NAME}: the square marked G.`);
    await expect(map.getByTestId("town-map-svg").locator("desc")).toContainText("The town guide is the square marked G.");
    // East of the player on the map, as on the ground, and apart from every landmark pin.
    const dot = await boxOf(map.getByTestId("town-map-player").locator("circle"));
    const square = await boxOf(mark.locator("rect"));
    expect(square.x, "the guide is drawn east (right) of the player").toBeGreaterThan(dot.x + dot.width);
    for (const pin of await map.getByTestId("town-map-marker").locator("circle.townmap__pin").all()) {
      expect(intersects(square, await boxOf(pin)), "the guide's mark covers a landmark pin").toBe(false);
    }
    const colours = await map.evaluate((root) => {
      const fill = (selector: string) => getComputedStyle(root.querySelector(selector)!).fill;
      return [fill(".townmap__guide-pin"), fill(".townmap__pin"), fill(".townmap__door, .townmap__ground"), fill(".townmap__dot")];
    });
    expect(new Set(colours).size, `the guide's colour is its own: ${colours.join(" / ")}`).toBe(colours.length);

    const button = map.getByRole("button", { name: GUIDE_NAME, exact: true });
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(map.getByRole("list", { name: "Landmarks" }).getByRole("button")).toHaveCount(7);
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(map.getByTestId("town-map-detail")).toHaveText(`${GUIDE_NAME}. ${GUIDE_MAP_HINT}`);
    await expect(map.getByTestId("town-map-detail")).toHaveAttribute("role", "status");
    // Choosing a landmark moves the choice; clicking the mark itself brings the guide's line back.
    await map.getByRole("list", { name: "Landmarks" }).getByRole("button").first().click();
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await mark.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(map).toHaveCount(0);
  });

  await test.step("the line is put away after a few seconds, and arriving again never shows it a second time", async () => {
    await expect(pointer(page)).toHaveText("", { timeout: GUIDE_POINTER_MS + STEP_WAIT_MS });
    await page.reload();
    await arrive(page);
    await expect.poll(() => guideProbe(page), { timeout: FIGURE_WAIT_MS }).not.toBeNull();
    await walkOffSpawn(page);
    await expect(strip(page)).toBeVisible();
    await page.waitForTimeout(WATCH_MS);
    await expect(pointer(page)).toHaveText("");
    expect(await remembered(page)).toBe('{"met":false,"pointed":true}');
  });

  await test.step("walking up to the guide is remembered in this browser", async () => {
    const plaza = (await layout(page)).plaza;
    await walkRoute(page, GUIDE_X, GUIDE_Z, GUIDE_ENTER_M - 0.8, plaza?.obstacles ?? []);
    await expect(page.getByTestId("town-guide-card")).toBeVisible({ timeout: STEP_WAIT_MS });
    await expect.poll(() => remembered(page), { timeout: STEP_WAIT_MS }).toBe('{"met":true,"pointed":true}');
    await expect(pointer(page)).toHaveText("");
    // Standing at the guide there is no direction to give: the strip's mark steps aside, as for a landmark.
    await expect(stripGuide(page)).toHaveCount(0);
  });
});

test("a visitor who has met the guide before is never shown the line", async ({ page }) => {
  test.skip(!GPU, "the town guide exists only on the GPU tier: run with PW_GL=metal");
  test.setTimeout(TEST_TIMEOUT_MS);
  // What an earlier visit, on which the guide was met, left in this browser.
  await page.addInitScript(([key, value]) => {
    if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value);
  }, [GUIDE_FINDER_STORAGE_KEY, '{"met":true,"pointed":false}'] as const);
  await signUpThroughGate(page, "metguide");
  await arrive(page);
  await expect.poll(() => guideProbe(page), { timeout: FIGURE_WAIT_MS }).not.toBeNull();
  await walkOffSpawn(page);
  await expect(strip(page)).toBeVisible();
  await page.waitForTimeout(WATCH_MS);
  await expect(pointer(page)).toHaveText("");
  // The guide is still on the map and the strip: only the line is once.
  await faceYaw(page, EAST);
  await expect(stripGuide(page)).toBeVisible();
  await page.keyboard.press("m");
  await expect(mapPanel(page).getByRole("button", { name: GUIDE_NAME, exact: true })).toBeVisible();
});

test("off the GPU tier there is no guide, so nothing points at one", async ({ page }) => {
  test.skip(GPU, "the software tier has no guide figure: run without PW_GL=metal");
  test.setTimeout(TEST_TIMEOUT_MS);
  await signUpThroughGate(page, "noguide");
  await arrive(page);
  await walkOffSpawn(page);
  await expect(strip(page)).toBeVisible({ timeout: STEP_WAIT_MS });
  await page.waitForTimeout(WATCH_MS);
  expect(await guideProbe(page), "no figure on this tier").toBeNull();
  await expect(pointer(page)).toHaveText("");
  expect(await remembered(page)).toBeNull();
  await faceYaw(page, EAST);
  await expect(stripGuide(page)).toHaveCount(0);
  await page.keyboard.press("m");
  const map = mapPanel(page);
  await expect(map).toBeVisible();
  await expect(map.getByTestId("town-map-guide")).toHaveCount(0);
  await expect(map.getByTestId("town-map-guide-key")).toHaveCount(0);
  await expect(map.getByRole("button", { name: GUIDE_NAME, exact: true })).toHaveCount(0);
  await expect(map.getByTestId("town-map-svg").locator("desc")).not.toContainText("town guide");
});
