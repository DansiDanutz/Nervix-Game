import { test, expect, type Page } from "@playwright/test";
import { freshPose, worldReady } from "./helpers/frames";
import { signUpThroughGate } from "./helpers/newVisitor";
import { layout, walkRoute } from "./helpers/sliceWalk";
import { expectSpawned } from "./helpers/spawn";
import { faceYaw } from "./helpers/walk";
import type { TownsfolkProbeState } from "../src/scene/Pedestrians";
import { PLAZA_WALKERS } from "../src/scene/plazaWalkers";
import { BUBBLE_LIFETIME_S, ROLE_LABELS, TOWNSFOLK_LINES, TRIGGER_DISTANCE_M, roleOfHero } from "../src/world/townsfolkLines";

/**
 * W2 townsfolk voices: the ambient pedestrians on the arrival square say something when the player
 * walks up to them. A brand-new visitor signs up through the gate (no fixture session), and:
 *
 * 1. The first untouched frame rule (AGENTS.md): with no input after entering, no bubble shows and
 *    nothing is read out, even while a street walker passes within the trigger distance of the spawn.
 * 2. Walking up to the pair by the casino steps brings a caption bubble over one of them: real DOM
 *    text, that walker's own line, the same line in the polite live region.
 * 3. The bubble goes after its lifetime, and no line is read out more than once per bubble.
 *
 * Reads two DEV probes and never changes game state: __nervixPlayer (walking) and __nervixTownsfolk
 * (scene/Pedestrians.tsx: who stands where, who is speaking). The model's own rules (hysteresis,
 * cooldown, leaving) are unit-tested in src/world/townsfolkLines.test.ts.
 */

// Pedestrians are drawn on the GPU tier only (Pedestrians.tsx); the SwiftShader run has none.
test.skip(() => process.env.PW_GL !== "metal", "townsfolk exist only on the GPU tier: run with PW_GL=metal");

const BUBBLE = '[data-testid="townsfolk-bubble"]';
/** The standing pair by the casino steps: a fixed place to walk to. */
const PAIR_IDS: readonly string[] = PLAZA_WALKERS.filter((w) => w.speed === 0).map((w) => w.id);
/** Stop within this of the middle of the pair (m): a conversational distance, inside the trigger distance of both. */
const APPROACH_M = 3.2;
/** The kits and five GLBs load after the square is drawn. */
const CAST_WAIT_MS = 60_000;
/** A street walker comes back past the spawn about every 12 s; three laps of headroom on a busy machine. */
const PASS_WAIT_MS = 40_000;
/** How long the untouched arrival is watched after a walker was in earshot. */
const ARRIVAL_WATCH_MS = 1_500;
/** Bubbles that may be showing or queued when the player reaches the pair (the street walkers speak on the way). */
const QUEUE_AHEAD = 4;
/** Slack on top of a lifetime for a slow frame or a slow poll: an upper bound, not a pace. */
const SLACK_MS = 10_000;
const LIFETIME_MS = BUBBLE_LIFETIME_S * 1000;
/** Sign-up, the cast loading, a walker's lap past the spawn, the walk and two bubble lifetimes, on a busy machine. */
const TEST_TIMEOUT_MS = 240_000;
/**
 * The largest scale a bubble is drawn at: SpeechBubble's distance factor (10) at its near distance
 * (6 m) under the scene camera's 55 degree field of view (labelPlacement.ts).
 */
const BUBBLE_SCALE_CAP = 10 / (2 * Math.tan((55 * Math.PI) / 360) * 6);
/** A caption never takes more than this share of the viewport's height. */
const MAX_BUBBLE_VIEWPORT_SHARE = 0.25;

const probe = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nervixTownsfolk?: TownsfolkProbeState }).__nervixTownsfolk ?? null);

/**
 * Waits for a bubble over one of `walkers` that is on screen, and returns it with the live region
 * as it reads on that same frame, so the two cannot be from different moments.
 */
async function captionFrom(page: Page, walkers: readonly string[], timeout: number) {
  const handle = await page.waitForFunction(
    ({ selector, ids }) => {
      const el = document.querySelector<HTMLElement>(selector);
      const walker = el?.getAttribute("data-walker") ?? null;
      if (!el || !walker || !ids.includes(walker)) return null;
      const box = el.getBoundingClientRect();
      const onScreen = box.width > 0 && box.height > 0 && box.right > 0 && box.bottom > 0 && box.left < window.innerWidth && box.top < window.innerHeight;
      if (!onScreen) return null;
      return {
        walker,
        text: el.textContent?.trim() ?? "",
        // Layout size, before the label's distance scale.
        width: el.offsetWidth,
        height: el.offsetHeight,
        // Drawn size over layout size: the label's distance scale on this frame.
        scale: box.width / el.offsetWidth,
        viewportHeight: window.innerHeight,
        bubbles: document.querySelectorAll(selector).length,
        live: document.querySelector('[data-testid="live-region"]')?.textContent?.trim() ?? "",
      };
    },
    { selector: BUBBLE, ids: [...walkers] },
    { polling: "raf", timeout },
  );
  const caption = await handle.jsonValue();
  if (!caption) throw new Error("the caption vanished while it was being read");
  return caption;
}

/** Everything the live region goes on to say, in order (it re-renders on every announcement). */
async function recordAnnouncements(page: Page) {
  await page.evaluate(() => {
    const region = document.querySelector('[data-testid="live-region"]');
    if (!region) throw new Error("no live region on the page");
    const said: string[] = [];
    (window as unknown as { __townsfolkSaid?: string[] }).__townsfolkSaid = said;
    new MutationObserver(() => said.push(region.textContent?.trim() ?? "")).observe(region, { attributes: true, attributeFilter: ["data-seq"] });
  });
}

const LINE_PREFIXES = Object.values(ROLE_LABELS).map((label) => `${label}: `);
const isTownsfolkLine = (text: string) => LINE_PREFIXES.some((prefix) => text.startsWith(prefix));
const townsfolkAnnouncements = async (page: Page) =>
  (await page.evaluate(() => (window as unknown as { __townsfolkSaid?: string[] }).__townsfolkSaid ?? [])).filter(isTownsfolkLine);

function linesOfWalker(id: string): { label: string; lines: string[] } {
  const role = roleOfHero(PLAZA_WALKERS.find((w) => w.id === id)?.hero ?? "");
  if (!role) throw new Error(`walker ${id} has no role`);
  return { label: ROLE_LABELS[role], lines: TOWNSFOLK_LINES.filter((l) => l.role === role).map((l) => l.text) };
}

test("townsfolk stay silent on arrival, speak when walked up to, and their caption goes after its lifetime", async ({ page }) => {
  test.setTimeout(TEST_TIMEOUT_MS);
  await signUpThroughGate(page, "townsfolk");
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  await worldReady(page);
  await recordAnnouncements(page);
  const spawn = await freshPose(page);

  await test.step("no bubble on the untouched arrival, even with a walker in earshot", async () => {
    await expect.poll(async () => (await probe(page))?.walkers.length ?? 0, { timeout: CAST_WAIT_MS, message: "the cast never appeared" }).toBe(PLAZA_WALKERS.length);
    await expect(page.locator(BUBBLE)).toHaveCount(0);
    // Read in the page, on the frame it happens: a walker is inside the trigger distance of the spawn.
    const handle = await page.waitForFunction(
      ({ triggerM, selector }) => {
        const t = (window as unknown as { __nervixTownsfolk?: TownsfolkProbeState }).__nervixTownsfolk;
        const near = t?.walkers.filter((w) => w.distance < triggerM) ?? [];
        if (!t || near.length === 0) return null;
        return { awake: t.awake, spoken: t.spoken, speaking: t.bubble !== null, near: near.map((w) => w.id), bubbles: document.querySelectorAll(selector).length };
      },
      { triggerM: TRIGGER_DISTANCE_M, selector: BUBBLE },
      { polling: "raf", timeout: PASS_WAIT_MS },
    );
    const inEarshot = await handle.jsonValue();
    expect(inEarshot, `walkers in earshot of the spawn: ${inEarshot?.near}`).toMatchObject({ awake: false, spoken: 0, speaking: false, bubbles: 0 });

    await page.waitForTimeout(ARRIVAL_WATCH_MS);
    await expect(page.locator(BUBBLE)).toHaveCount(0);
    const after = await probe(page);
    expect(after).toMatchObject({ awake: false, spoken: 0, bubble: null });
    expect(await townsfolkAnnouncements(page), "nothing is read out before the player moves").toEqual([]);
    const still = await freshPose(page);
    expect({ x: still.x, z: still.z }, "the arrival was watched with no input").toEqual({ x: spawn.x, z: spawn.z });
  });

  const spoke = await test.step("walking up to the pair by the casino steps brings a caption from one of them", async () => {
    const pair = (await probe(page))!.walkers.filter((w) => PAIR_IDS.includes(w.id));
    expect(pair.map((w) => w.id).sort(), "the standing pair is on the square").toEqual([...PAIR_IDS].sort());
    const at = { x: pair.reduce((sum, w) => sum + w.x, 0) / pair.length, z: pair.reduce((sum, w) => sum + w.z, 0) / pair.length };
    const plaza = (await layout(page)).plaza;
    await walkRoute(page, at.x, at.z, APPROACH_M, plaza?.obstacles ?? []);
    const state = (await probe(page))!;
    expect(state.awake).toBe(true);
    for (const w of state.walkers.filter((w) => PAIR_IDS.includes(w.id))) expect(w.distance, `${w.id} is in earshot`).toBeLessThan(TRIGGER_DISTANCE_M);

    // Turn to the pair, so "on screen" below is about the bubble and not about where the walk happened to end.
    const here = await freshPose(page);
    await faceYaw(page, Math.atan2(-(at.x - here.x), -(at.z - here.z)));

    // The street walkers may have spoken on the way: the pair speak once those bubbles have had their time.
    const caption = await captionFrom(page, PAIR_IDS, QUEUE_AHEAD * LIFETIME_MS + SLACK_MS);
    const { label, lines } = linesOfWalker(caption.walker);
    const line = lines.find((text) => caption.text === `${label} ${text}`);
    expect(line, `"${caption.text}" is one of the ${label}'s lines`).toBeTruthy();
    expect(caption.live, "the same line is in the polite live region").toBe(`${label}: ${line}`);
    expect(caption.bubbles, "one bubble at a time").toBe(1);
    expect(caption.width, `laid out as lines of words (${caption.width} x ${caption.height} px), not a column of letters`).toBeGreaterThan(caption.height);
    // Close range: the bubble is no larger than it would be at BUBBLE_NEAR_DISTANCE (labelPlacement's nearDistance).
    expect(caption.scale, `drawn at ${caption.scale.toFixed(2)}x`).toBeLessThanOrEqual(BUBBLE_SCALE_CAP * 1.01);
    expect(caption.height * caption.scale, "a caption is a note over a head, not a banner").toBeLessThan(caption.viewportHeight * MAX_BUBBLE_VIEWPORT_SHARE);
    await page.screenshot({ path: test.info().outputPath("caption-close-range.png") });
    return caption.walker;
  });

  await test.step("the caption goes after its lifetime, and each line was read out at most once", async () => {
    await expect(page.locator(`${BUBBLE}[data-walker="${spoke}"]`)).toHaveCount(0, { timeout: LIFETIME_MS + SLACK_MS });
    // Read the announcements first: the bubble count can only grow after it.
    const announced = await townsfolkAnnouncements(page);
    const end = (await probe(page))!;
    expect(end.bubble?.walkerId ?? null, `${spoke} has had its say`).not.toBe(spoke);
    expect(announced.length).toBeGreaterThan(0);
    expect(announced.length, `read out ${JSON.stringify(announced)} for ${end.spoken} bubbles`).toBeLessThanOrEqual(end.spoken);
    const known = new Set(TOWNSFOLK_LINES.map((l) => `${ROLE_LABELS[l.role]}: ${l.text}`));
    for (const text of announced) expect(known.has(text), `"${text}" is a townsfolk line`).toBe(true);
  });
});
