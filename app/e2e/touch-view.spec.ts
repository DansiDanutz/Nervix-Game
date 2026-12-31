import { expect, test, type Page } from "@playwright/test";
import { layout, placeOf, player, signInAs } from "./helpers/walk";
import { padButton, planRoute, touchWalkTo } from "./helpers/touchWalk";
import { signUpThroughGate } from "./helpers/newVisitor";
import { worldReady } from "./helpers/frames";

/**
 * What a touch player sees, at the three shapes a touch screen comes in (emulated): their own figure
 * on screen without covering the fountain, the chat folded into a button until it is asked for, and
 * the house assistant's button clear of Run, Enter and Exit. Driven by touch alone.
 */
const SIZES = [
  { name: "phone upright", width: 390, height: 844 },
  { name: "phone sideways", width: 844, height: 390 },
  { name: "desktop view on touch", width: 1180, height: 820 },
] as const;
const MIN_TOUCH_PX = 44;
/** Share of the screen width that must stay free between the figure and either edge. */
const EDGE_NDC = 0.95;
/** The largest share of the screen a folded chat may take. */
const FOLDED_SHARE = 0.03;

type Ndc = { minX: number; maxX: number; minY: number; maxY: number };
type Probe = { loaded: boolean; fountainScreen: { x: number; y: number }; sightline: string | null };
type Rect = { x: number; y: number; width: number; height: number };
const meets = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const probe = (page: Page) => page.evaluate(() => (window as unknown as { __nervixArrival?: Probe }).__nervixArrival ?? null);
const hintBox = async (page: Page) => (await page.getByTestId("place-hint").boundingBox())!;
const KEY_WORDS = /WASD|mouse|Shift|Q\/R|\bEsc\b|E \/ Enter/;
/** The 1.8 m figure's box on screen. The arrival probe's own box also holds the name plate's anchor and is far wider. */
const figureBox = (page: Page): Promise<Ndc> => page.evaluate(() => {
  const w = window as unknown as { __nervixPlayer: { x: number; z: number }; __nervixScene: { camera: { matrixWorldInverse: { elements: number[] }; projectionMatrix: { elements: number[] } } } };
  const mul = (m: number[], v: number[]) => [0, 1, 2, 3].map((i) => m[i] * v[0] + m[i + 4] * v[1] + m[i + 8] * v[2] + m[i + 12] * v[3]);
  const { camera } = w.__nervixScene;
  const pts = [-0.35, 0.35].flatMap((dx) => [-0.35, 0.35].flatMap((dz) => [0, 1.8].map((y) => {
    const c = mul(camera.projectionMatrix.elements, mul(camera.matrixWorldInverse.elements, [w.__nervixPlayer.x + dx, y, w.__nervixPlayer.z + dz, 1]));
    return { x: c[0] / c[3], y: c[1] / c[3] };
  })));
  return { minX: Math.min(...pts.map((p) => p.x)), maxX: Math.max(...pts.map((p) => p.x)), minY: Math.min(...pts.map((p) => p.y)), maxY: Math.max(...pts.map((p) => p.y)) };
});
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

/** The pad's buttons, by their words. */
const padBoxes = (page: Page) => page.locator('[data-testid="touch-controls"] button').evaluateAll((all) =>
  all.map((el) => { const r = el.getBoundingClientRect(); return { name: el.getAttribute("aria-label") ?? el.textContent ?? "", x: r.x, y: r.y, width: r.width, height: r.height }; }));

async function touchToHouse(page: Page) {
  const L = await layout(page);
  const d = L.plaza.test_builder_door;
  const at = { x: d.x + Math.sin(d.yaw) * 1.2, z: d.z + Math.cos(d.yaw) * 1.2 };
  const p = (await player(page))!;
  const route = planRoute({ x: p.x, z: p.z }, at, L.plaza.obstacles);
  for (const wp of route.slice(0, -1)) await touchWalkTo(page, wp.x, wp.z, 0.9);
  await touchWalkTo(page, at.x, at.z, 1);
  await expect(page.getByTestId("place-hint")).toContainText("Enter Test Builder");
}

for (const { name, width, height } of SIZES) {
  test.describe(`${name} (${width}x${height})`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test("on arrival the player is on screen, the fountain is clear and the chat is one button", async ({ page }) => {
      test.setTimeout(150_000);
      await signUpThroughGate(page, `touchview${width}`);
      await worldReady(page);
      await expect.poll(async () => (await probe(page))?.loaded ?? false, { timeout: 60_000 }).toBe(true);
      await page.waitForTimeout(1200);
      await shot(page, `${width}-arrival`);

      const a = await figureBox(page);
      const { fountainScreen: f, sightline } = (await probe(page))!;
      expect(sightline ?? "").toMatch(/^fountain/i);
      expect(Math.abs(f.x)).toBeLessThan(0.3);
      const where = JSON.stringify(a);
      expect(a.minX, `figure ${where}`).toBeGreaterThan(-EDGE_NDC);
      expect(a.maxX, `figure ${where}`).toBeLessThan(EDGE_NDC);
      expect(f.x > a.minX && f.x < a.maxX && f.y > a.minY && f.y < a.maxY, `figure ${where} over the fountain ${JSON.stringify(f)}`).toBe(false);

      await expect(page.getByText(/press t\b/i)).toHaveCount(0);
      await expect(page.getByPlaceholder(/press t\b/i)).toHaveCount(0);
      await expect(page.getByTestId("player-chat-input")).toHaveCount(0);
      const toggle = page.getByTestId("player-chat-toggle");
      const box = (await toggle.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(MIN_TOUCH_PX);
      expect((box.width * box.height) / (width * height)).toBeLessThan(FOLDED_SHARE);
      const figure = { x: ((a.minX + 1) / 2) * width, y: ((1 - a.maxY) / 2) * height, width: ((a.maxX - a.minX) / 2) * width, height: ((a.maxY - a.minY) / 2) * height };
      expect(meets(box, figure), `chat ${JSON.stringify(box)} over the figure ${JSON.stringify(figure)}`).toBe(false);
      for (const pad of await padBoxes(page)) expect(meets(box, pad), `chat over ${pad.name}`).toBe(false);

      const hint = await hintBox(page);
      expect(await page.getByTestId("hint-stack").textContent()).not.toMatch(KEY_WORDS);
      for (const other of [...await padBoxes(page), { name: "chat", ...box }]) expect(meets(hint, other), `hint over ${other.name}`).toBe(false);

      await toggle.tap();
      await expect(page.getByTestId("player-chat-input")).toBeFocused();
      await page.getByTestId("player-chat-input").fill("hello square");
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("player-chat-log")).toContainText("hello square");
      await shot(page, `${width}-chat-open`);
      await toggle.tap();
      await expect(page.getByTestId("player-chat-input")).toHaveCount(0);

      const from = (await player(page))!;
      const { fountain } = (await layout(page)).plaza;
      const far = Math.hypot(fountain.x - from.x, fountain.z - from.z);
      await touchWalkTo(page, from.x + ((fountain.x - from.x) * 3) / far, from.z + ((fountain.z - from.z) * 3) / far, 1.2);
      const line = page.locator(".guide-pointer__text");
      await expect(line).toBeVisible({ timeout: 10_000 });
      await expect(line).not.toContainText(/press/i);
      await shot(page, `${width}-guide-line`);
      const now = await figureBox(page);
      const head = { x: ((now.minX + 1) / 2) * width, y: ((1 - now.maxY) / 2) * height, width: ((now.maxX - now.minX) / 2) * width, height: 20 };
      const said = (await line.boundingBox())!;
      expect(meets(said, head), `the guide's line ${JSON.stringify(said)} over the figure's head ${JSON.stringify(head)}`).toBe(false);
    });

    test("in a house the assistant's button, its chat and the menu leave Run, Enter and Exit free", async ({ page }) => {
      test.setTimeout(240_000);
      await signInAs(page, "sess_fixture_visitor");
      await touchToHouse(page);
      const atDoor = await hintBox(page);
      for (const pad of await padBoxes(page)) expect(meets(atDoor, pad), `door hint over ${pad.name}`).toBe(false);
      await padButton(page, "Enter").tap();
      await expect.poll(() => placeOf(page), { timeout: 30_000 }).toBe("house:slot-12");
      const talk = page.getByTestId("talk-open");
      await expect(talk).toBeVisible();
      await page.waitForTimeout(800);
      await shot(page, `${width}-house`);

      const clear = async (testId: string) => {
        const box = (await page.getByTestId(testId).boundingBox())!;
        const others = [...await padBoxes(page), { name: "chat", ...(await page.getByTestId("player-chat-toggle").boundingBox())! }, { name: "Menu", ...(await page.getByTestId("side-menu").boundingBox())! }];
        expect(others.filter((o) => meets(box, o)).map((o) => o.name), `${testId} at ${JSON.stringify(box)}`).toEqual([]);
        expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height, `${testId} whole on screen: ${JSON.stringify(box)}`).toBe(true);
        return box;
      };
      expect((await clear("talk-open")).height).toBeGreaterThanOrEqual(MIN_TOUCH_PX);
      await padButton(page, "Run").tap();
      await expect(padButton(page, "Run")).toHaveAttribute("aria-pressed", "true");

      await talk.tap();
      await expect(page.getByTestId("talk-merchant")).toBeVisible();
      await clear("interior-panels");
      await shot(page, `${width}-house-talk`);
      await page.getByRole("button", { name: "Close chat" }).last().tap();
      await expect(talk).toBeVisible();

      expect(await page.getByTestId("hint-stack").textContent()).not.toMatch(KEY_WORDS);
      await expect(padButton(page, "Exit")).toBeVisible();
      await clear("place-hint");
      await padButton(page, "Exit").tap();
      await expect.poll(() => placeOf(page), { timeout: 30_000 }).toBe("plaza");
    });
  });
}
