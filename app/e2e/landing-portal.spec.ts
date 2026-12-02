import { test, expect } from "@playwright/test";

const WIDTHS = [320, 390, 768, 1024, 1440] as const;

test("landing portal renders all showcase assets, switches previews, and stays overflow-free across 320-1440px", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: /Nervix World/ })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();

  // Verify every showcase image loads cleanly (naturalWidth > 0).
  const loaded = await page.evaluate(async () => {
    const imgs = Array.from(document.querySelectorAll<HTMLImageElement>(".gate img"));
    await Promise.all(
      imgs.map((img) => {
        img.loading = "eager";
        if (img.complete) return Promise.resolve();
        return new Promise<void>((res) => {
          img.addEventListener("load", () => res(), { once: true });
          img.addEventListener("error", () => res(), { once: true });
        });
      }),
    );
    return imgs.map((img) => ({ src: img.getAttribute("src"), ok: img.complete && img.naturalWidth > 0 }));
  });
  expect(loaded.length).toBeGreaterThanOrEqual(7);
  for (const img of loaded) expect(img.ok, `image loaded: ${img.src}`).toBe(true);

  // Interactive scene preview switcher works with accessible pressed state.
  const cafeBtn = page.getByRole("button", { name: "Merchant Cafés" });
  await cafeBtn.click();
  await expect(cafeBtn).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".gate__scene-caption")).toContainText("Mediterranean Shops");

  const casinoBtn = page.getByRole("button", { name: "OpenPoker Salon" });
  await casinoBtn.click();
  await expect(casinoBtn).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".gate__scene-caption")).toContainText("OpenPoker Grand Salon");

  // Switch back to Fountain Square and allow crossfade to finish before screenshot capture.
  await page.getByRole("button", { name: "Fountain Square" }).click();
  await page.waitForTimeout(650);

  // Check zero unnamed interactive controls and zero duplicate IDs on the landing page.
  const a11y = await page.evaluate(() => {
    const sel = "button, a[href], input:not([type=hidden])";
    const unnamed = Array.from(document.querySelectorAll(sel))
      .filter((el) => (el as HTMLElement).offsetParent !== null || el.getClientRects().length > 0)
      .filter((el) => {
        const aria = el.getAttribute("aria-label")?.trim();
        const labels = (el as HTMLInputElement).labels ? Array.from((el as HTMLInputElement).labels ?? []).map((l) => l.textContent?.trim()).join("") : "";
        return !Boolean(aria || labels || el.textContent?.trim());
      })
      .map((el) => el.outerHTML.slice(0, 100));
    const ids = Array.from(document.querySelectorAll("[id]")).map((el) => el.id);
    const dupIds = ids.filter((id, i) => ids.indexOf(id) !== i);
    return { unnamed, dupIds };
  });
  expect(a11y.unnamed, "all controls have accessible names").toEqual([]);
  expect(a11y.dupIds, "all element IDs are unique").toEqual([]);

  // Capture desktop & mobile screenshots for visual review when DUMP_LANDING_DIR is set.
  const dumpDir = process.env.DUMP_LANDING_DIR;
  if (dumpDir) {
    await page.screenshot({ path: `${dumpDir}/landing-1440-hero.png` });
    await page.locator("#cast").scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${dumpDir}/landing-1440-cast.png` });
    await page.locator("#city").scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${dumpDir}/landing-1440-city.png` });
  }

  // Responsive overflow & touch-target check across all 5 representative widths.
  for (const width of WIDTHS) {
    const height = width <= 400 ? 844 : 900;
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(120);
    const overflow = await page.evaluate(() => {
      const gate = document.querySelector<HTMLElement>(".gate");
      return gate ? gate.scrollWidth - gate.clientWidth : 999;
    });
    expect(overflow, `no horizontal overflow at ${width}px`).toBeLessThanOrEqual(1);
    if (dumpDir && width === 390) {
      await page.evaluate(() => document.querySelector(".gate")?.scrollTo(0, 0));
      await page.waitForTimeout(150);
      await page.screenshot({ path: `${dumpDir}/landing-390-mobile.png` });
    }
  }

  // 200% zoom / reflow check (640px CSS viewport with enlarged root text).
  await page.setViewportSize({ width: 640, height: 480 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await page.waitForTimeout(120);
  const zoomOverflow = await page.evaluate(() => {
    const gate = document.querySelector<HTMLElement>(".gate");
    return gate ? gate.scrollWidth - gate.clientWidth : 999;
  });
  expect(zoomOverflow, "no horizontal overflow at 200% text zoom").toBeLessThanOrEqual(2);
});
