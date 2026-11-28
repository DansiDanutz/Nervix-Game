import { test, expect, type Page } from "@playwright/test";
import { layout, placeOf, player, walkToTestBuilderDoor } from "./helpers/walk";

/**
 * A brand-new visitor's first minutes, through the UI only: sign up, verify,
 * see the arrival loading overlay come and go, finish the profile on the new
 * card, walk to the Test Builder door and step inside to the merchant card.
 * No fixture session and no dev hook that raises the level: the level comes
 * from POST /me/profile, sent by the card. The walk reads the DEV position
 * probe (__nervixPlayer) like every walking spec; it never changes access.
 */

const EVIDENCE = "../docs/evidence/first-visit";
const ARRIVAL_GLB = "**/slice/nervix_arrival_square.glb";
const PROFILE_NAME = "Mara Fountain";

/**
 * Holds the first download of the arrival GLB until `release` is called, the
 * way a slow connection would, so the overlay is on screen long enough to check.
 */
async function holdArrivalDownload(page: Page) {
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  let first = true;
  await page.route(ARRIVAL_GLB, async (route) => {
    if (first) {
      first = false;
      await held;
    }
    await route.continue();
  });
  return () => release();
}

async function signUpThroughGate(page: Page, tag: string) {
  await page.goto("/");
  await page.getByRole("button", { name: /new here/i }).click();
  await page.getByLabel("Email").fill(`${tag}_${Date.now()}@fixture.nervix.invalid`);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  const code = (await page.locator(".gate__hint strong").textContent())?.trim() ?? "";
  expect(code).toMatch(/^\d{6}$/);
  await page.getByPlaceholder("6-digit code").fill(code);
  await page.getByRole("button", { name: "Verify" }).click();
}

const level = (page: Page) => page.evaluate(async () => ((await (await fetch("/api/me")).json()) as { level: string }).level);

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
  const release = await holdArrivalDownload(page);
  await signUpThroughGate(page, "newvisitor");
  await expectLoadingOverlayCycle(page, release);

  expect(await level(page)).toBe("explore");
  await finishProfile(page, "welcome");

  const L = await layout(page);
  await walkToTestBuilderDoor(page, L);
  await page.keyboard.press("e");
  await expectMerchantCard(page);
  await page.screenshot({ path: `${EVIDENCE}/03-inside-test-builder.png` });
});

test("an explorer who skipped the card gets it at the door, and finishing it takes them inside", async ({ page }) => {
  test.setTimeout(240_000);
  await signUpThroughGate(page, "doorvisitor");
  const card = page.getByRole("dialog", { name: "Finish your profile" });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Not now" }).click();
  await expect(card).toHaveCount(0);
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
  await expect(page.getByTestId("arrival-loading")).toHaveCount(0, { timeout: 60_000 });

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
  const card = page.getByRole("dialog", { name: "Finish your profile" });
  await expect(card.getByLabel("Display name")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  expect(await level(page)).toBe("explore");
  await expect.poll(() => placeOf(page)).toBe("plaza");
});
