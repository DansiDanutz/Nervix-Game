import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { signUpThroughGate } from "./helpers/newVisitor";
import { worldReady } from "./helpers/frames";
import { gridRoute } from "./helpers/gridRoute";
import { padButton, touchWalkTo } from "./helpers/touchWalk";
import { layout, placeOf, player, SALON_DESK_PIER_LANE, SALON_FRONT_OF_DESK, walkTo, type Box, type Pt } from "./helpers/walk";

/**
 * ?view=square: our own merchants' houses. Each can be walked to, entered and left, and its site opens in
 * the game, or as a new-tab link when the site refuses that. Also what a new player sees on arrival.
 * The sites and the server's answer about them are stubbed: E2E never reaches a real website. Phones are emulated.
 */
type Facts = { bounds: Box; obstacles: Box[]; fountain: Pt & { top_y: number }; plots: { id: string; door: number[]; outward: number[] }[] };
const FACTS = JSON.parse(readFileSync(new URL("../../assets/models/nervix_square.json", import.meta.url), "utf8")) as Facts;
const DEVICES = [
  { name: "desktop", width: 1440, height: 900, touch: false },
  { name: "phone upright", width: 390, height: 844, touch: true },
  { name: "phone sideways", width: 844, height: 390, touch: true },
  { name: "desktop view on touch", width: 1180, height: 820, touch: true },
] as const;
const HOUSES = [
  { title: "Fake / Real", property: "prop_fakereal", plot: "slot-17", site: "https://www.fake-real.live/" },
  { title: "OpenGames", property: "prop_opengames", plot: "slot-18", site: "https://play.opengames.live/play" },
] as const;
/** A room inside the casino (plot slot-11), so it has no door on the square and goes by its builder's id. */
const OPENPLAYERS = { title: "OpenPlayers", property: "prop_openplayers", place: "house:bld_openplayers", site: "https://openplayers.live/" } as const;
const CASINO_DOOR: Pt = { x: 0, z: -7.4 };
const DOOR_M = 1.6;
const HEAD_TO_KNEE = 0.7;
const PAGE = "<!doctype html><meta name=viewport content='width=device-width'><h1>The merchant's own site</h1>";

type Rect = { x: number; y: number; width: number; height: number };
const meets = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function stubSite(page: Page, house: { property: string; site: string }, framing: object) {
  await page.context().route(`${new URL(house.site).origin}/**`, (r) => r.fulfill({ contentType: "text/html", body: PAGE }));
  await page.route(new RegExp(`/api/houses/${house.property}/site\\?`), (r) => r.fulfill({ json: { url: house.site, framing } }));
}

async function open(page: Page) {
  await page.goto("/?view=square");
  await page.locator("canvas").waitFor();
  await worldReady(page);
}

const signIn = (page: Page) => page.context().addCookies([{ name: "nervix_session", value: "sess_fixture_visitor", domain: "127.0.0.1", path: "/" }]);
const step = (page: Page, touch: boolean, to: Pt, reach: number) => (touch ? touchWalkTo : walkTo)(page, to.x, to.z, reach);

async function walk(page: Page, touch: boolean, to: Pt, reach: number) {
  const from = (await player(page))!;
  const legs = gridRoute(from, to, FACTS.obstacles, FACTS.bounds);
  expect(legs.length, "a way there").toBeGreaterThan(0);
  for (const [i, leg] of legs.entries()) await step(page, touch, leg, i === legs.length - 1 ? reach : 0.6);
}

async function press(page: Page, touch: boolean, label: "Enter" | "Exit") {
  if (touch) await padButton(page, label).tap();
  else await page.keyboard.press(label === "Enter" ? "e" : "Escape");
}

const inFrontOf = (id: string): Pt => {
  const plot = FACTS.plots.find((p) => p.id === id)!;
  return { x: plot.door[0] + plot.outward[0] * DOOR_M, z: plot.door[2] + plot.outward[1] * DOOR_M };
};

/** In a house: its site opens by itself and "Back to the room" closes it. */
async function siteOpensAndCloses(page: Page, touch: boolean, host: string) {
  const site = page.getByTestId("house-site");
  await expect(site).toBeVisible({ timeout: 15_000 });
  await expect(site).toContainText(host);
  await expect(page.frameLocator('[data-testid="house-site"] iframe').getByRole("heading")).toHaveText("The merchant's own site");
  await page.screenshot({ path: test.info().outputPath(`${host}.png`) });
  const back = site.getByRole("button", { name: "Back to the room" });
  await (touch ? back.tap() : back.click());
  await expect(site).toHaveCount(0);
}

const FRAMES = { known: true, frameAncestors: [], sameOriginOnly: false };
const REFUSES = { known: true, frameAncestors: [["'none'"]], sameOriginOnly: false };

/** Screen boxes (px) of the 1.8 m figure and the fountain's top, through the live camera. */
const seen = (page: Page, fountain: { x: number; y: number; z: number }) => page.evaluate((f) => {
  const w = window as unknown as { __nervixPlayer: { x: number; z: number }; __nervixScene: { camera: { matrixWorldInverse: { elements: number[] }; projectionMatrix: { elements: number[] } } } };
  const mul = (m: number[], v: number[]) => [0, 1, 2, 3].map((i) => m[i] * v[0] + m[i + 4] * v[1] + m[i + 8] * v[2] + m[i + 12] * v[3]);
  const px = (x: number, y: number, z: number) => {
    const { camera } = w.__nervixScene;
    const c = mul(camera.projectionMatrix.elements, mul(camera.matrixWorldInverse.elements, [x, y, z, 1]));
    return { x: ((c[0] / c[3] + 1) / 2) * innerWidth, y: ((1 - c[1] / c[3]) / 2) * innerHeight, ahead: c[3] > 0 };
  };
  const p = w.__nervixPlayer;
  // Flat, shoulder to shoulder across the arrival view (which looks along -z): a solid box would come out far wider than the figure.
  const pts = [-0.3, 0.3].flatMap((dx) => [0, 1.8].map((y) => px(p.x + dx, y, p.z)));
  const [xs, ys] = [pts.map((q) => q.x), pts.map((q) => q.y)];
  const figure = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  return { figure, fountain: px(f.x, f.y, f.z) };
}, fountain);

/** Everything of the game's own on the screen that must not lie on another: pad, chat, hint, compass text, menu. */
const controls = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll<HTMLElement>('[data-testid="touch-controls"] button, [data-testid="player-chat-toggle"], [data-testid="player-chat-input"], [data-testid="place-hint"], [data-testid="compass-caption"], [data-testid="side-menu"]')]
    .filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getBoundingClientRect().width > 0)
    .map((el) => { const r = el.getBoundingClientRect(); return { name: el.getAttribute("aria-label") ?? el.dataset.testid ?? el.textContent ?? "", x: r.x, y: r.y, width: r.width, height: r.height }; }));

async function expectApart(page: Page, when: string) {
  const all = await controls(page);
  const pairs = all.flatMap((a, i) => all.slice(i + 1).filter((b) => meets(a, b)).map((b) => `${a.name} / ${b.name}`));
  expect(pairs, `${when}: controls on each other`).toEqual([]);
}

for (const { name, width, height, touch } of DEVICES) {
  test.describe(`${name} (${width}x${height})`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 });

    test("on arrival the player and the fountain are in view and the controls are clear of each other", async ({ page }) => {
      test.setTimeout(150_000);
      await signUpThroughGate(page, `sq${width}`);
      await page.locator("canvas").waitFor(); // signed in; leaving sooner can cut the sign-in off
      await open(page);
      await page.waitForTimeout(1500);
      await page.screenshot({ path: test.info().outputPath("arrival.png") });
      const { figure, fountain } = await seen(page, { x: FACTS.fountain.x, y: FACTS.fountain.top_y, z: FACTS.fountain.z });
      const where = JSON.stringify({ figure, fountain });
      expect(fountain.ahead && fountain.x > 0 && fountain.x < width && fountain.y > 0 && fountain.y < height, `fountain ${where}`).toBe(true);
      expect(figure.x > 0 && figure.x + figure.width < width && figure.y > 0, `head and shoulders ${where}`).toBe(true);
      // The game's fixed camera cuts the legs on wide screens; upright, the figure is whole.
      if (height > width) expect(figure.y + figure.height, `the feet too ${where}`).toBeLessThanOrEqual(height);
      const body = { ...figure, height: figure.height * HEAD_TO_KNEE };
      expect((await controls(page)).filter((c) => meets(c, body)).map((c) => c.name), `on the figure ${where}`).toEqual([]);
      await expectApart(page, "arrival");
    });

    for (const house of HOUSES) test(`${house.title} on ${house.plot} can be entered, shows its site, and left`, async ({ page }) => {
      test.setTimeout(240_000);
      await signIn(page);
      await stubSite(page, house, FRAMES);
      await open(page);
      await walk(page, touch, inFrontOf(house.plot), 0.9);
      await expect(page.getByTestId("place-hint")).toContainText(house.title);
      await page.screenshot({ path: test.info().outputPath("door.png") });
      await expectApart(page, "at the door");
      await press(page, touch, "Enter");
      await expect.poll(() => placeOf(page), { timeout: 30_000 }).toBe(`house:${house.plot}`);
      await siteOpensAndCloses(page, touch, new URL(house.site).host);
      await expectApart(page, "in the room");
      await press(page, touch, "Exit");
      await expect.poll(() => placeOf(page), { timeout: 30_000 }).toBe("plaza");
      const door = inFrontOf(house.plot);
      await expect.poll(async () => { const p = (await player(page))!; return Math.hypot(p.x - door.x, p.z - door.z); }, { message: "back outside the same house" }).toBeLessThan(2.5);
    });
  });
}

test("a merchant's site that refuses other pages is a new-tab link", async ({ page }) => {
  test.setTimeout(180_000);
  const house = HOUSES[0];
  await signIn(page);
  await stubSite(page, house, REFUSES);
  await open(page);
  await walk(page, false, inFrontOf(house.plot), 0.9);
  await expect(page.getByTestId("place-hint")).toContainText(house.title);
  await page.keyboard.press("e");
  await expect.poll(() => placeOf(page), { timeout: 30_000 }).toBe(`house:${house.plot}`);
  await expect(page.getByRole("link", { name: "Open app in a new tab" })).toHaveAttribute("href", house.site);
  await expect(page.getByTestId("house-site")).toHaveCount(0);
});

for (const { name, width, height, touch } of [DEVICES[0], DEVICES[1]]) test.describe(`OpenPlayers, ${name}`, () => {
  test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 });

  test("its house is inside the casino and shows its site", async ({ page }) => {
    test.setTimeout(240_000);
    await signIn(page);
    await stubSite(page, OPENPLAYERS, FRAMES);
    await open(page);
    await walk(page, touch, CASINO_DOOR, 1);
    await expect(page.getByTestId("place-hint")).toContainText("Enter OpenPlayers Casino");
    await press(page, touch, "Enter");
    await expect.poll(() => placeOf(page), { timeout: 30_000 }).toBe("venue");
    const { openplayers_door: door } = (await layout(page)).salon;
    for (const at of [SALON_FRONT_OF_DESK, ...SALON_DESK_PIER_LANE]) await step(page, touch, at, 0.4);
    await step(page, touch, door, 1.4);
    await expect(page.getByTestId("place-hint")).toContainText(OPENPLAYERS.title);
    await press(page, touch, "Enter");
    await expect.poll(() => placeOf(page), { timeout: 30_000 }).toBe(OPENPLAYERS.place);
    await siteOpensAndCloses(page, touch, new URL(OPENPLAYERS.site).host);
  });
});
