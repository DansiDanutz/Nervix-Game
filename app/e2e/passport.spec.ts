import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, type Browser, type Locator, type Page } from "@playwright/test";
import { e2ePorts } from "./ports";
import { writePassportZone } from "./helpers/passportZone";
import { signInAs } from "./helpers/walk";

/**
 * M14-lite Business Passport, client side, against the real NODE_ENV=test
 * server and a throwaway database. A merchant member (a fixture subscriber
 * with build access and a merchant record) opens the passport from the menu
 * and walks the three steps; every status shown is the server's. The website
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
  await expect(panel).toHaveAttribute("data-state", "ready");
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

const step = (panel: Locator, kind: string) => panel.getByTestId(`passport-step-${kind}`);

/** Steps 1 and 2 through the panel: the account, then the site and its token (published to the test zone). */
async function connectAndProve(panel: Locator, { account, origin }: { account: string; origin: string }) {
  await panel.getByLabel("NervixPay merchant id").fill(account);
  await panel.getByRole("button", { name: "Connect" }).click();
  await expect(step(panel, "nervixpay")).toHaveAttribute("data-state", "done");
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
  await expect(step(panel, "offer")).toHaveAttribute("data-state", "done");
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
test.describe.configure({ timeout: 240_000 });

test.beforeAll(() => {
  mkdirSync(EVIDENCE, { recursive: true });
  writePassportZone(apiPort, zone);
});

test("a merchant member completes the three steps, reaches ready, and the admin's approval shows in the panel", async ({ browser }) => {
  const owner = await signedIn(browser, "sess_fixture_test");
  const admin = await signedInAdmin(browser);
  try {
    // Nothing opens by itself on arrival; the menu opens a labelled dialog with focus on its title.
    await expect(owner.getByTestId("passport-panel")).toHaveCount(0);
    const panel = await openPassport(owner);
    await expect(panel.locator(":focus")).toHaveText("Business passport");
    await expect(panel.getByTestId("passport-status")).toHaveAttribute("data-status", "incomplete");
    for (const kind of ["nervixpay", "website", "offer"]) await expect(step(panel, kind)).toHaveAttribute("data-state", "todo");
    await shot(panel, "01-passport-incomplete.png");

    // Steps 1 and 2: the account, then the site and its random token.
    const { token, host } = await connectAndProve(panel, { account: "demo_test_builder", origin: "https://test-builder.example.com" });
    await shot(step(panel, "website"), "02-website-token.png");

    // A check before the record exists fails the website step, with the reason.
    await panel.getByRole("button", { name: "Check" }).click();
    await expect(step(panel, "website")).toHaveAttribute("data-state", "failed");
    await expect(panel.getByTestId("passport-detail-website")).toContainText("No DNS TXT record was found.");
    await shot(step(panel, "website"), "03-website-check-failed.png");

    // Publish the TXT record (in the test zone) and check again: verified by DNS TXT.
    publishTxt(`_nervix.${host}`, `nervix-verify=${token}`);
    await panel.getByRole("button", { name: "Check" }).click();
    await expect(step(panel, "website")).toHaveAttribute("data-state", "done");
    await expect(panel.getByTestId("passport-detail-website")).toHaveText("Verified by a DNS TXT record: https://test-builder.example.com");
    await expect(panel.getByTestId("passport-status")).toHaveAttribute("data-status", "incomplete");

    // Step 3: the first offer, from the merchant's own listings. All three parts pass: ready.
    await chooseOffer(panel, "Test Builder Widget · 7.50 EUR");
    await expect(panel.getByTestId("passport-detail-offer")).toHaveText("Test Builder Widget · 7.50 EUR");
    const status = panel.getByTestId("passport-status");
    await expect(status).toHaveAttribute("data-status", "ready");
    await expect(status).toContainText("Ready · waiting for approval");
    await shot(panel, "04-ready-waiting-for-approval.png");

    // The owner cannot approve itself, and a forged status in a body is ignored.
    expect((await api(owner, "/admin/passports/mer_test/approve", {})).status).toBe(403);
    const forged = await api(owner, "/merchants/mer_test/passport/offer", { listingId: "off_test_1", status: "approved", decidedBy: "usr_test" });
    expect(forged.status).toBe(200);
    expect(forged.body.passport.status).toBe("ready");

    // The admin sees it in the ready queue (without the token) and approves it.
    const { queue, row } = await openQueueRow(admin, "mer_test");
    await expect(row).toContainText("demo_test_builder");
    await expect(row).toContainText("https://test-builder.example.com (DNS TXT)");
    await expect(row).not.toContainText(token);
    // What the admin judges the business by: its offer as listed and a link to the site.
    await expect(row.getByTestId("passport-queue-offer-mer_test")).toContainText("Test Builder Widget · 7.50 EUR");
    await expect(row.getByRole("link", { name: "https://test-builder.example.com" })).toHaveAttribute("rel", "noopener noreferrer");
    await shot(queue, "05-admin-queue.png");
    await row.getByRole("button", { name: "Approve mer_test" }).click();
    await expect(queue.getByTestId("passport-queue-notice")).toHaveText("mer_test: approved.");
    await expect(queue.getByTestId("passport-queue-mer_test")).toHaveCount(0);

    // The owner's panel shows the server's decision.
    const after = await reopenPassport(owner);
    await expect(after.getByTestId("passport-status")).toHaveAttribute("data-status", "approved");
    await expect(after.getByTestId("passport-status")).toContainText("Approved");
    await expect(after.getByRole("button", { name: "Check" })).toBeDisabled();
    await shot(after, "06-approved.png");
  } finally {
    await owner.context().close();
    await admin.context().close();
  }
});

test("the admin rejects a ready passport with a reason, and the owner sees the reason", async ({ browser }) => {
  const owner = await signedIn(browser, "sess_fixture_dangg");
  const admin = await signedInAdmin(browser);
  try {
    const panel = await openPassport(owner);
    // The offer first this time: the order of the steps is the merchant's choice.
    await chooseOffer(panel, "DanGG Table Seat · 17.50 EUR");
    // An unknown NervixPay account is refused by the server's lookup (the demo adapter knows only demo_ ids).
    await panel.getByLabel("NervixPay merchant id").fill("npm_not_a_demo_account");
    await panel.getByRole("button", { name: "Connect" }).click();
    await expect(panel.getByTestId("passport-error")).toHaveText("No NervixPay account has that id.");
    await expect(step(panel, "nervixpay")).toHaveAttribute("data-state", "todo");
    const { token, host } = await connectAndProve(panel, { account: "demo_dangg", origin: "https://dangg-shop.example.com" });
    publishTxt(`_nervix.${host}`, `nervix-verify=${token}`);
    await panel.getByRole("button", { name: "Check" }).click();
    await expect(panel.getByTestId("passport-status")).toHaveAttribute("data-status", "ready");

    const { queue, row } = await openQueueRow(admin, "mer_dangg");
    // A reject needs a reason: the client says so before the server would.
    await row.getByRole("button", { name: "Reject mer_dangg" }).click();
    await expect(row.getByRole("alert")).toHaveText("Give a reason for the merchant.");
    await row.getByLabel("Reason for rejecting mer_dangg").fill("The website is a parked domain");
    await row.getByRole("button", { name: "Reject mer_dangg" }).click();
    await expect(queue.getByTestId("passport-queue-notice")).toHaveText("mer_dangg: rejected.");

    const after = await reopenPassport(owner);
    const status = after.getByTestId("passport-status");
    await expect(status).toHaveAttribute("data-status", "rejected");
    await expect(after.getByTestId("passport-status-detail")).toContainText("Reason: The website is a parked domain.");
    await shot(after, "07-rejected-with-reason.png");
  } finally {
    await owner.context().close();
    await admin.context().close();
  }
});
