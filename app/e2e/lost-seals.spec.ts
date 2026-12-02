import { test, expect, type Page } from "@playwright/test";
import { signUpThroughGate } from "./helpers/newVisitor";
import { worldReady } from "./helpers/frames";
import { expectSpawned } from "./helpers/spawn";
import { layout, walkRoute } from "./helpers/walk";

/**
 * W1: The Lost Seals of the City, played through the ordinary UI by a brand-new visitor. Since E1
 * retired the root manifest the guide was empty and no seal could be collected; this walks the
 * whole quest: the fountain, the guide, then the three seals in the server's order.
 *
 * The standing points are spots on open paving beside each landmark (checked against the
 * manifest's obstacles); the landmarks themselves are placed by the game from the Blender export.
 */
const BESIDE = {
  fountain: { x: 6, z: 0.5 },
  arcade: { x: -20, z: 6.2 },
  // East of the terrace: clear of the arcade's end and nearer the terrace than the fountain's rim.
  cafe: { x: 4.3, z: 6.4 },
  casino: { x: -7.6, z: -4.2 },
} as const;
const REACH_M = 0.7;
const SEALS = [
  { at: "arcade", landmark: "The Merchants' Arcade", seal: "The Seal of Fair Measure", step: "seal-court" },
  { at: "cafe", landmark: "The Café", seal: "The Seal of the Open Table", step: "seal-cafe" },
  { at: "casino", landmark: "The Casino Steps", seal: "The Seal of the Evening", step: "seal-venue" },
] as const;

const step = (page: Page, id: string) => page.locator(`[data-testid=quest] li[data-step="${id}"]`);

test("a new visitor follows the Lost Seals from the fountain to all three seals", async ({ page }) => {
  test.setTimeout(240_000);
  await signUpThroughGate(page, "seals");
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  const L = await layout(page);

  // On arrival nothing prompts: the first frame is the square, the title and a one-line quest chip.
  await expect(page.getByTestId("landmark-prompt")).toHaveCount(0);
  await expect(page.getByTestId("quest")).toHaveAttribute("data-open", "false");
  await expect(page.getByTestId("quest")).toContainText("0/3");
  await worldReady(page);

  // 1. Find the fountain.
  await walkRoute(page, BESIDE.fountain.x, BESIDE.fountain.z, REACH_M, L);
  await expect(page.getByTestId("landmark-prompt")).toContainText("The Fountain");
  await expect(page.getByTestId("quest")).toHaveAttribute("data-open", "true");
  await expect(step(page, "find-fountain")).toHaveAttribute("data-done", "true");
  await expect(step(page, "meet-guide")).toHaveAttribute("aria-current", "step");

  // 2. Consult the guide: every landmark is listed with a bearing and a story.
  await page.keyboard.press("g");
  const guide = page.getByTestId("guide");
  await expect(guide.getByTestId("guide-entry")).toHaveCount(7);
  await expect(guide.locator('[data-landmark="fountain"] .guide__where')).toHaveText("here");
  await expect(guide.locator('[data-landmark="street-arch"] .guide__where')).toHaveText(/^\d+ m west$/);
  const story = guide.locator('[data-landmark="fountain"] details');
  await story.locator("summary").click();
  await expect(story.locator("p")).toContainText("Water climbs the central column");
  await expect(step(page, "meet-guide")).toHaveAttribute("data-done", "true");
  await expect(guide.locator('[data-landmark="arcade"]')).toContainText("A seal is waiting here");
  await expect(guide.getByTestId("guide-epilogue"), "the second stories are not told yet").toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);

  // 3-5. The three seals, in the server's order.
  for (const [i, s] of SEALS.entries()) {
    await walkRoute(page, BESIDE[s.at].x, BESIDE[s.at].z, REACH_M, L);
    const prompt = page.getByTestId("seal-prompt");
    await expect(prompt).toContainText(s.landmark);
    await expect(prompt).toContainText("recover the seal");
    await page.keyboard.press("e");
    // The seal's own line, which names it mid-sentence ("the Seal of ...").
    await expect(page.getByTestId("seal-notice")).toContainText(s.seal.replace(/^The /, ""));
    await expect(step(page, s.step)).toHaveAttribute("data-done", "true");
    await expect(page.locator(".hud__seals")).toHaveText(`Seals ${i + 1}/3`);
    // Recovered once: the prompt is no longer a button, and names the seal.
    await expect(page.getByTestId("seal-prompt")).toHaveCount(0);
    await expect(page.getByTestId("landmark-prompt")).toContainText(`${s.seal}: recovered`);
  }

  await expect(page.getByTestId("quest-complete")).toBeVisible();

  // "The guide has more to tell": with every seal recovered, each place has a second story.
  await page.keyboard.press("g");
  await expect(guide).toContainText("The seals are home");
  await expect(guide.getByTestId("guide-epilogue")).toHaveCount(7);
  const after = guide.locator('[data-landmark="cafe"] [data-testid="guide-epilogue"]');
  await after.locator("summary").click();
  await expect(after.locator("p")).toContainText("Seal of the Open Table was the café's by right");
  await page.keyboard.press("Escape");
  // The server holds the result: a reload shows the finished quest.
  const progress = await page.evaluate(async () => (await (await fetch("/api/progress")).json()).progress as { completed: boolean; seals: string[] });
  expect(progress.completed).toBe(true);
  expect(progress.seals).toEqual(["seal-court", "seal-cafe", "seal-venue"]);
});

test("a seal cannot be taken out of order: the café's stays locked until the arcade's is recovered", async ({ page }) => {
  test.setTimeout(120_000);
  await signUpThroughGate(page, "sealsorder");
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  const L = await layout(page);
  await worldReady(page);

  await walkRoute(page, BESIDE.cafe.x, BESIDE.cafe.z, REACH_M, L);
  await expect(page.getByTestId("landmark-prompt")).toContainText("The Café");
  await expect(page.getByTestId("landmark-prompt")).toContainText("Press G for its story");
  await expect(page.getByTestId("seal-prompt")).toHaveCount(0);
  await page.keyboard.press("e");
  // The server agrees: asked directly, it refuses the seal.
  const refused = await page.evaluate(async () =>
    (await (await fetch("/api/progress", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ seal: "seal-cafe" }) })).json()) as { error?: string },
  );
  expect(refused.error).toBe("seal_locked");
});
