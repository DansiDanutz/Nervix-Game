import { test, expect, type Page } from "@playwright/test";
import { signUpThroughGate } from "./helpers/newVisitor";
import { worldReady } from "./helpers/frames";
import { expectSpawned } from "./helpers/spawn";
import { layout, walkRoute } from "./helpers/walk";

/**
 * W1 follow-up: a golden seal hovers at the landmark where the Lost Seals quest lets a seal be
 * recovered, and nowhere else. Reads the DEV scene hook (window.__nervixScene); changes nothing.
 */
type Beacon = { name: string; x: number; y: number; z: number };

/** Every seal beacon in the rendered scene, with its world position. */
const beacons = (page: Page) =>
  page.evaluate(() => {
    type Node = { name: string; visible: boolean; position: { x: number; y: number; z: number }; traverse(visit: (n: Node) => void): void };
    const scene = (window as unknown as { __nervixScene?: { scene: Node } }).__nervixScene?.scene;
    const found: { name: string; x: number; y: number; z: number }[] = [];
    scene?.traverse((n) => {
      if (n.name.startsWith("seal-beacon:") && n.visible) found.push({ name: n.name, x: n.position.x, y: n.position.y, z: n.position.z });
    });
    return found;
  }) as Promise<Beacon[]>;
const names = async (page: Page) => (await beacons(page)).map((b) => b.name);

test("a seal hovers where the quest lets it be recovered, and only there", async ({ page }) => {
  test.setTimeout(180_000);
  await signUpThroughGate(page, "beacons");
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  await worldReady(page);
  const L = await layout(page);

  // On arrival, and after finding the fountain, no seal can be recovered: nothing hovers.
  expect(await names(page)).toEqual([]);
  await walkRoute(page, 6, 0.5, 0.7, L);
  await expect(page.getByTestId("landmark-prompt")).toContainText("The Fountain");
  expect(await names(page)).toEqual([]);

  // Consulting the guide unlocks the first seal: its beacon appears over the arcade.
  await page.keyboard.press("g");
  await expect(page.getByTestId("guide")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect.poll(() => names(page)).toEqual(["seal-beacon:seal-court"]);
  const [arcade] = await beacons(page);
  expect(arcade.z, "before the arcade, on the south side of the street").toBeGreaterThan(7);
  expect(arcade.y, "above head height").toBeGreaterThan(2);

  // It bobs: its height changes between two looks (unless the browser asks for reduced motion).
  const first = arcade.y;
  await expect.poll(async () => Math.abs(((await beacons(page))[0]?.y ?? first) - first), { timeout: 5_000 }).toBeGreaterThan(0.005);

  // Recovering the seal removes its beacon and the next one appears at the café.
  await walkRoute(page, -20, 6.2, 0.7, L);
  await page.keyboard.press("e");
  await expect(page.getByTestId("seal-notice")).toContainText("Seal of Fair Measure");
  await expect.poll(() => names(page)).toEqual(["seal-beacon:seal-cafe"]);
});
