import { test, expect, type Locator, type Page } from "@playwright/test";
import { nextFrame, worldReady } from "./helpers/frames";
import { signUpThroughGate } from "./helpers/newVisitor";
import { expectSpawned } from "./helpers/spawn";
import { layout, walkRoute } from "./helpers/walk";
import { LANDMARKS } from "../src/world/landmarks";

/**
 * The traveller's tally, through the ordinary UI by a brand-new visitor (no fixture session).
 *
 * 1. On arrival the Journal's Tally section is all zeroes, nothing is kept in the browser yet and
 *    nothing is announced (the first untouched frame rule, AGENTS.md).
 * 2. Walking to the fountain and reading its plaque moves the lines: landmarks follow the journal,
 *    one plaque is read and no longer named as remaining, and the distance has grown.
 * 3. A saved postcard completes its line: the title shows, and is announced once in the journal's notice.
 * 4. A reload keeps it all, announcing nothing again; the server was never told.
 * 5. What the browser hands back is checked: a tampered record reads as an empty tally.
 * 6. Two tabs of one account merge what they count: a plaque read in one and a postcard saved in the
 *    other are both kept, in storage and in both panels.
 */
const BESIDE_FOUNTAIN = { x: 6, z: 0.5 }; // open paving east of the basin (as in landmark-plaques.spec.ts)
const REACH_M = 0.7;
const KEY_PREFIX = "nervix.tally.v1:";
const KEEN_EYE = "New in your tally: Keen eye";
const OTHER_PLAQUES = LANDMARKS.filter((l) => l.id !== "fountain").map((l) => l.name);

const notice = (page: Page) => page.getByTestId("journal-notice");
const tallyLine = (panel: Locator, id: string) => panel.locator(`[data-testid="tally-line"][data-line="${id}"]`);
const valueOf = (panel: Locator, id: string) => tallyLine(panel, id).getByTestId("tally-value");
const metresOf = async (panel: Locator) => Number(/^(\d+) m$/.exec((await valueOf(panel, "distance").textContent()) ?? "")?.[1] ?? Number.NaN);
/** What this browser keeps of the tally: every key under the prefix, with its raw value. */
const kept = (page: Page) =>
  page.evaluate((prefix) => Object.keys(localStorage).filter((k) => k.startsWith(prefix)).map((k) => ({ key: k, raw: localStorage.getItem(k) ?? "" })), KEY_PREFIX);

async function openJournal(page: Page) {
  const menu = page.getByTestId("side-menu");
  if ((await menu.getAttribute("aria-expanded")) === "false") await menu.click();
  await page.getByRole("button", { name: "Journal", exact: true }).click();
  const panel = page.getByTestId("journal");
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("tally")).toBeVisible();
  return panel;
}

async function closeJournal(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("journal")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("side-menu")).toHaveAttribute("aria-expanded", "false");
}

async function arrive(page: Page) {
  await page.locator("canvas").waitFor();
  await expectSpawned(page);
  await worldReady(page);
}

test("a new visitor's tally moves as they walk, read a plaque and save a postcard, and a reload keeps it", async ({ page }) => {
  test.setTimeout(240_000);
  const requests: string[] = [];
  page.on("request", (r) => requests.push(`${r.method()} ${new URL(r.url()).pathname}`));
  await signUpThroughGate(page, "tally");
  await arrive(page);
  const L = await layout(page);

  await test.step("on arrival: five lines at zero, every plaque still to read, nothing kept or announced", async () => {
    await expect(notice(page)).toHaveText("");
    const panel = await openJournal(page);
    await expect(panel.getByRole("heading", { name: "Tally", level: 3 })).toBeVisible();
    await expect(panel.getByTestId("tally-line")).toHaveCount(5);
    await expect(valueOf(panel, "landmarks")).toHaveText("0 of 7");
    await expect(valueOf(panel, "plaques")).toHaveText("0 of 7");
    await expect(valueOf(panel, "townsfolk")).toHaveText("0 of 4");
    await expect(valueOf(panel, "distance")).toHaveText("0 m");
    await expect(valueOf(panel, "postcards")).toHaveText("0");
    await expect(tallyLine(panel, "plaques")).toContainText("Still to read: The Compass Rose, The Fountain");
    await expect(panel.getByTestId("tally-title")).toHaveCount(0);
    await closeJournal(page);
    expect(await kept(page), "nothing is recorded before the player has moved").toEqual([]);
  });

  let walkedM = 0;
  await test.step("walking to the fountain and reading its plaque moves the lines", async () => {
    await walkRoute(page, BESIDE_FOUNTAIN.x, BESIDE_FOUNTAIN.z, REACH_M, L);
    await expect(page.getByTestId("landmark-prompt")).toContainText("The Fountain");
    await page.keyboard.press("f");
    await expect(page.getByTestId("plaque-card")).toHaveAttribute("data-landmark", "fountain");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("plaque-card")).toHaveCount(0);

    const panel = await openJournal(page);
    const found = (await panel.getByTestId("journal-count").textContent())!.replace(" found", "");
    expect(found).toMatch(/^[2-7] of 7$/);
    await expect(valueOf(panel, "landmarks"), "the journal's own count, not a second one").toHaveText(found);
    await expect(valueOf(panel, "plaques")).toHaveText("1 of 7");
    await expect(tallyLine(panel, "plaques")).toContainText(`Still to read: ${OTHER_PLAQUES.join(", ")}`);
    await expect(tallyLine(panel, "plaques")).not.toContainText("The Fountain");
    await expect(valueOf(panel, "townsfolk")).toHaveText(/^[0-4] of 4$/);
    walkedM = await metresOf(panel);
    expect(walkedM, "the walk from the spawn to the fountain").toBeGreaterThan(3);
    expect(walkedM).toBeLessThan(200);
    await expect(tallyLine(panel, "plaques")).toHaveAttribute("data-complete", "false");
    await closeJournal(page);
    await expect(notice(page)).not.toContainText("New in your tally");
  });

  await test.step("a saved postcard completes its line, and the title is announced once in the journal's notice", async () => {
    await page.keyboard.press("p");
    await expect(page.getByTestId("postcard")).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save postcard", exact: true }).click()]);
    await expect(page.getByTestId("postcard-status")).toHaveText(`Saved ${download.suggestedFilename()}`);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("postcard")).toHaveCount(0);
    // The line waited for photo mode to end; it is polite status text, and it is put away again.
    await expect(notice(page)).toHaveText(KEEN_EYE, { timeout: 15_000 });
    await expect(notice(page)).toHaveAttribute("role", "status");
    await expect(notice(page)).toHaveText("", { timeout: 15_000 });
    await expect(page.locator("[role=alert]:visible")).toHaveCount(0);

    const panel = await openJournal(page);
    await expect(valueOf(panel, "postcards")).toHaveText("1");
    await expect(tallyLine(panel, "postcards").getByTestId("tally-title")).toHaveText("Keen eye");
    await expect(tallyLine(panel, "postcards")).toHaveAttribute("data-complete", "true");
    // The section sits inside the panel's own scrolling list and never widens it.
    expect(await panel.getByRole("group", { name: "Landmarks" }).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
    await closeJournal(page);
  });

  await test.step("the browser keeps it under the user's own key, and no request ever carried it", async () => {
    const stored = await kept(page);
    expect(stored).toHaveLength(1);
    expect(stored[0].key.length).toBeGreaterThan(KEY_PREFIX.length);
    expect(JSON.parse(stored[0].raw)).toMatchObject({ plaques: ["fountain"], postcards: 1, announced: ["postcard-1"] });
    expect(requests.filter((r) => /tally/i.test(r) && !/\.(ts|tsx|css)$/.test(r)), "the tally is never sent").toEqual([]);
  });

  await test.step("a reload keeps every line and announces nothing again", async () => {
    await page.reload();
    await arrive(page);
    await expect(notice(page)).toHaveText("");
    const panel = await openJournal(page);
    await expect(valueOf(panel, "plaques")).toHaveText("1 of 7");
    await expect(tallyLine(panel, "plaques")).not.toContainText("The Fountain");
    await expect(valueOf(panel, "postcards")).toHaveText("1");
    await expect(tallyLine(panel, "postcards").getByTestId("tally-title")).toHaveText("Keen eye");
    await expect(valueOf(panel, "landmarks")).toHaveText(/^[2-7] of 7$/);
    expect(await metresOf(panel), "the distance walked before the reload").toBeGreaterThanOrEqual(walkedM);
    await closeJournal(page);
    await nextFrame(page);
    await expect(notice(page)).toHaveText("");
  });

  await test.step("a tampered record is not trusted: it reads as an empty tally", async () => {
    const [{ key }] = await kept(page);
    const forged = JSON.stringify({ plaques: ["atlantis", 7], roles: ["mayor"], walkedM: "far", postcards: -3, announced: ["grand"], landmarks: 7 });
    await page.evaluate(([k, raw]) => localStorage.setItem(k, raw), [key, forged]);
    await page.reload();
    await arrive(page);
    const panel = await openJournal(page);
    await expect(valueOf(panel, "plaques")).toHaveText("0 of 7");
    await expect(valueOf(panel, "townsfolk")).toHaveText("0 of 4");
    await expect(valueOf(panel, "distance")).toHaveText("0 m");
    await expect(valueOf(panel, "postcards")).toHaveText("0");
    await expect(valueOf(panel, "landmarks"), "the landmarks are the journal's, whatever the browser says").toHaveText(/^[2-6] of 7$/);
    await expect(panel.getByTestId("tally-title")).toHaveCount(0);
  });
});

test("two tabs of one account: neither loses what the other counted", async ({ page: tabA, context }) => {
  test.setTimeout(240_000);
  await signUpThroughGate(tabA, "tallytabs");
  await arrive(tabA);
  const L = await layout(tabA);
  // The second tab resumes the same account's session, and reads the tally while it is still empty.
  const tabB = await context.newPage();
  await tabB.goto("/");
  await arrive(tabB);
  await expect(valueOf(await openJournal(tabB), "plaques")).toHaveText("0 of 7");
  await closeJournal(tabB);

  await test.step("tab A reads the fountain plaque", async () => {
    await tabA.bringToFront();
    await walkRoute(tabA, BESIDE_FOUNTAIN.x, BESIDE_FOUNTAIN.z, REACH_M, L);
    await expect(tabA.getByTestId("landmark-prompt")).toContainText("The Fountain");
    await tabA.keyboard.press("f");
    await expect(tabA.getByTestId("plaque-card")).toHaveAttribute("data-landmark", "fountain");
    await tabA.keyboard.press("Escape");
    await expect(tabA.getByTestId("plaque-card")).toHaveCount(0);
  });

  await test.step("tab B, which opened before that, saves a postcard", async () => {
    await tabB.bringToFront();
    await tabB.keyboard.press("p");
    await expect(tabB.getByTestId("postcard")).toBeVisible();
    const [download] = await Promise.all([tabB.waitForEvent("download"), tabB.getByRole("button", { name: "Save postcard", exact: true }).click()]);
    await expect(tabB.getByTestId("postcard-status")).toHaveText(`Saved ${download.suggestedFilename()}`);
    await tabB.keyboard.press("Escape");
    await expect(tabB.getByTestId("postcard")).toHaveCount(0);
  });

  await test.step("the stored tally holds both, and both tabs show both", async () => {
    await expect.poll(async () => JSON.parse((await kept(tabB))[0]?.raw ?? "{}")).toMatchObject({ plaques: ["fountain"], postcards: 1 });
    expect(await kept(tabB)).toHaveLength(1);
    const inB = await openJournal(tabB);
    await expect(valueOf(inB, "plaques"), "tab B heard of tab A's plaque").toHaveText("1 of 7");
    await expect(valueOf(inB, "postcards")).toHaveText("1");
    await tabA.bringToFront();
    const inA = await openJournal(tabA);
    await expect(valueOf(inA, "plaques")).toHaveText("1 of 7");
    await expect(valueOf(inA, "postcards"), "tab A heard of tab B's postcard").toHaveText("1");
    await expect(tallyLine(inA, "postcards").getByTestId("tally-title")).toHaveText("Keen eye");
    const walkedInA = await metresOf(inA);
    expect(walkedInA).toBeGreaterThan(3);
    await closeJournal(tabA);
    // The title is tab B's to announce (it waits there for the plaza): tab A never says it a second time.
    await expect(notice(tabA)).not.toContainText("New in your tally");

    await test.step("walking on in tab A overwrites nothing, and a reload of tab B keeps it all", async () => {
      await walkRoute(tabA, BESIDE_FOUNTAIN.x + 2, BESIDE_FOUNTAIN.z, REACH_M, L);
      await tabA.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      await expect.poll(async () => JSON.parse((await kept(tabA))[0].raw)).toMatchObject({ plaques: ["fountain"], postcards: 1, announced: ["postcard-1"] });
      expect(JSON.parse((await kept(tabA))[0].raw).walkedM).toBeGreaterThan(walkedInA);
      await tabB.bringToFront();
      await tabB.reload();
      await arrive(tabB);
      const again = await openJournal(tabB);
      await expect(valueOf(again, "plaques")).toHaveText("1 of 7");
      await expect(valueOf(again, "postcards")).toHaveText("1");
      expect(await metresOf(again), "tab A's walk reached tab B").toBeGreaterThan(walkedInA);
    });
  });
});
