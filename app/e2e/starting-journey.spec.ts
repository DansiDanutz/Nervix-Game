import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, type Browser, type Locator, type Page } from "@playwright/test";
import { PNG } from "pngjs";
import { e2ePorts } from "./ports";
import { writePassportZone } from "./helpers/passportZone";
import { openCardFromChip, signUpThroughGate } from "./helpers/newVisitor";
import { faceYaw, layout, placeOf, player, walkRoute } from "./helpers/walk";

/**
 * The starting version, end to end, for a brand-new user and with no database writes: sign up,
 * name the character and save the Burgundy preset, take the Merchant membership (first month
 * free), fill in the Business passport (business name, NervixPay demo id, the DNS proof through
 * the test-only zone file, a first DRAFT listing as the offer), an admin approves it in the queue,
 * then the Deed wizard: hold a plot, name (locked to the business name), interior, welcome, open.
 *
 * Asserted on the same open page, never after a reload: the scaffold appears once the plot is
 * held (B3) and the door prompt once the shop opens (B5). Also: the player wears the saved
 * preset, live and after a reload (B6); the shop opens under the business name (B4); /h/<slug>
 * opens it; no page error and no React root-unmount warning on any load.
 *
 * Plot: slot-13 (the deed E2E fixture frees it; deed-flow.spec opens slot-14 for good before this
 * runs). Screenshots: docs/evidence/sv/.
 */

const EVIDENCE = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "evidence", "sv");
const { apiPort } = e2ePorts(process.env);
const RUN = String(Date.now()).slice(-7);
const PROFILE_NAME = "Mara Walker";
const BUSINESS = "Walker Lamp Works";
const SLUG = "walker-lamp-works";
const PLOT = "slot-13";
const PRESET = "burgundy";
const ORIGIN = `https://walker-lamps-${RUN}.example.com`;
const NERVIXPAY = `demo_walker_${RUN}`;
const LISTING = Object.freeze({ name: `Brass Desk Lamp ${RUN}`, description: "A hand-made brass desk lamp", price: "24.00" });
/**
 * slot-13's door is at (-10.594, 10.4), facing the square (-z). From the spawn the route keeps to
 * the clear lane between the fountain's benches and the planters (z 4.9), stands 5 m out for the
 * scaffold, then steps up beside the planter to the door.
 */
const TO_PLOT: readonly (readonly [number, number])[] = Object.freeze([[11, 0.6], [11, 4.9], [-7.5, 4.9]]);
const SCAFFOLD_VIEW = Object.freeze({ x: -10.594, z: 5.4 });
const TO_DOOR: readonly (readonly [number, number])[] = Object.freeze([[-9.7, 6.2]]);
const DOOR_STAND = Object.freeze({ x: -9.9, z: 9.4 });
/** The shop interior's mean luma (0-255) over the room, right of the house panel: 30-33 before its lights were fixed, 53-56 after. */
const INTERIOR_MIN_LUMA = 45;
const UNMOUNT_WARNING = /Attempted to synchronously unmount a root while React was already rendering/;

type ManifestPlot = { id: string; outward: [number, number] };
type Figure = { name: string; colours: Record<string, string> };

/** Every uncaught page error and every root-unmount warning, for the whole test. */
function watchProblems(page: Page): string[] {
  const seen: string[] = [];
  page.on("pageerror", (e) => seen.push(`pageerror: ${e.message}\n${(e.stack ?? "").split("\n").slice(1, 4).join("\n")}`));
  page.on("console", (m) => {
    if (UNMOUNT_WARNING.test(m.text())) seen.push(`console: ${m.text()}`);
  });
  return seen;
}

async function menuButton(page: Page, name: string) {
  const button = page.getByRole("button", { name, exact: true });
  if (!(await button.isVisible())) await page.getByTestId("side-menu").click();
  await button.click();
}

async function closeMenu(page: Page) {
  const close = page.getByRole("button", { name: "Close menu" });
  if (await close.isVisible()) await close.click();
}

/** The local player's figure: the skinned avatar nearest the player, and its material colours (#rrggbb). */
const localFigure = (page: Page) =>
  page.evaluate(() => {
    type O = {
      name: string; isMesh?: boolean; material?: { name: string; color?: { getHexString(): string } } | { name: string; color?: { getHexString(): string } }[];
      matrixWorld: { elements: number[] }; traverse(f: (o: O) => void): void;
    };
    const w = window as unknown as { __nervixScene?: { scene: O }; __nervixPlayer?: { x: number; z: number } };
    const scene = w.__nervixScene?.scene;
    const me = w.__nervixPlayer;
    if (!scene || !me) return null;
    let best: { figure: O; d: number } | null = null;
    scene.traverse((o) => {
      if (!o.name.startsWith("skinned_avatar_")) return;
      const e = o.matrixWorld.elements;
      const d = Math.hypot(e[12] - me.x, e[14] - me.z);
      if (!best || d < best.d) best = { figure: o, d };
    });
    const found = best as { figure: O; d: number } | null;
    if (!found || found.d > 1.5) return null;
    const colours: Record<string, string> = {};
    found.figure.traverse((c) => {
      if (!c.isMesh || !c.material) return;
      for (const m of Array.isArray(c.material) ? c.material : [c.material]) if (m.color) colours[m.name] = `#${m.color.getHexString()}`;
    });
    return { name: found.figure.name, colours };
  }) as Promise<Figure | null>;

/** The kit's colours for a preset: GLB material name -> #rrggbb (the dressing the figure must wear). */
const presetColours = (page: Page, preset: string) =>
  page.evaluate(async (id) => {
    const kit = await (await fetch("/kits/k1/manifest.json")).json() as {
      material_slots: Record<string, string>; presets: { id: string; palette: Record<string, string> }[];
    };
    const palette = kit.presets.find((p) => p.id === id)?.palette ?? {};
    return Object.fromEntries(Object.entries(kit.material_slots).flatMap(([slot, material]) => (palette[slot] ? [[material, palette[slot].toLowerCase()]] : [])));
  }, preset);

async function expectWearing(page: Page, preset: string) {
  const want = await presetColours(page, preset);
  await expect.poll(async () => (await localFigure(page))?.name, { timeout: 30_000 }).toBe(`skinned_avatar_${preset}`);
  const figure = (await localFigure(page))!;
  for (const [material, hex] of Object.entries(want)) {
    if (figure.colours[material]) expect(figure.colours[material], `${material} wears the ${preset} colour`).toBe(hex);
  }
  expect(figure.colours.k1_tunic ?? figure.colours.k1_accent, "the coat colour is drawn").toBeTruthy();
}

/** Mean luma (0-255) of the canvas over the room, right of the house panel and below the hints. */
async function roomLuma(page: Page): Promise<number> {
  const png = PNG.sync.read(await page.locator("canvas").screenshot());
  let sum = 0;
  let n = 0;
  for (let y = Math.floor(png.height * 0.15); y < png.height * 0.85; y++) {
    for (let x = Math.floor(png.width * 0.35); x < png.width * 0.95; x++) {
      const i = (y * png.width + x) * 4;
      sum += 0.2126 * png.data[i] + 0.7152 * png.data[i + 1] + 0.0722 * png.data[i + 2];
      n++;
    }
  }
  return sum / n;
}

async function passportPanel(page: Page): Promise<Locator> {
  await menuButton(page, "Business passport");
  const panel = page.getByRole("dialog", { name: "Business passport" });
  await expect(panel).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  return panel;
}

async function openWizard(page: Page): Promise<Locator> {
  await menuButton(page, "Build a shop");
  const panel = page.getByRole("dialog", { name: "Build your shop" });
  await expect(panel).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  return panel;
}

/**
 * What another signed-in user is served about the draft listing: whether it is in GET /builders
 * (the catalogue list) or in GET /world/houses (the street). Read in that user's own page.
 */
const draftSeenBy = (page: Page) =>
  page.evaluate(async (name) => {
    // A refusal would hide the draft trivially: both reads must succeed for the check to mean anything.
    const read = async (path: string) => {
      const res = await fetch(path);
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      return JSON.stringify(await res.json());
    };
    return { builders: (await read("/api/builders")).includes(name), street: (await read("/api/world/houses")).includes(name) };
  }, LISTING.name);

/**
 * The fixture admin, signed in through the menu's email sign-in (devCode in test runs), as in
 * passport.spec.ts. The admin is not the owner: the draft listing stays hidden from them before
 * and after the approval, until the shop opens (B1).
 */
async function approveAsAdmin(browser: Browser, merchantId: string) {
  // A small window: the admin's world renders beside the owner's on one machine.
  const page = await (await browser.newContext({ viewport: { width: 960, height: 600 } })).newPage();
  try {
    await page.context().addCookies([{ name: "nervix_session", value: "sess_fixture_admin", domain: "127.0.0.1", path: "/" }]);
    await page.goto("/");
    // The queue is a menu panel: the admin needs the menu, not the rendered world.
    await page.getByTestId("side-menu").click({ timeout: 60_000 });
    await page.getByRole("button", { name: "Sign in with email" }).click();
    const account = page.getByRole("region", { name: "Account" });
    await account.getByLabel("Email").fill("usr_admin_fixture@fixture.nervix.invalid");
    await account.getByRole("button", { name: "Send code" }).click();
    const code = (await account.locator(".panel__hint strong").textContent())?.trim() ?? "";
    expect(code).toMatch(/^\d{6}$/);
    await account.getByLabel("6-digit code").fill(code);
    await account.getByRole("button", { name: "Verify" }).click();
    await expect(account).toHaveCount(0);
    expect(await draftSeenBy(page), "a draft listing is hidden from other users before approval").toEqual({ builders: false, street: false });
    await menuButton(page, "Passport queue");
    const queue = page.getByRole("dialog", { name: "Passport queue" });
    await expect(queue).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
    const row = queue.getByTestId(`passport-queue-${merchantId}`);
    await expect(row).toContainText(BUSINESS);
    await row.getByRole("button", { name: `Approve ${merchantId}` }).click();
    await expect(queue.getByTestId("passport-queue-notice")).toHaveText(`${merchantId}: approved.`);
    expect(await draftSeenBy(page), "approval alone publishes no listing: the shop is not open").toEqual({ builders: false, street: false });
  } finally {
    await page.context().close();
  }
}

const drawnSites = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nervixConstruction?: { plotId: string; sign: string | null }[] }).__nervixConstruction ?? []);

test.describe.configure({ timeout: 480_000 });
test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test("a brand-new user goes from sign-up to an open shop without a reload or a database write", async ({ page, browser }) => {
  const problems = watchProblems(page);
  const shot = (name: string) => page.screenshot({ path: join(EVIDENCE, `${name}.png`) });

  // 1. Sign up through the gate, then finish the profile from the name chip.
  await signUpThroughGate(page, "journey");
  await expect.poll(() => player(page), { timeout: 90_000 }).not.toBeNull();
  const card = await openCardFromChip(page);
  await card.getByLabel("Display name").fill(PROFILE_NAME);
  await card.getByRole("button", { name: /save/i }).click();
  await expect(card).toHaveCount(0);

  // 2. The Burgundy preset: the player wears it at once, and again after a reload (B6).
  await menuButton(page, "Appearance");
  const picker = page.getByTestId("avatar-picker");
  // A new player starts in a sculpted hero body; the colours dress the classic one.
  await picker.getByTestId("avatar-body-k1").click();
  await picker.locator(`[data-preset="${PRESET}"]`).click();
  await picker.getByRole("button", { name: "Save appearance" }).click();
  await expect(picker).toHaveAttribute("data-saved-preset", PRESET, { timeout: 15_000 });
  await picker.getByRole("button", { name: "Close" }).click();
  await closeMenu(page);
  await expectWearing(page, PRESET);
  await shot("01-burgundy-saved");
  await page.reload();
  await expect.poll(() => player(page), { timeout: 90_000 }).not.toBeNull();
  await expectWearing(page, PRESET);

  // 3. The Merchant membership, first month free. A new merchant gets no house from it (B2).
  await menuButton(page, "Membership");
  const membership = page.getByRole("dialog", { name: "Membership" });
  await expect(membership).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  await membership.getByRole("button", { name: "Choose Merchant" }).click();
  await expect(membership.getByTestId("membership-status")).toHaveAttribute("data-status", "trial", { timeout: 20_000 });
  await expect(membership.getByTestId("membership-unlock")).toContainText("choose a plot in Build a shop");
  await expect(membership.getByTestId("membership-error")).toHaveCount(0);
  await shot("02-merchant-membership");
  await membership.getByRole("button", { name: "Close" }).click();

  // 4. The Business passport: the business name, NervixPay, the website proof and a first DRAFT listing (B1).
  let panel = await passportPanel(page);
  await panel.getByLabel("Business name").fill(BUSINESS);
  await panel.getByTestId("passport-business-name").getByRole("button", { name: "Save name" }).click();
  await expect(panel.getByLabel("Business name")).toHaveValue(BUSINESS);
  await expect(panel.getByTestId("passport-error")).toHaveCount(0);
  await panel.getByLabel("NervixPay merchant id").fill(NERVIXPAY);
  await panel.getByRole("button", { name: "Connect" }).click();
  await expect(panel.getByTestId("passport-step-nervixpay")).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  await panel.getByLabel("Website").fill(ORIGIN);
  await panel.getByRole("button", { name: "Start website proof" }).click();
  const token = ((await panel.getByTestId("passport-token").textContent()) ?? "").trim();
  expect(token).toMatch(/^[0-9a-f]{32}$/);
  // The test-only zone file stands in for the merchant's DNS (NERVIX_PASSPORT_TEST_ZONE).
  writePassportZone(apiPort, { [`_nervix.${new URL(ORIGIN).hostname}`]: [`nervix-verify=${token}`] });
  await panel.getByRole("button", { name: "Check" }).click();
  await expect(panel.getByTestId("passport-step-website")).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  const draft = panel.getByTestId("passport-draft-listing");
  await draft.getByLabel("Listing name").fill(LISTING.name);
  await draft.getByLabel("Description").fill(LISTING.description);
  await draft.getByLabel("Price").fill(LISTING.price);
  await draft.getByRole("button", { name: "Add listing" }).click();
  await panel.getByRole("radio", { name: new RegExp(LISTING.name) }).check({ timeout: 20_000 });
  await panel.getByRole("button", { name: "Use this offer" }).click();
  await expect(panel.getByTestId("passport-step-offer")).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  await expect(panel.getByTestId("passport-status")).toHaveAttribute("data-status", "ready", { timeout: 20_000 });
  await shot("03-passport-ready");
  await panel.getByRole("button", { name: "Close" }).click();

  // The draft stays hidden from everyone else until the shop opens (asserted in the admin's page).
  const merchantId = await page.evaluate(async () => ((await (await fetch("/api/me/passport")).json()) as { merchantId: string }).merchantId);
  expect(merchantId).toMatch(/^[A-Za-z0-9_:-]+$/);

  // 5. An admin approves the passport in the queue.
  await approveAsAdmin(browser, merchantId);
  panel = await passportPanel(page);
  await expect(panel.getByTestId("passport-status")).toHaveAttribute("data-status", "approved", { timeout: 20_000 });
  await expect(panel.getByTestId("passport-business-name-hint")).toHaveText(
    `Your shop name is locked to your verified business name: ${BUSINESS}. Contact support to change it.`);
  await panel.getByRole("button", { name: "Close" }).click();
  await closeMenu(page);

  // 6. Stand in front of the plot, then hold it in the wizard: the scaffold appears without a reload (B3).
  const plots = await page.evaluate(async () => (await (await fetch("/slice/manifest.json")).json()).runtime_layout.plots) as ManifestPlot[];
  const [ox, oz] = plots.find((p) => p.id === PLOT)!.outward;
  const L = await layout(page);
  for (const [x, z] of TO_PLOT) await walkRoute(page, x, z, 1.0, L);
  await walkRoute(page, SCAFFOLD_VIEW.x, SCAFFOLD_VIEW.z, 0.8, L);
  await faceYaw(page, Math.atan2(ox, oz));
  expect((await drawnSites(page)).map((s) => s.plotId)).not.toContain(PLOT);
  let wizard = await openWizard(page);
  // B2: neither the membership nor the approval put the house on a plot; the hold below does.
  await expect(wizard.getByTestId("deed-step-plot")).not.toHaveAttribute("data-state", "done");
  await wizard.getByLabel("Free plots").selectOption(PLOT);
  await wizard.getByRole("button", { name: "Hold this plot" }).click();
  await expect(wizard.getByTestId("deed-step-plot")).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  await expect(wizard.getByTestId("deed-held")).toContainText(`Plot ${PLOT}`);
  await wizard.getByRole("button", { name: "Close", exact: true }).click();
  await closeMenu(page);
  await expect.poll(async () => (await drawnSites(page)).find((s) => s.plotId === PLOT)?.sign ?? null, { timeout: 15_000 }).toBe("Coming soon");
  await page.waitForTimeout(800);
  await shot("04-scaffold-without-reload");

  // 7. The wizard: the name is the business name, locked with a clear message (B4); interior, welcome, open.
  wizard = await openWizard(page);
  await expect(wizard.getByLabel("Shop name")).toHaveValue(BUSINESS);
  await expect(wizard.getByLabel("Shop name")).toBeDisabled();
  await expect(wizard.getByTestId("deed-name-notice")).toHaveText(
    `Your shop name is locked to your verified business name: ${BUSINESS}. Contact support to change it.`);
  await expect(wizard.getByTestId("deed-step-name")).toHaveAttribute("data-state", "done");
  await wizard.getByRole("radio", { name: "Gallery" }).check();
  await wizard.getByRole("button", { name: "Save interior" }).click();
  await expect(wizard.getByTestId("deed-step-interior")).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  await wizard.getByLabel("Welcome line").fill("Brass lamps, hand made.");
  await wizard.getByRole("button", { name: "Save welcome" }).click();
  await expect(wizard.getByTestId("deed-step-welcome")).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  await expect(wizard.getByTestId("deed-blocker")).toHaveCount(0);
  await wizard.getByRole("button", { name: "Open my shop" }).click();
  await expect(wizard.getByTestId("deed-open")).toBeVisible({ timeout: 20_000 });
  await expect(wizard.getByTestId("deed-link")).toHaveAttribute("href", `/h/${SLUG}`);
  await expect(wizard.getByTestId("deed-error")).toHaveCount(0);
  await shot("05-shop-open");
  await wizard.getByRole("button", { name: "Close", exact: true }).click();
  await closeMenu(page);

  // 8. The door prompt shows on the same page (B5); the shop opens under the business name.
  await expect.poll(async () => (await drawnSites(page)).map((s) => s.plotId), { timeout: 15_000 }).not.toContain(PLOT);
  for (const [x, z] of TO_DOOR) await walkRoute(page, x, z, 0.8, L);
  await walkRoute(page, DOOR_STAND.x, DOOR_STAND.z, 0.8, L);
  await expect(page.getByTestId("place-hint")).toContainText(`Enter ${BUSINESS}`, { timeout: 20_000 });
  await shot("06-door-prompt-without-reload");
  await page.keyboard.press("e");
  await expect.poll(() => placeOf(page), { timeout: 20_000 }).toBe(`house:${PLOT}`);
  await page.waitForTimeout(2500);
  await shot("07-inside-the-shop");
  expect(await roomLuma(page), "the shop interior is lit, not a cellar").toBeGreaterThan(INTERIOR_MIN_LUMA);

  // 9. The shop's own address opens it straight away.
  await page.goto(`/h/${SLUG}`);
  await page.locator("canvas").waitFor();
  await expect.poll(() => placeOf(page), { timeout: 60_000 }).toBe(`house:${PLOT}`);
  await page.waitForTimeout(2000);
  await shot("08-deep-link");

  expect(problems, "no page errors and no root-unmount warnings").toEqual([]);
});
