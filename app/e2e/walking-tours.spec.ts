import { test, expect, type Locator, type Page } from "@playwright/test";
import { worldReady } from "./helpers/frames";
import { signUpThroughGate, walkOffSpawn } from "./helpers/newVisitor";
import { expectSpawned } from "./helpers/spawn";
import { layout, player, walkRoute } from "./helpers/walk";
import { LANDMARKS } from "../src/world/landmarks";
import { WALKING_TOURS } from "../src/world/walkingTourLeaflets";

/**
 * Walking tours, through the ordinary UI by a brand-new visitor (no fixture session).
 *
 * 1. On arrival there is no tour card; the map lists three walks, and none can start before the
 *    player has moved (the first untouched frame rule, AGENTS.md).
 * 2. After a few steps the shortest walk is started from the map, which stays open. The card
 *    names the first stop; the map and the compass strip mark it.
 * 3. Each stop is walked to: its passage opens in the card and is announced once; "Next stop" or
 *    simply walking on continues; the walk-on line names the compass direction of the next stop.
 * 4. The last stop shows the closing line and the walk is recorded: in the browser under the
 *    player's own key, in the map's list and in the Journal's tally.
 * 5. A reload keeps the record. Then, at a phone's width: the card fits, Esc ends a walk only
 *    while the card has focus, and photo mode takes the card away without holding Esc.
 */
const KEY_PREFIX = "nervix.walks.v1:";
/** Open paving within reach of each landmark (the same points as world/walkingTours.test.ts). */
const STAND: Record<string, { x: number; z: number; reach: number }> = {
  fountain: { x: 6, z: 0.5, reach: 0.7 },
  cafe: { x: 3.6, z: 4.9, reach: 0.6 },
  arcade: { x: -15, z: 6.2, reach: 0.7 },
  "street-arch": { x: -41.4, z: 0, reach: 0.5 },
};
const WINDS = "(north|north-east|east|south-east|south|south-west|west|north-west)";
const nameOf = (id: string) => LANDMARKS.find((l) => l.id === id)!.name;
const inSentence = (id: string) => nameOf(id).replace(/^The /, "the ");

const card = (page: Page) => page.getByTestId("tour-card");
const mapOf = (page: Page) => page.getByTestId("town-map");
const walkRow = (page: Page, id: string) => mapOf(page).locator(`[data-testid="town-map-walk"][data-tour="${id}"]`);
const strip = (page: Page) => page.getByTestId("compass-strip");
const kept = (page: Page) =>
  page.evaluate((prefix) => Object.keys(localStorage).filter((k) => k.startsWith(prefix)).map((k) => localStorage.getItem(k) ?? ""), KEY_PREFIX);

async function arrive(page: Page) {
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  await expect(page.getByTestId("arrival-loading")).toHaveCount(0, { timeout: 60_000 });
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
  await worldReady(page);
}

async function openMap(page: Page) {
  await page.keyboard.press("m");
  await expect(mapOf(page)).toBeVisible();
  await expect(mapOf(page).getByRole("heading", { name: "Walks", level: 3 })).toBeVisible();
  return mapOf(page);
}

async function closeMap(page: Page) {
  await mapOf(page).getByRole("heading", { name: "Town map", level: 2 }).focus();
  await page.keyboard.press("Escape");
  await expect(mapOf(page)).toHaveCount(0);
}

/** Everything the polite live region has said since this was called. */
async function recordAnnouncements(page: Page) {
  await page.evaluate(() => {
    const region = document.querySelector('[data-testid="live-region"]')!;
    const said: string[] = [];
    (window as unknown as { __said: string[] }).__said = said;
    new MutationObserver(() => said.push(region.textContent ?? "")).observe(region, { childList: true, subtree: true, characterData: true });
  });
  return () => page.evaluate(() => (window as unknown as { __said: string[] }).__said);
}

async function walksTaken(page: Page) {
  const menu = page.getByTestId("side-menu");
  if ((await menu.getAttribute("aria-expanded")) === "false") await menu.click();
  await page.getByRole("button", { name: "Journal", exact: true }).click();
  const panel = page.getByTestId("journal");
  await expect(panel.getByTestId("tally")).toBeVisible();
  const value = (await panel.getByTestId("tally-walks-value").textContent()) ?? "";
  await expect(panel.getByTestId("tally-walks")).toContainText("Walks taken");
  await expect(panel.getByTestId("tally-line"), "the tally's own five lines are as they were").toHaveCount(5);
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  return value;
}

/** Where the card is, and whether it or the page spills sideways. */
const measure = (target: Locator) =>
  target.evaluate((root) => {
    const box = root.getBoundingClientRect();
    const scroller = document.scrollingElement ?? document.documentElement;
    return {
      inViewport: box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight,
      cardOverflowX: root.scrollWidth - root.clientWidth,
      pageOverflowX: scroller.scrollWidth - window.innerWidth,
    };
  });

test("a new visitor walks the shortest tour from the map: every stop is read, the walk is recorded and a reload keeps it", async ({ page }) => {
  test.setTimeout(420_000);
  await signUpThroughGate(page, "walks");
  await arrive(page);
  const L = await layout(page);

  await test.step("on arrival: no card, three walks listed, and none can start before the player has moved", async () => {
    await expect(card(page)).toHaveCount(0);
    const map = await openMap(page);
    const rows = map.getByTestId("town-map-walk");
    await expect(rows).toHaveCount(WALKING_TOURS.length);
    for (const [i, tour] of WALKING_TOURS.entries()) {
      await expect(rows.nth(i)).toContainText(tour.title);
      await expect(rows.nth(i)).toContainText(`${tour.stops.length} stops`);
      await expect(rows.nth(i)).toContainText(tour.blurb);
      await expect(rows.nth(i).getByRole("button", { name: `Start: ${tour.title}`, exact: true })).toHaveAttribute("aria-disabled", "true");
    }
    await expect(map.getByTestId("town-map-walks-wait")).toBeVisible();
    // Still focusable, so a keyboard finds it and hears why it waits; pressing it does nothing.
    await rows.first().getByTestId("town-map-walk-start").focus();
    await page.keyboard.press("Enter");
    await expect(card(page), "a press before the first step starts nothing").toHaveCount(0);
    await closeMap(page);
    expect(await kept(page)).toEqual([]);
  });

  // The shortest walk: the fewest stops, and the first of those.
  const fewest = Math.min(...WALKING_TOURS.map((t) => t.stops.length));
  const tour = WALKING_TOURS.find((t) => t.stops.length === fewest)!;
  const stops = tour.stops.map((s) => s.landmark);
  const said = await recordAnnouncements(page);

  await test.step("after a few steps the walk starts from the map, which stays open; the map and the strip mark the first stop", async () => {
    await walkOffSpawn(page);
    const map = await openMap(page);
    await expect(map.getByTestId("town-map-walks-wait")).toHaveCount(0);
    const start = walkRow(page, tour.id).getByRole("button", { name: `Start: ${tour.title}`, exact: true });
    await expect(start).toHaveAttribute("aria-disabled", "false");
    await start.focus();
    await page.keyboard.press("Enter");

    await expect(card(page)).toBeVisible();
    await expect(map, "starting closes nothing").toBeVisible();
    await expect(card(page)).toHaveAttribute("data-tour", tour.id);
    await expect(card(page)).toHaveAttribute("data-phase", "walking");
    await expect(card(page).getByTestId("tour-count")).toHaveText(`Stop 1 of ${stops.length} · ${tour.title}`);
    await expect(card(page).getByRole("heading", { level: 2 })).toHaveText(nameOf(stops[0]));
    await expect(card(page).getByTestId("tour-direction")).toContainText(`Make your way to ${inSentence(stops[0])}.`);
    await expect(card(page).getByTestId("tour-distance")).toHaveText(new RegExp(`^\\d+ m ${WINDS}$`));
    await expect(card(page).getByTestId("tour-passage")).toHaveCount(0);

    await expect(walkRow(page, tour.id)).toHaveAttribute("data-active", "true");
    await expect(walkRow(page, tour.id).getByRole("button", { name: `End walk: ${tour.title}`, exact: true })).toBeVisible();
    const marked = map.locator('[data-testid="town-map-marker"][data-tour-stop="true"]');
    await expect(marked).toHaveCount(1);
    await expect(marked).toHaveAttribute("data-landmark", stops[0]);
    await expect(marked.locator(".townmap__ring--tour")).toHaveCount(1);
    await expect(map.getByTestId("town-map-tour-stop")).toContainText(nameOf(stops[0]));
    // The quest's own place keeps its own ring, whether or not it is the same landmark.
    const quest = map.locator('[data-testid="town-map-marker"][data-destination="true"]');
    await expect(quest.locator(".townmap__ring:not(.townmap__ring--tour)")).toHaveCount(1);
    await closeMap(page);
    await expect(card(page), "closing the map leaves the walk under way").toBeVisible();
    await expect(strip(page)).toHaveAttribute("data-tour-stop", stops[0]);
  });

  for (const [i, id] of stops.entries()) {
    const last = i === stops.length - 1;
    await test.step(`stop ${i + 1}: ${nameOf(id)}`, async () => {
      const at = STAND[id];
      await walkRoute(page, at.x, at.z, at.reach, L);
      await expect(card(page)).toHaveAttribute("data-stop", id);
      await expect(card(page)).toHaveAttribute("data-phase", last ? "finished" : "reading");
      await expect(card(page).getByTestId("tour-count")).toHaveText(`Stop ${i + 1} of ${stops.length} · ${tour.title}`);
      await expect(card(page).getByTestId("tour-passage")).toHaveText(tour.stops[i].passage);
      await expect(page.getByTestId("live-region")).toContainText(tour.stops[i].passage);
      await expect(card(page), "focus is not taken from a walking player").not.toBeFocused();
      if (last) return;

      const next = stops[i + 1];
      const [before, after] = tour.stops[i].walkOn!.replace("{next}", inSentence(next)).split("{wind}");
      const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      await expect(card(page).getByTestId("tour-direction"), "the compass word is filled in").toHaveText(new RegExp(`^${escape(before)}${WINDS}${escape(after)}`));
      await expect(card(page).getByTestId("tour-distance")).toHaveText(new RegExp(`^(here|\\d+ m ${WINDS})$`));
      await expect(strip(page), "the strip now marks the stop to walk on to").toHaveAttribute("data-tour-stop", next);
      // The first and third stops go on by the button; the second by simply walking on.
      if (i % 2 === 0) {
        await card(page).getByRole("button", { name: "Next stop", exact: true }).click();
        await expect(card(page)).toHaveAttribute("data-phase", "walking");
        await expect(card(page)).toHaveAttribute("data-stop", next);
        await expect(card(page).getByTestId("tour-passage")).toHaveCount(0);
        await expect(card(page).getByTestId("tour-count")).toHaveText(`Stop ${i + 2} of ${stops.length} · ${tour.title}`);
      }
    });
  }

  await test.step("the tour's stops were each announced once", async () => {
    const heard = await said();
    for (const stop of tour.stops) expect(heard.filter((text) => text.includes(stop.passage)), stop.landmark).toHaveLength(1);
  });

  await test.step("the last stop closes the tour and records it", async () => {
    await expect(card(page).getByTestId("tour-closing")).toHaveText(tour.closing);
    await expect(page.getByTestId("live-region")).toContainText(tour.closing);
    await expect(card(page).getByTestId("tour-direction")).toHaveCount(0);
    await expect(strip(page)).not.toHaveAttribute("data-tour-stop", /.+/);
    await expect.poll(() => kept(page)).toEqual([JSON.stringify({ walked: [tour.id] })]);
    await card(page).getByRole("button", { name: "Close", exact: true }).click();
    await expect(card(page)).toHaveCount(0);

    await openMap(page);
    await expect(walkRow(page, tour.id)).toHaveAttribute("data-walked", "true");
    await expect(walkRow(page, tour.id).getByTestId("town-map-walk-done")).toHaveText("Walked");
    await expect(mapOf(page).locator('[data-testid="town-map-walk"][data-walked="true"]')).toHaveCount(1);
    await closeMap(page);
    expect(await walksTaken(page)).toBe(`1 of ${WALKING_TOURS.length}`);
  });

  await test.step("a reload keeps the record, and shows nothing of a tour on arrival", async () => {
    await page.reload();
    await arrive(page);
    await expect(card(page)).toHaveCount(0);
    await walkOffSpawn(page);
    await expect(card(page)).toHaveCount(0);
    expect(await walksTaken(page)).toBe(`1 of ${WALKING_TOURS.length}`);
    await openMap(page);
    await expect(walkRow(page, tour.id)).toHaveAttribute("data-walked", "true");
    await expect(walkRow(page, tour.id).getByRole("button", { name: `Walk again: ${tour.title}`, exact: true })).toBeVisible();
    await closeMap(page);
  });

  // A walk that begins on the arrival star: two steps off the spawn the player is already at its first stop.
  const fromStar = WALKING_TOURS.find((t) => t.stops[0].landmark === "compass-rose")!;
  const startFromStar = async () => {
    await openMap(page);
    await walkRow(page, fromStar.id).getByTestId("town-map-walk-start").click();
    await closeMap(page);
    await expect(card(page)).toHaveAttribute("data-phase", "reading");
    await expect(card(page).getByTestId("tour-passage")).toHaveText(fromStar.stops[0].passage);
  };

  await test.step("at a phone's width the card fits; Esc ends the walk only while the card has focus", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startFromStar();
    expect(await measure(card(page))).toEqual({ inViewport: true, cardOverflowX: 0, pageOverflowX: 0 });
    await page.keyboard.press("Escape");
    await expect(card(page), "Esc elsewhere leaves the walk alone").toBeVisible();
    await card(page).getByRole("button", { name: "End walk", exact: true }).focus();
    await page.keyboard.press("Escape");
    await expect(card(page)).toHaveCount(0);
    expect(await kept(page), "a walk that was ended is not recorded").toEqual([JSON.stringify({ walked: [tour.id] })]);
    await page.setViewportSize({ width: 1280, height: 720 });
  });

  await test.step("photo mode takes the card away without holding Esc, and the walk is still there after", async () => {
    await startFromStar();
    expect(await measure(card(page))).toEqual({ inViewport: true, cardOverflowX: 0, pageOverflowX: 0 });
    await card(page).getByRole("button", { name: "End walk", exact: true }).focus();
    await page.keyboard.press("p");
    await expect(page.getByTestId("postcard")).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("postcard"), "one Esc leaves photo mode: the hidden card held none").toHaveCount(0);
    await expect(card(page)).toBeVisible();
    await expect(card(page)).toHaveAttribute("data-tour", fromStar.id);
    await card(page).getByRole("button", { name: "End walk", exact: true }).click();
    await expect(card(page)).toHaveCount(0);
  });
});
