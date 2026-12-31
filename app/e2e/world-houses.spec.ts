import { test, expect, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * B3 world directory. The API part needs only the server (fixtures include
 * the DEMO directory merchants). The door part needs the lead's scene hookup:
 * SceneView draws joinHouseDirectory(...).doors instead of the hard-coded
 * testBuilderDoor, and HouseDoors/slice.ts no longer carry merchant names.
 * Not run by the B3 worker (the fidelity workflow held the GPU and E2E ports).
 */

type WorldHouse = { plotId: string; propertyId: string; slug: string; stage: "open" | "construction"; merchantName: string; verified: boolean; theme: string; accent: string };

/** Door labels appear once the scene and the directory have loaded; a cold page under full-suite load can take >5 s. */
const DOOR_MS = 20_000;
const ADMIN = "sess_fixture_admin";
/**
 * The venue's brand is a frozen contract label (shared/contracts/place-ids.json), not fixture
 * identity, but it contains the OpenPlayers merchant's name; the scan removes exactly that label.
 */
const VENUE_LABEL = (JSON.parse(readFileSync(fileURLToPath(new URL("../../shared/contracts/place-ids.json", import.meta.url)), "utf8")) as {
  places: { kind: string; label: string }[];
}).places.find((p) => p.kind === "venue")!.label;
const FIXTURE_NAMES = ["OpenPlayers", "Test Builder", "Unverified Shop", "Lantern Books", "Copper Kettle", "Fake / Real", "OpenGames"];

/** Pages opened with openAs hold live presence sockets; close them so no player lingers into later specs. */
test.afterEach(async ({ browser, context }) => {
  await Promise.all(browser.contexts().filter((c) => c !== context).map((c) => c.close()));
});

async function openAs(browser: Browser, session?: string): Promise<Page> {
  const context = await browser.newContext();
  if (session) await context.addCookies([{ name: "nervix_session", value: session, domain: "127.0.0.1", path: "/" }]);
  const page = await context.newPage();
  await page.goto("/");
  // Signed out, the gate shows no canvas; the directory API is still public.
  if (session) await page.locator("canvas").waitFor();
  return page;
}

/**
 * The admin only calls the API: a cookie-carrying request context, no page. Every open
 * page draws the scene, and with WebGPU (Q1) each extra live page slows the next page's
 * renderer init (measured: the fourth concurrent page needed more than DOOR_MS to mount its doors).
 */
async function adminApi(browser: Browser): Promise<APIRequestContext> {
  const context = await browser.newContext();
  await context.addCookies([{ name: "nervix_session", value: ADMIN, domain: "127.0.0.1", path: "/" }]);
  return context.request;
}

/** Closes a page's context once its checks are done, so it stops drawing before the next page loads. */
const closePage = (page: Page) => page.context().close();

/** The open houses (M4 also lists construction sites, which are not doors). */
const directory = async (page: Page) =>
  ((await (await page.request.get("/api/world/houses")).json()) as { houses: WorldHouse[] }).houses.filter((h) => h.stage === "open");
const setSuspended = (admin: APIRequestContext, merchantId: string, suspended: boolean) =>
  admin.post(`/api/admin/merchants/${merchantId}/${suspended ? "suspend" : "reinstate"}`, { data: {} });

test("the directory lists at least 6 verified houses, never the unverified one, with public fields only", async ({ browser }) => {
  const page = await openAs(browser);
  const houses = await directory(page);
  expect(houses.length).toBeGreaterThanOrEqual(6);
  expect(houses.map((h) => h.propertyId)).not.toContain("prop_unverified");
  for (const h of houses) expect(Object.keys(h).sort()).toEqual(["accent", "merchantName", "nervixpayConfirmed", "plotId", "propertyId", "slug", "stage", "theme", "verified"]);
});

/** The door of a directory entry: with the B2 manifest plots the join uses the plot id as the door id. */
const doorOf = (page: Page, house: WorldHouse) => page.getByTestId(`label-${house.plotId}`);

test("suspend, reload: the house leaves the directory and its door is gone; reinstate brings it back", async ({ browser }) => {
  const admin = await adminApi(browser);
  const before = await openAs(browser, "sess_fixture_visitor");
  const target = (await directory(before)).find((h) => h.propertyId === "prop_test");
  expect(target, "prop_test must be listed before the suspension").toBeTruthy();
  await expect(doorOf(before, target!)).toHaveCount(1, { timeout: DOOR_MS });
  await closePage(before);
  expect((await setSuspended(admin, "mer_test", true)).ok()).toBe(true);
  try {
    const visitor = await openAs(browser, "sess_fixture_visitor");
    expect((await directory(visitor)).map((h) => h.propertyId)).not.toContain("prop_test");
    await expect(doorOf(visitor, target!)).toHaveCount(0);
    await closePage(visitor);
  } finally {
    expect((await setSuspended(admin, "mer_test", false)).ok()).toBe(true);
  }
  const again = await openAs(browser, "sess_fixture_visitor");
  expect((await directory(again)).map((h) => h.propertyId)).toContain("prop_test");
  await expect(doorOf(again, target!)).toHaveCount(1, { timeout: DOOR_MS });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

test("no fixture merchant name is baked into app/src (identity loads at runtime)", () => {
  const src = fileURLToPath(new URL("../src", import.meta.url));
  const hits = sourceFiles(src).flatMap((file) => {
    const text = readFileSync(file, "utf8").split(VENUE_LABEL).join("");
    return FIXTURE_NAMES.filter((name) => text.includes(name)).map((name) => `${file}: ${name}`);
  });
  expect(hits).toEqual([]);
});
