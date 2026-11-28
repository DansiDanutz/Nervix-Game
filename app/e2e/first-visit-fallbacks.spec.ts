import { test, expect } from "@playwright/test";
import { layout, placeOf, player, walkToTestBuilderDoor } from "./helpers/walk";
import { holdRequests, level, openCardFromChip, signUpThroughGate } from "./helpers/newVisitor";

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
