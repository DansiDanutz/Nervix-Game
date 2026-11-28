import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers/walk";

test.use({ hasTouch: true });
test("wheel, double-click and two-finger spread change world zoom", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  const zoom = () => page.evaluate(() => (window as unknown as { __nervixPlayer: { zoom: number } }).__nervixPlayer.zoom);
  const box = (await page.locator("canvas").boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 450);
  await expect.poll(zoom).toBeGreaterThan(1.5);
  await page.mouse.dblclick(x, y);
  await expect.poll(zoom).toBe(1);
  const cdp = await page.context().newCDPSession(page);
  const fingers = (span: number) => [{ x: x - span, y, id: 1 }, { x: x + span, y, id: 2 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(40) });
  for (const span of [50, 60, 70, 80])
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(span) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(zoom).toBeLessThan(0.65);
});
