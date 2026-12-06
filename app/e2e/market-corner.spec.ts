import { test, expect, type Locator, type Page } from "@playwright/test";
import { freshPose, worldReady } from "./helpers/frames";
import { MARKET_PAYLOAD, marketPayload } from "./helpers/marketFixture";
import { signUpThroughGate, walkOffSpawn } from "./helpers/newVisitor";
import { layout, player, walkRoute } from "./helpers/sliceWalk";
import { expectSpawned } from "./helpers/spawn";
import type { MarketScreenProbe } from "../src/scene/MarketScreen";
import { MARKET_ROOM } from "../src/world/marketRoom";

/**
 * The Market Corner: a big screen of free market notes at the east end of the arrival street, four
 * stools facing it, and the same notes for guests on the landing page at #market. GET /market is
 * served by page.route from a trimmed copy of the published history (helpers/marketFixture.ts), so
 * the spec needs no feed and never reaches one.
 *
 * 1. A brand-new visitor signs up: on the untouched arrival there is no corner and no request for
 *    the notes (the first-frame gate sees the arrival as it was). After the first steps the corner
 *    is drawn behind the camera. They walk to the middle stool, sit with E, and the whole screen is in view, painted with the notes
 *    (its latest brief expired). A click on the screen opens the side panel: the disclaimer, the
 *    headline, the setup and the expired label. The panel keeps to the sheet at 390×844 and
 *    320×568, where the seated card gives way to it. Esc closes the panel, E opens it again, Esc
 *    puts the menu away (the card is then whole on screen and clear of the chat field, the menu,
 *    the hints and the quest at every size) and the next Esc stands up.
 * 2. Signed out, the landing page's link opens the notes at #market (current tips), readable at
 *    both phone sizes with the way back always in view; the close button and Esc put the page
 *    away, and the address alone opens it.
 * 3. Off-shape payloads and a failed request show "no data" on the page, never a crash.
 * 4. In the world, after the first steps, an off-shape payload paints "no data" on the screen and in the panel.
 *
 * Reads the DEV probes __nervixPlayer, __nervixScene (where the screen is against the camera),
 * __nervixMarketSeat and __nervixMarketScreen (scene/MarketScreen.tsx). The rules are unit-tested
 * in src/world/marketRoom.test.ts, src/net/api/market.test.ts, src/world/marketNotes.test.ts,
 * src/scene/marketScreenPaint.test.ts and src/world/marketCornerSpot.test.ts.
 */

const TEST_TIMEOUT_MS = 240_000;
/** The screen mounts once the arrival square is drawn, then paints when the notes arrive. */
const SCREEN_WAIT_MS = 30_000;
/** The seat teleport lands on a later frame, and the camera eases to the screen. */
const SEAT_WAIT_MS = 20_000;
/** How long the untouched arrival is watched. */
const ARRIVAL_WATCH_MS = 1_500;
/** Stop this close to the stool (m): nearer to it than to its neighbours, 0.93 m away. */
const STOOL_REACH_M = 0.45;
const SEAT_EPS_M = 0.05;
const PHONES = Object.freeze([{ width: 390, height: 844 }, { width: 320, height: 568 }]);
const SEAT = MARKET_ROOM.seats[2];
const EXPIRED_TITLE = "Latest tips (expired 4 Dec, 08:50 UTC): new tips come every 12 hours";
const CURRENT_TITLE = /^Latest tips, as of \d{1,2} [A-Z][a-z]{2}, \d{2}:\d{2} UTC$/;
const SETUP_TITLE = "BTC SHORT, 12h, conviction 78/100";
const DISCLAIMER = "Free market notes for learning, written by SemeOS. Not financial advice: trading with leverage can lose more than you put in. Do your own research.";
const SEATED_LINE = "Seated at the Market Corner, facing the screen. E reads the tips, Esc stands up.";
const STOOD_LINE = "You stand up from the Market Corner.";
const OFFER_LINE = "Take a seat at the Market Corner, E";
/** The feeds behind the notes: the browser never calls them itself (CSP connect-src 'self'). */
const FEED_HOSTS = /alternative\.me|coingecko|llama\.fi|mempool\.space|hyperliquid|zmarty|semeos/i;

type Body = string | object;

/** Serves GET /market with `body` (a string is sent as it is) and counts the requests. */
async function serveMarket(page: Page, body: Body, status = 200) {
  const hits = { count: 0 };
  await page.route("**/api/market", (route) => {
    hits.count += 1;
    return route.fulfill({ status, contentType: "application/json", body: typeof body === "string" ? body : JSON.stringify(body) });
  });
  return hits;
}

/** Every page error and every request to a market feed's host, for the end of a test. */
function watchPage(page: Page) {
  const seen = { errors: [] as string[], feeds: [] as string[] };
  page.on("pageerror", (e) => seen.errors.push(e.message));
  page.on("request", (r) => {
    if (FEED_HOSTS.test(new URL(r.url()).host)) seen.feeds.push(r.url());
  });
  return seen;
}

const screenProbe = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nervixMarketScreen?: MarketScreenProbe | null }).__nervixMarketScreen ?? null);
const seatedAt = (page: Page) => page.evaluate(() => (window as unknown as { __nervixMarketSeat?: string | null }).__nervixMarketSeat ?? null);

type ScreenView = {
  /** The screen's corners in normalised device coordinates: all of it is in view when each lies within ±1 (z < 1 is in front). */
  corners: { x: number; y: number; z: number }[];
  /** How far the centre is ahead of the camera (m): negative behind it. */
  ahead: number;
  /** Whether the screen's face, not its back, is towards the camera. */
  facing: boolean;
  /** The screen's centre on the page, in CSS px. */
  centre: { x: number; y: number };
};

/** Where the screen is against the camera; null until it is drawn. */
const screenView = (page: Page): Promise<ScreenView | null> =>
  page.evaluate(() => {
    type Vec = { x: number; y: number; z: number; clone(): Vec; set(x: number, y: number, z: number): Vec; sub(v: Vec): Vec; dot(v: Vec): number; project(c: unknown): Vec; applyMatrix4(m: unknown): Vec };
    type Mesh = { position: Vec; localToWorld(v: Vec): Vec; getWorldDirection(v: Vec): Vec; geometry: { parameters: { width: number; height: number } } };
    type Node = { getObjectByName(name: string): Mesh | undefined };
    const hook = (window as unknown as { __nervixScene?: { scene: Node; camera: { position: Vec; matrixWorldInverse: unknown } } }).__nervixScene;
    const mesh = hook?.scene.getObjectByName("market_screen");
    const canvas = document.querySelector("canvas");
    if (!hook || !mesh || !canvas) return null;
    const { width, height } = mesh.geometry.parameters;
    const at = (sx: number, sy: number) => mesh.localToWorld(mesh.position.clone().set((sx * width) / 2, (sy * height) / 2, 0));
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
      const v = at(sx, sy).project(hook.camera);
      return { x: v.x, y: v.y, z: v.z };
    });
    const middle = at(0, 0);
    // A three.js camera looks down its own -z.
    const ahead = -middle.clone().applyMatrix4(hook.camera.matrixWorldInverse).z;
    const facing = mesh.getWorldDirection(middle.clone()).dot(hook.camera.position.clone().sub(middle)) > 0;
    const ndc = middle.clone().project(hook.camera);
    const rect = canvas.getBoundingClientRect();
    return { corners, ahead, facing, centre: { x: rect.left + ((ndc.x + 1) / 2) * rect.width, y: rect.top + ((1 - ndc.y) / 2) * rect.height } };
  });

const inView = (v: ScreenView | null) => !!v && v.facing && v.corners.every((c) => Math.abs(c.x) <= 1 && Math.abs(c.y) <= 1 && c.z < 1);

/** What a press at (x, y) would land on: "" for the world's canvas, else what covers it. */
const coverAt = (page: Page, x: number, y: number) =>
  page.evaluate(({ x, y }) => {
    const hit = document.elementFromPoint(x, y);
    if (hit?.tagName === "CANVAS") return "";
    return hit ? (hit.getAttribute("data-testid") ?? hit.className.toString() ?? hit.tagName) : "nothing";
  }, { x, y });

const centreOf = async (el: Locator): Promise<[number, number]> => {
  const b = (await el.boundingBox())!;
  return [b.x + b.width / 2, b.y + b.height / 2];
};

/** Everything the live region goes on to say, in order (it re-renders on every announcement). */
async function recordAnnouncements(page: Page) {
  await page.evaluate(() => {
    const region = document.querySelector('[data-testid="live-region"]');
    if (!region) throw new Error("no live region on the page");
    const said: string[] = [];
    (window as unknown as { __marketSaid?: string[] }).__marketSaid = said;
    new MutationObserver(() => said.push(region.textContent?.trim() ?? "")).observe(region, { attributes: true, attributeFilter: ["data-seq"] });
  });
}
const announcements = (page: Page) => page.evaluate(() => (window as unknown as { __marketSaid?: string[] }).__marketSaid ?? []);

/** How far, in px, `panel` reaches past the side sheet on each edge, and how far it spills sideways: all 0 when it fits. */
const fitInSheet = (panel: Locator) =>
  panel.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const sheet = el.closest(".app__side")!.getBoundingClientRect();
    const past = (px: number) => Math.max(0, Math.round(px));
    return {
      above: past(sheet.top - box.top), below: past(box.bottom - sheet.bottom), left: past(sheet.left - box.left), right: past(box.right - sheet.right),
      sideways: el.scrollWidth - el.clientWidth,
      pageSideways: (document.scrollingElement ?? document.documentElement).scrollWidth - window.innerWidth,
    };
  });
const FITS = Object.freeze({ above: 0, below: 0, left: 0, right: 0, sideways: 0, pageSideways: 0 });

/** Whether two boxes on the page share any area. */
const overlaps = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function enterWorld(page: Page, tag: string) {
  await signUpThroughGate(page, tag);
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  await worldReady(page);
}

/** The controls the seated card must never sit on, by selector. */
const BESIDE_CARD = Object.freeze(['[data-testid="player-chat-input"]', '[data-testid="side-menu"]', '[data-testid="place-hint"]', '[data-testid="quest"]']);

/** At each phone size, with the menu closed, the seated card is whole on screen and clear of the other controls. */
async function expectSeatCardClear(page: Page) {
  const desktop = page.viewportSize()!;
  const card = page.getByTestId("market-seat-card");
  for (const size of [desktop, ...PHONES]) {
    const label = `${size.width}×${size.height}`;
    await page.setViewportSize(size);
    await expect(card, `${label}: the seated card is whole on screen`).toBeInViewport({ ratio: 1 });
    const box = (await card.boundingBox())!;
    for (const selector of BESIDE_CARD) {
      const other = page.locator(selector).first();
      if (!(await other.isVisible())) continue;
      expect(overlaps(box, (await other.boundingBox())!), `${label}: the seated card is clear of ${selector}`).toBe(false);
    }
  }
  await page.setViewportSize(desktop);
}

async function expectNotes(scope: Locator, title: string | RegExp, expired: boolean) {
  await expect(scope.getByTestId("market-disclaimer")).toHaveText(DISCLAIMER);
  await expect(scope.getByTestId("market-latest")).toHaveAttribute("data-expired", String(expired));
  await expect(scope.getByTestId("market-latest-title")).toHaveText(title);
  await expect(scope.getByTestId("market-headline")).toHaveText(MARKET_PAYLOAD.tips.latest.headline);
  const setup = scope.getByTestId("market-setup");
  await expect(setup).toHaveCount(1);
  await expect(setup).toHaveAttribute("data-symbol", "BTC");
  await expect(setup.locator(".market-notes__setup-title")).toHaveText(SETUP_TITLE);
  await expect(setup).toContainText("Stop loss");
}

test("a visitor walks to the Market Corner, sits facing the screen and reads the expired tips in the side panel", async ({ page }) => {
  test.setTimeout(TEST_TIMEOUT_MS);
  const seen = watchPage(page);
  const hits = await serveMarket(page, marketPayload(Date.now(), true));
  await enterWorld(page, "marketcorner");
  await recordAnnouncements(page);

  await test.step("on the untouched arrival there is no corner and nothing is fetched for it", async () => {
    const spawn = await freshPose(page);
    await page.waitForTimeout(ARRIVAL_WATCH_MS);
    expect(await screenView(page), "no screen in the scene").toBeNull();
    expect(await screenProbe(page), "nothing painted").toBeNull();
    expect(hits.count, "no request for the notes").toBe(0);
    const still = await freshPose(page);
    expect({ x: still.x, z: still.z }, "the arrival was watched with no input").toEqual({ x: spawn.x, z: spawn.z });
  });

  await test.step("after the first steps the corner is drawn behind the camera, its screen painted with the notes", async () => {
    await walkOffSpawn(page);
    await expect.poll(() => screenView(page), { timeout: SCREEN_WAIT_MS, message: "the screen was never drawn" }).not.toBeNull();
    expect((await screenView(page))!.ahead, "behind the camera, still facing the way the visitor arrived").toBeLessThan(-1);
    await expect.poll(async () => (await screenProbe(page))?.state, { timeout: SCREEN_WAIT_MS }).toBe("notes");
    const screen = (await screenProbe(page))!;
    expect(screen.tone, "the published brief has expired").toBe("expired");
    expect(screen.paints).toBeGreaterThanOrEqual(1);
    expect(screen.lines).toContain("MARKET CORNER");
    expect(screen.lines.some((l) => l.startsWith("Latest tips (expired 4 Dec, 08:50 UTC)")), screen.lines.join(" | ")).toBe(true);
    expect(hits.count, "the notes came from GET /market").toBeGreaterThanOrEqual(1);
  });

  await test.step("walking up to the middle stool offers a seat, and E sits facing the screen", async () => {
    const plaza = (await layout(page)).plaza;
    await walkRoute(page, SEAT.x, SEAT.z, STOOL_REACH_M, plaza?.obstacles ?? []);
    await expect(page.getByTestId("place-hint")).toContainText("Take a seat");
    await page.keyboard.press("e");
    await expect.poll(() => seatedAt(page), { timeout: SEAT_WAIT_MS }).toBe(SEAT.id);
    await expect.poll(async () => {
      const p = await player(page);
      return p ? Math.hypot(p.x - SEAT.x, p.z - SEAT.z) : Infinity;
    }, { timeout: SEAT_WAIT_MS, message: "the player sits on the stool" }).toBeLessThan(SEAT_EPS_M);
    await expect(page.getByTestId("market-seat-card")).toBeVisible();
    await expect(page.getByTestId("place-hint")).not.toContainText("Take a seat");
    await expect.poll(() => announcements(page)).toContain(SEATED_LINE);
    const said = await announcements(page);
    expect(said.filter((line) => line === OFFER_LINE), "walking past the stools, the seat is offered once").toHaveLength(1);
    expect(said.at(-1)).toBe(SEATED_LINE);
  });

  await test.step("the whole screen is in view from the stool, and the seat holds still", async () => {
    await expect.poll(async () => inView(await screenView(page)), { timeout: SEAT_WAIT_MS, message: "the whole screen faces the seated camera" }).toBe(true);
    const before = await freshPose(page);
    await page.keyboard.down("w");
    await page.waitForTimeout(400);
    await page.keyboard.up("w");
    const after = await freshPose(page);
    expect(Math.hypot(after.x - before.x, after.z - before.z), "W does not walk while seated").toBeLessThan(SEAT_EPS_M);
  });

  const panel = page.getByTestId("market-panel");
  await test.step("a click on the screen opens the panel: disclaimer, headline, a setup and the expired label", async () => {
    const view = (await screenView(page))!;
    expect(await coverAt(page, view.centre.x, view.centre.y), "nothing covers the screen's centre").toBe("");
    await page.mouse.click(view.centre.x, view.centre.y);
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("heading", { level: 2 })).toBeFocused();
    await expectNotes(panel, EXPIRED_TITLE, true);
    await expect(panel.getByTestId("market-summary")).toContainText("Fear & Greed");
    await expect(panel.getByTestId("market-earlier").locator("li")).toHaveCount(3);
    expect(await seatedAt(page), "still seated").toBe(SEAT.id);
  });

  await test.step("on a phone the panel keeps to the sheet, readable from its title, and the seated card never covers it", async () => {
    const desktop = page.viewportSize()!;
    for (const size of PHONES) {
      const label = `${size.width}×${size.height}`;
      await page.setViewportSize(size);
      await expect(panel, label).toBeVisible();
      await panel.evaluate((el) => { el.scrollTop = 0; });
      await expect.poll(() => fitInSheet(panel), { message: `${label}: the panel fits the sheet` }).toEqual(FITS);
      await expect(panel.getByRole("heading", { level: 2 }), `${label}: the title is whole on screen`).toBeInViewport({ ratio: 1 });
      await expect(panel.getByTestId("market-disclaimer"), `${label}: the disclaimer is whole on screen`).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId("market-seat-card"), `${label}: the seated card gives way to the sheet`).toBeHidden();
      await panel.getByTestId("market-headline").scrollIntoViewIfNeeded();
      await expect(panel.getByTestId("market-headline"), `${label}: the headline can be read`).toBeInViewport({ ratio: 1 });
    }
    await page.setViewportSize(desktop);
  });

  await test.step("Esc closes the panel and keeps the seat; E opens it again; Esc puts the menu away, then stands up", async () => {
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    expect(await seatedAt(page), "the panel took the Esc, not the seat").toBe(SEAT.id);
    await page.keyboard.press("e");
    await expect(panel).toBeVisible();
    await expectNotes(panel, EXPIRED_TITLE, true);
    await page.getByRole("button", { name: "Close market notes" }).click();
    await expect(panel).toHaveCount(0);
    await expect(page.locator("#market-open"), "focus goes back to the menu entry").toBeFocused();
    const menu = page.getByTestId("side-menu");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    expect(await seatedAt(page), "the menu took that Esc").toBe(SEAT.id);
    await expectSeatCardClear(page);
    await page.keyboard.press("Escape");
    await expect.poll(() => seatedAt(page)).toBeNull();
    await expect(page.getByTestId("market-seat-card")).toHaveCount(0);
    await expect.poll(async () => (await announcements(page)).at(-1), { message: "standing up is what is heard last" }).toBe(STOOD_LINE);
    await expect(page.getByTestId("place-hint"), "standing by the stool, the seat is offered again").toContainText("Take a seat");
  });

  expect(seen.errors, "no page errors").toEqual([]);
  expect(seen.feeds, "the browser never calls a feed itself").toEqual([]);
});

test("signed out, the landing page opens today's free tips at #market, readable on a phone, and puts them away", async ({ page }) => {
  const seen = watchPage(page);
  await serveMarket(page, marketPayload(Date.now(), false));
  await page.goto("/");
  const link = page.getByTestId("gate-market-link");
  await expect(link).toHaveText("Market Corner: today's free tips");
  expect((await page.context().cookies()).some((c) => c.name === "nervix_session"), "signed out").toBe(false);

  const sheet = page.getByTestId("market-page");
  await test.step("the link opens the notes over the landing page: current tips, the same as the panel's", async () => {
    await link.click();
    await expect(sheet).toBeVisible();
    await expect(page).toHaveURL(/#market$/);
    await expect(sheet.getByRole("heading", { level: 2 })).toBeFocused();
    await expectNotes(sheet, CURRENT_TITLE, false);
    await expect(page.locator(".gate")).toHaveAttribute("inert", "");
  });

  await test.step("at 390×844 and 320×568 the page is readable with nothing spilling sideways", async () => {
    for (const size of PHONES) {
      const label = `${size.width}×${size.height}`;
      await page.setViewportSize(size);
      await sheet.evaluate((el) => { el.scrollTop = 0; });
      const spill = await sheet.evaluate((el) => ({
        page: el.scrollWidth - el.clientWidth,
        sheet: el.querySelector(".market-page__sheet")!.scrollWidth - el.querySelector(".market-page__sheet")!.clientWidth,
        window: (document.scrollingElement ?? document.documentElement).scrollWidth - window.innerWidth,
      }));
      expect(spill, `${label}: nothing spills sideways`).toEqual({ page: 0, sheet: 0, window: 0 });
      const box = (await sheet.locator(".market-page__sheet").boundingBox())!;
      expect(box.x, `${label}: left edge`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${label}: right edge`).toBeLessThanOrEqual(size.width);
      await expect(sheet.getByTestId("market-disclaimer"), `${label}: the disclaimer is whole on screen`).toBeInViewport({ ratio: 1 });
      await sheet.getByTestId("market-setup").scrollIntoViewIfNeeded();
      await expect(sheet.getByTestId("market-setup").locator(".market-notes__setup-title"), `${label}: the setup can be read`).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId("market-page-close"), `${label}: scrolled down, the way back is still whole on screen`).toBeInViewport({ ratio: 1 });
      expect(await coverAt(page, ...(await centreOf(page.getByTestId("market-page-close")))), `${label}: nothing covers the way back`).toBe("market-page-close");
    }
  });

  await test.step("the close button and Esc put the page away and give focus back; the address alone opens it", async () => {
    await page.getByTestId("market-page-close").click();
    await expect(sheet).toHaveCount(0);
    await expect(page).not.toHaveURL(/#market/);
    await expect(link).toBeFocused();
    await page.goto("/#market");
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(page).not.toHaveURL(/#market/);
  });

  expect(seen.errors, "no page errors").toEqual([]);
  expect(seen.feeds, "the browser never calls a feed itself").toEqual([]);
});

const OFF_SHAPE: ReadonlyArray<{ name: string; body: Body; status?: number }> = Object.freeze([
  { name: "a bare string", body: JSON.stringify("nope") },
  { name: "every part the wrong type", body: { market: "x", tips: 5, disclaimer: 7, refreshedAt: [] } },
  { name: "a latest brief with no headline and a bad setup", body: { tips: { latest: { headline: "", setups: [{ symbol: "<b>", direction: "UP" }] } } } },
  { name: "not JSON", body: "<html>gateway</html>" },
  { name: "a server error", body: { error: "down" }, status: 500 },
]);

test("off-shape payloads and a failed request show no data on the public page, never a crash", async ({ page }) => {
  const seen = watchPage(page);
  for (const { name, body, status } of OFF_SHAPE) {
    await page.unrouteAll();
    await serveMarket(page, body, status);
    await page.goto("/#market");
    const sheet = page.getByTestId("market-page");
    await expect(sheet, name).toBeVisible();
    await expect(sheet.getByTestId("market-no-data"), name).toBeVisible();
    await expect(sheet.getByTestId("market-disclaimer"), `${name}: the disclaimer still shows`).toHaveText(DISCLAIMER);
    await expect(sheet.getByTestId("market-latest"), name).toHaveCount(0);
  }
  expect(seen.errors, "no page errors").toEqual([]);
});

test("in the world an off-shape payload paints no data on the screen and in the panel", async ({ page }) => {
  test.setTimeout(TEST_TIMEOUT_MS);
  const seen = watchPage(page);
  await serveMarket(page, { tips: { latest: 3 }, market: null });
  await enterWorld(page, "marketnodata");
  await walkOffSpawn(page);
  await expect.poll(async () => (await screenProbe(page))?.state, { timeout: SCREEN_WAIT_MS }).toBe("no-data");
  const screen = (await screenProbe(page))!;
  expect(screen.tone).toBe("none");
  expect(screen.lines).toContain("No market notes right now");
  expect(screen.lines.some((l) => l.startsWith("Free market notes for learning")), "the disclaimer is on the screen").toBe(true);
  await page.getByTestId("side-menu").click();
  await page.getByRole("button", { name: "Market Corner tips" }).click();
  const panel = page.getByTestId("market-panel");
  await expect(panel.getByTestId("market-no-data")).toBeVisible();
  await expect(panel.getByTestId("market-disclaimer")).toHaveText(DISCLAIMER);
  expect(seen.errors, "no page errors").toEqual([]);
});
