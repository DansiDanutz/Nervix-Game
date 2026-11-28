import { expect, type Page } from "@playwright/test";

/** Signs a brand-new visitor up through the gate's UI (email, the dev code shown in the hint, Verify). */
export async function signUpThroughGate(page: Page, tag: string) {
  await page.goto("/");
  await page.getByRole("button", { name: /new here/i }).click();
  await page.getByLabel("Email").fill(`${tag}_${Date.now()}@fixture.nervix.invalid`);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  const code = (await page.locator(".gate__hint strong").textContent())?.trim() ?? "";
  expect(code).toMatch(/^\d{6}$/);
  await page.getByPlaceholder("6-digit code").fill(code);
  await page.getByRole("button", { name: "Verify" }).click();
}

/** The access level the server reports for the signed-in visitor. */
export const level = (page: Page) => page.evaluate(async () => ((await (await fetch("/api/me")).json()) as { level: string }).level);

/** Holds matching requests until the returned release() is called; `all` holds every one, else only the first. */
export async function holdRequests(page: Page, pattern: string, all: boolean) {
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  let first = true;
  await page.route(pattern, async (route) => {
    if (all || first) {
      first = false;
      await held;
    }
    // The page may have abandoned the request meanwhile (the arrival stall deadline aborts it).
    await route.continue().catch(() => undefined);
  });
  return () => release();
}
