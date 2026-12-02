import { test, expect, devices, type Page } from "@playwright/test";
import { worldReady } from "./helpers/frames";
import { layout, placeOf, player, walkToTestBuilderDoor } from "./helpers/walk";
import { holdRequests, level, openCardFromChip, signUpThroughGate } from "./helpers/newVisitor";
import { holdPad } from "./helpers/touchWalk";

/**
 * The first visit's escape hatches: a hung arrival download (the stall deadline
 * and "Enter now" still put the player in a live scene), and backing out of the
 * profile card while its save is in flight (the player is not moved in anyway).
 */

const EVIDENCE = "../docs/evidence/first-visit";
const ARRIVAL_GLB = "**/slice/nervix_arrival_square.glb";
/** ArrivalLoader ARRIVAL_SLOW_MS plus headroom. */
const SLOW_OFFER_MS = 50_000;

test("a hung arrival download offers Enter now, which mounts the scene with a status line", async ({ page }) => {
  test.setTimeout(240_000);
  const release = await holdRequests(page, ARRIVAL_GLB, true);
  await signUpThroughGate(page, "slowvisitor");
  // Nothing covers the arrival: the profile card waits for the chip.
  await expect(page.getByRole("dialog", { name: "Finish your profile" })).toHaveCount(0);
  const overlay = page.getByTestId("arrival-loading");
  await expect(overlay).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(0);
  const enterNow = overlay.getByRole("button", { name: "Enter now" });
  await expect(enterNow).toBeVisible({ timeout: SLOW_OFFER_MS });
  await expect(overlay).toContainText("taking longer than usual");
  await page.screenshot({ path: `${EVIDENCE}/04-arrival-slow-offer.png` });
  await enterNow.click();
  await expect(overlay).toHaveCount(0);
  await expect(page.locator("canvas")).toHaveCount(1, { timeout: 30_000 });
  const pill = page.getByTestId("arrival-loading-pill");
  await expect(pill).toContainText("Still loading the square");
  release();
  await expect(pill).toHaveCount(0, { timeout: 60_000 });
});

test("dismissing the card while its save is in flight keeps the explorer outside", async ({ page }) => {
  test.setTimeout(240_000);
  await signUpThroughGate(page, "cancelvisitor");
  const card = page.getByRole("dialog", { name: "Finish your profile" });
  await expect(page.getByTestId("arrival-loading")).toHaveCount(0, { timeout: 60_000 });
  await expect(card).toHaveCount(0);
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();

  const L = await layout(page);
  await walkToTestBuilderDoor(page, L);
  await page.keyboard.press("e");
  await expect(card).toHaveAttribute("data-reason", "door");
  const release = await holdRequests(page, "**/api/me/profile", true);
  await card.getByLabel("Display name").fill("Quentin Cancel");
  await card.getByRole("button", { name: "Save and go in" }).click();
  await expect(card.getByRole("button", { name: "Saving…" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  release();
  // The save still lands on the server, but the player stays on the plaza they chose.
  await expect.poll(() => level(page)).toBe("browse");
  await page.waitForTimeout(1_500);
  await expect.poll(() => placeOf(page)).toBe("plaza");
});

/** TouchControls.css: 16px inset plus three 48px rows and their gaps. */
const PAD_TOP_FROM_BOTTOM = 172;

test("on phones the card fits the screen and stays clear of the touch pad", async ({ page }) => {
  test.setTimeout(120_000);
  await signUpThroughGate(page, "phonevisitor");
  await expect(page.getByTestId("arrival-loading")).toHaveCount(0, { timeout: 60_000 });
  const card = await openCardFromChip(page);
  for (const [width, height] of [[390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height });
    const box = await card.boundingBox();
    expect(box).not.toBeNull();
    const { x, y, width: w, height: h } = box!;
    // Whole card on screen: title reachable, nothing clipped.
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y + h).toBeLessThanOrEqual(height);
    // Portrait: above the pad; landscape: between the D-pad and the side buttons.
    if (height > width) expect(y + h).toBeLessThanOrEqual(height - PAD_TOP_FROM_BOTTOM);
    else expect(x).toBeGreaterThanOrEqual(PAD_TOP_FROM_BOTTOM);
    await page.screenshot({ path: `${EVIDENCE}/05-profile-card-${width}x${height}.png` });
  }
});

/** What the player sees at the chip's centre, and every on-screen control box it overlaps. */
const chipClearance = (page: Page) =>
  page.evaluate(() => {
    const chip = document.querySelector('[data-testid="name-chip"]')!.getBoundingClientRect();
    const hit = document.elementFromPoint(chip.x + chip.width / 2, chip.y + chip.height / 2);
    const overlaps = (r: DOMRect) => r.width > 0 && r.x < chip.right && chip.x < r.right && r.y < chip.bottom && chip.y < r.bottom;
    const others = [...document.querySelectorAll('[data-testid="touch-controls"] button, .hud__wordmark, .hud__seals, .hud__quest, .app__menu')];
    return {
      onTop: hit?.getAttribute("data-testid") === "name-chip",
      inView: chip.x >= 0 && chip.y >= 0 && chip.right <= window.innerWidth && chip.bottom <= window.innerHeight,
      covers: others.filter((e) => overlaps(e.getBoundingClientRect())).map((e) => e.getAttribute("aria-label") ?? e.className),
    };
  });

test.describe("on a phone", () => {
  const { defaultBrowserType: _browser, ...pixel } = devices["Pixel 7"];
  test.use({ ...pixel, viewport: { width: 390, height: 844 } });

  test("the name chip stays clear of the touch pad and the HUD, and a tap opens the card", async ({ page }) => {
    test.setTimeout(180_000);
    await signUpThroughGate(page, "chipphone");
    await expect(page.getByTestId("arrival-loading")).toHaveCount(0, { timeout: 60_000 });
    await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
    const chip = page.getByTestId("name-chip");
    await expect(chip).toHaveCount(0);
    // Walking is held until the square is drawn. Since the shader precompile the page stays live
    // during that wait, so a pad press sent too early is simply not a walk yet.
    await worldReady(page);
    await holdPad(page, "Forward", 900);
    await expect(chip).toBeVisible({ timeout: 10_000 });
    for (const [width, height] of [[390, 844], [844, 390]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => chipClearance(page), { message: `${width}x${height}` }).toEqual({ onTop: true, inView: true, covers: [] });
      await page.screenshot({ path: `${EVIDENCE}/06-name-chip-${width}x${height}.png` });
    }
    await chip.tap();
    await expect(page.getByRole("dialog", { name: "Finish your profile" })).toBeVisible();
  });
});
