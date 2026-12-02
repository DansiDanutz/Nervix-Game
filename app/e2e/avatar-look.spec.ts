import { test, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { PNG } from "pngjs";
import { dragLook, layout, placeOf, player, signInAs, walkTo, walkToTestBuilderDoor } from "./helpers/walk";

/**
 * AV1 avatar look. The local player, the plaza pedestrians, the merchant NPCs and the remote crowd
 * all draw a skinned figure at one 1.8 m scale. Since AV2 the default body is a sculpted hero
 * (shared/contracts/avatar-bodies.json), with the K1 figure as its stand-in while the hero loads:
 * - a freshly signed-up player renders the SKINNED default hero body (hero_avatar_a15_traveler),
 *   never the fallback pawn and not the K1 stand-in, with no "[avatar] skinned avatar disabled"
 *   warning (the StrictMode mixer crash), plays idle standing and, at CT1's 4.2 m/s walking speed,
 *   the run clip (a jog whose stride covers the ground; the walk clip carries pedestrians up to
 *   1.8 m/s);
 * - the pedestrians and the merchant NPC are skinned figures, and the NPC talks when the player
 *   is near;
 * - remote players: near ones are skinned K1 figures in their own preset (a burgundy player wears
 *   the long robe), mid ones the batched K1 figure baked per preset shape.
 * - the plaza fountain is not drawn black under the figures (the walker screenshot is checked).
 *
 * Reads the DEV hooks window.__nervixAvatar (SkinnedAvatar, local player), window.__nervixScene
 * (SceneView) and window.__nervixCrowd (RemoteCrowd). Screenshots: docs/evidence/av1/after-*.png.
 */
const EVIDENCE = "../docs/evidence/av1";
const DISABLED = /\[avatar\] skinned avatar disabled/;
const K1_HEIGHT_M = 1.8;
/** The body a new player wears: `default` in shared/contracts/avatar-bodies.json (the A15 traveler hero). */
const DEFAULT_BODY = "a15_traveler";

type AvatarView = { look: "pending" | "skinned" | "fallback"; preset: string; clip: string | null; body: string };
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
 *
 * World matrices are brought up to date first, as the renderer does before every draw. A figure
 * read between its mount and its first drawn frame still has identity matrices on its new children:
 * its flat contact-shadow plane then measures as an upright 1 m square and adds 0.5 m below the feet.
 */
const figures = (page: Page, prefix: string) =>
  page.evaluate((pre) => {
    type Geo = { boundingBox: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } } | null; computeBoundingBox(): void };
    type O = {
      name: string; visible: boolean; isSkinnedMesh?: boolean; isMesh?: boolean; geometry?: Geo;
      matrixWorld: { elements: number[] }; userData: Record<string, unknown>; traverse(f: (o: O) => void): void;
      updateWorldMatrix(parents: boolean, children: boolean): void;
    };
    const hook = (window as unknown as { __nervixScene?: { scene: O } }).__nervixScene;
    if (!hook) return null;
    const out: { name: string; skinned: boolean; look: string | null; clip: string | null; height: number; x: number; z: number }[] = [];
    hook.scene.traverse((o) => {
      if (!o.name.startsWith(pre)) return;
      o.updateWorldMatrix(true, true);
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

/** The fountain (manifest runtime_layout.plaza.fountain: centre 0,0, radius 4.1) on screen. */
const FOUNTAIN = { x: 0, z: 0, radius: 4.1, y: 0.6 };
/** A broken frame (the SSR black blob) reads near 0; the lit stone and water read far above. */
const FOUNTAIN_MIN_LUMA = 45;
const FOUNTAIN_MAX_DARK_SHARE = 0.2;
/** Below this luma (0-255) a pixel counts as black. */
const DARK_LUMA = 12;

/** The fountain's projected pixel box in the canvas (normalised 0..1), from the live camera. */
const fountainBox = (page: Page) =>
  page.evaluate((f) => {
    type M = { elements: number[] };
    const hook = (window as unknown as { __nervixScene?: { camera: { matrixWorldInverse: M; projectionMatrix: M } } }).__nervixScene;
    if (!hook) return null;
    const apply = (m: number[], v: number[]) => [0, 1, 2, 3].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] * v[3]);
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const view = apply(hook.camera.matrixWorldInverse.elements, [f.x + f.radius * Math.cos(a), f.y, f.z + f.radius * Math.sin(a), 1]);
      const clip = apply(hook.camera.projectionMatrix.elements, view);
      if (clip[3] <= 0) return null;
      pts.push({ x: (clip[0] / clip[3] + 1) / 2, y: (1 - clip[1] / clip[3]) / 2 });
    }
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  }, FOUNTAIN);

/**
 * Mean luma of the inner half of the fountain's screen box (canvas pixels only, no HTML overlays),
 * the share of near-black pixels in it, and the whole canvas's mean for reference.
 */
async function fountainLuma(page: Page) {
  const box = await fountainBox(page);
  expect(box, "the fountain is in front of the camera").not.toBeNull();
  const canvas = page.locator("canvas").first();
  const png = PNG.sync.read(await canvas.screenshot());
  const luma = (i: number) => 0.2126 * png.data[i] + 0.7152 * png.data[i + 1] + 0.0722 * png.data[i + 2];
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v)));
  const { x0, x1, y0, y1 } = box!;
  const [ix0, ix1] = [x0 + (x1 - x0) / 4, x1 - (x1 - x0) / 4].map((v) => clamp(v * png.width, png.width - 1));
  const [iy0, iy1] = [y0 + (y1 - y0) / 4, y1 - (y1 - y0) / 4].map((v) => clamp(v * png.height, png.height - 1));
  let sum = 0;
  let dark = 0;
  let n = 0;
  for (let y = iy0; y <= iy1; y++) for (let x = ix0; x <= ix1; x++) {
    const l = luma((y * png.width + x) * 4);
    sum += l;
    if (l < DARK_LUMA) dark += 1;
    n += 1;
  }
  let all = 0;
  for (let i = 0; i < png.data.length; i += 4) all += luma(i);
  return { fountain: n ? sum / n : 0, dark: n ? dark / n : 1, frame: all / (png.data.length / 4), pixels: n };
}

/**
 * The figures mounted under the local player group: hero_avatar_<body> for a sculpted hero,
 * skinned_avatar_<preset> for the K1 figure (the hero's stand-in while its GLB loads).
 */
const playerFigures = (page: Page) =>
  page.evaluate(() => {
    type O = { name: string; traverse(f: (o: O) => void): void };
    const hook = (window as unknown as { __nervixScene?: { scene: { getObjectByName(n: string): O | undefined } } }).__nervixScene;
    const p = hook?.scene.getObjectByName("player");
    if (!p) return null;
    const names: string[] = [];
    p.traverse((o) => {
      if (o.name.startsWith("hero_avatar_") || o.name.startsWith("skinned_avatar_")) names.push(o.name);
    });
    return names;
  });

test("a fresh player renders the skinned default hero body: idle standing, a planted-foot gait while walking", async ({ page }) => {
  const warnings = watchWarnings(page);
  await enterAsFreshPlayer(page);
  await expect.poll(async () => (await avatar(page))?.look ?? null, { timeout: 60_000, message: "the local avatar never became skinned" }).toBe("skinned");
  // The K1 stand-in is skinned too and comes first; the hero replaces it once its GLB has loaded.
  await expect.poll(async () => (await avatar(page))?.body ?? null, { timeout: 60_000, message: "the local avatar never drew the default hero body" }).toBe(DEFAULT_BODY);
  expect(await playerFigures(page), "the player group holds the default hero and no K1 stand-in").toEqual([`hero_avatar_${DEFAULT_BODY}`]);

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
    // 4.2 m/s is a jog: the run clip at 1.17x, whose stride matches the ground (k1Gait.test.ts).
    await expect.poll(async () => (await avatar(page))?.clip, { timeout: 5_000, message: "walking never played the gait clip" }).toBe("run");
    await page.screenshot({ path: `${EVIDENCE}/after-player-walk.png` });
  } finally {
    await page.keyboard.up("w");
  }
  await expect.poll(async () => (await avatar(page))?.clip, { timeout: 5_000, message: "standing again never returned to idle" }).toBe("idle");
  expect((await avatar(page))!.look).toBe("skinned");
  expect(warnings.filter((w) => DISABLED.test(w))).toEqual([]);
});

test("plaza pedestrians are skinned figures at 1.8 m (GPU tier)", async ({ page }) => {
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
  const luma = await fountainLuma(page);
  console.log(`[avatar-look] fountain luma ${JSON.stringify(luma)} quality ${JSON.stringify(quality)}`);
  expect(luma.fountain, `fountain mean luma ${luma.fountain.toFixed(1)} (frame ${luma.frame.toFixed(1)})`).toBeGreaterThan(FOUNTAIN_MIN_LUMA);
  expect(luma.dark, `share of near-black fountain pixels`).toBeLessThan(FOUNTAIN_MAX_DARK_SHARE);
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

/** A signed-in fixture player (sess_fixture_openplayers: saved preset burgundy, explicit k1 body) standing near the street spawn. */
async function startPlayerBot(browser: Browser, session: string, x: number, z: number): Promise<BrowserContext> {
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: "nervix_session", value: session, domain: "127.0.0.1", path: "/" }]);
  const page = await ctx.newPage();
  await page.goto("/slice/manifest.json");
  await page.evaluate(async () => {
    await fetch("/api/me/avatar", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ preset: "burgundy", body: "k1" }) });
  });
  await page.evaluate(({ x, z }) => {
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/presence`);
    let seq = 0;
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "join", district: "central-plaza", place: "plaza" }));
      setInterval(() => {
        seq += 1;
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "move", x, z, yaw: -Math.PI / 2, seq, place: "plaza" }));
      }, 200);
    };
    (window as unknown as { __bot?: WebSocket }).__bot = ws;
  }, { x, z });
  return ctx;
}

type NearView = { name: string; preset: string | null; robe: boolean | null; tunic: boolean | null; skinned: boolean };

/** The skinned near crowd figures: preset, and whether the long robe and knee tunic part nodes show. */
const nearCrowd = (page: Page) =>
  page.evaluate(() => {
    type O = { name: string; visible: boolean; isSkinnedMesh?: boolean; children: O[]; traverse(f: (o: O) => void): void; getObjectByName(n: string): O | undefined };
    const hook = (window as unknown as { __nervixScene?: { scene: O } }).__nervixScene;
    const crowd = hook?.scene.getObjectByName("remote_crowd");
    if (!crowd) return null;
    const out: NearView[] = [];
    for (const g of crowd.children.filter((c) => c.name.startsWith("crowd_near_"))) {
      let preset: string | null = null;
      let skinned = false;
      g.traverse((o) => {
        if (o.name.startsWith("skinned_avatar_")) preset = o.name.slice("skinned_avatar_".length);
        if (o.isSkinnedMesh && o.visible) skinned = true;
      });
      out.push({ name: g.name, preset, skinned, robe: g.getObjectByName("k1_robe_long")?.visible ?? null, tunic: g.getObjectByName("k1_tunic_knee")?.visible ?? null });
    }
    return out;
  }) as Promise<NearView[] | null>;

test("remote players: near ones skinned in their own preset (burgundy in the long robe), mid ones the batched K1 figure", async ({ page, browser }) => {
  const warnings = watchWarnings(page);
  const bots = await startBots(browser, 8);
  // 4 m in front of the visitor's street spawn (19, 0.6): inside the 8 m skinned near tier.
  const burgundy = await startPlayerBot(browser, "sess_fixture_openplayers", 15, -0.6);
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
    const shapes = (look as unknown as { shapes: { parts: string[]; presets: string[] }[] }).shapes;
    const robed = shapes.find((s) => s.presets.includes("burgundy"));
    expect(robed?.parts, "the batched burgundy shape is the long robe").toContain("robe_long");
    expect(robed?.parts).not.toContain("tunic_knee");

    // Near players are skinned K1 figures; the burgundy player wears the long robe, not the knee tunic.
    await expect
      .poll(async () => (await nearCrowd(page))?.find((n) => n.preset === "burgundy" && n.skinned) ?? null, { timeout: 30_000, message: "no skinned burgundy near player" })
      .not.toBeNull();
    const robe = (await nearCrowd(page))!.find((n) => n.preset === "burgundy")!;
    expect(robe).toMatchObject({ skinned: true, robe: true, tunic: false });
    // __nervixCrowd refreshes every 500 ms, so it can trail the scene graph read above: poll it.
    const crowdStats = () => page.evaluate(() => (window as unknown as { __nervixCrowd?: { skinned: number; shadows: number } }).__nervixCrowd ?? null);
    await expect
      .poll(async () => { const s = await crowdStats(); return s && s.shadows > 0 ? s.skinned - s.shadows : null; },
        { timeout: 5_000, message: "every near (shadow-tier) player is skinned" })
      .toBe(0);
    // The mid tier is one batched mesh per material slot.
    const batched = await page.evaluate(() => {
      const hook = (window as unknown as { __nervixScene?: { scene: { getObjectByName(n: string): { isBatchedMesh?: boolean } | undefined } } }).__nervixScene;
      return hook?.scene.getObjectByName("crowd_mid_legs")?.isBatchedMesh ?? false;
    });
    expect(batched).toBe(true);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${EVIDENCE}/after-crowd.png` });
    expect(warnings.filter((w) => /\[crowd\] K1 crowd figure disabled/.test(w))).toEqual([]);
    expect(warnings.filter((w) => DISABLED.test(w))).toEqual([]);
  } finally {
    // startPlayerBot saved body k1 on a shared fixture user: put the seeded body back, so later
    // specs (avatar.spec.ts reads this user's avatar) see the fixture and not this test's leftovers.
    const restored = await burgundy.request.put("/api/me/avatar", { data: { preset: "burgundy", body: DEFAULT_BODY } });
    expect(restored.status(), "the fixture avatar was restored").toBe(200);
    await burgundy.close();
    await bots.close();
  }
});
