import { test, expect, type Locator, type Page } from "@playwright/test";
import { freshPose, nextFrame, worldReady } from "./helpers/frames";
import { signUpThroughGate } from "./helpers/newVisitor";
import { expectSpawned } from "./helpers/spawn";
import { layout, placeOf, walkRoute } from "./helpers/walk";
import {
  WISH_COPY, WISH_REPLIES, WISH_STORAGE_KEY, parseWishRecord, wishAnnouncement, wishDayKey, wishReply, type WishRecord,
} from "../src/world/fountainWish";

/**
 * A wish at the fountain, made the ordinary way by a brand-new visitor (no fixture session).
 *
 * 1. The first untouched frame rule (AGENTS.md): on arrival there is no wish button and nothing stored.
 * 2. Beside the fountain the plaque card carries "Make a wish"; reading the plaque alone stores nothing.
 * 3. Wishing shows one of the written replies, the one the stored seed and day pick; the button gives
 *    way to "The fountain keeps one wish a day", focus lands on the reply and the live region says it.
 * 4. Reopening the card shows the same reply and no button; photo mode hides it with the plaque.
 * 5. What is in storage is untrusted: rubbish there is no wish, and the button is back.
 * 6. With the clock a day on, the button is back, and the next wish keeps the browser's seed.
 * 7. On a 390 px phone the card fits with the button and with the reply; there the reply takes the
 *    day's fact's room, and a desktop shows both.
 *
 * Reads the DEV position probe (__nervixPlayer) and this feature's own localStorage key only.
 */
/** Open paving east of the basin, inside the fountain's reach (e2e/landmark-plaques.spec.ts). */
const BESIDE_FOUNTAIN = { x: 6, z: 0.5 };
const REACH_M = 0.7;
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 720 };
const DAY_MS = 86_400_000;

const card = (page: Page) => page.getByTestId("plaque-card");
const wishButton = (page: Page) => card(page).getByRole("button", { name: WISH_COPY.button, exact: true });
const reply = (page: Page) => card(page).getByTestId("wish-reply");
const kept = (page: Page) => card(page).getByTestId("wish-kept");
const storedRaw = (page: Page) => page.evaluate((key) => window.localStorage.getItem(key), WISH_STORAGE_KEY);
const storeRaw = (page: Page, raw: string) => page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [WISH_STORAGE_KEY, raw] as const);
const replyText = async (page: Page) => ((await reply(page).textContent()) ?? "").trim();

async function storedRecord(page: Page): Promise<WishRecord> {
  const record = parseWishRecord(await storedRaw(page));
  if (!record) throw new Error("no valid wish record in storage");
  return record;
}

/** Closes the card and reads the plaque again: the card remounts and reads storage and the date afresh. */
async function reopen(page: Page) {
  await page.keyboard.press("Escape");
  await expect(card(page)).toHaveCount(0);
  await page.keyboard.press("f");
  await expect(card(page)).toBeVisible();
}

async function expectFits(page: Page, what: string, target: Locator) {
  const r = await target.boundingBox();
  if (!r) throw new Error(`no box for ${what}`);
  expect(r.x, `${what}: inside the left edge`).toBeGreaterThanOrEqual(0);
  expect(r.x + r.width, `${what}: inside the right edge`).toBeLessThanOrEqual(PHONE.width);
  expect(r.y, `${what}: inside the top edge`).toBeGreaterThanOrEqual(0);
  expect(r.y + r.height, `${what}: inside the bottom edge`).toBeLessThanOrEqual(PHONE.height);
}

/** At 390 px: the card and `inside` sit on the screen, the card's text wraps and nothing is cut or scrolls sideways. */
async function expectPhoneFit(page: Page, what: string, inside: Locator) {
  await page.setViewportSize(PHONE);
  await nextFrame(page);
  await expectFits(page, `card with ${what}`, card(page));
  await expectFits(page, what, inside);
  const overflow = await card(page).evaluate((el) => ({
    wide: el.scrollWidth - el.clientWidth,
    cut: el.scrollHeight - el.clientHeight,
    page: document.documentElement.scrollWidth - window.innerWidth,
  }));
  expect(overflow, `${what}: nothing overflows`).toEqual({ wide: 0, cut: 0, page: 0 });
  await page.setViewportSize(DESKTOP);
  await nextFrame(page);
}

test("a new visitor makes a wish at the fountain: one reply a day, the same on reopening, and a new wish the day after", async ({ page }) => {
  test.setTimeout(180_000);
  await signUpThroughGate(page, "wish");
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  await worldReady(page);
  const L = await layout(page);

  await test.step("nothing on arrival: no button, no reply, nothing stored", async () => {
    await freshPose(page);
    await expect(page.getByRole("button", { name: WISH_COPY.button })).toHaveCount(0);
    await expect(page.getByTestId("fountain-wish")).toHaveCount(0);
    await expect(page.getByText(WISH_COPY.kept)).toHaveCount(0);
    expect(await storedRaw(page)).toBeNull();
  });

  await test.step("the fountain's plaque card carries the button, and reading alone stores nothing", async () => {
    await walkRoute(page, BESIDE_FOUNTAIN.x, BESIDE_FOUNTAIN.z, REACH_M, L);
    await expect(page.getByTestId("landmark-prompt")).toContainText("The Fountain");
    await expect(wishButton(page)).toHaveCount(0);
    await page.keyboard.press("f");
    await expect(card(page)).toHaveAttribute("data-landmark", "fountain");
    await expect(wishButton(page)).toBeVisible();
    await expect(reply(page)).toHaveCount(0);
    await expect(kept(page)).toHaveCount(0);
    expect(await storedRaw(page)).toBeNull();
    await expectPhoneFit(page, "the wish button", wishButton(page));
  });

  const before = new Date();
  let first = "";
  let seed = -1;

  await test.step("wishing shows the reply the seed and the day pick, and the button gives way to the day's rule", async () => {
    const seqBefore = Number(await page.getByTestId("live-region").getAttribute("data-seq"));
    await wishButton(page).focus();
    await page.keyboard.press("Enter");
    await expect(reply(page)).toBeVisible();
    first = await replyText(page);
    expect(WISH_REPLIES, "a reply from the written list").toContain(first);

    const record = await storedRecord(page);
    seed = record.seed;
    expect([wishDayKey(before), wishDayKey(new Date())], "today's date is stored").toContain(record.day);
    expect(first, "the reply the stored seed and day pick").toBe(wishReply(record));

    await expect(wishButton(page)).toHaveCount(0);
    await expect(kept(page)).toHaveText(WISH_COPY.kept);
    await expect(reply(page), "focus moves to the reply when the button goes").toBeFocused();
    await expect(page.getByTestId("live-region")).toHaveText(wishAnnouncement(first));
    await expect(page.getByTestId("live-region")).toHaveAttribute("data-seq", String(seqBefore + 1));
    await expect(card(page), "the card stays open").toBeVisible();
    expect(await placeOf(page)).toBe("plaza");
    await expectPhoneFit(page, "the reply", kept(page));
    // Only an upright phone gives the day's fact up to the reply (ui/LandmarkPlaque.css); a desktop keeps both.
    await expect(card(page).getByTestId("plaque-trivia"), "the fact stays beside the reply on a desktop").toBeVisible();
  });

  await test.step("reopening the card shows the same reply and no button", async () => {
    const raw = await storedRaw(page);
    await reopen(page);
    await expect(reply(page)).toHaveText(first);
    await expect(kept(page)).toHaveText(WISH_COPY.kept);
    await expect(wishButton(page)).toHaveCount(0);
    await expect(card(page).getByRole("heading", { name: "The Fountain" }), "an opened card starts at its heading").toBeFocused();
    expect(await storedRaw(page), "reading it again writes nothing").toBe(raw);
  });

  await test.step("photo mode hides the wish with the plaque", async () => {
    await page.keyboard.press("p");
    await expect(page.locator(".app")).toHaveClass(/is-postcard/);
    await expect(card(page)).toHaveCount(0);
    // The live region still holds the announcement; the reply itself is gone from the screen.
    await expect(page.getByTestId("fountain-wish")).toHaveCount(0);
    await expect(page.getByTestId("wish-reply")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.locator(".app")).not.toHaveClass(/is-postcard/);
    await page.keyboard.press("f");
    await expect(reply(page)).toHaveText(first);
  });

  await test.step("rubbish in storage is no wish: the button is back, and the true record brings the reply back", async () => {
    const raw = (await storedRaw(page)) ?? "";
    await storeRaw(page, '{"seed":"x","day":"today","reply":"You are owed a wish."}');
    await reopen(page);
    await expect(wishButton(page)).toBeVisible();
    await expect(reply(page)).toHaveCount(0);
    await expect(card(page)).not.toContainText("owed");
    await storeRaw(page, raw);
    await reopen(page);
    await expect(reply(page)).toHaveText(first);
    await expect(wishButton(page)).toHaveCount(0);
  });

  await test.step("a day on, the button is back, and the new wish keeps the browser's seed", async () => {
    const tomorrow = new Date(Date.now() + DAY_MS);
    await page.clock.setFixedTime(tomorrow);
    await reopen(page);
    await expect(wishButton(page)).toBeVisible();
    await expect(reply(page)).toHaveCount(0);
    await expect(kept(page)).toHaveCount(0);

    await wishButton(page).click();
    await expect(reply(page)).toBeVisible();
    const record = await storedRecord(page);
    expect(record).toEqual({ seed, day: wishDayKey(tomorrow) });
    const second = await replyText(page);
    expect(second).toBe(wishReply(record));
    expect(WISH_REPLIES).toContain(second);
    await expect(wishButton(page)).toHaveCount(0);
    await expect(kept(page)).toHaveText(WISH_COPY.kept);
    await expect(page.getByTestId("live-region")).toHaveText(wishAnnouncement(second));
  });
});
