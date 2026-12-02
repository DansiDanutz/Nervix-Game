import { test, expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { placeOf, player } from "./helpers/walk";
import { signUpThroughGate } from "./helpers/newVisitor";
import { worldReady } from "./helpers/frames";
import { LANDMARKS } from "../src/world/landmarks";

/**
 * The town map, through the UI only: a brand-new visitor signs up at the gate, arrives with no
 * map on screen, opens it with M, finds the seven landmarks, reads one, walks a few metres and
 * watches the dot follow, and closes it with Esc. Then the same from the side menu, and at a
 * phone's width. The DEV position probe (__nervixPlayer) is read only to compare the dot's
 * movement with the player's.
 */
const NAMES = LANDMARKS.map((l) => l.name.replace(/^The /, ""));
const WALK_M = 3;

const panelOf = (page: Page) => page.getByTestId("town-map");
const menuEntry = (page: Page) => page.getByRole("button", { name: "Town map (M)", exact: true });
const dotOf = (page: Page) => page.getByTestId("town-map-player");

async function arrive(page: Page, tag: string) {
  await signUpThroughGate(page, tag);
  await expect(page.getByTestId("arrival-loading")).toHaveCount(0, { timeout: 60_000 });
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
  await worldReady(page);
}

/** The dot as drawn: its place in map units and on screen, and the way its wedge points. */
const dot = (page: Page) =>
  dotOf(page).evaluate((el) => {
    const box = el.getBoundingClientRect();
    return {
      x: Number(el.getAttribute("data-x")), y: Number(el.getAttribute("data-y")), heading: Number(el.getAttribute("data-heading")),
      screenX: box.x + box.width / 2, screenY: box.y + box.height / 2,
    };
  });

/** Map units per metre, from the drawing's own data. */
const scaleOf = (page: Page) => page.getByTestId("town-map-svg").evaluate((el) => Number(el.getAttribute("data-scale")));

/** Where the panel is and whether anything in it, or the page, spills sideways. */
const measure = (panel: Locator) =>
  panel.evaluate((root) => {
    const box = root.getBoundingClientRect();
    const spills = Array.from(root.querySelectorAll("*")).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.left < box.left - 0.5 || r.right > box.right + 0.5);
    });
    const scroller = document.scrollingElement ?? document.documentElement;
    const close = root.querySelector('[aria-label="Close map"]')!;
    const c = close.getBoundingClientRect();
    const svg = root.querySelector("svg")!.getBoundingClientRect();
    return {
      inViewport: box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight,
      panelOverflowX: root.scrollWidth - root.clientWidth,
      pageOverflowX: scroller.scrollWidth - window.innerWidth,
      spills: spills.map((el) => el.outerHTML.slice(0, 80)),
      closeOnTop: document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2) === close,
      mapOnTop: root.contains(document.elementFromPoint(svg.left + svg.width / 2, svg.top + svg.height / 2)),
      width: Math.round(box.width),
    };
  });

const CLEAN = { inViewport: true, panelOverflowX: 0, pageOverflowX: 0, spills: [], closeOnTop: true, mapOnTop: true };

const unnamedControls = (panel: Locator) =>
  panel.evaluate((root) =>
    Array.from(root.querySelectorAll("button, a[href], input, [role=button], [tabindex]:not([tabindex='-1'])"))
      .filter((el) => !(el.getAttribute("aria-label")?.trim() || el.textContent?.trim()))
      .map((el) => el.outerHTML.slice(0, 120)));

test("a new visitor opens the map with M, reads a landmark, watches the dot follow a walk and closes it with Esc", async ({ page }, testInfo: TestInfo) => {
  test.setTimeout(240_000);
  await arrive(page, "townmap");

  // Nothing of it exists on arrival: no panel, no menu entry showing, the menu collapsed.
  await expect(panelOf(page)).toHaveCount(0);
  await expect(menuEntry(page)).toHaveCount(0);
  await expect(page.getByTestId("side-menu")).toHaveAttribute("aria-expanded", "false");

  await page.keyboard.press("m");
  const panel = panelOf(page);
  await expect(panel).toBeVisible();
  await expect(page.getByRole("region", { name: "Town map" })).toBeVisible();
  await expect(panel.getByRole("heading", { level: 2, name: "Town map" })).toBeFocused();
  // M with the menu closed opened the map alone.
  await expect(page.getByTestId("side-menu")).toHaveAttribute("aria-expanded", "false");

  // One described image, north at the top, with the seven landmarks numbered on it and listed beside it.
  const svg = panel.getByTestId("town-map-svg");
  await expect(svg).toHaveAttribute("role", "img");
  await expect(svg.locator("title")).toHaveText("Map of Fountain Square and its street");
  await expect(svg.locator("desc")).toContainText("North is at the top. 7 landmarks are numbered");
  await expect(panel.getByTestId("town-map-marker")).toHaveCount(LANDMARKS.length);
  await expect(panel.getByTestId("town-map-north")).toBeVisible();
  const places = panel.getByRole("list", { name: "Landmarks" }).getByRole("button");
  await expect(places).toHaveCount(LANDMARKS.length);
  await expect(places).toHaveText(NAMES.map((name, i) => `${i + 1}${name}`));
  expect(await unnamedControls(panel)).toEqual([]);

  // The drawing agrees with the district: the casino north of the fountain, the café south, the arrival star east.
  const at = async (id: string) => (await panel.locator(`[data-testid="town-map-marker"][data-landmark="${id}"]`).boundingBox())!;
  const [fountain, casino, cafe, rose] = [await at("fountain"), await at("casino"), await at("cafe"), await at("compass-rose")];
  expect(casino.y).toBeLessThan(fountain.y);
  expect(cafe.y).toBeGreaterThan(fountain.y);
  expect(rose.x).toBeGreaterThan(fountain.x);

  // The quest's first errand is the fountain: it is the one marked out.
  await expect(panel.locator('[data-testid="town-map-marker"][data-destination="true"]')).toHaveAttribute("data-landmark", "fountain");
  await expect(panel.getByTestId("town-map-quest")).toContainText("The Fountain");

  // Choosing a place, from the list by keyboard or on the drawing, shows its name and what to look for.
  const detail = panel.getByTestId("town-map-detail");
  await expect(detail).toHaveAttribute("role", "status");
  const cafeButton = places.nth(LANDMARKS.findIndex((l) => l.id === "cafe"));
  await cafeButton.focus();
  await page.keyboard.press("Enter");
  await expect(cafeButton).toHaveAttribute("aria-pressed", "true");
  await expect(detail).toContainText("The Café");
  await expect(detail).toContainText(LANDMARKS.find((l) => l.id === "cafe")!.hint);
  await expect.poll(() => placeOf(page), { message: "Enter on a map button never walks through a door" }).toBe("plaza");
  await panel.locator('[data-testid="town-map-marker"][data-landmark="casino"]').click();
  await expect(detail).toContainText("The Casino Steps");
  await expect(cafeButton).toHaveAttribute("aria-pressed", "false");

  // The dot stands where the player does (on the arrival star, east of the fountain), wedge to the west.
  const before = await dot(page);
  const stood = (await player(page))!;
  expect(before.screenX).toBeGreaterThan(fountain.x + fountain.width / 2);
  expect(Math.abs(before.screenX - (rose.x + rose.width / 2))).toBeLessThan(6);
  expect(before.heading).toBeGreaterThan(250);
  expect(before.heading).toBeLessThan(290);
  await page.screenshot({ path: testInfo.outputPath("town-map-open.png") });

  // A side panel, not a modal: with it open the player still walks, and the dot goes the same way by the map's scale.
  await page.keyboard.down("w");
  await expect.poll(async () => { const p = (await player(page))!; return Math.hypot(p.x - stood.x, p.z - stood.z); }, { timeout: 15_000 }).toBeGreaterThan(WALK_M);
  await page.keyboard.up("w");
  await expect.poll(async () => { const a = (await player(page))!; await page.waitForTimeout(250); const b = (await player(page))!; return Math.hypot(b.x - a.x, b.z - a.z); }).toBeLessThan(0.001);
  const now = (await player(page))!;
  const scale = await scaleOf(page);
  expect(now.x - stood.x, "the arrival faces west").toBeLessThan(-WALK_M * 0.9);
  await expect.poll(async () => ((await dot(page)).x - before.x) / scale, { message: "the dot moved west as far as the player did" }).toBeCloseTo(now.x - stood.x, 1);
  const after = await dot(page);
  expect((after.y - before.y) / scale).toBeCloseTo(now.z - stood.z, 1);
  expect(after.screenX).toBeLessThan(before.screenX);
  await expect(panel).toBeVisible();

  // Esc closes the map and nothing else; M opens it again and M closes it.
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect.poll(() => placeOf(page)).toBe("plaza");
  await page.keyboard.press("m");
  await expect(panel).toBeVisible();
  await page.keyboard.press("m");
  await expect(panel).toHaveCount(0);

  // Photo mode hides the HUD: an open map closes, M opens none, and Esc leaves photo mode with the map still closed.
  await page.keyboard.press("m");
  await expect(panel).toBeVisible();
  await page.keyboard.press("p");
  await expect(page.locator(".app")).toHaveClass(/is-postcard/);
  await expect(panel).toHaveCount(0);
  await page.keyboard.press("m");
  await expect(panel).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".app")).not.toHaveClass(/is-postcard/);
  await expect(panel).toHaveCount(0);
});

test("the map opens from the side menu, fits desktop and phone widths, and hands focus back on Esc", async ({ page }, testInfo: TestInfo) => {
  test.setTimeout(240_000);
  await arrive(page, "townmapfit");
  await page.getByTestId("side-menu").click();
  await expect(menuEntry(page)).toBeVisible();
  await expect(panelOf(page)).toHaveCount(0);
  await menuEntry(page).click();
  const panel = panelOf(page);
  await expect(panel).toBeVisible();
  await expect(menuEntry(page)).toHaveCount(0);
  await expect(panel.getByRole("heading", { level: 2, name: "Town map" })).toBeFocused();

  // Doors the directory lists are named on the map by the directory, in words as well.
  const doors = panel.getByTestId("town-map-door");
  await expect.poll(() => doors.count()).toBeGreaterThan(0);
  const listed = await page.evaluate(async () => ((await (await fetch("/api/world/houses")).json()) as { houses: { merchantName: string }[] }).houses.map((h) => h.merchantName));
  const named = await panel.getByTestId("town-map-doors").textContent();
  expect(listed.some((name) => named?.includes(name))).toBe(true);

  for (const [width, height] of [[1280, 720], [390, 844], [320, 640]] as const) {
    await page.setViewportSize({ width, height });
    await expect(panel).toBeVisible();
    await expect.poll(() => measure(panel), { message: `${width}x${height}` }).toMatchObject(CLEAN);
    expect((await measure(panel)).width, `${width}x${height}`).toBeLessThanOrEqual(width - 32);
    await expect(panel.getByTestId("town-map-svg")).toBeInViewport({ ratio: 1 });
    await expect(dotOf(page)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`town-map-${width}x${height}.png`) });
  }

  await page.setViewportSize({ width: 1280, height: 720 });
  await panel.getByRole("heading", { level: 2, name: "Town map" }).focus();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(menuEntry(page)).toBeFocused();
  await expect(page.getByTestId("side-menu")).toHaveAttribute("aria-expanded", "true");
  await expect.poll(() => placeOf(page)).toBe("plaza");
});
