import { test, expect, type Locator, type Page } from "@playwright/test";
import { signUpThroughGate, walkOffSpawn } from "./helpers/newVisitor";
import { nextFrame, worldReady } from "./helpers/frames";
import { expectSpawned } from "./helpers/spawn";
import { faceYaw, layout, placeOf, signInAs, walkIntoOpenPoker } from "./helpers/walk";

/**
 * W6: the compass strip, used the ordinary way. A brand-new visitor arrives with no strip (the
 * first untouched frame is as before), walks off the spawn and gets a band that slides as they
 * turn, with the quest's destination (the fountain, west of the arrival street) marked out.
 * Geometry is read from the drawn boxes, not from the model: the letter under the centre mark,
 * the side an arrow is pinned at, and the strip's box against every HUD box around it.
 */
const QUARTER = Math.PI / 2;
/** Look yaw 0 faces north (-z) and grows turning left: west is +90°, east -90° (PlayerController). */
const FACING = [
  { yaw: 0, letter: "N", wind: "north" },
  { yaw: -QUARTER, letter: "E", wind: "east" },
  { yaw: Math.PI, letter: "S", wind: "south" },
  { yaw: QUARTER, letter: "W", wind: "west" },
] as const;
/** faceYaw stops within 0.05 rad (3°) of the target: under 2 % of a strip that shows 180°; twice that is allowed. */
const CENTRED = 0.04;
/** What the strip must stay clear of; the name chip and the badge are checked whenever they are on screen. */
const HUD = [
  { name: "quest card", selector: '[data-testid="quest"]', always: true },
  { name: "Seals chip", selector: ".hud__seals", always: true },
  { name: "Menu button", selector: '[data-testid="side-menu"]', always: true },
  { name: "hint stack", selector: '[data-testid="hint-stack"]', always: true },
  { name: "wordmark", selector: ".hud__wordmark", always: true },
  { name: "name chip", selector: '[data-testid="name-chip"]', always: false },
  { name: "open-source badge", selector: '[data-testid="repo-badge"]', always: false },
] as const;
const VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
  { width: 1000, height: 720 },
  { width: 768, height: 1024 },
  { width: 320, height: 640 },
] as const;
const MIN_STRIP_PX = 270;
/** The strip stays in the upper part of the view, at the top of the scene. */
const UPPER_PART = 0.4;

type Rect = { x: number; y: number; width: number; height: number };
const intersects = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const midX = (r: Rect) => r.x + r.width / 2;
const strip = (page: Page) => page.getByTestId("compass-strip");
const box = async (target: Locator) => {
  const r = await target.boundingBox();
  if (!r) throw new Error(`no box for ${target}`);
  return r;
};

/** The cardinal letter drawn nearest the centre mark, and how far off it is as a share of the band. */
async function underCentre(page: Page) {
  return page.evaluate(() => {
    const mid = (el: Element) => { const r = el.getBoundingClientRect(); return r.x + r.width / 2; };
    const centre = mid(document.querySelector('[data-testid="compass-centre"]')!);
    const band = document.querySelector(".compass__band")!.getBoundingClientRect().width;
    const letters = Array.from(document.querySelectorAll<HTMLElement>("[data-cardinal]"))
      .map((el) => ({ letter: el.dataset.cardinal ?? "", off: Math.abs(mid(el) - centre) / band }))
      .sort((a, b) => a.off - b.off);
    return letters[0] ?? null;
  });
}

/** Turn to a yaw and wait until the strip has slid there (it follows the pose about ten times a second). */
async function face(page: Page, yaw: number, wind: string) {
  await faceYaw(page, yaw);
  await expect(strip(page)).toHaveAttribute("data-facing", wind);
}

const colours = (target: Locator) => target.evaluate((el) => {
  const cs = getComputedStyle(el);
  return { background: cs.backgroundColor, ink: cs.color };
});
/** Parses the rgb()/rgba() form computed styles are reported in. */
function rgba(colour: string) {
  const parts = /^rgba?\(([^)]+)\)$/.exec(colour)?.[1].split(",").map((part) => Number(part.trim()));
  if (!parts || parts.length < 3 || parts.some(Number.isNaN)) throw new Error(`not an rgb colour: ${colour}`);
  const [r, g, b, a = 1] = parts;
  return { brightness: (r + g + b) / 3, alpha: a };
}

test("a new visitor gets a compass strip once they explore: it slides as they turn and marks the quest's destination", async ({ page }) => {
  test.setTimeout(180_000);
  await signUpThroughGate(page, "compass");
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  await worldReady(page);

  // Arrival: the first frame carries no strip (AGENTS.md, the first untouched frame rule).
  await expect(strip(page)).toHaveCount(0);

  await walkOffSpawn(page);
  await expect(strip(page)).toBeVisible();

  // One image, described in words, with nothing in it to focus.
  await expect(strip(page)).toHaveAttribute("role", "img");
  await expect(strip(page)).toHaveAttribute("aria-label", /^Facing west\. The Fountain is \d+ m west\.$/);
  await expect(strip(page).locator("a, button, input, select, textarea, [tabindex], [contenteditable]")).toHaveCount(0);
  // Legible over any scene: a dark, translucent band with light type.
  const band = await colours(page.locator(".compass__band"));
  expect(rgba(band.background).brightness).toBeLessThan(60);
  expect(rgba(band.background).alpha).toBeGreaterThan(0.6);
  expect(rgba(band.background).alpha).toBeLessThan(1);
  expect(rgba(band.ink).brightness).toBeGreaterThan(200);

  // Turning slides the strip: the cardinal faced comes under the centre mark.
  for (const f of FACING) {
    await face(page, f.yaw, f.wind);
    await expect.poll(async () => (await underCentre(page))?.letter, { message: `facing ${f.wind}` }).toBe(f.letter);
    await expect.poll(async () => (await underCentre(page))?.off, { message: `${f.letter} under the centre mark` }).toBeLessThan(CENTRED);
    await expect(strip(page)).toHaveAttribute("aria-label", new RegExp(`^Facing ${f.wind}\\. The Fountain is \\d+ m west\\.$`));
  }

  // A new quest wants the fountain, west of the arrival street. Facing it (the loop ended facing west):
  // a different pip near the centre mark, named, and no arrow.
  const destination = page.getByTestId("compass-destination");
  const arrow = page.getByTestId("compass-arrow");
  const caption = page.getByTestId("compass-caption");
  const bandBox = await box(page.locator(".compass__band"));
  await expect(strip(page)).toHaveAttribute("data-destination", "fountain");
  await expect(destination).toHaveAttribute("data-landmark", "fountain");
  await expect(destination).toContainText("Fountain");
  await expect(arrow).toHaveCount(0);
  await expect(caption).toHaveText(/^The Fountain · \d+ m west$/);
  expect(Math.abs(midX(await box(destination)) - midX(bandBox)) / bandBox.width, "the fountain is dead ahead").toBeLessThan(0.1);
  const ordinary = page.getByTestId("compass-pip").first();
  await expect(ordinary).toBeVisible();
  const pipFill = (pip: Locator) => pip.locator(".compass__dot").evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await pipFill(destination), "the destination's pip is filled; a landmark's is hollow").not.toBe(await pipFill(ordinary));

  // Turned away, north-east: the fountain is 135° round to the left, so the arrow is pinned at the left end.
  await face(page, -QUARTER / 2, "north-east");
  await expect(arrow).toHaveAttribute("data-side", "left");
  await expect(destination).toHaveCount(0);
  const leftArrow = await box(arrow);
  expect(leftArrow.x, "inside the band").toBeGreaterThanOrEqual(bandBox.x);
  expect(midX(leftArrow) - bandBox.x, "at the band's left end").toBeLessThan(bandBox.width * 0.05);
  await expect(caption).toHaveText(/^The Fountain · \d+ m west$/);

  // South-east: now the shorter way round is to the right.
  await face(page, -QUARTER * 1.5, "south-east");
  await expect(arrow).toHaveAttribute("data-side", "right");
  const rightArrow = await box(arrow);
  expect(rightArrow.x + rightArrow.width, "inside the band").toBeLessThanOrEqual(bandBox.x + bandBox.width);
  expect(bandBox.x + bandBox.width - midX(rightArrow), "at the band's right end").toBeLessThan(bandBox.width * 0.05);

  // The strip keeps clear of the HUD around it, from a desktop window down to a small phone.
  for (const viewport of VIEWPORTS) {
    const at = `${viewport.width}x${viewport.height}`;
    await page.setViewportSize(viewport);
    await nextFrame(page);
    await expect(strip(page), at).toBeVisible();
    const own = await box(strip(page));
    expect(own.x, `${at}: inside the left edge`).toBeGreaterThanOrEqual(0);
    expect(own.x + own.width, `${at}: inside the right edge`).toBeLessThanOrEqual(viewport.width);
    expect(own.width, `${at}: wide enough to read`).toBeGreaterThanOrEqual(MIN_STRIP_PX);
    expect(own.y + own.height, `${at}: at the top of the view`).toBeLessThan(viewport.height * UPPER_PART);
    for (const hud of HUD) {
      const target = page.locator(hud.selector);
      if (!hud.always && (await target.count()) === 0) continue;
      await expect(target, `${at}: ${hud.name}`).toBeVisible();
      expect(intersects(own, await box(target)), `${at}: the strip overlaps the ${hud.name}`).toBe(false);
    }
  }

  // Reduced motion: the strip steps, it does not ease.
  await page.setViewportSize(VIEWPORTS[0]);
  const easing = () => page.locator(".compass__mark").first().evaluate((el) => Number.parseFloat(getComputedStyle(el).transitionDuration));
  expect(await easing()).toBeGreaterThan(0.05);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(easing).toBeLessThan(0.001);
});

test("the strip belongs to the plaza: it is gone inside the casino and back outside", async ({ page }) => {
  test.setTimeout(180_000);
  await signInAs(page, "sess_fixture_visitor");
  const L = await layout(page);
  await expect(strip(page)).toHaveCount(0);
  await walkOffSpawn(page);
  await expect(strip(page)).toBeVisible();

  await walkIntoOpenPoker(page, L);
  await expect(strip(page)).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect.poll(() => placeOf(page)).toBe("plaza");
  await expect(strip(page)).toBeVisible();
});
