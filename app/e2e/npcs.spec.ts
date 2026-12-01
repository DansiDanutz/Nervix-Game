import { test, expect, type APIResponse, type Browser, type Page } from "@playwright/test";
import { signInAs } from "./helpers/sliceWalk";

/**
 * C8 merchant NPCs. One "AI representative" per directory house, named from the API; no NPC for
 * the unverified merchant; a suspended merchant's NPC goes away on reload.
 *
 * Needs the lead's scene hookup: <MerchantNpcs houses plots> mounted beside <MerchantHouses> in
 * SceneView (it publishes the DEV hook window.__nervixNpcs). The canvas label is checked through
 * the hook and the scene graph, since it is drawn on a sprite, not in the DOM.
 * NOT RUN by the C8 worker (the fidelity workflow holds the GPU and the E2E ports).
 */
type NpcEntry = { propertyId: string; name: string; role: string; affiliation: string; placed: boolean };
type WorldHouse = { plotId: string; propertyId: string; merchantName: string | null; verified: boolean; stage: "open" | "construction" };

const VISITOR = "sess_fixture_visitor";
const ADMIN = "sess_fixture_admin";
const ROLE = "AI representative";
/** A merchant the fixtures always list: once its NPC is published, the directory has loaded. */
const ALWAYS_LISTED = "OpenPlayers";
const NPC_WAIT_MS = 30_000;

const npcs = (page: Page) => page.evaluate(() => (window as unknown as { __nervixNpcs?: NpcEntry[] }).__nervixNpcs ?? null);
const npcNames = async (page: Page) => (await npcs(page))?.map((n) => n.name) ?? [];
/** Houses that get an NPC: open shops of verified merchants. A construction site never gets one. */
const isShop = (h: WorldHouse) => h.verified && h.stage === "open";
const directory = async (page: Page) => ((await (await page.request.get("/api/world/houses")).json()) as { houses: WorldHouse[] }).houses;

/** Pages opened with openAs hold live presence sockets; close them so no player lingers into later specs. */
test.afterEach(async ({ browser, context }) => {
  await Promise.all(browser.contexts().filter((c) => c !== context).map((c) => c.close()));
});

/** The NPC hook is published before the directory arrives too (as []): wait for a list that has loaded. */
const expectDirectoryLoaded = (page: Page) =>
  expect.poll(() => npcNames(page), { timeout: NPC_WAIT_MS }).toContain(ALWAYS_LISTED);

async function openAs(browser: Browser, session: string) {
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, session);
  await expectDirectoryLoaded(page);
  return page;
}

test("one AI representative per directory house, named from the API, never for the unverified merchant", async ({ browser }) => {
  const page = await openAs(browser, VISITOR);
  const houses = await directory(page);
  const list = (await npcs(page))!;
  const ids = list.map((n) => n.propertyId);
  expect(ids).toEqual(houses.filter(isShop).map((h) => h.propertyId));
  for (const h of houses.filter((h) => !isShop(h))) expect(ids, `no NPC for ${h.stage} ${h.propertyId}`).not.toContain(h.propertyId);
  for (const n of list) {
    const house = houses.find((h) => h.propertyId === n.propertyId)!;
    expect(n.name).toBe(house.merchantName);
    expect(n.role).toBe(ROLE);
    expect(n.affiliation).toBe("Verified merchant");
  }
  const names = list.map((n) => n.name);
  expect(names).toContain("OpenPlayers");
  expect(names).toContain("Test Builder");
  expect(names).not.toContain("Unverified Shop");
  expect(list.map((n) => n.propertyId)).not.toContain("prop_unverified");
  expect(JSON.stringify(list)).not.toMatch(/usr_|mer_|sess_/);
});

test("every street house with a manifest plot has its NPC in the scene at the station", async ({ browser }) => {
  const page = await openAs(browser, VISITOR);
  // Only street lots (built: false) get a runtime K2 house and its NPC; B2 plots on modelled facades do not.
  const plots: string[] = await page.evaluate(async () =>
    ((await (await fetch("/slice/manifest.json")).json()).runtime_layout?.plots ?? [])
      .filter((p: { built?: boolean }) => p.built === false).map((p: { id: string }) => p.id));
  test.skip(plots.length === 0, "every B2 manifest plot is a facade Blender modelled: no street NPC is placed");
  const houses = (await directory(page)).filter((h) => plots.includes(h.plotId));
  await expect.poll(async () => (await npcs(page))!.filter((n) => n.placed).map((n) => n.propertyId).sort(), { timeout: 30_000 })
    .toEqual(houses.map((h) => h.propertyId).sort());
});

/** Suspend mer_test, run, and always reinstate it. */
async function whileSuspended<T>(set: (suspended: boolean) => Promise<APIResponse>, run: () => Promise<T>): Promise<T> {
  expect((await set(true)).ok()).toBe(true);
  try {
    return await run();
  } finally {
    expect((await set(false)).ok()).toBe(true);
  }
}

test("suspend, reload: the merchant's NPC is gone; reinstate brings it back", async ({ browser }) => {
  // Two sequential world loads (open, then reload) on one page.
  test.slow();
  const admin = await (await browser.newContext()).newPage();
  await admin.context().addCookies([{ name: "nervix_session", value: ADMIN, domain: "127.0.0.1", path: "/" }]);
  const set = (suspended: boolean) => admin.request.post(`/api/admin/merchants/mer_test/${suspended ? "suspend" : "reinstate"}`, { data: {} });
  const page = await whileSuspended(set, async () => {
    const opened = await openAs(browser, VISITOR);
    expect(await npcNames(opened)).not.toContain("Test Builder");
    return opened;
  });
  await page.reload();
  await page.locator("canvas").waitFor();
  await expectDirectoryLoaded(page);
  expect(await npcNames(page)).toContain("Test Builder");
});
