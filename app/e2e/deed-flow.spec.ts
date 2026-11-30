import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, type Browser, type Locator, type Page } from "@playwright/test";
import { faceYaw, layout, placeOf, signInAs, walkRoute } from "./helpers/walk";

/**
 * M4 Deed flow, against the real NODE_ENV=test server and a throwaway
 * database. A merchant member with no house (the E2E-only deed fixture: a
 * membership trial row, an unverified merchant, a ready Business passport)
 * holds a street plot in the wizard and writes the draft; a second player
 * sees the scaffold and its "Coming soon" sign; the admin approves the
 * passport; the owner opens the shop; the second player walks in, and the
 * /h/<slug> deep link opens it too. Every verdict shown is the server's.
 */

const EVIDENCE = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "evidence", "m4");
const OWNER = "sess_fixture_deed";
const VISITOR = "sess_fixture_visitor";
const PLOT = "slot-14";
const SHOP = "Deed Lamp Shop";
const SLUG = "deed-lamp-shop";
/** In front of the slot-14 door (door yaw 0, outward +z), and a step further back for the scaffold shot. */
const DOOR_STAND = { x: 27.725, z: -1.9 };
const SCAFFOLD_VIEW = { x: 27.725, z: 3.2 };

const api = (page: Page, path: string, body?: unknown) =>
  page.evaluate(async ({ path, body }) => {
    const res = await fetch(`/api${path}`, body === undefined ? undefined : {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  }, { path, body });

async function signedIn(browser: Browser, session: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, session);
  return page;
}

/** The fixture admin, signed in through the menu's email sign-in (devCode in test runs), as in passport.spec.ts. */
async function signedInAdmin(browser: Browser): Promise<Page> {
  const page = await signedIn(browser, "sess_fixture_admin");
  await page.getByTestId("side-menu").click();
  await page.getByRole("button", { name: "Sign in with email" }).click();
  const account = page.getByRole("region", { name: "Account" });
  await account.getByLabel("Email").fill("usr_admin_fixture@fixture.nervix.invalid");
  await account.getByRole("button", { name: "Send code" }).click();
  const code = (await account.locator(".panel__hint strong").textContent())?.trim() ?? "";
  expect(code).toMatch(/^\d{6}$/);
  await account.getByLabel("6-digit code").fill(code);
  await account.getByRole("button", { name: "Verify" }).click();
  await expect(account).toHaveCount(0);
  return page;
}

async function openWizard(page: Page): Promise<Locator> {
  const button = page.getByRole("button", { name: "Build a shop" });
  if (!(await button.isVisible())) await page.getByTestId("side-menu").click();
  await button.click();
  const panel = page.getByRole("dialog", { name: "Build your shop" });
  await expect(panel).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  return panel;
}

const stepOf = (panel: Locator, step: string) => panel.getByTestId(`deed-step-${step}`);
interface DrawnSite { plotId: string; parts: number; sign: string | null; visible: boolean }
const drawnSites = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nervixConstruction?: DrawnSite[] }).__nervixConstruction ?? []);
const constructionSites = async (page: Page) => (await drawnSites(page)).map((s) => s.plotId);

/**
 * Park a world page on about:blank so its frame loop stops; wake it by signing in again. Only one
 * world page renders at a time: under SwiftShader every page's GL runs on the CPU in one shared GPU
 * process, and a page booting beside a plaza that keeps rendering may not draw its first frame.
 */
const park = async (page: Page) => {
  await page.goto("about:blank");
};

/** Undo whatever the test reached on slot-14: close an open shop, release a live hold (404: none). */
async function leaveSlotFree(owner: Page, propertyId: string) {
  if (propertyId) {
    const closed = await owner.request.post(`/api/houses/${propertyId}/unpublish`, { data: {} });
    expect.soft(closed.status(), `unpublish ${propertyId}`).toBe(200);
  }
  // A JSON body, as the client sends it (a DELETE without one is refused with 415).
  const released = await owner.request.delete(`/api/plots/${PLOT}/hold`, { data: {} });
  expect.soft([200, 404], `release ${PLOT} hold`).toContain(released.status());
}

async function standAt(page: Page, at: { x: number; z: number }, yaw: number) {
  await walkRoute(page, at.x, at.z, 0.8, await layout(page));
  await faceYaw(page, yaw);
  await page.waitForTimeout(800);
}

// Three signed-in world pages (owner, visitor, admin), booted one at a time.
test.describe.configure({ timeout: 420_000 });
test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test("a member holds a plot, a visitor sees the scaffold, the admin approves, the owner opens, the visitor walks in", async ({ browser }) => {
  const owner = await signedIn(browser, OWNER);
  let propertyId = "";
  try {
    // 1. The wizard: hold the plot, then the setup steps write the draft. The shop cannot open yet.
    const panel = await openWizard(owner);
    await expect(stepOf(panel, "plot")).toHaveAttribute("data-state", "todo");
    await expect(stepOf(panel, "name")).toHaveAttribute("data-state", "locked");
    await panel.getByLabel("Free plots").selectOption(PLOT);
    await panel.getByRole("button", { name: "Hold this plot" }).click();
    await expect(stepOf(panel, "plot")).toHaveAttribute("data-state", "done");
    await expect(panel.getByTestId("deed-held")).toContainText(`Plot ${PLOT}. Held for you for 47 more hours.`);
    const deed = (await owner.evaluate(async () => (await fetch("/api/me/deed")).json())) as { house: { propertyId: string; slug: string; stage: string } };
    propertyId = deed.house.propertyId;
    expect([deed.house.slug, deed.house.stage]).toEqual([SLUG, "construction"]);

    await panel.getByLabel("Shop name").fill(SHOP);
    await panel.getByRole("button", { name: "Save name" }).click();
    await expect(stepOf(panel, "name")).toHaveAttribute("data-state", "done");
    await panel.getByRole("radio", { name: "Gallery" }).check();
    await panel.getByRole("button", { name: "Save interior" }).click();
    await expect(stepOf(panel, "interior")).toHaveAttribute("data-state", "done");
    await panel.getByLabel("Welcome line").fill("Brass lamps, hand made.");
    await panel.getByRole("button", { name: "Save welcome" }).click();
    await expect(stepOf(panel, "welcome")).toHaveAttribute("data-state", "done");
    await expect(panel.getByTestId("deed-blocker")).toHaveAttribute("data-code", "unverified_merchant");
    await expect(panel.getByTestId("deed-blocker")).toHaveText("Your Business passport must be approved first.");
    await expect(panel.getByRole("button", { name: "Open my shop" })).toBeDisabled();
    await panel.screenshot({ path: join(EVIDENCE, "01-wizard-held.png") });
    await stepOf(panel, "open").screenshot({ path: join(EVIDENCE, "01b-wizard-blocker.png") });

    // The server, not the button, is the rule: a direct publish is refused, and another player cannot take the plot.
    expect((await api(owner, `/houses/${propertyId}/publish`, {})).status).toBe(403);
    await park(owner);
    const visitor = await signedIn(browser, VISITOR);
    expect([403, 409]).toContain((await api(visitor, `/plots/${PLOT}/hold`, {})).status);

    // 2. The visitor sees the construction site on the held plot.
    await expect.poll(() => constructionSites(visitor), { timeout: 20_000 }).toContain(PLOT);
    // Mounted in the scene, visible, with its parts and the painted "Coming soon" sign.
    const drawn = (await drawnSites(visitor)).find((d) => d.plotId === PLOT);
    expect(drawn).toMatchObject({ sign: "Coming soon", visible: true });
    expect(drawn?.parts ?? 0).toBeGreaterThan(4);
    const world = (await visitor.evaluate(async () => (await fetch("/api/world/houses")).json())) as { houses: { plotId: string; stage: string; merchantName: string | null }[] };
    expect(world.houses.find((h) => h.plotId === PLOT)).toMatchObject({ stage: "construction", merchantName: null });
    await standAt(visitor, SCAFFOLD_VIEW, 0);
    await visitor.screenshot({ path: join(EVIDENCE, "02-scaffold-coming-soon.png") });

    // 3. The admin approves the ready passport in the queue.
    await park(visitor);
    const admin = await signedInAdmin(browser);
    const openQueue = admin.getByRole("button", { name: "Passport queue" });
    if (!(await openQueue.isVisible())) await admin.getByTestId("side-menu").click();
    await openQueue.click();
    const queue = admin.getByRole("dialog", { name: "Passport queue" });
    await expect(queue).toHaveAttribute("data-state", "ready");
    await queue.getByTestId("passport-queue-mer_deed").getByRole("button", { name: "Approve mer_deed" }).click();
    await expect(queue.getByTestId("passport-queue-notice")).toHaveText("mer_deed: approved.");
    await admin.context().close();

    // 4. The owner comes back and opens the shop: the server now allows it.
    await signInAs(owner, OWNER);
    const again = await openWizard(owner);
    await expect(again.getByTestId("deed-blocker")).toHaveCount(0);
    await again.getByRole("button", { name: "Open my shop" }).click();
    await expect(again.getByTestId("deed-open")).toBeVisible();
    await expect(again.getByTestId("deed-link")).toHaveAttribute("href", `/h/${SLUG}`);
    await expect(stepOf(again, "open")).toHaveAttribute("data-state", "done");
    await stepOf(again, "open").screenshot({ path: join(EVIDENCE, "03-wizard-open.png") });

    // 5. The visitor comes back: the scaffold is gone, the door is there, and the visitor walks in.
    await park(owner);
    await signInAs(visitor, VISITOR);
    await expect.poll(() => constructionSites(visitor), { timeout: 20_000 }).not.toContain(PLOT);
    await walkRoute(visitor, DOOR_STAND.x, DOOR_STAND.z, 1.0, await layout(visitor));
    await expect(visitor.getByTestId("place-hint")).toContainText(`Enter ${SHOP}`, { timeout: 20_000 });
    await visitor.keyboard.press("e");
    await expect.poll(() => placeOf(visitor), { timeout: 20_000 }).toBe(`house:${PLOT}`);
    await visitor.waitForTimeout(1500);
    await visitor.screenshot({ path: join(EVIDENCE, "04-open-shop-inside.png") });

    // 6. The deep link opens the same shop straight from the address; an unknown address says so.
    await visitor.goto(`/h/${SLUG}`);
    await visitor.locator("canvas").waitFor();
    await expect.poll(() => placeOf(visitor), { timeout: 40_000 }).toBe(`house:${PLOT}`);
    await visitor.waitForTimeout(1500);
    await visitor.screenshot({ path: join(EVIDENCE, "05-deep-link.png") });
    await visitor.goto("/h/no-such-shop");
    await visitor.locator("canvas").waitFor();
    await expect(visitor.getByTestId("deep-link-notice")).toHaveText("No open shop has this address.", { timeout: 40_000 });
    await visitor.context().close();
  } finally {
    // Leave the world as the other specs expect it: no open shop and no construction site on slot-14.
    await leaveSlotFree(owner, propertyId);
    await owner.context().close();
  }
});
