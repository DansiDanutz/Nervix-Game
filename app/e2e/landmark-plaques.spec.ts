import { test, expect, type Locator, type Page } from "@playwright/test";
import { freshPose, nextFrame, worldReady } from "./helpers/frames";
import { signUpThroughGate } from "./helpers/newVisitor";
import { expectSpawned } from "./helpers/spawn";
import { layout, placeOf, walkRoute } from "./helpers/walk";
import { LANDMARKS } from "../src/world/landmarks";
import { PLAQUE_LORE } from "../src/world/plaques";
import { TRIVIA_LABEL, triviaLineFor, triviaOf } from "../src/world/landmarkTrivia";

/**
 * Landmark plaques, read the ordinary way by a brand-new visitor (no fixture session).
 *
 * 1. The first untouched frame rule (AGENTS.md): the spawn is a landmark, and on arrival there is
 *    no plaque prompt, no card, and F does nothing.
 * 2. Beside the fountain the landmark prompt offers its plaque: F opens a card with the fountain's
 *    name, its story and its lore, and under them the day's fact as a note; Esc closes it and
 *    leaves the player on the plaza.
 * 3. The prompt's button does what F does (a tap where there is no key), and Close hands focus back.
 * 4. On a 390 px phone the card and the prompt sit inside the screen and nothing scrolls sideways.
 * 5. Walking away closes the card.
 *
 * Reads the DEV position probe (__nervixPlayer) only; never changes game state.
 */
/** Open paving east of the basin, inside the fountain's reach (e2e/lost-seals.spec.ts). */
const BESIDE_FOUNTAIN = { x: 6, z: 0.5 };
/** The arrival street between the fountain and the spawn: out of reach of every landmark. */
const OPEN_STREET = { x: 12, z: 0.6 };
const REACH_M = 0.7;
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 720 };
const FOUNTAIN = LANDMARKS.find((l) => l.id === "fountain")!;
const DAY_MS = 86_400_000;
/** The UTC day in the page, as world/landmarkTrivia.ts triviaDay counts it. */
const pageDay = (page: Page) => page.evaluate((ms) => Math.floor(Date.now() / ms), DAY_MS);

const prompt = (page: Page) => page.getByTestId("plaque-prompt");
const card = (page: Page) => page.getByTestId("plaque-card");
/** The bottom edge of the journal notice's slot, docked just above the landmark prompt (ui/JournalPanel.css). */
const noticeBottom = (page: Page) => page.getByTestId("journal-notice").evaluate((el) => el.getBoundingClientRect().bottom);
const box = async (target: Locator) => {
  const r = await target.boundingBox();
  if (!r) throw new Error(`no box for ${target}`);
  return r;
};

test("a new visitor walks to the fountain and reads its plaque; Esc, Close and walking away put it back", async ({ page }) => {
  test.setTimeout(180_000);
  await signUpThroughGate(page, "plaque");
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  await worldReady(page);
  const L = await layout(page);

  await test.step("nothing on arrival, and F opens nothing on the Compass Rose", async () => {
    const spawn = await freshPose(page);
    await expect(prompt(page)).toHaveCount(0);
    await expect(card(page)).toHaveCount(0);
    await page.keyboard.press("f");
    await nextFrame(page);
    await expect(card(page)).toHaveCount(0);
    await expect(prompt(page)).toHaveCount(0);
    const still = await freshPose(page);
    expect({ x: still.x, z: still.z }, "F does not move the player").toEqual({ x: spawn.x, z: spawn.z });
  });

  await test.step("beside the fountain the prompt offers the plaque, and F opens it", async () => {
    await walkRoute(page, BESIDE_FOUNTAIN.x, BESIDE_FOUNTAIN.z, REACH_M, L);
    await expect(page.getByTestId("landmark-prompt")).toContainText("The Fountain");
    await expect(page.getByTestId("landmark-prompt")).toContainText("Press G for its story");
    const button = page.getByRole("button", { name: "Read the plaque" });
    await expect(button).toBeVisible();
    await expect(prompt(page)).toHaveAttribute("aria-expanded", "false");
    await expect(prompt(page)).toContainText("F");
    await expect(prompt(page)).toContainText("Read the plaque");
    expect((await box(page.getByTestId("landmark-prompt"))).y, "the prompt is no taller: clear of the journal notice").toBeGreaterThanOrEqual(await noticeBottom(page));

    const dayBefore = await pageDay(page);
    await page.keyboard.press("f");
    const dialog = page.getByRole("dialog", { name: "The Fountain" });
    await expect(dialog).toBeVisible();
    await expect(card(page)).toHaveAttribute("data-landmark", "fountain");
    await expect(card(page).locator("p")).toHaveText([FOUNTAIN.story, PLAQUE_LORE.fountain]);
    const trivia = card(page).getByRole("note");
    await expect(trivia).toBeVisible();
    await expect(trivia).toHaveAttribute("data-testid", "plaque-trivia");
    const shown = (await trivia.innerText()).trim();
    expect(shown.startsWith(`${TRIVIA_LABEL} `), shown).toBe(true);
    const fact = shown.slice(TRIVIA_LABEL.length).trim();
    expect(triviaOf("fountain")!.facts, "a fact about the fountain").toContain(fact);
    const today = [triviaLineFor("fountain", dayBefore), triviaLineFor("fountain", await pageDay(page))];
    expect(today, "the fact the day turns up").toContain(fact);
    await expect(card(page).getByRole("heading", { name: "The Fountain" })).toBeFocused();
    await expect(prompt(page)).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("button", { name: "Close the plaque" }).first()).toBeVisible();
  });

  await test.step("Esc closes the card and nothing else", async () => {
    await page.keyboard.press("Escape");
    await expect(card(page)).toHaveCount(0);
    expect(await placeOf(page)).toBe("plaza");
    await expect(page.getByTestId("landmark-prompt")).toContainText("The Fountain");
    await expect(prompt(page)).toHaveAttribute("aria-expanded", "false");
    // F again closes what F opened.
    await page.keyboard.press("f");
    await expect(card(page)).toBeVisible();
    await page.keyboard.press("f");
    await expect(card(page)).toHaveCount(0);
  });

  await test.step("photo mode hides the HUD: an open plaque closes, F opens none, and Esc leaves photo mode", async () => {
    await page.keyboard.press("f");
    await expect(card(page)).toBeVisible();
    await page.keyboard.press("p");
    await expect(page.locator(".app")).toHaveClass(/is-postcard/);
    await expect(card(page)).toHaveCount(0);
    await page.keyboard.press("f");
    await expect(card(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.locator(".app")).not.toHaveClass(/is-postcard/);
    await expect(card(page)).toHaveCount(0);
    await expect(prompt(page)).toHaveAttribute("aria-expanded", "false");
  });

  await test.step("the button opens it too, and Close hands focus back to the button", async () => {
    await prompt(page).click();
    await expect(card(page)).toBeVisible();
    await card(page).getByRole("button", { name: "Close the plaque" }).click();
    await expect(card(page)).toHaveCount(0);
    await expect(prompt(page)).toBeFocused();
    // Enter on the focused button belongs to the button.
    await page.keyboard.press("Enter");
    await expect(card(page)).toBeVisible();
  });

  await test.step("on a 390 px phone the card and the prompt fit, with nothing to scroll sideways", async () => {
    await page.setViewportSize(PHONE);
    await nextFrame(page);
    await expect(card(page)).toBeVisible();
    for (const [name, target] of [["card", card(page)], ["fact", card(page).getByTestId("plaque-trivia")], ["prompt", prompt(page)], ["landmark prompt", page.getByTestId("landmark-prompt")]] as const) {
      const r = await box(target);
      expect(r.x, `${name}: inside the left edge`).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width, `${name}: inside the right edge`).toBeLessThanOrEqual(PHONE.width);
      expect(r.y, `${name}: inside the top edge`).toBeGreaterThanOrEqual(0);
      expect(r.y + r.height, `${name}: inside the bottom edge`).toBeLessThanOrEqual(PHONE.height);
    }
    expect((await box(page.getByTestId("landmark-prompt"))).y, "the prompt stays clear of the journal notice").toBeGreaterThanOrEqual(await noticeBottom(page));
    await expect(prompt(page)).toHaveAccessibleName("Close the plaque");
    const overflow = await card(page).evaluate((el) => ({
      card: el.scrollWidth - el.clientWidth,
      page: document.documentElement.scrollWidth - window.innerWidth,
    }));
    expect(overflow.card, "the card's text wraps").toBeLessThanOrEqual(0);
    const cut = await card(page).evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(cut, "the whole plaque shows without scrolling").toBeLessThanOrEqual(0);
    expect(overflow.page, "the page does not scroll sideways").toBeLessThanOrEqual(0);
    await page.setViewportSize(DESKTOP);
    await nextFrame(page);
  });

  await test.step("walking away closes the card", async () => {
    await expect(card(page)).toBeVisible();
    // The walk turns by dragging on the middle of the view, where the card is: the drag reaches the world through it.
    await walkRoute(page, OPEN_STREET.x, OPEN_STREET.z, REACH_M, L);
    await expect(card(page)).toHaveCount(0);
    await expect(prompt(page)).toHaveCount(0);
    // Out of reach, F opens nothing.
    await page.keyboard.press("f");
    await nextFrame(page);
    await expect(card(page)).toHaveCount(0);
  });
});
