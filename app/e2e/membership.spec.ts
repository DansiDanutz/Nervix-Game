import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, type Locator, type Page } from "@playwright/test";

/**
 * M3 memberships, client side, against the real NODE_ENV=test server and a
 * throwaway database. A fresh player signs up through the gate, completes the
 * profile, opens Membership from the menu and sees the server's four plans.
 * Choosing Merchant starts the free first month (the server decides); paying
 * the next month goes through the server's demo adapter, which signs a paid
 * event for the same webhook verification a real NervixPay delivery uses.
 * The client cannot forge a price or a payment, and Cancel shows the end date.
 */

const EVIDENCE = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "evidence", "m3");
const DAY = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

interface Plan { id: string; name: string; priceMinor: number; currency: string; trialDays: number }
interface MembershipView { status: string; plan: string; build: boolean; endsAt: string | null; cancelAtPeriodEnd: boolean; test: boolean }

/** A same-origin fetch from the page, the way the client itself talks to the API. */
const api = (page: Page, path: string, body?: unknown) =>
  page.evaluate(async ({ path, body }) => {
    const res = await fetch(`/api${path}`, body === undefined ? undefined : {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  }, { path, body });

const myMembership = async (page: Page) => (await api(page, "/me/membership")).body as MembershipView;
const shot = (page: Page, name: string) => page.screenshot({ path: join(EVIDENCE, name) });

async function signUp(page: Page, email: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "New here? Create an account" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Create account" }).click();
  const code = (await page.locator(".gate__hint strong").textContent())?.trim() ?? "";
  expect(code).toMatch(/^\d{6}$/);
  await page.getByPlaceholder("6-digit code").fill(code);
  await page.getByRole("button", { name: "Verify" }).click();
  await page.locator("canvas").waitFor();
}

async function openMembership(page: Page): Promise<Locator> {
  await page.getByTestId("side-menu").click();
  await page.getByRole("button", { name: "Membership" }).click();
  const panel = page.getByRole("dialog", { name: "Membership" });
  await expect(panel).toHaveAttribute("data-state", "ready");
  return panel;
}

const price = (p: Plan) => (p.priceMinor === 0 ? "$0 / month" : `$${(p.priceMinor / 100).toFixed(2)} ${p.currency} / month`);

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test("a fresh player chooses Merchant, pays through the demo adapter, cannot forge a price, and cancels", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    // 1. Sign up, complete the profile, open Membership: the four plans with the server's prices.
    await signUp(page, `m3-buyer-${Date.now()}@example.com`);
    // The first untouched frame: nothing opens by itself on arrival.
    await expect(page.getByTestId("membership-panel")).toHaveCount(0);
    expect((await api(page, "/me/profile", {})).status).toBe(200);
    const me0 = (await api(page, "/me")).body as { level: string };
    expect(me0.level).toBe("browse");
    const refusedBefore = await api(page, "/merchants/provision", { businessType: "merchant" });
    expect(refusedBefore.status).toBe(403);
    expect(refusedBefore.body.error).toBe("insufficient_level");

    const served = (await api(page, "/memberships/plans")).body as { plans: Plan[] };
    expect(served.plans.map((p) => p.id)).toEqual(["free", "creator", "merchant", "both"]);
    expect(served.plans.map((p) => p.priceMinor)).toEqual([0, 299, 799, 999]);

    const panel = await openMembership(page);
    await expect(panel.locator(":focus")).toHaveText("Membership");
    await expect(panel.getByRole("list", { name: "Plans" }).getByRole("listitem")).toHaveCount(4);
    for (const p of served.plans) {
      await expect(panel.getByTestId(`membership-price-${p.id}`)).toHaveText(price(p));
    }
    await expect(panel.getByText("First month free")).toHaveCount(3);
    await expect(panel.getByTestId("membership-status")).toHaveAttribute("data-status", "none");
    await shot(page, "01-plans.png");

    // 2. Choose Merchant: active with the first month free, and /me says build.
    await panel.getByRole("button", { name: "Choose Merchant" }).click();
    const status = panel.getByTestId("membership-status");
    await expect(status).toHaveAttribute("data-status", "trial");
    await expect(status).toHaveAttribute("data-plan", "merchant");
    await expect(status).toContainText("Active · first month free");
    await expect(status).toContainText("Test");
    await expect(panel.getByTestId("membership-plan-merchant")).toContainText("Current");
    const me1 = (await api(page, "/me")).body as { level: string; subscription: { active: boolean; source: string } };
    expect(me1.level).toBe("build");
    expect(me1.subscription).toEqual({ active: true, source: "trial" });
    // The house flow is unlocked: provisioning now passes the level gate (a new account has no verified merchant yet).
    await expect(panel.getByTestId("membership-unlock")).toHaveAttribute("data-level", "build");
    const provision = await api(page, "/merchants/provision", { businessType: "merchant" });
    expect(provision.body?.error).not.toBe("insufficient_level");
    const trial = await myMembership(page);
    await shot(page, "02-merchant-first-month-free.png");

    // The next month goes through checkout and the server's demo adapter (a signed webhook).
    await panel.getByRole("button", { name: "Pay next month" }).click();
    await expect.poll(async () => (await myMembership(page)).endsAt).not.toBe(trial.endsAt);
    const paid = await myMembership(page);
    expect(Date.parse(paid.endsAt ?? "") - Date.parse(trial.endsAt ?? "")).toBe(30 * 86_400_000);
    await expect(panel.getByTestId("membership-detail")).toHaveText(`Renews on ${DAY.format(Date.parse(paid.endsAt ?? ""))}.`);

    // 3. The client cannot forge a price, a plan or a payment.
    const unknownPlan = await api(page, "/memberships/checkout", { plan: "merchant_cheap", priceMinor: 1 });
    expect(unknownPlan.status).toBe(400);
    expect(unknownPlan.body.error).toBe("unknown_plan");
    const forgedPrice = await api(page, "/memberships/checkout", { plan: "both", priceMinor: 1, amountMinor: 1, currency: "EUR" });
    expect(forgedPrice.status).toBe(200);
    expect(forgedPrice.body.order).toMatchObject({ plan: "both", priceMinor: 999, currency: "USDC" });
    const unsigned = await api(page, "/webhooks/nervixpay", { event: "payment.paid", orderId: `demo_${forgedPrice.body.order.id}`, amountReceived: "0.01" });
    expect(unsigned.status).toBe(401);
    const notMine = await api(page, "/memberships/demo/pay", { orderId: "mo_not_mine" });
    expect(notMine.status).toBe(404);
    expect((await myMembership(page)).plan).toBe("merchant");

    // 4. Cancel: ends at the period already granted.
    await panel.getByRole("button", { name: "Cancel membership" }).click();
    const ends = `Ends on ${DAY.format(Date.parse(paid.endsAt ?? ""))}.`;
    await expect(panel.getByTestId("membership-detail")).toHaveText(ends);
    const cancelled = await myMembership(page);
    expect(cancelled).toMatchObject({ status: "trial", plan: "merchant", cancelAtPeriodEnd: true, endsAt: paid.endsAt });
    await expect(panel.getByRole("button", { name: "Cancel membership" })).toHaveCount(0);
    await shot(page, "03-cancelled-ends-on.png");

    // Esc closes the dialog and focus goes back to the menu button.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("membership-panel")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Membership" })).toBeFocused();
  } finally {
    await context.close();
  }
});
