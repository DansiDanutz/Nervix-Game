import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { dragLook, layout, placeOf, player, signInAs, walkTo, walkToTestBuilderDoor } from "./helpers/walk";

/**
 * AV2 hero bodies. A fresh player picks the A13 "Merchant" body in the Appearance panel, saves it,
 * and the local avatar becomes the hero GLB (K1 only while it loads): idle standing, the gait clip
 * while walking, the body kept across a reload. The server refuses a body outside the contract. A
 * merchant NPC near the camera is drawn as a hero and still turns to its talk clip.
 *
 * Reads the DEV hooks window.__nervixAvatar (SkinnedAvatar, local player: look, clip, body) and
 * window.__nervixScene. Screenshots: docs/evidence/av2/after-*.png.
 */
const EVIDENCE = "../docs/evidence/av2";
const HERO = "a13_merchant";
const DISABLED = /\[avatar\] skinned avatar disabled/;
/** Margin around the player's projected box for the close-up crop (px). */
const CLOSE_UP_MARGIN_PX = 60;
const HERO_HEIGHT_M = 1.8;

type AvatarView = { look: "pending" | "skinned" | "fallback"; preset: string; clip: string | null; body: string };

const avatar = (page: Page) => page.evaluate(() => (window as unknown as { __nervixAvatar?: AvatarView }).__nervixAvatar ?? null);
const myAvatar = async (page: Page) => (await page.request.get("/api/me/avatar")).json() as Promise<{ preset: string; body: string; source: string }>;

function watchWarnings(page: Page): string[] {
  const seen: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "warning" || m.type() === "error") seen.push(m.text());
  });
  return seen;
}

async function enterAsFreshPlayer(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /create an account|sign up|new here/i }).first().click().catch(() => {});
  await page.getByLabel("Email").fill(`hero_${Date.now()}@fixture.nervix.invalid`);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  const code = (await page.locator(".gate__hint strong").textContent())?.trim() ?? "";
  await page.getByPlaceholder("6-digit code").fill(code);
  await page.getByRole("button", { name: "Verify" }).click();
  await page.locator("canvas").waitFor();
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
}

/** The local player group holds the hero figure (hero_avatar_<id>), not a K1 one. */
const playerFigure = (page: Page) =>
  page.evaluate(() => {
    type O = { name: string; getObjectByName(n: string): O | undefined; traverse(f: (o: O) => void): void };
    const p = (window as unknown as { __nervixScene?: { scene: O } }).__nervixScene?.scene.getObjectByName("player");
    if (!p) return null;
    const names: string[] = [];
    p.traverse((o) => {
      if (o.name.startsWith("hero_avatar_") || o.name.startsWith("skinned_avatar_")) names.push(o.name);
    });
    return names;
  });

/** The player's projected screen box (head to feet), from the live camera, in page pixels. */
const playerBox = (page: Page) =>
  page.evaluate((h) => {
    type M = { elements: number[] };
    const w = window as unknown as { __nervixScene?: { camera: { matrixWorldInverse: M; projectionMatrix: M } }; __nervixPlayer?: { x: number; z: number } };
    const cam = w.__nervixScene?.camera;
    const me = w.__nervixPlayer;
    if (!cam || !me) return null;
    const apply = (m: number[], v: number[]) => [0, 1, 2, 3].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] * v[3]);
    const pts = [0, h].flatMap((y) => [-0.45, 0.45].map((d) => {
      const clip = apply(cam.projectionMatrix.elements, apply(cam.matrixWorldInverse.elements, [me.x + d, y, me.z + d, 1]));
      return { x: ((clip[0] / clip[3] + 1) / 2) * innerWidth, y: ((1 - clip[1] / clip[3]) / 2) * innerHeight };
    }));
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  }, HERO_HEIGHT_M);

/** A full frame and a crop around the player. */
async function closeUp(page: Page, name: string) {
  await page.screenshot({ path: `${EVIDENCE}/${name}.png` });
  const box = await playerBox(page);
  const view = page.viewportSize();
  if (!box || !view) return;
  const x = Math.max(0, Math.floor(box.x0 - CLOSE_UP_MARGIN_PX));
  const y = Math.max(0, Math.floor(box.y0 - CLOSE_UP_MARGIN_PX));
  const width = Math.min(view.width - x, Math.ceil(box.x1 - box.x0 + 2 * CLOSE_UP_MARGIN_PX));
  const height = Math.min(view.height - y, Math.ceil(box.y1 - box.y0 + 2 * CLOSE_UP_MARGIN_PX));
  if (width > 0 && height > 0) await page.screenshot({ path: `${EVIDENCE}/${name}-closeup.png`, clip: { x, y, width, height } });
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test("a fresh player picks the Merchant hero body in the creator and walks in it", async ({ page }) => {
  test.setTimeout(180_000);
  const warnings = watchWarnings(page);
  await enterAsFreshPlayer(page);
  expect((await myAvatar(page)).body, "a new player starts on the K1 body").toBe("k1");

  await page.getByTestId("side-menu").click();
  await page.getByRole("button", { name: "Appearance" }).click();
  const picker = page.getByTestId("avatar-picker");
  await expect(picker).toBeVisible();
  await expect(picker.getByTestId("avatar-body-k1")).toHaveAttribute("aria-checked", "true");
  await expect(picker.getByTestId("avatar-body-a15_traveler")).toBeVisible();
  await picker.getByTestId(`avatar-body-${HERO}`).click();
  await expect(picker.getByTestId(`avatar-body-${HERO}`)).toHaveAttribute("aria-checked", "true");
  await picker.getByRole("button", { name: "Save appearance" }).click();
  await expect(picker).toHaveAttribute("data-saved-body", HERO, { timeout: 15_000 });
  expect((await myAvatar(page)).body).toBe(HERO);
  await picker.getByRole("button", { name: "Close" }).click();
  const closeMenu = page.getByRole("button", { name: "Close menu" });
  if (await closeMenu.isVisible()) await closeMenu.click();

  await expect
    .poll(async () => {
      const v = await avatar(page);
      return v ? `${v.look}:${v.body}` : null;
    }, { timeout: 60_000, message: "the local avatar never became the hero" })
    .toBe(`skinned:${HERO}`);
  expect(await playerFigure(page)).toEqual([`hero_avatar_${HERO}`]);
  await expect.poll(async () => (await avatar(page))?.clip, { timeout: 10_000 }).toBe("idle");

  // Focus the game (a tiny drag), then walk out into the square, seen from behind.
  await dragLook(page, 2);
  await page.waitForTimeout(600);
  await closeUp(page, "after-player-idle");
  const start = (await player(page))!;
  await page.keyboard.down("w");
  try {
    // CT1's 4.2 m/s plays the hero's jog at the rate its stride needs (heroGait, locomotion.test.ts).
    await expect.poll(async () => (await avatar(page))?.clip, { timeout: 5_000, message: "walking never played the gait clip" }).toBe("run");
    await page.waitForTimeout(500);
    await closeUp(page, "after-player-walk");
    expect((await avatar(page))?.body, "still the hero while moving").toBe(HERO);
  } finally {
    await page.keyboard.up("w");
  }
  const end = (await player(page))!;
  expect(Math.hypot(end.x - start.x, end.z - start.z), "the hero actually walked").toBeGreaterThan(1);
  await expect.poll(async () => (await avatar(page))?.clip, { timeout: 5_000 }).toBe("idle");

  await page.reload();
  await expect.poll(() => player(page), { timeout: 90_000 }).not.toBeNull();
  await expect
    .poll(async () => (await avatar(page))?.body ?? null, { timeout: 60_000, message: "the hero body did not survive a reload" })
    .toBe(HERO);
  expect(warnings.filter((w) => DISABLED.test(w))).toEqual([]);
});

test("the server refuses a body outside the contract; the client is never trusted", async ({ page }) => {
  await signInAs(page, "sess_fixture_test");
  const before = await myAvatar(page);
  for (const body of ["a99", "https://evil.example/x.glb", "../kits/av2/a13_merchant.glb"]) {
    const r = await page.request.put("/api/me/avatar", { data: { preset: "linen", body } });
    expect(r.status(), body).toBe(400);
    expect((await r.json()).error).toBe("invalid_avatar");
  }
  expect(await myAvatar(page)).toEqual(before);
});

test("a merchant NPC near the camera is an AV2 hero and still talks to a near player", async ({ page }) => {
  test.setTimeout(180_000);
  await signInAs(page, "sess_fixture_visitor");
  await walkToTestBuilderDoor(page, await layout(page));
  await page.keyboard.press("e");
  await expect.poll(() => placeOf(page)).toBe("house:slot-12");
  const npc = () =>
    page.evaluate(() => {
      type O = { name: string; userData: Record<string, unknown>; matrixWorld: { elements: number[] }; traverse(f: (o: O) => void): void };
      const scene = (window as unknown as { __nervixScene?: { scene: O } }).__nervixScene?.scene;
      let found: { body: string | null; clip: string | null; x: number; z: number; hero: boolean } | null = null;
      scene?.traverse((o) => {
        if (found || !o.name.startsWith("merchant_npc_")) return;
        let view: { body?: string; clip?: string | null } | null = null;
        let hero = false;
        o.traverse((c) => {
          if (c.name === "skinned_avatar" && c.userData.avatar) view = c.userData.avatar as { body?: string; clip?: string | null };
          if (c.name.startsWith("hero_avatar_")) hero = true;
        });
        const e = o.matrixWorld.elements;
        const v = view as { body?: string; clip?: string | null } | null;
        found = { body: v?.body ?? null, clip: v?.clip ?? null, x: e[12], z: e[14], hero };
      });
      return found as { body: string | null; clip: string | null; x: number; z: number; hero: boolean } | null;
    });
  await expect
    .poll(async () => (await npc())?.body ?? null, { timeout: 60_000, message: "the merchant NPC never became a hero" })
    .toMatch(/^a1[35]_(merchant|traveler)$/);
  expect((await npc())?.hero).toBe(true);
  const at = (await npc())!;
  await walkTo(page, at.x, at.z, 2.4);
  await expect.poll(async () => (await npc())?.clip ?? null, { timeout: 8_000, message: "the hero NPC never talked" }).toBe("talk");
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${EVIDENCE}/after-npc.png` });
});
