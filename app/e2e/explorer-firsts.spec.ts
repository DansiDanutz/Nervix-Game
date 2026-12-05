import { test, expect, type Page } from "@playwright/test";
import { layout, player, walkRoute } from "./helpers/walk";
import { signUpThroughGate, walkOffSpawn } from "./helpers/newVisitor";
import { worldReady } from "./helpers/frames";
import { expectSpawned } from "./helpers/spawn";
import { EXPLORER_FIRSTS, FIRSTS_STORAGE_KEY } from "../src/world/explorerFirsts";
import { WISH_COPY } from "../src/world/fountainWish";

/**
 * Explorer firsts, through the UI only: a brand-new visitor signs up at the gate, arrives with no
 * toast and nothing kept, then opens the town map (M), the notice board from the side menu, and
 * makes a wish at the fountain (reading its card alone is not one). Each is noticed once, with "A first: ..." for a few seconds, listed in the Explorer firsts panel with
 * its date, and kept in this browser across a reload. Corrupt storage opens as an empty panel. The
 * toast is measured against the chat box, the journal's notice and the compass strip at desktop
 * and phone sizes. No fixture session and no dev hook records anything; the DEV position probe
 * (__nervixPlayer) is read only to know the world is in.
 */
const TOTAL = EXPLORER_FIRSTS.length;
const titleOf = (id: string) => EXPLORER_FIRSTS.find((f) => f.id === id)!.title;
const hintOf = (id: string) => EXPLORER_FIRSTS.find((f) => f.id === id)!.hint;

const toast = (page: Page) => page.getByTestId("explorer-first-toast");
const region = (page: Page) => page.getByTestId("explorer-first-toast-region");
const menu = (page: Page) => page.getByTestId("side-menu");
const opener = (page: Page) => page.getByRole("button", { name: "Explorer firsts", exact: true });
const panelOf = (page: Page) => page.getByTestId("explorer-firsts");
const row = (page: Page, id: string) => panelOf(page).locator(`[data-testid="explorer-first"][data-first="${id}"]`);
/** Open paving east of the basin, inside the fountain's reach (e2e/fountain-wish.spec.ts). */
const BESIDE_FOUNTAIN = { x: 6, z: 0.5 };
const REACH_M = 0.7;
const plaqueCard = (page: Page) => page.getByTestId("plaque-card");
const kept = (page: Page) => page.evaluate((key) => window.localStorage.getItem(key), FIRSTS_STORAGE_KEY);
const keptFound = async (page: Page) => (JSON.parse((await kept(page)) ?? "{}") as { found?: { id: string; at: string }[] }).found ?? [];

async function arrive(page: Page) {
  await page.locator("canvas").waitFor();
  await expect(page.getByTestId("arrival-loading")).toHaveCount(0, { timeout: 60_000 });
  await expectSpawned(page);
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
  await worldReady(page);
}

async function openMenu(page: Page) {
  if ((await menu(page).getAttribute("aria-expanded")) === "false") await menu(page).click();
}

async function openFirsts(page: Page) {
  await openMenu(page);
  await opener(page).click();
  await expect(panelOf(page)).toBeVisible();
  return panelOf(page);
}

async function openNotices(page: Page) {
  await openMenu(page);
  await page.getByRole("button", { name: /^Notices/ }).click();
  await expect(page.getByTestId("notices")).toBeVisible();
}

/** Nothing of the firsts on arrival: an empty live region, no line, nothing written. */
async function expectQuietArrival(page: Page) {
  await expect(region(page)).toHaveCount(1);
  await expect(region(page)).toHaveAttribute("aria-live", "polite");
  await expect(toast(page)).toHaveCount(0);
}

test("a new visitor's first acts are noticed once, listed with their dates and kept across a reload", async ({ page }) => {
  test.setTimeout(240_000);
  await signUpThroughGate(page, "firsts");
  await arrive(page);
  await expectQuietArrival(page);
  expect(await kept(page), "nothing is written on arrival").toBeNull();

  await test.step("opening the town map is a first", async () => {
    await walkOffSpawn(page);
    await page.keyboard.press("m");
    await expect(page.getByTestId("town-map")).toBeVisible();
    await expect(toast(page)).toHaveText(`A first: ${titleOf("map")}`);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("town-map")).toHaveCount(0);
    expect((await keptFound(page)).map((f) => f.id)).toEqual(["map"]);
  });

  const mapAt = (await keptFound(page))[0].at;

  await test.step("opening it again is not a new first: the first time is kept", async () => {
    await page.keyboard.press("m");
    await expect(page.getByTestId("town-map")).toBeVisible();
    await page.keyboard.press("Escape");
    expect(await keptFound(page)).toEqual([{ id: "map", at: mapAt }]);
  });

  await test.step("reading the notice board is another", async () => {
    await openNotices(page);
    await expect(toast(page)).toHaveText(`A first: ${titleOf("notices")}`);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("notices")).toHaveCount(0);
    expect((await keptFound(page)).map((f) => f.id)).toEqual(["map", "notices"]);
  });

  let wishAt = "";

  await test.step("reading the fountain's card is not a first; making a wish is, once", async () => {
    await walkRoute(page, BESIDE_FOUNTAIN.x, BESIDE_FOUNTAIN.z, REACH_M, await layout(page));
    await page.keyboard.press("f");
    await expect(plaqueCard(page)).toHaveAttribute("data-landmark", "fountain");
    expect((await keptFound(page)).map((f) => f.id), "the card opening records nothing").toEqual(["map", "notices"]);
    await plaqueCard(page).getByRole("button", { name: WISH_COPY.button, exact: true }).click();
    await expect(plaqueCard(page).getByTestId("wish-reply")).toBeVisible();
    await expect(toast(page)).toHaveText(`A first: ${titleOf("wish")}`);
    const found = await keptFound(page);
    expect(found.map((f) => f.id)).toEqual(["wish", "map", "notices"]);
    wishAt = found[0].at;
    // The card again, showing today's kept wish: not a new first.
    await page.keyboard.press("Escape");
    await expect(plaqueCard(page)).toHaveCount(0);
    await page.keyboard.press("f");
    await expect(plaqueCard(page).getByTestId("wish-reply")).toBeVisible();
    expect((await keptFound(page)).find((f) => f.id === "wish")?.at).toBe(wishAt);
    await page.keyboard.press("Escape");
    await expect(plaqueCard(page)).toHaveCount(0);
  });

  await test.step("the panel lists all three with their dates, and only hints for the rest", async () => {
    const panel = await openFirsts(page);
    await expect(panel.getByRole("heading", { level: 2, name: "Explorer firsts" })).toBeFocused();
    await expect(panel.getByTestId("explorer-firsts-count")).toHaveText(`3 of ${TOTAL} found`);
    await expect(panel.getByTestId("explorer-firsts-empty")).toHaveCount(0);
    await expect(panel.getByTestId("explorer-first")).toHaveCount(TOTAL);
    await expect(panel.locator('[data-testid="explorer-first"][data-found="true"]')).toHaveCount(3);
    await expect(row(page, "wish").getByRole("heading", { level: 3 })).toHaveText(titleOf("wish"));
    await expect(row(page, "wish").locator("time")).toHaveAttribute("datetime", wishAt);
    await expect(row(page, "map").getByRole("heading", { level: 3 })).toHaveText(titleOf("map"));
    await expect(row(page, "map").locator("time")).toHaveAttribute("datetime", mapAt);
    await expect(row(page, "notices").getByRole("heading", { level: 3 })).toHaveText(titleOf("notices"));
    await expect(row(page, "wave")).toHaveAttribute("data-found", "false");
    await expect(row(page, "wave")).toContainText(hintOf("wave"));
    await expect(row(page, "wave")).not.toContainText(titleOf("wave"));
    // The list scrolls from the keyboard, and Esc hands focus back to the menu entry.
    await expect(panel.getByRole("group", { name: "Your explorer firsts" })).toHaveAttribute("tabindex", "0");
    await page.keyboard.press("Escape");
    await expect(panelOf(page)).toHaveCount(0);
    await expect(opener(page)).toBeFocused();
  });

  await test.step("a reload keeps them, and shows nothing on arriving again", async () => {
    await page.reload();
    await arrive(page);
    await expectQuietArrival(page);
    const panel = await openFirsts(page);
    await expect(panel.getByTestId("explorer-firsts-count")).toHaveText(`3 of ${TOTAL} found`);
    await expect(row(page, "map").locator("time")).toHaveAttribute("datetime", mapAt);
    await expect(row(page, "wish").locator("time")).toHaveAttribute("datetime", wishAt);
    await expect(toast(page)).toHaveCount(0);
  });
});

test("corrupt firsts in the browser open as an empty panel, and the next first is written cleanly", async ({ page }) => {
  test.setTimeout(240_000);
  await signUpThroughGate(page, "firsts_corrupt");
  await arrive(page);
  await page.evaluate((key) => window.localStorage.setItem(key, '{"found":[{"id":"map","at":'), FIRSTS_STORAGE_KEY);
  await page.reload();
  await arrive(page);
  await expectQuietArrival(page);

  const panel = await openFirsts(page);
  await expect(panel.getByTestId("explorer-firsts-count")).toHaveText(`0 of ${TOTAL} found`);
  await expect(panel.getByTestId("explorer-firsts-empty")).toBeVisible();
  await expect(panel.locator('[data-testid="explorer-first"][data-found="false"]')).toHaveCount(TOTAL);
  await page.keyboard.press("Escape");
  await menu(page).click();

  await walkOffSpawn(page);
  await page.keyboard.press("m");
  await expect(toast(page)).toHaveText(`A first: ${titleOf("map")}`);
  const found = await keptFound(page);
  expect(found.map((f) => f.id)).toEqual(["map"]);
  expect(Number.isNaN(Date.parse(found[0].at))).toBe(false);
});

type Box = { left: number; top: number; right: number; bottom: number };

/** The toast's line, and the boxes it must keep clear of; the journal's notice measured with a sample line if none is showing. */
const layoutBoxes = (page: Page) =>
  page.evaluate(() => {
    const box = (el: Element | null): Box | null => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
    };
    const notice = document.querySelector(".journal-notice");
    let noticeBox: Box | null = null;
    if (notice) {
      const real = notice.querySelector(".journal-notice__text");
      const sample = real ?? Object.assign(document.createElement("p"), { className: "journal-notice__text", textContent: "Added to your journal: The Compass Rose" });
      if (!real) notice.appendChild(sample);
      noticeBox = box(sample);
      if (!real) sample.remove();
    }
    const line = document.querySelector<HTMLElement>(".explorer-first-toast__text");
    const r = line?.getBoundingClientRect();
    // The line takes no pointer (elementFromPoint would look through it): let it, just for this question.
    if (line) line.style.pointerEvents = "auto";
    const onTop = !!r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === line;
    if (line) line.style.pointerEvents = "";
    const scroller = document.scrollingElement ?? document.documentElement;
    return {
      toast: box(line),
      onTop,
      chat: box(document.querySelector(".player-chat")),
      notice: noticeBox,
      compass: box(document.querySelector(".compass")),
      viewport: { width: window.innerWidth, height: window.innerHeight },
      pageOverflowX: scroller.scrollWidth - window.innerWidth,
    };
  });

const overlaps = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

async function expectClear(page: Page, label: string) {
  await expect(toast(page)).toBeVisible();
  const m = await layoutBoxes(page);
  expect(m.toast, label).not.toBeNull();
  expect(m.chat, `${label}: the chat box is there`).not.toBeNull();
  expect(m.notice, `${label}: the journal's notice is measured`).not.toBeNull();
  expect(m.compass, `${label}: the compass strip is there`).not.toBeNull();
  const t = m.toast!;
  expect(t.left >= 0 && t.top >= 0 && t.right <= m.viewport.width && t.bottom <= m.viewport.height, `${label}: inside the window`).toBe(true);
  expect(overlaps(t, m.chat!), `${label}: clear of the chat box`).toBe(false);
  expect(overlaps(t, m.notice!), `${label}: clear of the journal's notice`).toBe(false);
  expect(overlaps(t, m.compass!), `${label}: clear of the compass strip`).toBe(false);
  expect(m.onTop, `${label}: the line is on top, readable`).toBe(true);
  expect(m.pageOverflowX, `${label}: nothing spills sideways`).toBe(0);
}

/**
 * Three firsts, one per window size, each measured while its line shows (six seconds) and once the
 * map or the menu is closed again: on a phone they cover the compass strip, which is then not there
 * to measure.
 */
async function measureAtSizes(page: Page) {
  const size = page.viewportSize();
  await page.keyboard.press("m");
  await expect(toast(page)).toHaveText(`A first: ${titleOf("map")}`);
  await page.keyboard.press("Escape");
  await expectClear(page, `map at ${size?.width}x${size?.height}`);

  await page.setViewportSize({ width: 390, height: 844 });
  await openNotices(page);
  await expect(toast(page)).toHaveText(`A first: ${titleOf("notices")}`);
  await page.keyboard.press("Escape");
  await menu(page).click();
  await expect(menu(page)).toHaveAttribute("aria-expanded", "false");
  await expectClear(page, "notices at 390x844");

  await page.setViewportSize({ width: 320, height: 568 });
  await page.keyboard.press("t");
  await page.keyboard.type("hello square");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toHaveText(`A first: ${titleOf("chat")}`);
  await expectClear(page, "chat at 320x568");
}

test("the toast keeps clear of the chat box, the journal's notice and the compass, desktop to a small phone", async ({ page }) => {
  test.setTimeout(240_000);
  await signUpThroughGate(page, "firsts_layout");
  await arrive(page);
  await walkOffSpawn(page);
  await expect(page.locator(".compass")).toBeVisible();
  await measureAtSizes(page);
});

test.describe("on a touch phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the toast keeps clear of the chat box, the journal's notice and the compass", async ({ page }) => {
    test.setTimeout(240_000);
    await signUpThroughGate(page, "firsts_touch");
    await arrive(page);
    await walkOffSpawn(page);
    await expect(page.locator(".compass")).toBeVisible();
    await measureAtSizes(page);
  });
});
