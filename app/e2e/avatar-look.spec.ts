import { test, expect, type Browser, type Page } from "@playwright/test";
import { dragLook, layout, placeOf, player, signInAs, walkTo, walkToTestBuilderDoor } from "./helpers/walk";

/**
 * AV1 avatar look. The local player, the plaza pedestrians, the merchant NPCs and the remote crowd
 * all draw the K1 figure at one 1.8 m scale:
 * - a freshly signed-up player renders the SKINNED K1 avatar, never the fallback pawn, with no
 *   "[avatar] skinned avatar disabled" warning (the StrictMode mixer crash), plays idle standing
 *   and walk while walking;
 * - the pedestrians and the merchant NPC are skinned K1 figures, and the NPC talks when the player
 *   is near;
 * - remote players draw the instanced K1 crowd figure.
 *
 * Reads the DEV hooks window.__nervixAvatar (SkinnedAvatar, local player), window.__nervixScene
 * (SceneView) and window.__nervixCrowd (RemoteCrowd). Screenshots: docs/evidence/av1/after-*.png.
 */
const EVIDENCE = "../docs/evidence/av1";
const DISABLED = /\[avatar\] skinned avatar disabled/;
const K1_HEIGHT_M = 1.8;

type AvatarView = { look: "pending" | "skinned" | "fallback"; preset: string; clip: string | null };
type Figure = { name: string; skinned: boolean; look: string | null; clip: string | null; height: number; x: number; z: number };

const avatar = (page: Page) => page.evaluate(() => (window as unknown as { __nervixAvatar?: AvatarView }).__nervixAvatar ?? null);

/** Collects console warnings for the whole test. */
function watchWarnings(page: Page): string[] {
  const seen: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "warning" || m.type() === "error") seen.push(m.text());
  });
  return seen;
}

/**
 * Figures in the scene whose names start with `prefix`: skinned or not, the SkinnedAvatar readout
 * (userData.avatar), world height from the mesh bounds and the world x/z of the figure's root.
 */
const figures = (page: Page, prefix: string) =>
  page.evaluate((pre) => {
    type Geo = { boundingBox: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } } | null; computeBoundingBox(): void };
    type O = {
      name: string; visible: boolean; isSkinnedMesh?: boolean; isMesh?: boolean; geometry?: Geo;
      matrixWorld: { elements: number[] }; userData: Record<string, unknown>; traverse(f: (o: O) => void): void;
    };
    const hook = (window as unknown as { __nervixScene?: { scene: O } }).__nervixScene;
    if (!hook) return null;
    const out: { name: string; skinned: boolean; look: string | null; clip: string | null; height: number; x: number; z: number }[] = [];
    hook.scene.traverse((o) => {
      if (!o.name.startsWith(pre)) return;
      let skinned = false;
      let view = null as { look?: string; clip?: string | null } | null;
      let minY = Infinity;
      let maxY = -Infinity;
      o.traverse((c) => {
        if (c.isSkinnedMesh && c.visible) skinned = true;
        if (c.name === "skinned_avatar" && c.userData.avatar) view = c.userData.avatar as { look?: string; clip?: string | null };
        if (!c.isMesh || !c.visible || !c.geometry) return;
        if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
        const bb = c.geometry.boundingBox;
        if (!bb) return;
        const e = c.matrixWorld.elements;
        for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
          const wy = e[1] * x + e[5] * y + e[9] * z + e[13];
          minY = Math.min(minY, wy);
          maxY = Math.max(maxY, wy);
        }
      });
      const e = o.matrixWorld.elements;
      out.push({ name: o.name, skinned, look: view?.look ?? null, clip: view?.clip ?? null, height: maxY - minY, x: e[12], z: e[14] });
    });
    return out;
  }, prefix) as Promise<Figure[] | null>;

/** Fresh player through the normal gate: sign up, verify the demo code, enter. */
async function enterAsFreshPlayer(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /create an account|sign up|new here/i }).first().click().catch(() => {});
  await page.getByLabel("Email").fill(`avatar_${Date.now()}@fixture.nervix.invalid`);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  const code = (await page.locator(".gate__hint strong").textContent())?.trim() ?? "";
  await page.getByPlaceholder("6-digit code").fill(code);
  await page.getByRole("button", { name: "Verify" }).click();
  await page.locator("canvas").waitFor();
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
}

const isGpu = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nervixQuality?: { gpu?: unknown; tier?: string } }).__nervixQuality ?? null);

test("a fresh player renders the skinned K1 avatar: idle standing, walk while walking", async ({ page }) => {
  const warnings = watchWarnings(page);
  await enterAsFreshPlayer(page);
  await expect.poll(async () => (await avatar(page))?.look ?? null, { timeout: 60_000, message: "the local avatar never became skinned" }).toBe("skinned");
  const view = (await avatar(page))!;
  const local = await page.evaluate(
    (preset) => {
      const hook = (window as unknown as { __nervixScene?: { scene: { getObjectByName(n: string): { getObjectByName(n: string): unknown } | undefined } } }).__nervixScene;
      const p = hook?.scene.getObjectByName("player");
      return { player: !!p, skinned: !!p?.getObjectByName(`skinned_avatar_${preset}`) };
    },
    view.preset,
  );
  expect(local, "the player group holds skinned_avatar_<preset>").toEqual({ player: true, skinned: true });

  await page.waitForLoadState("networkidle");
  await expect.poll(async () => (await avatar(page))?.clip, { timeout: 10_000 }).toBe("idle");
  // On arrival the avatar faces where the camera looks: the player sees its back, not its face.
  const facing = await page.evaluate(() => ({
    heading: (window as unknown as { __nervixLocomotion?: { heading: number } }).__nervixLocomotion?.heading ?? Number.NaN,
    yaw: (window as unknown as { __nervixPlayer?: { yaw: number } }).__nervixPlayer?.yaw ?? Number.NaN,
  }));
  const lookHeading = Math.atan2(-Math.sin(facing.yaw), -Math.cos(facing.yaw));
  const off = Math.abs(Math.atan2(Math.sin(facing.heading - lookHeading), Math.cos(facing.heading - lookHeading)));
  expect(off, `avatar heading ${facing.heading} vs look ${lookHeading}`).toBeLessThan(0.2);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${EVIDENCE}/after-player.png` });

  // Focus the game (the gate leaves focus on its form): a tiny drag on the canvas.
  await dragLook(page, 2);
  await page.keyboard.down("w");
  try {
    await expect.poll(async () => (await avatar(page))?.clip, { timeout: 5_000, message: "walking never played the walk clip" }).toBe("walk");
    await page.screenshot({ path: `${EVIDENCE}/after-player-walk.png` });
  } finally {
    await page.keyboard.up("w");
  }
  await expect.poll(async () => (await avatar(page))?.clip, { timeout: 5_000, message: "standing again never returned to idle" }).toBe("idle");
  expect((await avatar(page))!.look).toBe("skinned");
  expect(warnings.filter((w) => DISABLED.test(w))).toEqual([]);
});

test("plaza pedestrians are skinned K1 figures at 1.8 m (GPU tier)", async ({ page }) => {
  const warnings = watchWarnings(page);
  await enterAsFreshPlayer(page);
  const quality = await isGpu(page);
  await expect.poll(async () => (await figures(page, "pedestrian_"))?.length ?? 0, { timeout: 30_000 }).toBeGreaterThan(0).catch(() => {});
  const walkers = (await figures(page, "pedestrian_")) ?? [];
  test.skip(walkers.length === 0, `pedestrians mount on the GPU tier only (quality ${JSON.stringify(quality)})`);
  for (const w of walkers) {
    expect(w.skinned, `${w.name} is skinned`).toBe(true);
    expect(Math.abs(w.height - K1_HEIGHT_M), `${w.name} height ${w.height}`).toBeLessThan(0.25);
  }
  // A high look over the square, so the walkers by the fountain read.
  await dragLook(page, 0, 120);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${EVIDENCE}/after-walker-plaza.png` });
  expect(warnings.filter((w) => DISABLED.test(w))).toEqual([]);
});

test("the merchant NPC is a skinned K1 figure at its station and talks when the player is near", async ({ page }) => {
  test.setTimeout(180_000);
  const warnings = watchWarnings(page);
  await signInAs(page, "sess_fixture_visitor");
  await walkToTestBuilderDoor(page, await layout(page));
  await page.keyboard.press("e");
  await expect.poll(() => placeOf(page)).toBe("house:slot-12");
  await expect
    .poll(async () => (await figures(page, "merchant_npc_"))?.find((f) => f.look === "skinned") ?? null, { timeout: 30_000, message: "no skinned merchant NPC" })
    .not.toBeNull();
  const npc = (await figures(page, "merchant_npc_"))!.find((f) => f.look === "skinned")!;
  expect(npc.skinned).toBe(true);
  expect(Math.abs(npc.height - K1_HEIGHT_M), `NPC height ${npc.height}`).toBeLessThan(0.25);

  const at = { x: npc.x, z: npc.z };
  await walkTo(page, at.x, at.z, 2.4);
  await expect
    .poll(async () => (await figures(page, npc.name))?.find((f) => f.name === npc.name)?.clip ?? null, { timeout: 8_000, message: "the NPC never talked to a near player" })
    .toBe("talk");
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${EVIDENCE}/after-npc.png` });
  expect(warnings.filter((w) => DISABLED.test(w))).toEqual([]);
});

/** A few presence bots standing just ahead of the street spawn, in a cookie-less page. */
async function startBots(browser: Browser, count: number) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/slice/manifest.json");
  await page.evaluate((n) => {
    const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/presence`;
    const sockets: WebSocket[] = [];
    for (let i = 0; i < n; i += 1) {
      const ws = new WebSocket(url);
      ws.onopen = () => {
        ws.send(JSON.stringify({ type: "join", district: "central-plaza", place: "plaza" }));
        const x = 13 - (i % 4) * 1.6;
        const z = -2.4 + Math.floor(i / 4) * 1.6;
        let seq = 0;
        setInterval(() => {
          seq += 1;
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "move", x, z, yaw: -Math.PI / 2, seq, place: "plaza" }));
        }, 200);
      };
      sockets.push(ws);
    }
    (window as unknown as { __bots?: WebSocket[] }).__bots = sockets;
  }, count);
  return ctx;
}

test("remote players draw the instanced K1 crowd figure at 1.8 m", async ({ page, browser }) => {
  const warnings = watchWarnings(page);
  const bots = await startBots(browser, 8);
  try {
    await signInAs(page, "sess_fixture_visitor");
    await expect.poll(async () => (await page.evaluate(() => (window as unknown as { __nervixCrowd?: { full: number } }).__nervixCrowd?.full ?? 0)), { timeout: 30_000 })
      .toBeGreaterThanOrEqual(8);
    const crowdFigure = () =>
      page.evaluate(() => {
        const hook = (window as unknown as { __nervixScene?: { scene: { getObjectByName(n: string): { userData: Record<string, unknown> } | undefined } } }).__nervixScene;
        return (hook?.scene.getObjectByName("remote_crowd")?.userData.figure ?? null) as { kind: string; heightM: number } | null;
      });
    // The pawn stands in until the K1 kit has loaded and the crowd figure is baked.
    await expect.poll(async () => (await crowdFigure())?.kind ?? null, { timeout: 30_000 }).toBe("k1");
    const look = await crowdFigure();
    expect(look, "crowd figure readout").toMatchObject({ kind: "k1" });
    expect(Math.abs((look as { heightM: number }).heightM - K1_HEIGHT_M)).toBeLessThan(0.25);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${EVIDENCE}/after-crowd.png` });
    expect(warnings.filter((w) => /\[crowd\] K1 crowd figure disabled/.test(w))).toEqual([]);
  } finally {
    await bots.close();
  }
});
