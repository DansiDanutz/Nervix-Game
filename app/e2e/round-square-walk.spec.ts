import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { signUpThroughGate } from "./helpers/newVisitor";
import { worldReady } from "./helpers/frames";
import { gridRoute } from "./helpers/gridRoute";
import { placeOf, player, walkTo, type Box, type Pt } from "./helpers/walk";

/** ?view=square, played: arrival, the Lost Seals quest, the test house's door and the casino's door still work where they now stand. */
type Facts = { spawn: Pt; bounds: Box; obstacles: Box[]; plots: { id: string; door: number[]; outward: number[] }[]; test_builder_door: Pt };
const FACTS = JSON.parse(readFileSync(new URL("../../assets/models/nervix_square.json", import.meta.url), "utf8")) as Facts;
const REACH_M = 0.7;
const CASINO_DOOR: Pt = { x: 0, z: -7.4 };
const SEALS = [
  { at: { x: -21.4, z: -1.4 }, landmark: "The Merchants' Arcade", step: "seal-court" },
  { at: { x: -22, z: 9.5 }, landmark: "The Café", step: "seal-cafe" },
  { at: { x: -7.6, z: -4.2 }, landmark: "The Casino Steps", step: "seal-venue" },
] as const;

async function walk(page: Page, to: Pt, reach = REACH_M) {
  const from = (await player(page))!;
  const legs = gridRoute(from, to, FACTS.obstacles, FACTS.bounds);
  for (const [i, leg] of legs.entries()) await walkTo(page, leg.x, leg.z, i === legs.length - 1 ? reach : 0.5);
}

const inFrontOf = (id: string, metres: number): Pt => {
  const plot = FACTS.plots.find((p) => p.id === id)!;
  return { x: plot.door[0] + plot.outward[0] * metres, z: plot.door[2] + plot.outward[1] * metres };
};

test("a new visitor arrives and finds all three seals in the round square", async ({ page }) => {
  test.setTimeout(240_000);
  await signUpThroughGate(page, "square");
  await page.locator("canvas").waitFor(); // signed in; leaving sooner can cut the sign-in off
  await page.goto("/?view=square");
  await page.locator("canvas").waitFor();
  await worldReady(page);
  const start = (await player(page))!;
  expect(Math.hypot(start.x - FACTS.spawn.x, start.z - FACTS.spawn.z)).toBeLessThan(0.5);

  await test.step("the fountain", async () => {
    await walk(page, { x: -8, z: 15 });
    await expect(page.getByTestId("landmark-prompt")).toContainText("The Fountain");
    await page.keyboard.press("g");
    await expect(page.getByTestId("guide").getByTestId("guide-entry").first()).toBeVisible();
    await page.keyboard.press("Escape");
  });
  for (const seal of SEALS) await test.step(seal.landmark, async () => {
    await walk(page, seal.at);
    await expect(page.getByTestId("seal-prompt")).toContainText(seal.landmark);
    await page.keyboard.press("e");
    await expect(page.locator(`[data-testid=quest] li[data-step="${seal.step}"]`)).toHaveAttribute("data-done", "true");
  });
  await expect(page.getByTestId("quest-complete")).toBeVisible();

});

test("every house door can be reached, and the test house and the casino open", async ({ page }) => {
  test.setTimeout(240_000);
  const arrive = async () => {
    await page.goto("/?view=square");
    await page.locator("canvas").waitFor();
    await worldReady(page);
  };
  await page.context().addCookies([{ name: "nervix_session", value: "sess_fixture_visitor", domain: "127.0.0.1", path: "/" }]);
  await arrive();
  await test.step("every house door can be reached", async () => {
    for (const plot of FACTS.plots) expect(gridRoute(FACTS.spawn, inFrontOf(plot.id, 1.6), FACTS.obstacles, FACTS.bounds).length, plot.id).toBeGreaterThan(0);
  });
  await test.step("the test house opens", async () => {
    await walk(page, inFrontOf("slot-12", 1.6));
    await expect(page.getByTestId("place-hint")).toContainText("Test Builder");
    await page.keyboard.press("e");
    await expect.poll(() => placeOf(page), { timeout: 30_000 }).toBe("house:slot-12");
  });
  await test.step("the casino opens", async () => {
    await arrive();
    await walk(page, CASINO_DOOR, 1);
    await expect(page.getByTestId("place-hint")).toContainText("Enter OpenPlayers Casino");
    await page.keyboard.press("e");
    await expect.poll(() => placeOf(page), { timeout: 30_000 }).toBe("venue");
  });
});
