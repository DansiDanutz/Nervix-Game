import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, type Browser, type Locator, type Page } from "@playwright/test";
import { e2ePorts } from "./ports";
import { writePassportZone } from "./helpers/passportZone";
import { signInAs } from "./helpers/walk";

/**
 * M14-lite Business Passport, client side, against the real NODE_ENV=test
 * server and a throwaway database. A pending merchant member (the E2E-only
 * passport fixture: build access from a membership trial row, an unverified
 * merchant, an unpublished house) opens the passport from the menu and walks
 * the three steps; every status shown is the server's, and the approval is
 * what verifies the merchant. The website
 * check reads a test-only DNS zone file (NERVIX_PASSPORT_TEST_ZONE), so no
 * test touches real DNS, the internet or NervixPay (the demo account adapter
 * answers for ids starting demo_). An admin then approves one passport and
 * rejects another with a reason, and each owner's panel shows the decision.
 */

const EVIDENCE = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "evidence", "m14");
const { apiPort } = e2ePorts(process.env);
const TOKEN = /^[0-9a-f]{32}$/;

/** Every TXT record published so far: tests add to it, never replace another test's record. */
const zone: Record<string, string[]> = {};
const publishTxt = (name: string, value: string) => {
  zone[name] = [value];
  writePassportZone(apiPort, zone);
};

/** The dialog itself (it scrolls inside the side column, so a page shot would cut it off). */
const shot = (dialog: Locator, name: string) => dialog.screenshot({ path: join(EVIDENCE, name) });

/** A same-origin request from the page, the way the client itself talks to the API. */
const api = (page: Page, path: string, body?: unknown) =>
  page.evaluate(async ({ path, body }) => {
    const res = await fetch(`/api${path}`, body === undefined ? undefined : {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  }, { path, body });

async function openFromMenu(page: Page, button: string, dialog: string): Promise<Locator> {
  await page.getByTestId("side-menu").click();
  await page.getByRole("button", { name: button }).click();
  const panel = page.getByRole("dialog", { name: dialog });
  // A loaded machine renders two world pages slowly: give the first load of the panel time.
  await expect(panel).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  return panel;
}

const openPassport = (page: Page) => openFromMenu(page, "Business passport", "Business passport");

async function reopenPassport(page: Page): Promise<Locator> {
  await page.reload();
  await page.locator("canvas").waitFor();
  return openPassport(page);
}

async function signedIn(browser: Browser, session: string): Promise<Page> {
  // Clipboard permissions let the Copy buttons be checked by reading the clipboard back.
  const page = await (await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] })).newPage();
  await signInAs(page, session);
  return page;
}

/**
 * The fixture admin, signed in through the menu's email sign-in (devCode in test runs): the client learns the
 * admin role only from that verified sign-in, as for the existing admin panel. The server checks it on every call.
 */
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

/**
 * The owner and the admin world pages, booted together (as player-chat and presence-place do): under
 * SwiftShader a page booting beside a plaza that already renders steadily may not draw its first frame.
 */
const bootTogether = (browser: Browser, ownerSession: string): Promise<[Page, Page]> =>
  Promise.all([signedIn(browser, ownerSession), signedInAdmin(browser)]);

const step = (panel: Locator, kind: string) => panel.getByTestId(`passport-step-${kind}`);

const BADGE_WORDS = Object.freeze({ todo: "To do", done: "Done", failed: "Failed" });

/** A step's state as the server reports it, and the badge word the merchant reads. */
async function expectStep(panel: Locator, kind: string, state: keyof typeof BADGE_WORDS) {
  await expect(step(panel, kind)).toHaveAttribute("data-state", state);
  await expect(step(panel, kind).locator(".passport__badge")).toHaveText(BADGE_WORDS[state]);
}

/** Steps 1 and 2 through the panel: the account, then the site and its token (published to the test zone). */
async function connectAndProve(panel: Locator, { account, origin }: { account: string; origin: string }) {
  await panel.getByLabel("NervixPay merchant id").fill(account);
  await panel.getByRole("button", { name: "Connect" }).click();
  await expectStep(panel, "nervixpay", "done");
  await expect(panel.getByTestId("passport-detail-nervixpay")).toHaveText(`Connected: ${account}`);

  await panel.getByLabel("Website").fill(origin);
  await panel.getByRole("button", { name: "Start website proof" }).click();
  const token = (await panel.getByTestId("passport-token").textContent())?.trim() ?? "";
  expect(token).toMatch(TOKEN);
  const host = new URL(origin).hostname;
  await expect(panel.getByTestId("passport-dns-name")).toHaveText(`_nervix.${host}`);
  await expect(panel.getByTestId("passport-dns-value")).toHaveText(`nervix-verify=${token}`);
  await expect(panel.getByTestId("passport-meta")).toHaveText(`<meta name="nervix-verify" content="${token}">`);
  // Labelled DNS fields (the host as providers want it) and a Copy button for each value.
  await expect(panel.getByTestId("passport-dns-type")).toHaveText("TXT");
  await expect(panel.getByTestId("passport-dns-host")).toHaveText(`_nervix.${host.split(".").slice(0, -2).join(".")}`);
  for (const name of ["Copy host", "Copy value", "Copy full name", "Copy meta tag"]) await expect(panel.getByRole("button", { name })).toBeVisible();
  await panel.getByRole("button", { name: "Copy value" }).click();
  await expect(panel.getByText("Value copied.")).toBeVisible();
  expect(await panel.page().evaluate(() => navigator.clipboard.readText())).toBe(`nervix-verify=${token}`);
  return { token, host };
}

async function chooseOffer(panel: Locator, label: string) {
  await panel.getByRole("radio", { name: label }).check();
  await panel.getByRole("button", { name: "Use this offer" }).click();
  await expectStep(panel, "offer", "done");
}

async function openQueueRow(admin: Page, merchantId: string): Promise<{ queue: Locator; row: Locator }> {
  const open = admin.getByRole("button", { name: "Passport queue" });
  if (!(await open.isVisible())) await admin.getByTestId("side-menu").click();
  await open.click();
  const queue = admin.getByRole("dialog", { name: "Passport queue" });
  await expect(queue).toHaveAttribute("data-state", "ready");
  const row = queue.getByTestId(`passport-queue-${merchantId}`);
  await expect(row).toBeVisible();
  return { queue, row };
}

// Two signed-in world pages render at once (the owner and the admin): allow more than the default 90 s.
test.describe.configure({ timeout: 360_000 });

test.beforeAll(() => {
  mkdirSync(EVIDENCE, { recursive: true });
  writePassportZone(apiPort, zone);
});

/** A verified-only merchant route: 403 unverified_merchant until the passport approval verifies the merchant. */
const addProduct = (page: Page, sku: string) =>
  api(page, "/merchants/mer_passport/products", { sku, name: "Starter Lamp Spare", unitAmountMinor: 500, currency: "EUR" });

test("a pending merchant member completes the three steps, reaches ready, and the admin's approval verifies the merchant", async ({ browser }) => {
  // usr_passport: build access from a real membership trial row, an unverified merchant, an unpublished house.
  const [owner, admin] = await bootTogether(browser, "sess_fixture_passport");
  try {
    const unverified = await addProduct(owner, "e2e-before");
    expect([unverified.status, unverified.body?.error]).toEqual([403, "unverified_merchant"]);

    // Nothing opens by itself on arrival; the menu opens a labelled dialog with focus on its title.
    await expect(owner.getByTestId("passport-panel")).toHaveCount(0);
    const panel = await openPassport(owner);
    await expect(panel.locator(":focus")).toHaveText("Business passport");
    await expect(panel.getByTestId("passport-status")).toHaveAttribute("data-status", "incomplete");
    for (const kind of ["nervixpay", "website", "offer"]) await expectStep(panel, kind, "todo");
    await shot(panel, "01-passport-incomplete.png");

    // Steps 1 and 2: the account, then the site and its random token.
    const { token, host } = await connectAndProve(panel, { account: "demo_passport_starter", origin: "https://passport-starter.example.com" });
    await shot(step(panel, "website"), "02-website-token.png");

    // A check before the record exists fails the website step, with the reason.
    await panel.getByRole("button", { name: "Check" }).click();
    await expectStep(panel, "website", "failed");
    await expect(panel.getByTestId("passport-detail-website")).toContainText("No DNS TXT record was found.");
    await shot(step(panel, "website"), "03-website-check-failed.png");

    // Publish the TXT record (in the test zone) and check again: verified by DNS TXT.
    publishTxt(`_nervix.${host}`, `nervix-verify=${token}`);
    await panel.getByRole("button", { name: "Check" }).click();
    await expectStep(panel, "website", "done");
    await expect(panel.getByTestId("passport-detail-website")).toHaveText("Verified by a DNS TXT record: https://passport-starter.example.com");
    await expect(panel.getByTestId("passport-status")).toHaveAttribute("data-status", "incomplete");

    // Step 3: the first offer, from the merchant's own listings. All three parts pass: ready.
    await chooseOffer(panel, "Starter Lamp · 12.00 EUR");
    await expect(panel.getByTestId("passport-detail-offer")).toHaveText("Starter Lamp · 12.00 EUR");
    const status = panel.getByTestId("passport-status");
    await expect(status).toHaveAttribute("data-status", "ready");
    await expect(status).toContainText("Ready · waiting for approval");
    await shot(panel, "04-ready-waiting-for-approval.png");

    // The owner cannot approve itself, and a forged status in a body is ignored.
    expect((await api(owner, "/admin/passports/mer_passport/approve", {})).status).toBe(403);
    const forged = await api(owner, "/merchants/mer_passport/passport/offer", { listingId: "off_passport_1", status: "approved", decidedBy: "usr_passport" });
    expect(forged.status).toBe(200);
    expect(forged.body.passport.status).toBe("ready");
    expect((await addProduct(owner, "e2e-ready")).status).toBe(403);

    // The admin sees it in the ready queue (without the token) and approves it.
    const { queue, row } = await openQueueRow(admin, "mer_passport");
    await expect(row).toContainText("Passport Starter Shop");
    await expect(row).toContainText("demo_passport_starter");
    await expect(row).toContainText("https://passport-starter.example.com (DNS TXT)");
    await expect(row).not.toContainText(token);
    // What the admin judges the business by: its offer as listed and a link to the site.
    await expect(row.getByTestId("passport-queue-offer-mer_passport")).toContainText("Starter Lamp · 12.00 EUR");
    await expect(row.getByRole("link", { name: "https://passport-starter.example.com" })).toHaveAttribute("rel", "noopener noreferrer");
    await shot(queue, "05-admin-queue.png");
    await row.getByRole("button", { name: "Approve mer_passport" }).click();
    await expect(queue.getByTestId("passport-queue-notice")).toHaveText("mer_passport: approved.");
    await expect(queue.getByTestId("passport-queue-mer_passport")).toHaveCount(0);

    // Approval verified the merchant: the verified-only route now works.
    expect((await addProduct(owner, "e2e-after")).status).toBe(200);

    // The owner's panel shows the server's decision.
    await admin.context().close();
    const after = await reopenPassport(owner);
    await expect(after.getByTestId("passport-status")).toHaveAttribute("data-status", "approved");
    await expect(after.getByTestId("passport-status")).toContainText("Approved");
    await expect(after.getByRole("button", { name: "Check" })).toBeDisabled();
    await shot(after, "06-approved.png");

    // Changing a part of an approved passport asks first; keeping the approval changes nothing.
    await after.getByLabel("NervixPay merchant id").fill("demo_passport_other");
    await after.getByRole("button", { name: "Connect" }).click();
    const confirm = after.getByTestId("passport-confirm");
    await expect(confirm).toContainText("Changing this sends your passport back for review");
    await shot(after, "08-confirm-edit-after-approval.png");
    await confirm.getByRole("button", { name: "Keep my approval" }).click();
    await expect(confirm).toHaveCount(0);
    await expect(after.getByTestId("passport-status")).toHaveAttribute("data-status", "approved");
  } finally {
    await owner.context().close();
    await admin.context().close();
  }
});

test("the admin rejects a ready passport with a reason, and the owner sees the reason", async ({ browser }) => {
  const [owner, admin] = await bootTogether(browser, "sess_fixture_openplayers");
  try {
    const panel = await openPassport(owner);
    // The offer first this time: the order of the steps is the merchant's choice.
    await chooseOffer(panel, "OpenPlayers Table Seat · 17.50 EUR");
    // An unknown NervixPay account is refused by the server's lookup (the demo adapter knows only demo_ ids).
    await panel.getByLabel("NervixPay merchant id").fill("npm_not_a_demo_account");
    await panel.getByRole("button", { name: "Connect" }).click();
    await expect(panel.getByTestId("passport-error")).toHaveText("No NervixPay account has that id.");
    await expectStep(panel, "nervixpay", "todo");
    const { token, host } = await connectAndProve(panel, { account: "demo_openplayers", origin: "https://openplayers-shop.example.com" });
    publishTxt(`_nervix.${host}`, `nervix-verify=${token}`);
    await panel.getByRole("button", { name: "Check" }).click();
    await expect(panel.getByTestId("passport-status")).toHaveAttribute("data-status", "ready");

    const { queue, row } = await openQueueRow(admin, "mer_openplayers");
    // A reject needs a reason: the client says so before the server would.
    await row.getByRole("button", { name: "Reject mer_openplayers" }).click();
    await expect(row.getByRole("alert")).toHaveText("Give a reason for the merchant.");
    await row.getByLabel("Reason for rejecting mer_openplayers").fill("The website is a parked domain");
    await row.getByRole("button", { name: "Reject mer_openplayers" }).click();
    await expect(queue.getByTestId("passport-queue-notice")).toHaveText("mer_openplayers: rejected.");

    await admin.context().close();
    const after = await reopenPassport(owner);
    const status = after.getByTestId("passport-status");
    await expect(status).toHaveAttribute("data-status", "rejected");
    await expect(after.getByTestId("passport-status-detail")).toContainText("Reason: The website is a parked domain.");
    await shot(after, "07-rejected-with-reason.png");

    // Checking again with nothing changed is refused while the rejection holds.
    await after.getByRole("button", { name: "Check" }).click();
    await expect(after.getByTestId("passport-error")).toHaveText(/Nothing changed since the rejection/);
    await expect(status).toHaveAttribute("data-status", "rejected");

    // A real fix: another website, proven, then Check puts it back in the queue.
    await after.getByLabel("Website").fill("https://openplayers-real.example.com");
    await after.getByRole("button", { name: "Start website proof" }).click();
    await expect(after.getByTestId("passport-dns-name")).toHaveText("_nervix.openplayers-real.example.com");
    const fixedToken = (await after.getByTestId("passport-token").textContent())?.trim() ?? "";
    expect(fixedToken).not.toBe(token);
    expect(fixedToken).toMatch(TOKEN);
    publishTxt("_nervix.openplayers-real.example.com", `nervix-verify=${fixedToken}`);
    // The owner's checks are budgeted (3, then one per interval): retry until the budget refills.
    await expect(async () => {
      await after.getByRole("button", { name: "Check" }).click();
      await expect(step(after, "website")).toHaveAttribute("data-state", "done", { timeout: 2_000 });
    }).toPass({ timeout: 30_000, intervals: [3_000] });
    await expectStep(after, "website", "done");
    await expect(status).toHaveAttribute("data-status", "ready");
    await expect(status).toContainText("Ready · waiting for approval");
  } finally {
    await owner.context().close();
    await admin.context().close();
  }
});
