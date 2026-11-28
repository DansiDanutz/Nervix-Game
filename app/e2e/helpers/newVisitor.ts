import { expect, type Page } from "@playwright/test";

/** Signs a brand-new visitor up through the gate's UI (email, the dev code shown in the hint, Verify). */
export async function signUpThroughGate(page: Page, tag: string) {
  await page.goto("/");
  await page.getByRole("button", { name: /new here/i }).click();
  await page.getByLabel("Email").fill(`${tag}_${Date.now()}@fixture.nervix.invalid`);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  const code = (await page.locator(".gate__hint strong").textContent())?.trim() ?? "";
  expect(code).toMatch(/^\d{6}$/);
  await page.getByPlaceholder("6-digit code").fill(code);
  await page.getByRole("button", { name: "Verify" }).click();
}

/** The access level the server reports for the signed-in visitor. */
export const level = (page: Page) => page.evaluate(async () => ((await (await fetch("/api/me")).json()) as { level: string }).level);

/** Holds matching requests until the returned release() is called; `all` holds every one, else only the first. */
export async function holdRequests(page: Page, pattern: string, all: boolean) {
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  let first = true;
  await page.route(pattern, async (route) => {
    if (all || first) {
      first = false;
      await held;
    }
    // The page may have abandoned the request meanwhile (the arrival stall deadline aborts it).
    await route.continue().catch(() => undefined);
  });
  return () => release();
}

/** Arrival-shot length in App.tsx (EXPLORE_DISTANCE) plus headroom, in metres. */
const OFF_SPAWN_M = 1.5;
const STEP_MS = 50;
const MAX_STEPS = 80;

/**
 * Ends the arrival shot by walking forward off the spawn; the "Choose your name"
 * chip then appears for an explorer. Reads only the DEV position probe.
 */
export async function walkOffSpawn(page: Page) {
  const probe = () => page.evaluate(() => (window as unknown as { __nervixPlayer?: { x: number; z: number } }).__nervixPlayer ?? null);
  await expect.poll(probe, { timeout: 30_000 }).not.toBeNull();
  const start = (await probe())!;
  await page.keyboard.down("w");
  try {
    for (let i = 0; i < MAX_STEPS; i++) {
      await page.waitForTimeout(STEP_MS);
      const now = (await probe())!;
      if (Math.hypot(now.x - start.x, now.z - start.z) > OFF_SPAWN_M) return;
    }
    throw new Error("the player never walked off the spawn");
  } finally {
    await page.keyboard.up("w");
  }
}

/** Walks off the spawn and opens the welcome card from the chip; returns the card. */
export async function openCardFromChip(page: Page) {
  const chip = page.getByTestId("name-chip");
  await expect(chip).toHaveCount(0);
  await walkOffSpawn(page);
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(chip).toHaveCount(0);
  const card = page.getByRole("dialog", { name: "Finish your profile" });
  await expect(card).toBeVisible();
  return card;
}
