import { test, expect, type Page } from "@playwright/test";
import { freshPose, worldReady } from "./helpers/frames";
import { signUpThroughGate } from "./helpers/newVisitor";
import { layout, walkRoute } from "./helpers/sliceWalk";
import { expectSpawned } from "./helpers/spawn";
import { faceYaw } from "./helpers/walk";
import type { TownGuideProbeState } from "../src/scene/TownGuide";
import { TOWN_GUIDE } from "../src/scene/plazaWalkers";
import { GUIDE_ENTER_M, GUIDE_EXIT_M, GUIDE_GREETINGS, GUIDE_NAME, GUIDE_TIPS, QUEST_TIPS } from "../src/world/townGuide";
import { LANDMARKS } from "../src/world/landmarks";
import { RIDDLE_ANSWER_LABEL, RIDDLE_LABEL, riddleFor } from "../src/world/landmarkTrivia";

/**
 * The town guide: a figure on the arrival street who gives a written tip to the player that walks
 * up. A brand-new visitor signs up through the gate (no fixture session), and:
 *
 * 1. The first untouched frame rule (AGENTS.md): with no input after entering, the guide is behind
 *    the camera, no card or bubble shows and nothing is read out.
 * 2. Walking up brings the greeting over the guide and the tip about the visitor's own next quest
 *    step on the card, and the polite live region reads both.
 * 3. E and the card's button each bring the next tip, each read out once.
 * 4. The card offers the riddle of the day; its answer stays folded until asked for, and asking
 *    neither reads anything out nor moves the tips on.
 * 5. At 390 px wide the card stays inside the screen; on a phone on its side the riddle folds away.
 * 6. Walking away puts the card away; walking up again brings the next tip and the other greeting.
 *
 * Reads DEV probes and never changes game state: __nervixPlayer (walking), __nervixScene (where the
 * figure is against the camera) and __nervixTownGuide (scene/TownGuide.tsx). The model's own rules
 * are unit-tested in src/world/townGuide.test.ts, the spot in src/scene/townGuideSpot.test.ts.
 */

// The guide is drawn on the GPU tier only, like the pedestrians (TownGuide.tsx); the SwiftShader run has none.
test.skip(() => process.env.PW_GL !== "metal", "the town guide exists only on the GPU tier: run with PW_GL=metal");

const CARD = '[data-testid="town-guide-card"]';
const TIP = '[data-testid="town-guide-tip"]';
const BUBBLE = '[data-testid="town-guide-bubble"]';
const RIDDLE = '[data-testid="town-guide-riddle"]';
const DAY_MS = 86_400_000;
const [GUIDE_X, GUIDE_Z] = TOWN_GUIDE.path[0];
/** Stop within this of the guide (m): a conversational distance, inside the guide's reach. */
const APPROACH_M = GUIDE_ENTER_M - 0.8;
/** The kits and the figure's GLB load after the square is drawn. */
const FIGURE_WAIT_MS = 60_000;
/** How long the untouched arrival is watched. */
const ARRIVAL_WATCH_MS = 1_500;
/** The guide steps at 10 Hz; headroom for a slow frame. */
const STEP_WAIT_MS = 10_000;
const PHONE = { width: 390, height: 844 };
/** A phone on its side: no room for the riddle under the name chip (ui/TownGuideCard.css). */
const LANDSCAPE = { width: 844, height: 390 };
const TEST_TIMEOUT_MS = 240_000;

const plain = (text: string) => text.replaceAll("`", "");
const probe = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nervixTownGuide?: TownGuideProbeState }).__nervixTownGuide ?? null);

/** Where the guide's figure is in the camera's own axes: `ahead` is negative behind the camera. */
const figureInCamera = (page: Page) =>
  page.evaluate(() => {
    type Vec = { x: number; y: number; z: number; clone(): Vec; applyMatrix4(m: unknown): Vec };
    type Node = { position: Vec; getObjectByName(name: string): Node | undefined };
    const hook = (window as unknown as { __nervixScene?: { scene: Node; camera: { matrixWorldInverse: unknown } } }).__nervixScene;
    const figure = hook?.scene.getObjectByName("pedestrian_town_guide");
    if (!hook || !figure) return null;
    const inCamera = figure.position.clone().applyMatrix4(hook.camera.matrixWorldInverse);
    // A three.js camera looks down its own -z.
    return { x: figure.position.x, z: figure.position.z, ahead: -inCamera.z };
  });

/** Everything the live region goes on to say, in order (it re-renders on every announcement). */
async function recordAnnouncements(page: Page) {
  await page.evaluate(() => {
    const region = document.querySelector('[data-testid="live-region"]');
    if (!region) throw new Error("no live region on the page");
    const said: string[] = [];
    (window as unknown as { __guideSaid?: string[] }).__guideSaid = said;
    new MutationObserver(() => said.push(region.textContent?.trim() ?? "")).observe(region, { attributes: true, attributeFilter: ["data-seq"] });
  });
}

const guideAnnouncements = async (page: Page) =>
  (await page.evaluate(() => (window as unknown as { __guideSaid?: string[] }).__guideSaid ?? [])).filter((text) => text.startsWith(`${GUIDE_NAME}: `));

async function walkToGuide(page: Page) {
  const plaza = (await layout(page)).plaza;
  await walkRoute(page, GUIDE_X, GUIDE_Z, APPROACH_M, plaza?.obstacles ?? []);
  await expect.poll(async () => (await probe(page))?.talking, { timeout: STEP_WAIT_MS }).toBe(true);
}

async function expectTip(page: Page, tip: { id: string; text: string }) {
  await expect(page.locator(CARD)).toHaveAttribute("data-tip", tip.id, { timeout: STEP_WAIT_MS });
  await expect(page.locator(TIP)).toHaveText(plain(tip.text));
}

test("the town guide is out of the arrival frame, gives a tip when walked up to, and the next for E or the button", async ({ page }) => {
  test.setTimeout(TEST_TIMEOUT_MS);
  await signUpThroughGate(page, "townguide");
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  await worldReady(page);
  await recordAnnouncements(page);
  const spawn = await freshPose(page);

  await test.step("on the untouched arrival the guide is behind the camera and says nothing", async () => {
    await expect.poll(() => figureInCamera(page), { timeout: FIGURE_WAIT_MS, message: "the guide's figure never appeared" }).not.toBeNull();
    const figure = (await figureInCamera(page))!;
    expect({ x: figure.x, z: figure.z }, "the figure stands on the guide's spot").toEqual({ x: GUIDE_X, z: GUIDE_Z });
    expect(figure.ahead, "behind the arrival camera, so not in the first frame").toBeLessThan(-1);

    await page.waitForTimeout(ARRIVAL_WATCH_MS);
    await expect(page.locator(CARD)).toHaveCount(0);
    await expect(page.locator(BUBBLE)).toHaveCount(0);
    const state = (await probe(page))!;
    expect(state).toMatchObject({ talking: false, told: 0 });
    expect(state.distance, "the spawn is out of the guide's reach").toBeGreaterThan(GUIDE_EXIT_M);
    expect(await guideAnnouncements(page), "nothing is read out before the player walks up").toEqual([]);
    const still = await freshPose(page);
    expect({ x: still.x, z: still.z }, "the arrival was watched with no input").toEqual({ x: spawn.x, z: spawn.z });
  });

  await test.step("walking up brings the greeting and the tip about the visitor's next quest step", async () => {
    await walkToGuide(page);
    // A new visitor's quest waits on the fountain.
    await expectTip(page, QUEST_TIPS.fountain);
    expect(await guideAnnouncements(page)).toEqual([`${GUIDE_NAME}: ${GUIDE_GREETINGS[0]} ${plain(QUEST_TIPS.fountain.text)}`]);
    // Turn to the guide, so the bubble over their head is in view.
    const here = await freshPose(page);
    await faceYaw(page, Math.atan2(-(GUIDE_X - here.x), -(GUIDE_Z - here.z)));
    await expect(page.locator(BUBBLE)).toHaveText(`${GUIDE_NAME} ${GUIDE_GREETINGS[0]}`);
    await expect(page.locator(BUBBLE)).toBeInViewport();
    await expect(page.locator(BUBBLE)).toHaveCount(1);
  });

  await test.step("E brings the next tip, and so does the card's button; each is read out once", async () => {
    await page.keyboard.press("e");
    await expectTip(page, GUIDE_TIPS[0]);
    await expect(page.locator(`${TIP} kbd`).first()).toHaveText("G");
    await page.getByTestId("town-guide-next").click();
    await expectTip(page, GUIDE_TIPS[1]);
    expect(await guideAnnouncements(page)).toEqual([
      `${GUIDE_NAME}: ${GUIDE_GREETINGS[0]} ${plain(QUEST_TIPS.fountain.text)}`,
      `${GUIDE_NAME}: ${plain(GUIDE_TIPS[0].text)}`,
      `${GUIDE_NAME}: ${plain(GUIDE_TIPS[1].text)}`,
    ]);
    expect((await probe(page))!.told).toBe(3);
  });

  await test.step("the card offers the riddle of the day, its answer folded away until asked for", async () => {
    const riddle = page.locator(RIDDLE);
    await expect(riddle).toBeVisible();
    await expect(riddle).toHaveAttribute("role", "note");
    const day = await page.evaluate((ms) => Math.floor(Date.now() / ms), DAY_MS);
    // The card read the day when the guide began talking: today, or yesterday if midnight has passed since.
    const candidates = [riddleFor(LANDMARKS, day), riddleFor(LANDMARKS, day - 1)];
    const id = await riddle.getAttribute("data-landmark");
    const expected = candidates.find((r) => r?.id === id);
    expect(expected, `the riddle of the day, not ${id}`).toBeTruthy();
    await expect(riddle.locator("p")).toHaveText(`${RIDDLE_LABEL}: ${expected!.text}`);
    const answer = page.getByTestId("town-guide-riddle-answer");
    await expect(answer).toBeHidden();
    await riddle.getByText(RIDDLE_ANSWER_LABEL, { exact: true }).click();
    await expect(answer).toBeVisible();
    await expect(answer).toHaveText(expected!.answer);
    expect(await guideAnnouncements(page), "the riddle is not read out over the tips").toHaveLength(3);
    expect((await probe(page))!.told, "asking for the answer is not asking for a tip").toBe(3);
  });

  await test.step("at 390 px wide the card and its button stay inside the screen; on its side the riddle folds away", async () => {
    const desktop = page.viewportSize()!;
    await page.setViewportSize(PHONE);
    await expect(page.locator(CARD)).toBeVisible();
    for (const selector of [CARD, TIP, RIDDLE, '[data-testid="town-guide-next"]']) {
      const box = (await page.locator(selector).boundingBox())!;
      expect(box.x, `${selector} left edge`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${selector} right edge`).toBeLessThanOrEqual(PHONE.width);
      expect(box.y + box.height, `${selector} bottom edge`).toBeLessThanOrEqual(PHONE.height);
    }
    const overflow = await page.evaluate((selector) => {
      const card = document.querySelector<HTMLElement>(selector)!;
      return { card: card.scrollWidth - card.clientWidth, page: document.documentElement.scrollWidth - window.innerWidth };
    }, CARD);
    expect(overflow, "nothing spills sideways").toEqual({ card: 0, page: 0 });
    await expect(page.locator(RIDDLE), "an upright phone has room for the riddle").toBeVisible();
    await page.setViewportSize(LANDSCAPE);
    await expect(page.locator(CARD)).toBeVisible();
    await expect(page.locator(TIP)).toBeVisible();
    await expect(page.locator(RIDDLE), "a phone on its side folds the riddle away").toBeHidden();
    await page.setViewportSize(desktop);
    await expect(page.locator(RIDDLE), "and a desktop has it back").toBeVisible();
  });

  await test.step("walking away puts the card away; walking up again brings the next tip and the other greeting", async () => {
    const plaza = (await layout(page)).plaza;
    await walkRoute(page, spawn.x, spawn.z, 1.2, plaza?.obstacles ?? []);
    await expect(page.locator(CARD)).toHaveCount(0, { timeout: STEP_WAIT_MS });
    await expect(page.locator(BUBBLE)).toHaveCount(0);
    expect((await probe(page))!.talking).toBe(false);

    await walkToGuide(page);
    await expectTip(page, GUIDE_TIPS[2]);
    const said = await guideAnnouncements(page);
    expect(said).toHaveLength(4);
    expect(said[3]).toBe(`${GUIDE_NAME}: ${GUIDE_GREETINGS[1]} ${plain(GUIDE_TIPS[2].text)}`);
  });
});
