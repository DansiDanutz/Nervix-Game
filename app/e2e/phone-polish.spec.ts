import { test, expect, devices, type Locator, type Page } from "@playwright/test";
import { signUpThroughGate, walkOffSpawn } from "./helpers/newVisitor";
import { worldReady } from "./helpers/frames";

/**
 * Phone polish: three things a small screen used to get wrong, measured on two phones and a desktop.
 * 1. The journal's "Added to your journal" line keeps clear of the chat field and the Menu button.
 * 2. The compass strip shows how far the quest's destination is, on the narrowest phones too.
 * 3. A side panel opened from the menu is on screen whole, with its close control showing.
 * On a phone the panel fits the side sheet as it opens; a desktop keeps its layout (the column
 * scrolls), so there the panel is on screen and its close control is reached by scrolling the column.
 */

const REPO = "https://example.invalid";
const NOTICE_WAIT_MS = 20_000;
/** A panel that loads grows after it opens: its place is read until it settles, for this long (ms). */
const SETTLE_MS = 8_000;
const SETTLE_STEP_MS = 250;
/** Rounding of fractional layout boxes (px). */
const SLACK_PX = 1;

const SIZES = Object.freeze([
  { width: 320, height: 568, phone: true },
  { width: 390, height: 844, phone: true },
  { width: 1280, height: 800, phone: false },
] as const);

/** The menu entries that open a panel with a close control, and that control's name. */
const PANELS = Object.freeze([
  { entry: /^Handbook$/, panel: "handbook-panel", close: "Close handbook" },
  { entry: /^Journal$/, panel: "journal", close: "Close journal" },
  { entry: /^Town map \(M\)$/, panel: "town-map", close: "Close map" },
  { entry: /^Appearance$/, panel: "avatar-picker", close: "Close" },
  { entry: /^Privacy$/, panel: "privacy-settings", close: "Close" },
  { entry: /^Membership$/, panel: "membership-panel", close: "Close" },
  { entry: /^Build a shop$/, panel: "deed-panel", close: "Close" },
  { entry: /^Business passport$/, panel: "passport-panel", close: "Close" },
  { entry: /^Controls and accessibility$/, panel: "control-settings", close: "Close" },
] as const);

type Rect = { x: number; y: number; width: number; height: number };
const intersects = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function arrive(page: Page, tag: string) {
  await page.route("**/api/meta/repo", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ url: REPO, stars: 1234, license: "AGPL-3.0" }) }));
  await signUpThroughGate(page, tag);
  await expect(page.getByTestId("arrival-loading")).toHaveCount(0, { timeout: 60_000 });
  await worldReady(page);
}

/** The notice's line, the chat field and the Menu button, read in one go while the line shows. */
const noticeBoxes = (page: Page) =>
  page.evaluate(() => {
    const rect = (sel: string): Rect | null => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    return { line: rect(".journal-notice__text"), chat: rect('[data-testid="player-chat-toggle"], [data-testid="player-chat-input"]'), menu: rect('[data-testid="side-menu"]') };
  });

/**
 * Where an open panel and its close control are: the panel inside the window and inside the side
 * column; the control inside the window, whole (no scrolling box clips any of it), and on top at its
 * centre so a press reaches it.
 */
const placement = (panel: Locator, close: string) =>
  panel.evaluate((el, name) => {
    const inside = (r: DOMRect, box: { left: number; top: number; right: number; bottom: number }, slack: number) =>
      r.left >= box.left - slack && r.top >= box.top - slack && r.right <= box.right + slack && r.bottom <= box.bottom + slack;
    const windowBox = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    const slack = 1;
    const control = [...el.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim() === name);
    const own = el.getBoundingClientRect();
    const column = el.closest(".app__side")?.getBoundingClientRect();
    if (!control || !column) return { panelInWindow: false, panelInColumn: false, closeInWindow: false, closeWhole: false, closeOnTop: false };
    const r = control.getBoundingClientRect();
    let seen = { left: Math.max(r.left, 0), top: Math.max(r.top, 0), right: Math.min(r.right, window.innerWidth), bottom: Math.min(r.bottom, window.innerHeight) };
    for (let a = control.parentElement; a; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const c = a.getBoundingClientRect();
      seen = { left: Math.max(seen.left, c.left), top: Math.max(seen.top, c.top), right: Math.min(seen.right, c.right), bottom: Math.min(seen.bottom, c.bottom) };
    }
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      panelInWindow: inside(own, windowBox, slack),
      panelInColumn: inside(own, column, slack),
      closeInWindow: inside(r, windowBox, slack),
      closeWhole: seen.right - seen.left >= r.width - slack && seen.bottom - seen.top >= r.height - slack,
      closeOnTop: !!hit && (hit === control || control.contains(hit)),
    };
  }, close);
type Placement = Awaited<ReturnType<typeof placement>>;

/** Reads the placement until it matches `want` or the panel has had SETTLE_MS to settle; returns the last reading. */
async function settled(page: Page, panel: Locator, close: string, want: Partial<Placement>): Promise<Placement> {
  const matches = (p: Placement) => Object.entries(want).every(([k, v]) => p[k as keyof Placement] === v);
  let last = await placement(panel, close);
  for (let waited = 0; !matches(last) && waited < SETTLE_MS; waited += SETTLE_STEP_MS) {
    await page.waitForTimeout(SETTLE_STEP_MS);
    last = await placement(panel, close);
  }
  return last;
}

async function openFromMenu(page: Page, entry: RegExp) {
  const menu = page.getByTestId("side-menu");
  if ((await menu.getAttribute("aria-expanded")) === "false") await menu.click();
  await page.locator(".app__side").getByRole("button", { name: entry }).click();
}

for (const { width, height, phone } of SIZES) {
  const size = `${width}x${height}`;
  test.describe(`phone polish at ${size}`, () => {
    if (phone) {
      const { defaultBrowserType: _browser, ...pixel } = devices["Pixel 7"];
      test.use({ ...pixel, viewport: { width, height } });
    } else {
      test.use({ viewport: { width, height } });
    }

    test("the journal notice, the compass caption and every side panel keep clear and on screen", async ({ page }) => {
      test.setTimeout(300_000);
      await arrive(page, `polish${width}`);

      await test.step("the journal's notice keeps clear of the chat field and the Menu button", async () => {
        await walkOffSpawn(page);
        await expect(page.locator(".journal-notice__text"), `${size}: leaving the spawn adds the Compass Rose`).toBeVisible({ timeout: NOTICE_WAIT_MS });
        const { line, chat, menu } = await noticeBoxes(page);
        expect(line, `${size}: the notice is still showing`).not.toBeNull();
        expect(chat, `${size}: the folded chat is in the page`).not.toBeNull();
        expect(menu, `${size}: the Menu button is in the page`).not.toBeNull();
        // Soft from here: the other two checks still run and report.
        expect.soft(line!.x, `${size}: inside the left edge`).toBeGreaterThanOrEqual(0);
        expect.soft(line!.x + line!.width, `${size}: inside the right edge`).toBeLessThanOrEqual(width + SLACK_PX);
        expect.soft(line!.y + line!.height, `${size}: inside the bottom edge`).toBeLessThanOrEqual(height);
        expect.soft(intersects(line!, chat!), `${size}: the notice ${JSON.stringify(line)} covers the chat field ${JSON.stringify(chat)}`).toBe(false);
        expect.soft(intersects(line!, menu!), `${size}: the notice ${JSON.stringify(line)} covers the Menu button ${JSON.stringify(menu)}`).toBe(false);
      });

      await test.step("the compass strip says how far the destination is", async () => {
        const strip = page.getByTestId("compass-strip");
        await expect(strip, `${size}: the strip shows on the plaza`).toBeVisible();
        const caption = page.getByTestId("compass-caption");
        await expect.soft(caption, `${size}: the destination's caption is drawn`).toBeVisible();
        await expect.soft(caption, `${size}: the caption gives a distance`).toContainText(/\d+ m\b/);
        const own = await caption.boundingBox();
        expect.soft(own?.width ?? 0, `${size}: the caption has width`).toBeGreaterThan(0);
        if (!own) return;
        const whole = (await strip.boundingBox())!;
        expect.soft(own.x, `${size}: the caption is inside the strip`).toBeGreaterThanOrEqual(whole.x - SLACK_PX);
        expect.soft(own.x + own.width, `${size}: the caption is inside the strip`).toBeLessThanOrEqual(whole.x + whole.width + SLACK_PX);
        expect.soft(own.x + own.width, `${size}: the caption is inside the window`).toBeLessThanOrEqual(width);
        if (width > 375) {
          // Wider than the narrowest phones the caption is as it always was: in full, under the band.
          await expect.soft(caption).toHaveText(/^The Fountain · \d+ m west$/);
          const band = (await page.locator(".compass__band").boundingBox())!;
          expect.soft(own.y, `${size}: the caption is under the band`).toBeGreaterThanOrEqual(band.y + band.height - SLACK_PX);
        }
      });

      await test.step("every side panel opens on screen with its close control showing", async () => {
        const misfits: string[] = [];
        for (const { entry, panel: id, close } of PANELS) {
          await openFromMenu(page, entry);
          const panel = page.getByTestId(id);
          await expect(panel, `${size}: ${entry} opens its panel`).toBeVisible();
          const want = phone
            ? { panelInWindow: true, panelInColumn: true, closeInWindow: true, closeWhole: true, closeOnTop: true }
            : { panelInWindow: true, closeInWindow: true };
          const at = await settled(page, panel, close, want);
          const off = Object.entries(want).filter(([k]) => !at[k as keyof Placement]).map(([k]) => k);
          if (!phone && off.length === 0) {
            // A desktop keeps its column, which scrolls: the close control is reached by scrolling it.
            await panel.getByRole("button", { name: close, exact: true }).first().scrollIntoViewIfNeeded();
            const reached = await placement(panel, close);
            if (!reached.closeWhole || !reached.closeOnTop) off.push("closeReached");
          }
          if (off.length) misfits.push(`${entry.source}: ${off.join(", ")}`);
          if (off.length === 0) {
            await panel.getByRole("button", { name: close, exact: true }).first().click();
          } else {
            await page.keyboard.press("Escape");
          }
          await expect(panel, `${size}: ${entry} closes`).toHaveCount(0);
        }
        expect(misfits, `${size}: panels that are not whole on screen with their close control showing`).toEqual([]);
      });
    });
  });
}
