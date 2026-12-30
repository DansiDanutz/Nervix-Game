import { test, expect, type Page } from "@playwright/test";
import { layout, placeOf, signInAs, walkToTestBuilderDoor } from "./helpers/walk";

/**
 * Entering a house opens the merchant's own site inside the game. The site and
 * the server's answer about it are stubbed: E2E never reaches a real website.
 */
const SITE = "https://shop.e2e.test/";
const EVIDENCE = "../docs/evidence/house-site";

async function enterHouse(page: Page, framing: object) {
  await signInAs(page, "sess_fixture_visitor");
  await page.route(/\/api\/houses\/prop_test$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({ response: res, json: { ...body, house: { ...body.house, appUrl: SITE } } });
  });
  await page.route(/\/api\/houses\/prop_test\/site\?kind=app$/, (route) => route.fulfill({ json: { url: SITE, framing } }));
  await page.context().route(`${SITE}**`, (route) => route.fulfill({
    contentType: "text/html",
    body: "<!doctype html><title>Shop</title><body style='font:24px sans-serif;padding:40px'><h1>The merchant's own site</h1><button onclick=\"this.textContent='Clicked'\">Try it</button><script>try{top.location='https://evil.e2e.test/'}catch(e){document.title='held'}</script>",
  }));
  await walkToTestBuilderDoor(page, await layout(page));
  await page.keyboard.press("e");
  await expect.poll(() => placeOf(page)).toBe("house:slot-12");
}

test("entering a house opens its site inside the game; Esc returns to the room, then to the square", async ({ page }) => {
  test.setTimeout(180_000);
  await enterHouse(page, { known: true, frameAncestors: [], sameOriginOnly: false });
  const site = page.getByTestId("house-site");
  await expect(site).toBeVisible();
  await expect(site).toContainText("shop.e2e.test");
  const frame = page.frameLocator('[data-testid="house-site"] iframe');
  await frame.getByRole("button", { name: "Try it" }).click();
  await expect(frame.getByRole("button", { name: "Clicked" })).toBeVisible();
  expect(new URL(page.url()).hostname, "the site cannot navigate the game").toBe("127.0.0.1");
  await page.screenshot({ path: `${EVIDENCE}/site-in-house.png` });

  await site.getByRole("button", { name: "Back to the room" }).click();
  await expect(site).toHaveCount(0);
  expect(await placeOf(page)).toBe("house:slot-12");
  await page.getByRole("button", { name: "Open app" }).click();
  await expect(site).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(site).toHaveCount(0);
  expect(await placeOf(page), "the first Esc only closed the site").toBe("house:slot-12");
  await page.keyboard.press("Escape");
  await expect.poll(() => placeOf(page)).toBe("plaza");
});

test("a site that refuses other pages is offered in a new tab, never as a dead frame", async ({ page }) => {
  test.setTimeout(180_000);
  await enterHouse(page, { known: true, frameAncestors: [["'none'"]], sameOriginOnly: false });
  await expect(page.getByRole("link", { name: "Open app in a new tab" })).toHaveAttribute("href", SITE);
  await expect(page.getByTestId("house-site")).toHaveCount(0);
});

test("on a phone the site's whole address stays visible", async ({ page }) => {
  test.setTimeout(180_000);
  await enterHouse(page, { known: true, frameAncestors: [], sameOriginOnly: false });
  await expect(page.getByTestId("house-site")).toBeVisible();
  await page.setViewportSize({ width: 360, height: 640 });
  const host = page.locator(".house-site__host");
  const box = await host.evaluate((el) => ({ width: el.clientWidth, needed: el.scrollWidth, height: el.clientHeight }));
  expect(box.width).toBeGreaterThan(300);
  expect(box.needed).toBeLessThanOrEqual(box.width);
  expect(box.height).toBeGreaterThan(10);
});
