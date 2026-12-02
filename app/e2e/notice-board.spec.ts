import { test, expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { player } from "./helpers/walk";
import { signUpThroughGate } from "./helpers/newVisitor";
import { NOTICES, NOTICE_COPY, NOTICE_STORAGE_KEY, dayKey, noticeFor } from "../src/world/noticeBoard";
import { QUEST_STEPS } from "../src/world/questFlow";

/**
 * The town notice board, through the UI only: a brand-new visitor signs up at the gate, opens the
 * side menu, sees that today's notice is unread, opens Notices and reads the three parts: today's
 * notice, the merchant houses open in the square (names from the server's directory) and the
 * quest's next step. No fixture session and no dev hook opens anything; the DEV position probe
 * (__nervixPlayer) is read only to know the world is in.
 */

const WHERE = /^(here|\d+ m (north|north-east|east|south-east|south|south-west|west|north-west))$/;
const HEADINGS = [NOTICE_COPY.today, NOTICE_COPY.houses, NOTICE_COPY.errand];

const panelOf = (page: Page) => page.getByTestId("notices");
const menu = (page: Page) => page.getByTestId("side-menu");
const noticesButton = (page: Page) => page.getByRole("button", { name: /^Notices/ });
const dot = (page: Page) => page.getByTestId("notices-unread");
const stored = (page: Page) => page.evaluate((key) => window.localStorage.getItem(key), NOTICE_STORAGE_KEY);

async function arrive(page: Page, tag: string) {
  await signUpThroughGate(page, tag);
  await expect(page.getByTestId("arrival-loading")).toHaveCount(0, { timeout: 60_000 });
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
}

async function openNotices(page: Page) {
  await menu(page).click();
  await noticesButton(page).click();
  const panel = panelOf(page);
  await expect(panel).toBeVisible();
  return panel;
}

/** The merchant names the server lists right now: the only names the board may show. */
const directoryNames = (page: Page) =>
  page.evaluate(async () => {
    const body = (await (await fetch("/api/world/houses")).json()) as { houses?: { merchantName?: string; stage?: string }[] };
    return (body.houses ?? []).map((h) => (h.merchantName ?? "").trim()).filter(Boolean);
  });

/** Whether the panel or the page spills sideways, and whether the panel is inside the window. */
const measure = (panel: Locator) =>
  panel.evaluate((root) => {
    const box = root.getBoundingClientRect();
    const scroller = document.scrollingElement ?? document.documentElement;
    const spills = Array.from(root.querySelectorAll("*")).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.left < box.left - 0.5 || r.right > box.right + 0.5);
    });
    return {
      inFlow: getComputedStyle(root).position !== "fixed" && root.parentElement?.className === "app__side",
      inViewport: box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight,
      panelOverflowX: root.scrollWidth - root.clientWidth,
      pageOverflowX: scroller.scrollWidth - window.innerWidth,
      spills: spills.map((el) => el.outerHTML.slice(0, 80)),
    };
  });
const CLEAN = { inFlow: true, inViewport: true, panelOverflowX: 0, pageOverflowX: 0, spills: [] };

test("a new visitor finds today's notice unread, reads the board and closes it with Esc", async ({ page }, testInfo: TestInfo) => {
  test.setTimeout(240_000);
  const before = new Date();
  await arrive(page, "notices");

  // Nothing of it exists before the menu is opened: the arrival view is as it was.
  await expect(menu(page)).toHaveAttribute("aria-expanded", "false");
  await expect(panelOf(page)).toHaveCount(0);
  await expect(noticesButton(page)).toHaveCount(0);
  await expect(dot(page)).toHaveCount(0);
  await expect(page.locator(".notice-dot")).toHaveCount(0);
  expect(await stored(page)).toBeNull();

  // The menu entry carries the unread dot, said in words too.
  await menu(page).click();
  await expect(noticesButton(page)).toBeVisible();
  await expect(noticesButton(page)).toHaveAccessibleName(`${NOTICE_COPY.title}, ${NOTICE_COPY.unread}`);
  await expect(dot(page)).toBeVisible();
  await expect(panelOf(page)).toHaveCount(0);

  await noticesButton(page).click();
  const panel = panelOf(page);
  await expect(panel).toBeVisible();
  await expect(page.getByRole("region", { name: NOTICE_COPY.title, exact: true })).toBeVisible();
  await expect(panel.getByRole("heading", { level: 2, name: NOTICE_COPY.title })).toBeFocused();
  await expect(panel.getByRole("heading", { level: 3 })).toHaveText(HEADINGS);

  // Today's notice: the one the calendar date picks (either side of midnight UTC, should the test straddle it).
  const today = (await panel.getByTestId("notice-today").textContent())?.trim() ?? "";
  expect(NOTICES).toContain(today);
  expect([noticeFor(before).text, noticeFor(new Date()).text]).toContain(today);

  // Open houses: runtime names only, each with a bearing from where the player stands.
  const names = await directoryNames(page);
  const rows = panel.getByTestId("notice-house");
  await expect(rows.first()).toBeVisible({ timeout: 15_000 });
  const count = await rows.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    expect(names).toContain((await rows.nth(i).getByTestId("notice-house-name").textContent())?.trim());
    expect((await rows.nth(i).getByTestId("notice-house-where").textContent())?.trim()).toMatch(WHERE);
  }
  await expect(panel.getByTestId("notice-houses-empty")).toHaveCount(0);

  // Your errand: one line, a step of the Lost Seals quest.
  const errand = (await panel.getByTestId("notice-errand").textContent())?.trim() ?? "";
  expect(QUEST_STEPS.map((s) => s.text as string)).toContain(errand);

  expect(await measure(panel)).toEqual(CLEAN);
  await page.screenshot({ path: testInfo.outputPath("notices-open.png") });

  // Opening it once marks today's notice read: Esc closes it, focus returns to the entry, and the dot is gone.
  expect([dayKey(before), dayKey(new Date())]).toContain(await stored(page));
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(noticesButton(page)).toBeFocused();
  await expect(noticesButton(page)).toHaveAccessibleName(NOTICE_COPY.title);
  await expect(dot(page)).toHaveCount(0);
  await expect(menu(page)).toHaveAttribute("aria-expanded", "true");
  // The next Esc closes the menu; none of them left the square.
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("place-hint")).toHaveAttribute("data-place", "plaza");

  // Still read when the menu is opened again today; unread again once the stored day is an older one.
  await menu(page).click();
  await expect(noticesButton(page)).toBeVisible();
  await expect(dot(page)).toHaveCount(0);
  await menu(page).click();
  await page.evaluate((key) => window.localStorage.setItem(key, "2000-01-01"), NOTICE_STORAGE_KEY);
  await menu(page).click();
  await expect(dot(page)).toBeVisible();
});

test("with no merchant house open the board says so", async ({ page }) => {
  test.setTimeout(240_000);
  await page.route("**/world/houses", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), houses: [] } });
  });
  await arrive(page, "notices_empty");
  const panel = await openNotices(page);
  await expect(panel.getByTestId("notice-houses-empty")).toHaveText(NOTICE_COPY.housesEmpty);
  await expect(panel.getByTestId("notice-house")).toHaveCount(0);
  expect(NOTICES).toContain((await panel.getByTestId("notice-today").textContent())?.trim());
});

test("photo mode hides the board, and Esc then leaves photo mode instead of closing a board nobody can see", async ({ page }) => {
  test.setTimeout(240_000);
  await arrive(page, "notices_photo");
  const panel = await openNotices(page);

  await page.keyboard.press("p");
  await expect(page.getByTestId("postcard")).toBeVisible();
  await expect(panel).toBeHidden();
  await expect(panel).toHaveCount(1);

  await page.keyboard.press("Escape");
  await expect(page.getByTestId("postcard")).toHaveCount(0);
  await expect(panel).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
});

test("the board fits a 390 px phone with nothing spilling sideways", async ({ page }, testInfo: TestInfo) => {
  test.setTimeout(240_000);
  await arrive(page, "notices_phone");
  // Opened at the desktop size and then narrowed, as handbook.spec.ts and journal.spec.ts do.
  const panel = await openNotices(page);
  for (const [width, height] of [[390, 844], [320, 640]] as const) {
    await page.setViewportSize({ width, height });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("heading", { level: 2, name: NOTICE_COPY.title })).toBeInViewport({ ratio: 1 });
    await expect(panel.getByTestId("notice-today")).toBeVisible();
    await expect.poll(() => measure(panel), { message: `${width}x${height}` }).toEqual(CLEAN);
    expect((await panel.boundingBox())!.width, `${width}x${height}`).toBeLessThanOrEqual(width);
    await page.screenshot({ path: testInfo.outputPath(`notices-${width}x${height}.png`) });
  }
  // Close is in reach of a finger at 390 px: nothing lies over it.
  await page.setViewportSize({ width: 390, height: 844 });
  const close = panel.getByRole("button", { name: "Close notices" });
  await expect(close).toBeInViewport({ ratio: 1 });
  await close.click();
  await expect(panel).toHaveCount(0);
});
