import { test, expect, type Page } from "@playwright/test";
import { layout, placeOf, player, walkToTestBuilderDoor } from "./helpers/walk";
import { holdRequests, level, openCardFromChip, signUpThroughGate } from "./helpers/newVisitor";

/**
 * A brand-new visitor's first minutes, through the UI only: sign up, verify,
 * see the arrival loading overlay come and go, find the arrival view clear of
 * any card or chip, take the first steps, open the card from the "Choose your
 * name" chip and finish the profile, walk to the Test Builder door and step
 * inside to the merchant card.
 * No fixture session and no dev hook that raises the level: the level comes
 * from POST /me/profile, sent by the card. The walk reads the DEV position
 * probe (__nervixPlayer) like every walking spec; it never changes access.
 */

const EVIDENCE = "../docs/evidence/first-visit";
const ARRIVAL_GLB = "**/slice/nervix_arrival_square.glb";
const PROFILE_NAME = "Mara Fountain";
const CARD = { name: "Finish your profile" } as const;

/** The arrival view stays clean (first untouched frame rule): no card and no chip before the first steps. */
async function expectCleanArrival(page: Page) {
  await expect(page.getByRole("dialog", CARD)).toHaveCount(0);
  await expect(page.getByTestId("name-chip")).toHaveCount(0);
}

async function expectLoadingOverlayCycle(page: Page, release: () => void) {
  const overlay = page.getByTestId("arrival-loading");
  await expect(overlay).toBeVisible();
  const bar = overlay.getByRole("progressbar", { name: "Loading the arrival square" });
  await expect(bar).toBeVisible();
  await expect(overlay).toContainText("Arriving at Fountain Square");
  await page.screenshot({ path: `${EVIDENCE}/01-arrival-loading.png` });
  release();
  await expect(overlay).toHaveCount(0, { timeout: 60_000 });
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
}

/** The card: labelled, focused on the name field, refuses a reserved name, then saves a good one. */
async function finishProfile(page: Page, reason: "welcome" | "door") {
  const card = page.getByRole("dialog", { name: "Finish your profile" });
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("data-reason", reason);
  const name = card.getByLabel("Display name");
  await expect(name).toBeFocused();
  // Never prefilled: the name stored at sign-up is the email's local part (C9).
  await expect(name).toHaveValue("");
  await name.fill("Guest");
  await name.press("Enter");
  await expect(card.getByRole("alert")).toContainText("reserved");
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await name.fill(PROFILE_NAME);
  await expect(name).not.toHaveAttribute("aria-invalid", "true");
  await page.screenshot({ path: `${EVIDENCE}/02-profile-card-${reason}.png` });
  // Keyboard only: tab to the submit button and press it.
  await name.press("Tab");
  await expect(card.getByRole("button", { name: /save/i })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(card).toHaveCount(0);
  await expect.poll(() => level(page)).toBe("browse");
}

async function expectMerchantCard(page: Page) {
  await expect.poll(() => placeOf(page), { timeout: 15_000 }).toBe("house:slot-12");
  const merchant = page.getByTestId("house-panel");
  await expect(merchant).toBeVisible();
  await expect(page.getByTestId("house-name")).toHaveText("Test Builder");
  await expect(page.locator(".app__notice")).toHaveCount(0);
}

test("a new visitor signs up, sees the arrival load, finishes the profile and enters a shop", async ({ page }) => {
  test.setTimeout(240_000);
  const release = await holdRequests(page, ARRIVAL_GLB, false);
  await signUpThroughGate(page, "newvisitor");
  await expectLoadingOverlayCycle(page, release);

  expect(await level(page)).toBe("explore");
  await expectCleanArrival(page);
  await openCardFromChip(page);
  await finishProfile(page, "welcome");
  // Named: the chip never comes back.
  await expect(page.getByTestId("name-chip")).toHaveCount(0);

  const L = await layout(page);
  await walkToTestBuilderDoor(page, L);
  await page.keyboard.press("e");
  await expectMerchantCard(page);
  await page.screenshot({ path: `${EVIDENCE}/03-inside-test-builder.png` });
});

test("an explorer who skipped the card gets it at the door, and finishing it takes them inside", async ({ page }) => {
  test.setTimeout(240_000);
  await signUpThroughGate(page, "doorvisitor");
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
  await expect(page.getByTestId("arrival-loading")).toHaveCount(0, { timeout: 60_000 });
  await expectCleanArrival(page);

  const L = await layout(page);
  await walkToTestBuilderDoor(page, L);
  await page.keyboard.press("e");
  // No red dead end: the card opens instead, and the player stays on the plaza until it is done.
  await expect(page.locator(".app__notice")).toHaveCount(0);
  await finishProfile(page, "door");
  await expectMerchantCard(page);
});

test("Esc closes the profile card and the explorer stays outside", async ({ page }) => {
  test.setTimeout(120_000);
  await signUpThroughGate(page, "escvisitor");
  await expect(page.getByTestId("arrival-loading")).toHaveCount(0, { timeout: 60_000 });
  const card = await openCardFromChip(page);
  await expect(card.getByLabel("Display name")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  // Not now is not never: the chip stays to reopen the card.
  await expect(page.getByTestId("name-chip")).toBeVisible();
  expect(await level(page)).toBe("explore");
  await expect.poll(() => placeOf(page)).toBe("plaza");
});
