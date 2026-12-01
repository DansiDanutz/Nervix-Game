import { test, expect, type Browser, type Page } from "@playwright/test";

/**
 * M1 (T1, T5): campaign writes need the merchant's verified owner, payment is
 * never confirmed from a request body, and the API refuses form posts and
 * cross-site cookie writes. Fixture sessions only (NODE_ENV=test server).
 */

async function openAs(browser: Browser, session: string): Promise<Page> {
  const context = await browser.newContext();
  await context.addCookies([{ name: "nervix_session", value: session, domain: "127.0.0.1", path: "/" }]);
  const page = await context.newPage();
  await page.goto("/");
  await page.locator("canvas").waitFor();
  return page;
}

const DRAFT = Object.freeze({
  id: "cmp_e2e_m1", placementId: "plaza-1", startsAt: "2031-01-01T00:00:00Z", endsAt: "2031-01-08T00:00:00Z", creative: { text: "M1" },
});

test("AdsPanel shows the refusal when a non-owner creates a campaign", async ({ browser }) => {
  const page = await openAs(browser, "sess_fixture_visitor");
  try {
    await page.getByTestId("side-menu").click();
    await page.getByRole("button", { name: "Advertising" }).click();
    const panel = page.getByRole("region", { name: "Advertising" });
    await panel.getByLabel("Creative text").fill("Not my merchant");
    await panel.getByRole("button", { name: "Create" }).click();
    await expect(panel.locator(".panel__error")).toBeVisible();
    await expect(panel.getByRole("button", { name: /Pay/ })).toHaveCount(0);
    expect((await (await page.request.get("/api/campaigns")).json()).campaigns).toEqual([]);
  } finally {
    await page.context().close();
  }
});

test("campaign writes need the owner, and pay never trusts verified:true", async ({ browser }) => {
  const page = await openAs(browser, "sess_fixture_openplayers");
  try {
    const cross = await page.request.post("/api/campaigns", { data: { ...DRAFT, merchantId: "mer_test" } });
    expect(cross.status()).toBe(403);
    const pay = await page.request.post("/api/campaigns/cmp_e2e_m1/pay", { data: { verified: true } });
    expect(pay.status()).toBe(403);
  } finally {
    await page.context().close();
  }
});

test("form posts get 415 and cross-site cookie writes get 403", async ({ browser }) => {
  const page = await openAs(browser, "sess_fixture_openplayers");
  try {
    const form = await page.request.post("/api/me/profile", { form: { x: "1" } });
    expect(form.status()).toBe(415);
    const foreign = await page.request.post("/api/me/profile", { data: {}, headers: { origin: "https://evil.example" } });
    expect(foreign.status()).toBe(403);
    const same = await page.evaluate(async () => (await fetch("/api/me/profile", {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}",
    })).status);
    expect(same).toBe(200);
    const headers = (await page.request.get("/api/health")).headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin");
  } finally {
    await page.context().close();
  }
});
