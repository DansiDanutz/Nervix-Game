import { test, expect, devices, type BrowserContext, type Page } from "@playwright/test";
import { walkOffSpawn, signUpThroughGate } from "./helpers/newVisitor";
import { holdPad } from "./helpers/touchWalk";
import { worldReady } from "./helpers/frames";
import { layout, player, signInAs, walkToTestBuilderDoor } from "./helpers/walk";

/**
 * The open-source badge: visible on the landing card and in the world on desktop and both phone
 * orientations, clear of every other HUD control, linking to the repo in a new tab with noopener,
 * and showing the star count only when /api/meta/repo returns one. The route is always mocked here:
 * these tests never reach api.github.com or github.com.
 */

const EVIDENCE = "../docs/evidence/star";
const REPO = "https://github.com/DansiDanutz/Nervix-Game";
const META = "**/api/meta/repo";

const mockMeta = (page: Page, body: unknown, status = 200) =>
  page.route(META, (route) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }));

/** The pad, wordmark, quest, Seals, menu, side column, name chip, chat and hints: everything the badge must stay clear of. */
const OTHERS = '[data-testid="touch-controls"] button, .hud__wordmark, .hud__seals, .hud__quest, .app__menu, .app__side > *, [data-testid="name-chip"], .player-chat > *, .hint-stack > *, .hud__prompt';

/** Badge link boxes and every overlapping other control, plus what the player sees at each link's centre. */
const clearance = (page: Page) =>
  page.evaluate((others) => {
    const links = [...document.querySelectorAll<HTMLElement>('[data-testid="repo-badge"] a')];
    const boxes = links.map((l) => l.getBoundingClientRect());
    const overlaps = (a: DOMRect, b: DOMRect) => b.width > 0 && b.height > 0 && a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom;
    const covered = [...document.querySelectorAll<HTMLElement>(others)]
      .filter((e) => !e.closest('[data-testid="repo-badge"]'))
      .filter((e) => boxes.some((b) => overlaps(b, e.getBoundingClientRect())))
      .map((e) => e.getAttribute("data-testid") ?? e.getAttribute("aria-label") ?? e.className);
    // How many visible controls were measured: guards against a selector list that matches nothing.
    const measured = [...document.querySelectorAll<HTMLElement>(others)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).length;
    const onTop = links.every((l) => {
      const r = l.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest("a") === l;
    });
    const inView = boxes.every((b) => b.x >= 0 && b.y >= 0 && b.right <= window.innerWidth && b.bottom <= window.innerHeight);
    return { count: links.length, onTop, inView, covered, measured };
  }, OTHERS);

/** Both links drawn on top, inside the viewport, overlapping nothing, with at least a few other controls actually measured. */
const CLEAR = { count: 2, onTop: true, inView: true, covered: [], measured: expect.any(Number) };
const expectMeasured = async (page: Page, atLeast: number) => expect((await clearance(page)).measured).toBeGreaterThanOrEqual(atLeast);

async function expectLinks(page: Page) {
  for (const id of ["repo-badge-open", "repo-badge-star"]) {
    const link = page.getByTestId(id).first();
    await expect(link).toHaveAttribute("href", REPO);
    await expect(link).toHaveAttribute("target", "_blank");
    const rel = (await link.getAttribute("rel")) ?? "";
    expect(rel.split(/\s+/)).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
    await expect(link).toHaveAttribute("aria-label", /.+/);
  }
}

/** The GitHub page itself is never loaded in tests: it answers from a stub. */
const stubGithub = (context: BrowserContext) => context.route("https://github.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>stub</title>" }));

test.describe("on a desktop", () => {
  test("the landing card and the world show the badge with the live count, clear of the HUD, and Star opens the repo in a new tab", async ({ page, context }) => {
    test.setTimeout(180_000);
    await stubGithub(context);
    await mockMeta(page, { url: REPO, stars: 1234, license: "AGPL-3.0" });
    await page.goto("/");
    const landing = page.getByTestId("repo-badge");
    await expect(landing).toBeVisible();
    await expect(page.getByTestId("repo-badge-count")).toHaveText("1.2k");
    await expectLinks(page);
    await page.screenshot({ path: `${EVIDENCE}/01-landing-desktop.png` });

    await signUpThroughGate(page, "starfan");
    await expect(page.getByTestId("arrival-loading")).toHaveCount(0, { timeout: 60_000 });
    await walkOffSpawn(page);
    await expect(page.getByTestId("name-chip")).toBeVisible({ timeout: 10_000 });
    const badge = page.getByTestId("repo-badge");
    await expect(badge).toBeVisible();
    await expect(page.getByTestId("repo-badge-count")).toHaveText("1.2k");
    await expectLinks(page);
    await expect.poll(() => clearance(page)).toMatchObject(CLEAR);
    await expectMeasured(page, 4);
    await page.screenshot({ path: `${EVIDENCE}/02-world-desktop.png` });

    // Keyboard focus reaches the badge and shows a focus ring.
    await page.getByTestId("repo-badge-star").focus();
    await expect(page.getByTestId("repo-badge-star")).toBeFocused();

    const [popup] = await Promise.all([context.waitForEvent("page"), page.getByTestId("repo-badge-star").click()]);
    expect(popup.url()).toBe(`${REPO}`);
    expect(await popup.evaluate(() => window.opener)).toBeNull();
    await popup.close();
  });

  test("at a door the lifted badge stays clear of the door pad (Enter, Run and the turn buttons)", async ({ page }) => {
    test.setTimeout(150_000);
    await mockMeta(page, { url: REPO, stars: 7, license: "AGPL-3.0" });
    await signInAs(page, "sess_fixture_visitor");
    await page.mouse.move(640, 360);
    await walkToTestBuilderDoor(page, await layout(page));
    await expect(page.getByTestId("touch-controls").getByRole("button", { name: "Enter" })).toBeVisible();
    await expect(page.getByTestId("repo-badge")).toHaveClass(/is-lifted/);
    await expect.poll(() => clearance(page)).toMatchObject(CLEAR);
    await expectMeasured(page, 6);
    await page.screenshot({ path: `${EVIDENCE}/05-world-desktop-door.png` });
  });

  test("without a count the badge still shows Star, and a failing route does not break it", async ({ page }) => {
    for (const mock of [() => mockMeta(page, { url: REPO, stars: null, license: null }), () => mockMeta(page, { error: "x" }, 500)]) {
      await page.unroute(META).catch(() => undefined);
      await mock();
      await page.goto("/");
      await expect(page.getByTestId("repo-badge")).toBeVisible();
      await expect(page.getByTestId("repo-badge-star")).toContainText("Star");
      await expect(page.getByTestId("repo-badge-count")).toHaveCount(0);
      await expect(page.getByTestId("repo-badge-star")).toHaveAttribute("aria-label", "Star Nervix World on GitHub (opens in a new tab)");
      await expectLinks(page);
    }
  });

  test("the browser asks only this server for the count, never GitHub", async ({ page }) => {
    const hosts = new Set<string>();
    page.on("request", (req) => hosts.add(new URL(req.url()).host));
    await mockMeta(page, { url: REPO, stars: 3, license: "AGPL-3.0" });
    await page.goto("/");
    await expect(page.getByTestId("repo-badge-count")).toHaveText("3");
    expect([...hosts].filter((h) => /github/i.test(h))).toEqual([]);
  });
});

test.describe("on a phone", () => {
  const { defaultBrowserType: _browser, ...pixel } = devices["Pixel 7"];
  test.use({ ...pixel, viewport: { width: 390, height: 844 } });

  test("the compact badge stays clear of the HUD, the pad and the menu in portrait and landscape", async ({ page }) => {
    test.setTimeout(240_000);
    await mockMeta(page, { url: REPO, stars: 42, license: "AGPL-3.0" });
    await signUpThroughGate(page, "starphone");
    await expect(page.getByTestId("arrival-loading")).toHaveCount(0, { timeout: 60_000 });
    await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
    // Walking is held until the square is drawn: a pad press sent before that is not a walk yet.
    await worldReady(page);
    await holdPad(page, "Forward", 900);
    await expect(page.getByTestId("name-chip")).toBeVisible({ timeout: 10_000 });
    for (const [width, height, name] of [[390, 844, "portrait"], [844, 390, "landscape"]] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.getByTestId("repo-badge")).toBeVisible();
      await expect(page.getByTestId("repo-badge-count")).toHaveText("42");
      // Compact: the words are hidden, the links keep their accessible names.
      await expect(page.getByTestId("repo-badge-open").locator(".repo-badge__text")).toBeHidden();
      await expectLinks(page);
      await expect.poll(() => clearance(page), { message: `${width}x${height}` }).toMatchObject(CLEAR);
      await expectMeasured(page, 8);
      await page.screenshot({ path: `${EVIDENCE}/0${name === "portrait" ? 3 : 4}-world-phone-${name}.png` });
    }
  });
});
