import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { worldReady } from "./helpers/frames";
import { gridRoute } from "./helpers/gridRoute";
import { padButton, touchWalkTo, turnTo } from "./helpers/touchWalk";
import { placeOf, player, type Box, type Pt } from "./helpers/walk";

/** ?view=square walked with a finger only, all the way round, on an emulated phone held upright and sideways. */
type Facts = { spawn: Pt; bounds: Box; obstacles: Box[]; plots: { id: string; door: number[]; outward: number[] }[] };
const FACTS = JSON.parse(readFileSync(new URL("../../assets/models/nervix_square.json", import.meta.url), "utf8")) as Facts;
const OUT = new URL("../../docs/evidence/round-square/", import.meta.url);
const ROUND = ["slot-22", "slot-20", "slot-13", "slot-15", "slot-17", "slot-23"] as const; // from the arrival side, once round the fountain
const CLOSE_M = 1.2;

const inFrontOf = (id: string, metres: number): Pt => {
  const plot = FACTS.plots.find((p) => p.id === id)!;
  return { x: plot.door[0] + plot.outward[0] * metres, z: plot.door[2] + plot.outward[1] * metres };
};

async function walk(page: Page, to: Pt, reach = CLOSE_M) {
  const from = (await player(page))!;
  const legs = gridRoute(from, to, FACTS.obstacles, FACTS.bounds);
  for (const [i, leg] of legs.entries()) await touchWalkTo(page, leg.x, leg.z, i === legs.length - 1 ? reach : 0.6);
}

for (const [name, width, height] of [["portrait", 390, 844], ["landscape", 844, 390]] as const) {
  test.describe(`on a ${name} phone`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

    test("the square can be walked once round, and into the test house, by touch only", async ({ page }) => {
      test.setTimeout(300_000);
      await page.context().addCookies([{ name: "nervix_session", value: "sess_fixture_visitor", domain: "127.0.0.1", path: "/" }]);
      await page.goto("/?view=square");
      await page.locator("canvas").waitFor();
      await worldReady(page);
      for (const id of ROUND) await test.step(`to ${id}`, async () => {
        await walk(page, inFrontOf(id, 4.5));
        const [p, door] = [(await player(page))!, inFrontOf(id, 0)];
        await turnTo(page, Math.atan2(-(door.x - p.x), -(door.z - p.z)));
        await page.waitForTimeout(500);
        if (id === "slot-20" || id === "slot-17") await page.screenshot({ path: new URL(`walk-${name}-${id}.jpg`, OUT).pathname, type: "jpeg", quality: 88 });
      });
      await test.step("the test house opens with a tap", async () => {
        await walk(page, inFrontOf("slot-12", 1.6), 0.9);
        await expect(page.getByTestId("place-hint")).toContainText("Test Builder");
        await padButton(page, "Enter").tap();
        await expect.poll(() => placeOf(page), { timeout: 30_000 }).toBe("house:slot-12");
      });
    });
  });
}

const CASINO_DOORS = [
  { name: "front", from: { x: 0, z: -0.6 }, at: { x: 0, z: -7.6 } },
  { name: "side", from: { x: 12.4, z: -3.4 }, at: { x: 10.4, z: -7.5 } },
] as const;

for (const [name, width, height] of [["portrait", 390, 844], ["landscape", 844, 390], ["desktop-view", 1180, 820]] as const) {
  test.describe(`the casino on a ${name} touch screen`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

    for (const door of CASINO_DOORS) test(`the ${door.name} door opens by touch only`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.context().addCookies([{ name: "nervix_session", value: "sess_fixture_visitor", domain: "127.0.0.1", path: "/" }]);
      await page.goto("/?view=square");
      await page.locator("canvas").waitFor();
      await worldReady(page);
      await walk(page, door.from);
      const p = (await player(page))!;
      await turnTo(page, Math.atan2(-(door.at.x - p.x), -(door.at.z - p.z)));
      await page.waitForTimeout(600);
      await page.screenshot({ path: new URL(`casino-${door.name}-${name}.jpg`, OUT).pathname, type: "jpeg", quality: 88 });
      await walk(page, door.at, 0.9);
      await expect(page.getByTestId("place-hint")).toContainText("Enter OpenPlayers Casino");
      await padButton(page, "Enter").tap();
      await expect.poll(() => placeOf(page), { timeout: 30_000 }).toBe("venue");
    });
  });
}
