import { test, expect, type Locator, type Page } from "@playwright/test";
import { signUpThroughGate, walkOffSpawn } from "./helpers/newVisitor";
import { worldReady } from "./helpers/frames";
import { expectSpawned } from "./helpers/spawn";
import { layout, walkRoute } from "./helpers/walk";

/**
 * W4: the traveller's journal, through the ordinary UI by a brand-new visitor. Nothing is recorded
 * or announced in the arrival shot (the spawn is itself a landmark, The Compass Rose); walking up to
 * a landmark adds it with a short notice; the Journal panel lists what was found with its date and
 * story and keeps the rest to a hint; the server holds the list across a reload and validates ids.
 */
const BESIDE_FOUNTAIN = { x: 6, z: 0.5 }; // open paving east of the basin (as in lost-seals.spec.ts)
const REACH_M = 0.7;
const STORY = {
  "compass-rose": "Every visit to the district begins on this star.",
  fountain: "Water climbs the central column",
  cafe: "The café keeps the south side of the square.",
} as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** The notice's entrance has finished by then and the line is still showing (ms). */
const NOTICE_SETTLED_MS = 500;
const JOURNAL_WRITE = "/api/me/journal";

type Box = { x: number; y: number; width: number; height: number };
type Seen = { text: string; role: string | null; line: Box | null; prompt: Box | null };
type Found = { id: string; foundAt: string };

const notice = (page: Page) => page.getByTestId("journal-notice");
const entry = (panel: Locator, id: string) => panel.locator(`[data-testid="journal-entry"][data-landmark="${id}"]`);
const intersects = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const serverJournal = (page: Page) =>
  page.evaluate(async () => ((await (await fetch("/api/me/journal")).json()) as { journal: { found: Found[]; total: number } }).journal);
/** Today on the browser's own calendar, written the way the journal writes a date. */
const today = (page: Page) =>
  page.evaluate((months) => {
    const d = new Date();
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
  }, MONTHS);

/** Collects the landmark of every journal write the page sends. */
function recordWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "POST" || !request.url().endsWith(JOURNAL_WRITE)) return;
    writes.push((request.postDataJSON() as { landmark?: string } | null)?.landmark ?? "");
  });
  return writes;
}

/**
 * Records each line the notice region shows from now on: its text, the region's role, and (once its
 * entrance has finished) where the line and the landmark prompt were drawn. Read in the page, so a
 * slow test runner cannot miss a notice that has already been put away.
 */
async function watchNotices(page: Page) {
  await page.evaluate((settledMs) => {
    const region = document.querySelector('[data-testid="journal-notice"]');
    if (!region) throw new Error("the journal notice region is not in the page");
    type Rect = { x: number; y: number; width: number; height: number };
    const seen: { text: string; role: string | null; line: Rect | null; prompt: Rect | null }[] = [];
    (window as unknown as { __journalNotices: typeof seen }).__journalNotices = seen;
    const boxOf = (el: Element | null): Rect | null => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    new MutationObserver(() => {
      const text = region.textContent ?? "";
      if (text === "" || seen.some((s) => s.text === text)) return;
      const shown: (typeof seen)[number] = { text, role: region.getAttribute("role"), line: null, prompt: null };
      seen.push(shown);
      window.setTimeout(() => {
        if (region.textContent !== text) return;
        shown.line = boxOf(region.firstElementChild);
        shown.prompt = boxOf(document.querySelector(".hud__prompt"));
      }, settledMs);
    }).observe(region, { childList: true, subtree: true, characterData: true });
  }, NOTICE_SETTLED_MS);
}
const noticesSeen = (page: Page) => page.evaluate(() => (window as unknown as { __journalNotices?: Seen[] }).__journalNotices ?? []);

/** Opens the Journal from the side menu; returns the panel. */
async function openJournal(page: Page) {
  const menu = page.getByTestId("side-menu");
  if ((await menu.getAttribute("aria-expanded")) === "false") await menu.click();
  await page.getByRole("button", { name: "Journal", exact: true }).click();
  const panel = page.getByTestId("journal");
  await expect(panel).toBeVisible();
  return panel;
}

/** Esc closes the panel, then the menu, and hands the keys back to the world. */
async function closeJournal(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("journal")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Journal", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("side-menu")).toHaveAttribute("aria-expanded", "false");
}

/** Focusable things in the panel with no accessible name. */
const unnamedIn = (panel: Locator) =>
  panel.evaluate((root) =>
    Array.from(root.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
      .filter((el) => !(el.getAttribute("aria-label")?.trim() || el.textContent?.trim()))
      .map((el) => el.outerHTML.slice(0, 120)),
  );

const overflowsSideways = (target: Locator) => target.evaluate((el) => el.scrollWidth > el.clientWidth);

test("a new visitor's journal fills as they walk up to landmarks, and the server keeps it", async ({ page }) => {
  test.setTimeout(240_000);
  const writes = recordWrites(page);
  await signUpThroughGate(page, "journal");
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  const L = await layout(page);
  await worldReady(page);

  // On arrival: no notice, and nothing written although the spawn is a landmark.
  await expect(notice(page)).toHaveAttribute("role", "status");
  await expect(notice(page)).toHaveText("");
  await expect(notice(page)).toBeHidden();

  // The empty journal says how to start; every landmark is listed, none with its story.
  let panel = await openJournal(page);
  await expect(page.getByRole("heading", { name: "Journal", level: 2 })).toBeFocused();
  await expect(panel.getByTestId("journal-count")).toHaveText("0 of 7 found");
  await expect(panel.getByTestId("journal-empty")).toContainText(/walk up to a landmark/i);
  await expect(panel.getByTestId("journal-entry")).toHaveCount(7);
  await expect(panel.locator('[data-testid="journal-entry"][data-found="false"]')).toHaveCount(7);
  await expect(panel.locator(".journal__story")).toHaveCount(0);
  expect(await unnamedIn(panel)).toEqual([]);
  // Keyboard: Close, then the list, which the keys scroll inside the panel.
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("button", { name: "Close journal" })).toBeFocused();
  await page.keyboard.press("Tab");
  const list = panel.getByRole("group", { name: "Landmarks" });
  await expect(list).toBeFocused();
  await page.keyboard.press("End");
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await closeJournal(page);
  expect(writes, "nothing is recorded before the player has moved").toEqual([]);

  // Walk to the fountain: leaving the spawn records The Compass Rose, arriving records The Fountain.
  const dayBefore = await today(page);
  await watchNotices(page);
  await walkRoute(page, BESIDE_FOUNTAIN.x, BESIDE_FOUNTAIN.z, REACH_M, L);
  await expect(page.getByTestId("landmark-prompt")).toContainText("The Fountain");
  await expect.poll(async () => (await noticesSeen(page)).map((s) => s.text), { timeout: 20_000 }).toContain("Added to your journal: The Fountain");
  // The line sat inside the window, clear of the landmark prompt that shows at the same moment.
  await expect.poll(async () => (await noticesSeen(page)).find((s) => s.text.endsWith("The Fountain"))?.line ?? null, { timeout: 10_000 }).not.toBeNull();
  const seen = await noticesSeen(page);
  expect(seen[0].text).toBe("Added to your journal: The Compass Rose");
  for (const s of seen) expect(s.role, s.text).toBe("status");
  const fountain = seen.find((s) => s.text.endsWith("The Fountain"))!;
  const viewport = page.viewportSize()!;
  expect(fountain.line!.width).toBeGreaterThan(0);
  expect(fountain.line!.x).toBeGreaterThanOrEqual(0);
  expect(fountain.line!.x + fountain.line!.width).toBeLessThanOrEqual(viewport.width);
  expect(fountain.line!.y + fountain.line!.height).toBeLessThanOrEqual(viewport.height);
  expect(fountain.prompt, "the landmark prompt was showing").not.toBeNull();
  expect(intersects(fountain.line!, fountain.prompt!), "the notice covers the landmark prompt").toBe(false);
  // It is put away after a few seconds, and nothing interrupted play.
  await expect(notice(page)).toHaveText("", { timeout: 15_000 });
  await expect(page.locator("[role=alert]:visible")).toHaveCount(0);
  expect(writes.slice(0, 2)).toEqual(["compass-rose", "fountain"]);
  expect(new Set(writes).size, `each landmark is written once: ${writes.join(", ")}`).toBe(writes.length);

  // The journal: both are found today with their stories; the café is still only a hint.
  const held = await serverJournal(page);
  expect(held.total).toBe(7);
  expect(held.found.slice(0, 2).map((f) => f.id)).toEqual(["compass-rose", "fountain"]);
  const dates = new RegExp(`^Found (${dayBefore}|${await today(page)})$`);
  panel = await openJournal(page);
  await expect(panel.getByTestId("journal-count")).toHaveText(`${held.found.length} of 7 found`);
  await expect(panel.getByTestId("journal-empty")).toHaveCount(0);
  await expect(panel.locator('[data-testid="journal-entry"][data-found="true"]')).toHaveCount(held.found.length);
  for (const [i, id] of (["compass-rose", "fountain"] as const).entries()) {
    const row = entry(panel, id);
    await expect(row).toHaveAttribute("data-found", "true");
    await expect(row.locator(".journal__when")).toHaveText(dates);
    await expect(row.locator("time")).toHaveAttribute("datetime", held.found[i].foundAt);
    await expect(row.locator(".journal__story")).toContainText(STORY[id]);
  }
  await expect(panel.getByRole("heading", { name: "The Fountain", level: 3 })).toBeVisible();
  const cafe = entry(panel, "cafe");
  await expect(cafe).toHaveAttribute("data-found", "false");
  await expect(cafe.getByRole("heading", { name: "The Café", level: 3 })).toBeVisible();
  await expect(cafe).toContainText("Not found yet");
  await expect(cafe).toContainText("A teal awning over a terrace");
  await expect(cafe.locator(".journal__story")).toHaveCount(0);
  // The café's story is nowhere in the page, not merely hidden (the guide, which tells it, is closed).
  await expect(page.getByTestId("guide")).toHaveCount(0);
  expect(await page.evaluate(() => document.body.textContent ?? "")).not.toContain(STORY.cafe);
  expect(await unnamedIn(panel)).toEqual([]);

  // It stays inside the window, and at 320 px nothing scrolls sideways and Close is in reach.
  const box = (await panel.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(panel).toBeVisible();
  const narrow = (await panel.boundingBox())!;
  expect(narrow.x).toBeGreaterThanOrEqual(0);
  expect(narrow.x + narrow.width).toBeLessThanOrEqual(320);
  expect(narrow.y).toBeGreaterThanOrEqual(0);
  expect(narrow.y + narrow.height).toBeLessThanOrEqual(640);
  for (const target of [panel, panel.getByRole("group", { name: "Landmarks" })]) expect(await overflowsSideways(target)).toBe(false);
  await expect(panel.getByRole("button", { name: "Close journal" })).toBeInViewport({ ratio: 1 });
  await page.setViewportSize(viewport);

  // A reload: the server holds the journal. Nothing is announced or written on arriving again.
  const written = writes.length;
  await page.reload();
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  await worldReady(page);
  await expect(notice(page)).toHaveText("");
  panel = await openJournal(page);
  await expect(panel.getByTestId("journal-count")).toHaveText(`${held.found.length} of 7 found`);
  for (const [i, id] of (["compass-rose", "fountain"] as const).entries()) {
    await expect(entry(panel, id).locator("time")).toHaveAttribute("datetime", held.found[i].foundAt);
    await expect(entry(panel, id).locator(".journal__story")).toContainText(STORY[id]);
  }
  await expect(entry(panel, "cafe")).toContainText("Not found yet");
  await expect(notice(page)).toHaveText("");
  expect(writes.length, "arriving again writes nothing").toBe(written);

  // The server decides what a landmark is: asked directly, it refuses a made-up one and keeps nothing.
  const refused = await page.evaluate(async () => {
    const res = await fetch("/api/me/journal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ landmark: "atlantis" }) });
    return { status: res.status, error: ((await res.json()) as { error?: string }).error };
  });
  expect(refused).toEqual({ status: 400, error: "unknown_landmark" });
  expect((await serverJournal(page)).found).toEqual(held.found);
});

test("a player whose session has ended is told to sign in, and nothing interrupts play", async ({ page }) => {
  test.setTimeout(120_000);
  await signUpThroughGate(page, "journalout");
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  await worldReady(page);
  let panel = await openJournal(page);
  await expect(panel.getByTestId("journal-count")).toHaveText("0 of 7 found");
  await closeJournal(page);

  // The session ends; the next landmark's write is refused by the server.
  await page.context().clearCookies();
  const refusal = page.waitForResponse((r) => r.url().endsWith(JOURNAL_WRITE) && r.request().method() === "POST");
  await walkOffSpawn(page);
  expect((await refusal).status()).toBe(401);

  // Quietly: no notice, no alert. The panel explains instead of listing.
  panel = await openJournal(page);
  await expect(panel.getByTestId("journal-signed-out")).toContainText("Sign in to keep a journal");
  await expect(panel.getByTestId("journal-entry")).toHaveCount(0);
  await expect(panel.getByTestId("journal-count")).toHaveCount(0);
  await expect(notice(page)).toHaveText("");
  await expect(page.locator("[role=alert]:visible")).toHaveCount(0);
});
