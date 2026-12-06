import { test, expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { placeOf, player } from "./helpers/walk";
import { signUpThroughGate, walkOffSpawn } from "./helpers/newVisitor";
import { HANDBOOK } from "../src/ui/handbookContent";
import { EMOTE_KEYS } from "../src/input/keys";

/**
 * The Traveller's Handbook (W3), through the UI only: a brand-new visitor signs
 * up at the gate, opens the side menu and the Handbook, reads the ten
 * sections, narrows them with the search, meets the empty state and closes the
 * panel with Esc. No fixture session and no dev hook that opens anything; the
 * DEV position probe (__nervixPlayer) is read only to prove that typing never
 * walks and that walking stays active while the panel is open.
 */

const HEADINGS = [
  "Getting around",
  "Who can do what",
  "Places in District 01",
  "Meeting people",
  "Opening a business house",
  "The Lost Seals of the City",
  "Around the square",
  "The Market Corner",
  "Keepsakes",
  "Questions people ask",
  "Glossary",
] as const;
/** The chapters that caught the handbook up with the town: a section heading, and one of its chapter titles. */
const NEW_CHAPTERS = [["Around the square", "Emotes"], ["The Market Corner", "Sitting down and reading"], ["Keepsakes", "Postcards"]] as const;
const ENTRY_TOTAL = HANDBOOK.sections.reduce((n, s) => n + s.entries.length, 0);
const NONSENSE = "zzqx";
/** Movement, turn, zoom, door, guide and chat keys, as one string typed into the search field. */
const GAME_KEYS = "wasdqrzegt";

const panelOf = (page: Page) => page.getByTestId("handbook-panel");
const handbookButton = (page: Page) => page.getByRole("button", { name: "Handbook", exact: true });
const sectionHeading = (panel: Locator, name: string) => panel.getByRole("heading", { level: 3, name, exact: true });

async function arrive(page: Page, tag: string) {
  await signUpThroughGate(page, tag);
  await expect(page.getByTestId("arrival-loading")).toHaveCount(0, { timeout: 60_000 });
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
}

async function openHandbook(page: Page) {
  await page.getByTestId("side-menu").click();
  await handbookButton(page).click();
  const panel = panelOf(page);
  await expect(panel).toBeVisible();
  return panel;
}

/** Controls in the panel with no accessible name (aria-label, aria-labelledby, <label>, text, title or alt). */
const unnamedControls = (panel: Locator) =>
  panel.evaluate((root) => {
    const sel = "button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=radio], [role=checkbox], [role=slider], [tabindex]:not([tabindex='-1'])";
    const named = (el: Element) => {
      const aria = el.getAttribute("aria-label")?.trim();
      const by = el.getAttribute("aria-labelledby")?.split(/\s+/).map((id) => document.getElementById(id)?.textContent?.trim()).join("");
      const labels = Array.from((el as HTMLInputElement).labels ?? []).map((l) => l.textContent?.trim()).join("");
      return Boolean(aria || by || labels || el.textContent?.trim() || el.getAttribute("title") || el.getAttribute("alt"));
    };
    return Array.from(root.querySelectorAll(sel)).filter((el) => !named(el)).map((el) => el.outerHTML.slice(0, 120));
  });

const duplicateIds = (page: Page) =>
  page.evaluate(() => {
    const ids = Array.from(document.querySelectorAll("[id]")).map((el) => el.id);
    return ids.filter((id, i) => ids.indexOf(id) !== i);
  });

/** Where the panel is, whether anything in it or the page spills sideways, and what is on top of the search field. */
const measure = (panel: Locator) =>
  panel.evaluate((root) => {
    const box = root.getBoundingClientRect();
    const describe = (hit: Element | null, wanted: Element, name = "field") =>
      hit === wanted ? name : `${hit?.tagName.toLowerCase() ?? "nothing"}.${hit?.className ?? ""}[${hit?.getAttribute("data-testid") ?? ""}]`;
    const spills = Array.from(root.querySelectorAll("*")).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.left < box.left - 0.5 || r.right > box.right + 0.5);
    });
    const field = root.querySelector("input")!;
    const f = field.getBoundingClientRect();
    const scroller = document.scrollingElement ?? document.documentElement;
    const close = root.querySelector('[aria-label="Close handbook"]')!;
    const c = close.getBoundingClientRect();
    /** Points just inside each corner: nothing else (name chip, touch pad, chat, badge) lies over the panel there. */
    const inset = 14;
    const corners = [[box.left + inset, box.top + inset], [box.right - inset, box.top + inset], [box.left + inset, box.bottom - inset], [box.right - inset, box.bottom - inset]];
    return {
      inFlow: getComputedStyle(root).position !== "fixed" && root.parentElement?.className === "app__side",
      onClose: describe(document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2), close, "close"),
      cornersOnTop: corners.every(([x, y]) => root.contains(document.elementFromPoint(x, y))),
      inViewport: box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight,
      panelOverflowX: root.scrollWidth - root.clientWidth,
      pageOverflowX: scroller.scrollWidth - window.innerWidth,
      pageScrolled: window.scrollX !== 0 || window.scrollY !== 0 || document.body.scrollTop !== 0 || (document.getElementById("root")?.scrollTop ?? 0) !== 0,
      spills: spills.map((el) => el.outerHTML.slice(0, 80)),
      scrollsInside: root.scrollHeight > root.clientHeight,
      // What a click on the search field would hit: "field", or whatever lies over it.
      onField: describe(document.elementFromPoint(f.left + f.width / 2, f.top + f.height / 2), field),
      width: Math.round(box.width),
    };
  });

const CLEAN = {
  inFlow: true, inViewport: true, panelOverflowX: 0, pageOverflowX: 0, pageScrolled: false, spills: [], scrollsInside: true,
  onField: "field", onClose: "close", cornersOnTop: true,
};

/** The player's last pointer was a finger, so the touch pad is on screen (input/pointerModality.ts). */
const asTouch = (page: Page) => page.evaluate(() => { window.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "touch", bubbles: true })); });

test("a new visitor opens the Handbook from the menu, reads it, searches it and closes it with Esc", async ({ page }, testInfo: TestInfo) => {
  test.setTimeout(240_000);
  await arrive(page, "handbook");

  // Nothing of it exists before the menu is opened: the arrival view is as it was.
  await expect(panelOf(page)).toHaveCount(0);
  await expect(handbookButton(page)).toHaveCount(0);
  await expect(page.getByTestId("side-menu")).toHaveAttribute("aria-expanded", "false");
  await page.getByTestId("side-menu").click();
  await expect(handbookButton(page)).toBeVisible();
  await expect(panelOf(page)).toHaveCount(0);

  await handbookButton(page).click();
  const panel = panelOf(page);
  await expect(panel).toBeVisible();
  await expect(page.getByRole("region", { name: "Traveller's Handbook" })).toBeVisible();
  await expect(panel.getByRole("heading", { level: 2, name: "Traveller's Handbook" })).toBeFocused();
  for (const name of HEADINGS) await expect(sectionHeading(panel, name)).toBeVisible();
  await expect(panel.getByRole("heading", { level: 3 })).toHaveText([...HEADINGS]);
  const entries = panel.getByTestId("handbook-entry");
  await expect(entries).toHaveCount(ENTRY_TOTAL);
  const summary = panel.getByTestId("handbook-summary");
  await expect(summary).toHaveText(`All ${HEADINGS.length} sections.`);
  await expect(panel.locator("kbd").first()).toHaveText("W");
  // The new chapters render under their own headings, with their keys as <kbd>.
  for (const [name, chapter] of NEW_CHAPTERS) {
    await expect(sectionHeading(panel, name)).toBeVisible();
    await expect(panel.locator(`[data-section="${HANDBOOK.sections.find((s) => s.title === name)!.id}"]`).getByRole("heading", { level: 4, name: chapter, exact: true })).toBeVisible();
  }
  await expect(panel.locator('[data-entry="square-emotes"] kbd')).toHaveText([...EMOTE_KEYS, "Esc"]);
  await expect(panel.locator('[data-entry="keepsakes-postcards"] kbd')).toHaveText(["P", "P", "Esc"]);
  await page.screenshot({ path: testInfo.outputPath("handbook-open.png") });

  // A side panel, not a modal: with it open (focus on its title) the player still walks.
  const standing = (await player(page))!;
  await page.keyboard.down("w");
  await expect.poll(async () => { const p = (await player(page))!; return Math.hypot(p.x - standing.x, p.z - standing.z); }, { timeout: 10_000 }).toBeGreaterThan(0.5);
  await page.keyboard.up("w");
  await expect(panel).toBeVisible();
  // Let the walk ease out, so the standing-still check below starts from rest.
  await expect.poll(async () => { const a = (await player(page))!; await page.waitForTimeout(150); const b = (await player(page))!; return Math.hypot(b.x - a.x, b.z - a.z); }).toBeLessThan(0.001);

  // Keyboard: Tab reaches Close and then the labelled search field.
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("button", { name: "Close handbook" })).toBeFocused();
  await page.keyboard.press("Tab");
  const search = panel.getByRole("searchbox", { name: "Search the handbook" });
  await expect(search).toBeFocused();

  // Typing game keys into the field only searches: no walking, no guide (G), no jump to the chat box (T).
  const before = (await player(page))!;
  await page.keyboard.type(GAME_KEYS, { delay: 60 });
  await expect(search).toHaveValue(GAME_KEYS);
  await expect(search).toBeFocused();
  await expect(page.getByRole("region", { name: "District guide" })).toHaveCount(0);
  const after = (await player(page))!;
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(0.05);

  // A real term narrows the list, whatever its case.
  await search.fill("WALLET");
  await expect(sectionHeading(panel, "Questions people ask")).toBeVisible();
  await expect(sectionHeading(panel, "Getting around")).toHaveCount(0);
  await expect(panel.getByRole("heading", { level: 4, name: "Do I need a wallet?" })).toBeVisible();
  const narrowed = await entries.count();
  expect(narrowed).toBeGreaterThan(0);
  expect(narrowed).toBeLessThan(ENTRY_TOTAL);
  await expect(summary).toHaveText(/^\d+ entr(y|ies) in \d+ sections?\.$/);
  // A section title brings its whole section; an accent is not needed to find the café.
  await search.fill("glossary");
  await expect(panel.getByRole("heading", { level: 3 })).toHaveText(["Glossary"]);
  await expect(panel.locator("dl dt")).toHaveCount(HANDBOOK.sections.find((s) => s.id === "glossary")!.entries.length);
  await search.fill("cafe");
  await expect(panel.getByRole("heading", { level: 4, name: "The Café", exact: true })).toBeVisible();

  // Nonsense: the empty state, announced in the status line, with a way back.
  await search.fill(NONSENSE);
  await expect(panel.getByTestId("handbook-empty")).toBeVisible();
  await expect(summary).toHaveText(`Nothing found for “${NONSENSE}”.`);
  await expect(summary).toHaveAttribute("role", "status");
  await expect(panel.getByTestId("handbook-section")).toHaveCount(0);
  await expect(entries).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("handbook-empty.png") });
  await panel.getByRole("button", { name: "Clear search" }).click();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(entries).toHaveCount(ENTRY_TOTAL);

  // Esc in the field clears a search first; Esc again closes the panel, back to its menu button.
  await search.fill(NONSENSE);
  await page.keyboard.press("Escape");
  await expect(search).toHaveValue("");
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(handbookButton(page)).toBeFocused();
  await expect(page.getByTestId("side-menu")).toHaveAttribute("aria-expanded", "true");
  // The next Esc closes the menu; none of them left the square.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("side-menu")).toHaveAttribute("aria-expanded", "false");
  await expect.poll(() => placeOf(page)).toBe("plaza");
});

test("the Handbook fits desktop and phone widths with no sideways scroll and no unnamed control", async ({ page }, testInfo: TestInfo) => {
  test.setTimeout(240_000);
  await arrive(page, "handbookfit");
  // An explorer who has taken a few steps: the "Choose your name" chip is out, pinned to the top corner on a phone.
  await walkOffSpawn(page);
  await expect(page.getByTestId("name-chip")).toBeVisible();
  const panel = await openHandbook(page);
  expect(await unnamedControls(panel)).toEqual([]);
  expect(await duplicateIds(page)).toEqual([]);

  for (const [width, height] of [[1280, 720], [390, 844], [320, 640]] as const) {
    await page.setViewportSize({ width, height });
    await expect(panel).toBeVisible();
    // Measured as a finger would find it: with the touch pad on screen.
    await asTouch(page);
    await expect(page.getByTestId("touch-controls")).toBeVisible();
    await expect.poll(() => measure(panel), { message: `${width}x${height}` }).toMatchObject(CLEAN);
    expect((await measure(panel)).width, `${width}x${height}`).toBeLessThanOrEqual(width);

    // The last section is reachable without a mouse wheel: its jump button scrolls the panel and focuses the heading.
    await panel.getByRole("navigation", { name: "Handbook sections" }).getByRole("button", { name: "Glossary" }).click();
    const glossary = sectionHeading(panel, "Glossary");
    await expect(glossary).toBeFocused();
    await expect(glossary).toBeInViewport({ ratio: 1 });
    // The search stays pinned above the text, and jumping scrolled the panel, never the page.
    await expect(panel.getByRole("searchbox", { name: "Search the handbook" })).toBeInViewport({ ratio: 1 });
    await asTouch(page);
    await expect.poll(() => measure(panel), { message: `${width}x${height} after a jump` }).toMatchObject(CLEAN);
    await page.screenshot({ path: testInfo.outputPath(`handbook-${width}x${height}.png`) });

    // Every section, entry by entry, stays inside the panel at this width.
    await panel.evaluate((root) => { root.scrollTop = 0; });
    for (const name of HEADINGS) await expect(sectionHeading(panel, name)).toBeVisible();
    // The empty state fits too.
    const search = panel.getByRole("searchbox", { name: "Search the handbook" });
    await search.fill(NONSENSE);
    await expect(panel.getByTestId("handbook-empty")).toBeVisible();
    await expect.poll(async () => { const m = await measure(panel); return { ...m, scrollsInside: true }; }, { message: `${width}x${height} empty` }).toMatchObject(CLEAN);
    expect(await unnamedControls(panel)).toEqual([]);
    await search.fill("");
    await expect(panel.getByTestId("handbook-entry")).toHaveCount(ENTRY_TOTAL);
  }

  // On the phone width the panel still closes with Esc and hands focus back.
  await panel.getByRole("heading", { level: 2, name: "Traveller's Handbook" }).focus();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(handbookButton(page)).toBeFocused();
  await expect.poll(() => placeOf(page)).toBe("plaza");
});
