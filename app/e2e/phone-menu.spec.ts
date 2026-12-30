import { test, expect, devices, type Locator, type Page } from "@playwright/test";
import { signUpThroughGate, walkOffSpawn } from "./helpers/newVisitor";
import { worldReady } from "./helpers/frames";
import { holdPad, padButton } from "./helpers/touchWalk";
import { layout, player, walkRoute } from "./helpers/walk";
import { TOWN_GUIDE } from "../src/scene/plazaWalkers";

/**
 * Phone reachability of the HUD: on a 320 to 430 px wide phone, in portrait and in landscape, the
 * side menu, every panel behind it, the chat field, the touch pad and the top chips can each be
 * tapped, none sits under another, and a faded in-world label never takes the tap. A fresh visitor
 * signs up through the gate; every press is a real tap (touchscreen) or a real click (the narrow
 * desktop window), never a forced click. The star count is mocked so the badge is at its widest.
 */

const REPO = "https://github.com/DansiDanutz/Nervix-Game";
/** A press that cannot land (another element is on top) fails after this, not after the test timeout. */
const TAP_MS = 5_000;
const MIN_TARGET = 44;
/** The fewest controls any state shows (Menu, chat field, quest chip and the two badge links): guards against a sweep that matches nothing. */
const MIN_SWEPT = 5;
/** How far the finger swipes up the open menu. */
const SWIPE_PX = 120;
/** Metres the forward pad must carry the player in PAD_HOLD_MS. */
const PAD_HOLD_MS = 700;
const PAD_MOVES_M = 0.5;

/** The named controls that must never overlap one another: one selector per control. */
const CONTROLS = Object.freeze({
  menu: '[data-testid="side-menu"]',
  // Touch: the button the chat folds into; a mouse in a narrow window: the field itself.
  chat: '[data-testid="player-chat-toggle"], .player-chat__row > .player-chat__input:first-child',
  pad: '[data-testid="touch-controls"] button',
  "name chip": '[data-testid="name-chip"]',
  quest: '[data-testid="quest"]',
  seals: ".hud__seals",
  badge: '[data-testid="repo-badge"] a',
  compass: '[data-testid="compass-strip"]',
});
type Control = keyof typeof CONTROLS;

/**
 * Every menu entry a fresh visitor sees, the panel it opens and that panel's close control (some have none).
 * `reads` marks the panels that are long texts (they scroll inside themselves): their title must be
 * whole on screen when they open, and the panel must fit the sheet, so no line of it is under the pad or the chat field.
 * `fits` asks the same of a panel that is not a text.
 */
const ENTRIES: ReadonlyArray<{ entry: RegExp; panel: string; close?: string; reads?: true; fits?: true }> = Object.freeze([
  { entry: /^Handbook$/, panel: '[data-testid="handbook-panel"]', close: "Close handbook", reads: true },
  { entry: /^Journal$/, panel: '[data-testid="journal"]', close: "Close journal", reads: true },
  // The town map is wider than the side column on a desktop: on a phone it must keep to the sheet (`fits`).
  { entry: /^Town map \(M\)$/, panel: '[data-testid="town-map"]', close: "Close map", fits: true },
  { entry: /^Appearance$/, panel: '[data-testid="avatar-picker"]', close: "Close" },
  { entry: /^Privacy$/, panel: '[data-testid="privacy-settings"]', close: "Close" },
  { entry: /^Membership$/, panel: '[data-testid="membership-panel"]', close: "Close" },
  { entry: /^Build a shop$/, panel: '[data-testid="deed-panel"]', close: "Close" },
  { entry: /^Business passport$/, panel: '[data-testid="passport-panel"]', close: "Close" },
  { entry: /^Controls and accessibility$/, panel: '[data-testid="control-settings"]', close: "Close" },
  { entry: /^(Sign in with email|Verified: .+)$/, panel: 'section[aria-label="Account"]' },
  { entry: /^Orders$/, panel: 'section[aria-label="Orders"]' },
  { entry: /^Advertising$/, panel: 'section[aria-label="Advertising"]' },
]);

const mockStars = (page: Page) =>
  page.route("**/api/meta/repo", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ url: REPO, stars: 1234, license: "AGPL-3.0" }) }));

/** What the player would press at the centre of `selector`: "" when it is the control itself, else what covers it. */
const coveredBy = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return "missing";
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    if (hit && (hit === el || el.contains(hit))) return "";
    if (!hit) return "nothing (off screen)";
    return hit.getAttribute("data-testid") ?? hit.getAttribute("aria-label") ?? ((hit.textContent ?? "").trim().slice(0, 32) || hit.tagName.toLowerCase());
  }, selector);

/**
 * One pass over the page.
 * - The named controls: which are on screen, every pair of different controls whose boxes intersect,
 *   and any that reach past the screen edge. A box is the part the player can see: a row of the
 *   scrolling side sheet is cut to the sheet, and one scrolled out of it is not on screen.
 * - The sweep: every visible button, link, input and role=button whose centre shows something else.
 *   A row scrolled out of the sheet is skipped (a swipe brings it back); a control that is off
 *   screen with nothing to scroll is reported.
 */
const layoutReport = (page: Page) =>
  page.evaluate((controls) => {
    type Box = { left: number; top: number; right: number; bottom: number };
    /** The scroll container that clips `el`; none for a fixed element, which is laid out against the screen. */
    const clipOf = (el: Element): Box | null => {
      for (let node: Element | null = el; node; node = node.parentElement) {
        if (getComputedStyle(node).position === "fixed") return null;
        const parent = node.parentElement;
        if (parent && /auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent.getBoundingClientRect();
      }
      return null;
    };
    const seen = (el: Element): Box | null => {
      const r = el.getBoundingClientRect();
      const clip = clipOf(el);
      const box = clip
        ? { left: Math.max(r.left, clip.left), top: Math.max(r.top, clip.top), right: Math.min(r.right, clip.right), bottom: Math.min(r.bottom, clip.bottom) }
        : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      return box.right - box.left > 0 && box.bottom - box.top > 0 ? box : null;
    };
    const label = (e: Element | null) =>
      !e ? "nothing (off screen)" : e.getAttribute("data-testid") ?? e.getAttribute("aria-label") ?? ((e.textContent ?? "").trim().slice(0, 32) || `${e.tagName.toLowerCase()}.${String((e as HTMLElement).className)}`);

    const boxes = Object.entries(controls).flatMap(([name, selector]) =>
      [...document.querySelectorAll<HTMLElement>(selector)].flatMap((el) => {
        const box = seen(el);
        return box ? [{ name, label: label(el), box }] : [];
      }));
    const intersect = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const overlaps: string[] = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        if (boxes[i].name !== boxes[j].name && intersect(boxes[i].box, boxes[j].box)) overlaps.push(`${boxes[i].name} (${boxes[i].label}) x ${boxes[j].name} (${boxes[j].label})`);
      }
    }
    const offScreen = boxes
      .filter(({ box }) => box.left < 0 || box.top < 0 || box.right > window.innerWidth || box.bottom > window.innerHeight)
      .map((b) => `${b.name} (${b.label})`);

    const covered: string[] = [];
    let swept = 0;
    for (const el of document.querySelectorAll<HTMLElement>("button, a[href], input, [role=button]")) {
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1 || !el.checkVisibility({ visibilityProperty: true })) continue;
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const clip = clipOf(el);
      if (clip && (x < clip.left || x > clip.right || y < clip.top || y > clip.bottom)) continue;
      swept++;
      const hit = document.elementFromPoint(x, y);
      // A press on a label reaches the input inside it.
      if (hit && (hit === el || el.contains(hit) || el.closest("label")?.contains(hit))) continue;
      covered.push(`${label(el)} is under ${label(hit)}`);
    }
    return { present: [...new Set(boxes.map((b) => b.name))].sort(), overlaps, offScreen, covered, swept };
  }, CONTROLS);

/**
 * In-world labels (scene/WorldLabel: door names, speech bubbles). None may take a press, shown or
 * faded: for each label on screen, whether the element at the middle of its visible part belongs to
 * it. Also how their layer is stacked: its own stacking context at z-index 0 inside the canvas
 * wrapper, which is before the HUD in the document, so the HUD and the side menu draw over it.
 */
const worldLabels = (page: Page) =>
  page.evaluate(() => {
    const layer = document.querySelector<HTMLElement>("[data-world-labels]");
    const contents = [...document.querySelectorAll<HTMLElement>(".door-label, .chat-bubble")];
    const taking: string[] = [];
    let onScreen = 0;
    let faded = 0;
    for (const content of contents) {
      const r = content.getBoundingClientRect();
      const left = Math.max(r.left, 0), right = Math.min(r.right, window.innerWidth), top = Math.max(r.top, 0), bottom = Math.min(r.bottom, window.innerHeight);
      if (right - left < 2 || bottom - top < 2) continue;
      onScreen++;
      if (getComputedStyle(content).visibility === "hidden") faded++;
      const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      const wrapper = content.parentElement?.parentElement;
      if (hit && wrapper?.contains(hit)) taking.push(`${content.getAttribute("data-testid") ?? "label"} (${getComputedStyle(content).visibility})`);
    }
    const style = layer ? getComputedStyle(layer) : null;
    return {
      onScreen, faded, taking,
      outsideLayer: contents.filter((c) => !layer?.contains(c)).length,
      layer: style ? { position: style.position, zIndex: style.zIndex, pointerEvents: style.pointerEvents } : null,
      // The layer hangs off the canvas wrapper, which comes before every HUD element in the document.
      beforeHud: !!layer && [".hud", ".app__side", ".player-chat"].every((sel) => {
        const hud = document.querySelector(sel);
        return !!hud && (layer.compareDocumentPosition(hud) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      }),
    };
  });

/** The label layer as WorldLabel builds it (scene/labelPlacement.ts LABEL_LAYER_CSS). */
const LABEL_LAYER = Object.freeze({ position: "absolute", zIndex: "0", pointerEvents: "none" });

const expectLabelsInert = async (page: Page, state: string) => {
  const labels = await worldLabels(page);
  expect.soft(labels.taking, `${state}: in-world labels that would take a press`).toEqual([]);
  expect.soft(labels.outsideLayer, `${state}: labels outside the label layer`).toBe(0);
  expect.soft(labels.layer, `${state}: the label layer is its own stacking context and takes no pointer`).toEqual(LABEL_LAYER);
  expect.soft(labels.beforeHud, `${state}: the label layer comes before the HUD, so the HUD draws over it`).toBe(true);
  return labels;
};

/** True when a real press on `target` lands on it (nothing else takes it) within TAP_MS. */
const pressLands = (target: Locator, press: "tap" | "click") => target[press]({ timeout: TAP_MS }).then(() => true, () => false);

/** Screenshots go to the run's own output folder (test-results/), never into the repository. */
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

const expectSweepClean = async (page: Page, state: string) => {
  const { covered, swept } = await layoutReport(page);
  expect.soft(covered, `${state}: controls with something else at their centre`).toEqual([]);
  expect.soft(swept, `${state}: controls measured by the sweep`).toBeGreaterThanOrEqual(MIN_SWEPT);
};

/** `present` must all be on screen and clear of each other; `maybe` may be there or not (the name chip scrolls with the open menu). */
const expectNoOverlap = async (page: Page, state: string, present: readonly Control[], maybe: readonly Control[] = []) => {
  const found = await layoutReport(page);
  expect.soft(found.present.filter((name) => !maybe.includes(name as Control)), `${state}: controls on screen`).toEqual([...present].sort());
  expect.soft(found.overlaps, `${state}: overlapping controls`).toEqual([]);
  expect.soft(found.offScreen, `${state}: controls partly off screen`).toEqual([]);
};

/**
 * A finger swipe through Chromium's own input pipeline: when the open menu is taller than its
 * sheet, the sheet must scroll under the finger, so the rows below the fold can be reached.
 */
async function swipeScrollsTheSheet(page: Page, size: string) {
  const side = page.locator(".app__side");
  const hidden = await side.evaluate((el) => el.scrollHeight - el.clientHeight);
  if (hidden <= 0) return;
  // The sheet's first row: on screen however short the sheet is (a landscape phone shows two or three rows).
  const row = (await side.getByRole("button", { name: /^Handbook$/ }).boundingBox())!;
  const session = await page.context().newCDPSession(page);
  await session.send("Input.synthesizeScrollGesture", { x: row.x + row.width / 2, y: row.y + row.height / 2, yDistance: -Math.min(hidden, SWIPE_PX), gestureSourceType: "touch" });
  await session.detach();
  await expect.poll(() => side.evaluate((el) => el.scrollTop), { message: `${size}: a swipe scrolls the open menu` }).toBeGreaterThan(0);
}

async function arrive(page: Page, tag: string) {
  await mockStars(page);
  await signUpThroughGate(page, tag);
  await expect(page.getByTestId("arrival-loading")).toHaveCount(0, { timeout: 60_000 });
  await worldReady(page);
  await expect(page.getByTestId("repo-badge-count")).toHaveText("1.2k");
}

/** How far, in px, `panel` reaches past the side sheet on each edge, and how far its content spills sideways: all 0 when it fits. */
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

/** Opens every menu entry by a real press, checks its panel shows and, where it has one, presses its close control. */
async function openEveryPanel(page: Page, press: "tap" | "click", size: string) {
  const menu = page.getByTestId("side-menu");
  const side = page.locator(".app__side");
  for (const { entry, panel, close, reads, fits } of ENTRIES) {
    const button = side.getByRole("button", { name: entry });
    await expect(button, `${size}: menu entry ${entry}`).toHaveCount(1);
    if (press === "tap") expect.soft((await button.boundingBox())?.height, `${size}: ${entry} is a ${MIN_TARGET}px target`).toBeGreaterThanOrEqual(MIN_TARGET);
    expect(await pressLands(button, press), `${size}: a ${press} on ${entry} lands`).toBe(true);
    const opened = side.locator(panel);
    await expect(opened, `${size}: ${entry} opens its panel`).toBeVisible();
    await expect(opened, `${size}: the panel ${entry} opened is on screen`).toBeInViewport();
    if (reads || fits) {
      await expect(opened.getByRole("heading", { level: 2 }), `${size}: the title of ${entry} is whole on screen`).toBeInViewport({ ratio: 1 });
      await expect.poll(() => fitInSheet(opened), { message: `${size}: the panel ${entry} opened fits the sheet` }).toEqual(FITS);
      await expectSweepClean(page, `${size}, ${entry} open`);
      await shot(page, `${size}-${entry.source.replace(/\W/g, "").toLowerCase()}`);
    }
    if (reads) {
      // The text can be read, not only the title: the first entry is whole on screen, after a press on a section's jump button where the panel has them.
      const jumps = opened.getByRole("navigation").getByRole("button");
      if (await jumps.count()) expect(await pressLands(jumps.last(), press), `${size}: a ${press} on the last section of ${entry} lands`).toBe(true);
      const heading = (await jumps.count()) ? opened.getByRole("heading", { level: 3 }).last() : opened.getByRole("heading", { level: 3 }).first();
      await expect(heading, `${size}: a heading of the text of ${entry} is whole on screen`).toBeInViewport({ ratio: 1 });
      await expect.poll(() => fitInSheet(opened), { message: `${size}: the panel ${entry} opened still fits the sheet` }).toEqual(FITS);
    }
    if (!close) continue;
    expect(await pressLands(opened.getByRole("button", { name: close, exact: true }), press), `${size}: a ${press} on the close control of ${entry} lands`).toBe(true);
    await expect(opened, `${size}: ${entry} closes`).toHaveCount(0);
  }
  // The three panels with no close control are still open: the tallest the menu gets.
  await expectSweepClean(page, `${size}, menu open with three panels`);
  // The guide stays open with the menu closed (G toggles it on a keyboard), so it is checked that way.
  expect(await pressLands(side.getByRole("button", { name: "District guide (G)" }), press), `${size}: a ${press} on the guide entry lands`).toBe(true);
  const guide = page.getByTestId("guide");
  await expect(guide).toBeVisible();
  expect(await pressLands(menu, press), `${size}: a ${press} closes the menu`).toBe(true);
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(guide, `${size}: the guide stays open with the menu closed`).toBeInViewport();
  await expectSweepClean(page, `${size}, guide open`);
  await shot(page, `${size}-guide`);
  expect(await pressLands(guide.getByRole("button", { name: "Close guide" }), press), `${size}: a ${press} on Close guide lands`).toBe(true);
  await expect(guide).toHaveCount(0);
}

async function chatTakesText(page: Page, press: "tap" | "click", size: string) {
  const chat = page.getByTestId("player-chat-input");
  expect(await coveredBy(page, CONTROLS.chat), `${size}: on top at the chat field's centre`).toBe("");
  const toggle = page.getByTestId("player-chat-toggle");
  if (press === "tap") {
    await expect(chat, `${size}: the chat is folded until it is asked for`).toHaveCount(0);
    expect(await pressLands(toggle, press), `${size}: a tap on the chat button lands`).toBe(true);
  } else expect(await pressLands(chat, press), `${size}: a click on the chat field lands`).toBe(true);
  await expect(chat).toBeFocused();
  await page.keyboard.type("hello square");
  await expect(chat).toHaveValue("hello square");
  await chat.fill("");
  await page.keyboard.press("Escape");
  await expect(chat).not.toBeFocused();
  if (press !== "tap") return;
  await shot(page, `${size}-chat-open`);
  expect(await pressLands(toggle, press), `${size}: a tap folds the chat again`).toBe(true);
  await expect(chat).toHaveCount(0);
}

const PHONES = Object.freeze([
  [320, 568], [320, 640], [390, 844], [430, 932], [640, 320], [844, 390], [932, 430],
] as const);

for (const [width, height] of PHONES) {
  const size = `${width}x${height}`;
  test.describe(`on a ${size} phone`, () => {
    const { defaultBrowserType: _browser, ...pixel } = devices["Pixel 7"];
    test.use({ ...pixel, viewport: { width, height } });

    test("the menu, its panels, the chat field and the pad all take a tap, and no control covers another", async ({ page }) => {
      test.setTimeout(240_000);
      await arrive(page, `phone${width}`);
      const menu = page.getByTestId("side-menu");
      const quest = page.getByTestId("quest");

      await test.step("on arrival nothing covers a control, and a faded label takes no tap", async () => {
        const labels = await expectLabelsInert(page, `${size}, arrival`);
        // From the arrival camera a landscape phone has the casino and house labels in frame, all faded.
        if (width > height) expect.soft(labels.faded, `${size}: faded labels in frame`).toBeGreaterThan(0);
        await expectSweepClean(page, `${size}, arrival`);
        await shot(page, `${size}-arrival`);
        expect.soft(await pressLands(quest.getByRole("button"), "tap"), `${size}: a tap on the quest chip lands`).toBe(true);
        await expect.soft(quest).toHaveAttribute("data-open", "true");
      });

      await test.step("after the arrival shot the seven controls are all on screen and clear of each other", async () => {
        await holdPad(page, "Forward", 900);
        await expect(page.getByTestId("name-chip")).toBeVisible({ timeout: 10_000 });
        await expect(quest).toHaveAttribute("data-open", "true");
        await expectNoOverlap(page, `${size}, quest open`, ["menu", "chat", "pad", "name chip", "quest", "seals", "badge"], ["compass"]);
        await expectSweepClean(page, `${size}, quest open`);
        await expectLabelsInert(page, `${size}, after walking`);
        await shot(page, `${size}-controls`);
        expect.soft(await pressLands(quest.getByRole("button"), "tap"), `${size}: a tap collapses the quest card`).toBe(true);
        await expect.soft(quest).toHaveAttribute("data-open", "false");
        await expectNoOverlap(page, `${size}, quest collapsed`, ["menu", "chat", "pad", "name chip", "quest", "badge"], ["compass"]);
      });

      await test.step("the Menu button is on top at its own centre and a tap opens the menu", async () => {
        expect.soft(await coveredBy(page, CONTROLS.menu), `${size}: on top at the Menu button's centre`).toBe("");
        const box = (await menu.boundingBox())!;
        expect.soft(Math.min(box.width, box.height), `${size}: the Menu button is a ${MIN_TARGET}px target`).toBeGreaterThanOrEqual(MIN_TARGET);
        expect(await pressLands(menu, "tap"), `${size}: a tap on the Menu button lands`).toBe(true);
        await expect(menu).toHaveAttribute("aria-expanded", "true");
        expect.soft(await coveredBy(page, CONTROLS.menu), `${size}: on top at the Close menu button's centre`).toBe("");
        await expectSweepClean(page, `${size}, menu open`);
        await expectNoOverlap(page, `${size}, menu open`, ["menu", "chat", "pad", "quest", "badge"], ["name chip", "compass"]);
        await shot(page, `${size}-menu-open`);
        await swipeScrollsTheSheet(page, size);
        await expectSweepClean(page, `${size}, menu open and scrolled`);
      });

      await test.step("every menu entry opens its panel and the panel's close control takes a tap", () => openEveryPanel(page, "tap", size));

      await test.step("the chat field takes a tap and text, and the pad still walks", async () => {
        await expectSweepClean(page, `${size}, after the menu`);
        await chatTakesText(page, "tap", size);
        const run = padButton(page, "Run");
        expect(await pressLands(run, "tap"), `${size}: a tap on Run lands`).toBe(true);
        await expect(run).toHaveAttribute("aria-pressed", "true");
        await run.tap({ timeout: TAP_MS });
        await expect(run).toHaveAttribute("aria-pressed", "false");
        const before = (await player(page))!;
        await holdPad(page, "Forward", PAD_HOLD_MS);
        await expect.poll(async () => { const now = (await player(page))!; return Math.hypot(now.x - before.x, now.z - before.z); }, { message: `${size}: the forward pad walks` }).toBeGreaterThan(PAD_MOVES_M);
      });
    });
  });
}

/**
 * What reads over the world away from the menu: a landmark's plaque (its offer in the nearby prompt
 * and the card it opens) and the town guide's card. On a phone each keeps to the room between the
 * Menu button and the chat field: none lies over the Menu button, the name chip, the chat field,
 * the pad or the compass strip, and their own buttons take a tap.
 */
const BESIDE_FOUNTAIN = Object.freeze({ x: 6, z: 0.5, reach: 0.7 });
const GUIDE_REACH_M = 1.6;
const AROUND = Object.freeze({
  "Menu button": CONTROLS.menu,
  "name chip": CONTROLS["name chip"],
  "chat field": CONTROLS.chat,
  pad: CONTROLS.pad,
  "compass strip": CONTROLS.compass,
});

/** The names in AROUND whose visible box meets `selector`'s, and whether `selector` is whole on screen. */
const placed = (page: Page, selector: string) =>
  page.evaluate(({ selector, around }) => {
    const shown = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (el as HTMLElement).checkVisibility({ visibilityProperty: true }) ? r : null; };
    const own = shown(document.querySelector(selector)!);
    if (!own) return { over: ["not shown"], onScreen: false };
    const over = Object.entries(around).filter(([, sel]) =>
      [...document.querySelectorAll(sel)].some((el) => { const r = shown(el); return !!r && r.left < own.right && own.left < r.right && r.top < own.bottom && own.top < r.bottom; })).map(([name]) => name);
    return { over, onScreen: own.left >= 0 && own.top >= 0 && own.right <= window.innerWidth && own.bottom <= window.innerHeight };
  }, { selector, around: AROUND });
const CLEAR = Object.freeze({ over: [], onScreen: true });

for (const [width, height] of [[390, 844], [320, 568], [844, 390]] as const) {
  const size = `${width}x${height}`;
  test.describe(`on a ${size} phone`, () => {
    const { defaultBrowserType: _browser, ...pixel } = devices["Pixel 7"];
    test.use({ ...pixel, viewport: { width, height } });

    test("a landmark's plaque and the town guide's card keep clear of the Menu button, the chat field, the pad and the compass strip", async ({ page }) => {
      test.setTimeout(240_000);
      await arrive(page, `plaque${width}`);
      const L = await layout(page);

      await test.step("beside the fountain the prompt offers the plaque and a tap opens it", async () => {
        await walkRoute(page, BESIDE_FOUNTAIN.x, BESIDE_FOUNTAIN.z, BESIDE_FOUNTAIN.reach, L);
        const offer = page.getByTestId("plaque-prompt");
        await expect(offer).toBeVisible();
        expect.soft((await offer.boundingBox())?.height, `${size}: the offer is a ${MIN_TARGET}px target`).toBeGreaterThanOrEqual(MIN_TARGET);
        await expect.poll(() => placed(page, '[data-testid="landmark-prompt"]'), { message: `${size}: the nearby prompt` }).toEqual(CLEAR);
        await shot(page, `${size}-plaque-offer`);
        expect(await pressLands(offer, "tap"), `${size}: a tap on the offer lands`).toBe(true);
      });

      await test.step("the card is whole on screen, clear of every control, and its Close takes a tap", async () => {
        const card = page.getByTestId("plaque-card");
        await expect(card).toBeVisible();
        await expect.poll(() => placed(page, '[data-testid="plaque-card"]'), { message: `${size}: the plaque card` }).toEqual(CLEAR);
        await expect(card.getByRole("heading"), `${size}: the plaque's name is whole on screen`).toBeInViewport({ ratio: 1 });
        expect.soft(await card.evaluate((el) => el.scrollWidth - el.clientWidth), `${size}: the card's text wraps`).toBeLessThanOrEqual(0);
        await expectSweepClean(page, `${size}, plaque open`);
        await shot(page, `${size}-plaque`);
        expect(await pressLands(card.getByRole("button", { name: "Close the plaque" }), "tap"), `${size}: a tap on the card's Close lands`).toBe(true);
        await expect(card).toHaveCount(0);
      });

      await test.step("the town guide's card is clear of every control and its button takes a tap", async () => {
        const [x, z] = TOWN_GUIDE.path[0];
        await walkRoute(page, x, z, GUIDE_REACH_M, L);
        const card = page.getByTestId("town-guide-card");
        await expect(card).toBeVisible({ timeout: 20_000 });
        await expect.poll(() => placed(page, '[data-testid="town-guide-card"]'), { message: `${size}: the guide's card` }).toEqual(CLEAR);
        await expectSweepClean(page, `${size}, guide card`);
        await shot(page, `${size}-guide-card`);
        const tip = await card.getAttribute("data-tip");
        expect(await pressLands(page.getByTestId("town-guide-next"), "tap"), `${size}: a tap on the guide's button lands`).toBe(true);
        await expect(card).not.toHaveAttribute("data-tip", tip ?? "");
      });
    });
  });
}

/** A narrow desktop window: a mouse, no touch pad, the chat field along the bottom edge. */
for (const [width, height] of [[390, 844], [320, 640]] as const) {
  const size = `${width}x${height}`;
  test.describe(`in a ${size} desktop window`, () => {
    test.use({ viewport: { width, height } });

    test("the Menu button is not under the chat field: a click opens the menu and every panel", async ({ page }) => {
      test.setTimeout(240_000);
      await arrive(page, `window${width}`);
      const menu = page.getByTestId("side-menu");
      await expect(page.getByTestId("touch-controls")).toBeHidden();
      expect.soft(await coveredBy(page, CONTROLS.menu), `${size}: on top at the Menu button's centre`).toBe("");
      await expectNoOverlap(page, `${size} window, arrival`, ["menu", "chat", "quest", "badge"], ["compass"]);
      await expectSweepClean(page, `${size} window, arrival`);
      expect(await pressLands(menu, "click"), `${size}: a click on the Menu button lands`).toBe(true);
      await expect(menu).toHaveAttribute("aria-expanded", "true");
      await expectSweepClean(page, `${size} window, menu open`);
      await openEveryPanel(page, "click", `${size}-window`);
      await chatTakesText(page, "click", size);
    });
  });
}

/**
 * A desktop: the side column is on the right, where door labels of the far side of the street are
 * projected. A shown label (the casino's east door, a few steps from the spawn) used to be drawn
 * over the open menu and take the click meant for the entry under it.
 */
test.describe("on a desktop", () => {
  test("no in-world label covers the side menu: every entry is on top at its own centre and Appearance opens with a click", async ({ page }) => {
    test.setTimeout(240_000);
    await arrive(page, "desktopmenu");
    await walkOffSpawn(page);
    await expect(page.getByTestId("name-chip")).toBeVisible({ timeout: 10_000 });
    const menu = page.getByTestId("side-menu");
    expect(await pressLands(menu, "click"), "a click on the Menu button lands").toBe(true);
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    const labels = await expectLabelsInert(page, "1280x720, menu open");
    expect.soft(labels.onScreen, "in-world labels in frame").toBeGreaterThan(0);
    await expectSweepClean(page, "1280x720, menu open");
    await shot(page, "1280x720-menu-open");
    const side = page.locator(".app__side");
    for (const entry of await side.getByRole("button").all()) {
      const name = (await entry.textContent())?.trim() ?? "";
      // An open menu taller than the window scrolls inside the side column: a row below its fold is scrolled to first.
      await entry.scrollIntoViewIfNeeded();
      const covered = await entry.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return hit === el || el.contains(hit) ? "" : (hit?.textContent ?? "").trim().slice(0, 40) || "something else";
      });
      expect.soft(covered, `on top at the centre of "${name}"`).toBe("");
    }
    expect(await pressLands(side.getByRole("button", { name: "Appearance", exact: true }), "click"), "a click on Appearance lands").toBe(true);
    await expect(page.getByTestId("avatar-picker")).toBeVisible();
  });
});
