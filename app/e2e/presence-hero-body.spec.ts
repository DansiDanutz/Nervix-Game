import { test, expect, type Page } from "@playwright/test";
import { player, signInAs, walkTo } from "./helpers/sliceWalk";

/**
 * Hero bodies through presence, two browser contexts on fixture sessions. A saves the A13 hero body;
 * B, standing next to A on the plaza, draws A's near figure as that hero (hero_avatar_<id> inside
 * crowd_near_<id>) without a reload, and back to K1 when A switches back. Reads the DEV-only hooks
 * window.__nervixCrowd (each planned player's body and tier) and window.__nervixScene.
 */
const HERO = "a13_merchant";
const DEFAULT_BODY = "a15_traveler";
const CLASSIC_BODY = "k1";

type CrowdEntry = { id: string; body: string; tier: string };

const crowdBodies = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nervixCrowd?: { bodies?: CrowdEntry[] } }).__nervixCrowd?.bodies ?? []);

/** Each remote's body as the presence hook validated it (window.__nervixPresence.bodies). */
const presenceBodies = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nervixPresence?: { bodies?: Record<string, string> } }).__nervixPresence?.bodies ?? {});

/** The figure names (hero_avatar_* or skinned_avatar_*) mounted under one remote player's near group. */
const nearFigures = (page: Page, id: string) =>
  page.evaluate((playerId) => {
    type O = { name: string; getObjectByName(n: string): O | undefined; traverse(f: (o: O) => void): void };
    const near = (window as unknown as { __nervixScene?: { scene: O } }).__nervixScene?.scene.getObjectByName(`crowd_near_${playerId}`);
    if (!near) return null;
    const names: string[] = [];
    near.traverse((o) => {
      if (o.name.startsWith("hero_avatar_") || o.name.startsWith("skinned_avatar_")) names.push(o.name);
    });
    return names;
  }, id);

/** A short step so the server broadcasts this player's position. */
async function nudge(page: Page) {
  const p = (await player(page))!;
  await walkTo(page, p.x - 1.2, p.z, 0.6);
}

const saveBody = (page: Page, body: string, preset = "teal") => page.request.put("/api/me/avatar", { data: { preset, body } });

test("another player sees a saved hero body on a remote figure, and K1 again after switching back", async ({ browser }) => {
  test.setTimeout(180_000);
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  try {
    await Promise.all([signInAs(a, "sess_fixture_visitor"), signInAs(b, "sess_fixture_test")]);
    await nudge(a);
    await expect.poll(async () => (await crowdBodies(b)).length, { timeout: 15_000 }).toBeGreaterThan(0);
    const [remote] = await crowdBodies(b);
    expect(remote.body).toBe(DEFAULT_BODY);

    expect((await saveBody(a, HERO)).ok()).toBe(true);
    await expect.poll(async () => (await crowdBodies(b)).find((e) => e.id === remote.id)?.body, { timeout: 15_000 }).toBe(HERO);
    const tier = (await crowdBodies(b)).find((e) => e.id === remote.id)?.tier;
    expect(tier, "A stands next to B, in the full tier").toBe("full");
    await expect.poll(async () => (await presenceBodies(b))[remote.id], { timeout: 15_000 }).toBe(HERO);
    await expect.poll(() => nearFigures(b, remote.id), { timeout: 30_000 }).toEqual([`hero_avatar_${HERO}`]);
    await b.screenshot({ path: "../docs/evidence/presence-hero/remote-hero.png" });

    expect((await saveBody(a, CLASSIC_BODY)).ok()).toBe(true);
    await expect.poll(async () => (await crowdBodies(b)).find((e) => e.id === remote.id)?.body, { timeout: 15_000 }).toBe(CLASSIC_BODY);
    await expect.poll(async () => (await nearFigures(b, remote.id))?.some((n) => n.startsWith("hero_avatar_")), { timeout: 15_000 }).toBe(false);
  } finally {
    await saveBody(a, DEFAULT_BODY).catch(() => undefined);
    await Promise.all([ctxA.close(), ctxB.close()]);
  }
});

test("an anonymous player's saved hero body is never shown: B sees the default body", async ({ browser }) => {
  test.setTimeout(180_000);
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  const setPrivacy = (anonymous: boolean) => a.request.put("/api/me/privacy", { data: { hideName: false, anonymous } });
  try {
    await Promise.all([signInAs(a, "sess_fixture_openplayers"), signInAs(b, "sess_fixture_test")]);
    expect((await saveBody(a, HERO, "burgundy")).ok()).toBe(true);
    await nudge(a);
    await expect.poll(async () => (await crowdBodies(b)).length, { timeout: 15_000 }).toBeGreaterThan(0);
    const [remote] = await crowdBodies(b);
    await expect.poll(async () => (await presenceBodies(b))[remote.id], { timeout: 15_000, message: "B sees the saved hero while A is public" }).toBe(HERO);

    expect((await setPrivacy(true)).ok()).toBe(true);
    await expect.poll(async () => (await presenceBodies(b))[remote.id], { timeout: 15_000, message: "anonymous A falls back to default body" }).toBe(DEFAULT_BODY);
    await expect.poll(async () => (await crowdBodies(b)).find((e) => e.id === remote.id)?.body, { timeout: 15_000 }).toBe(DEFAULT_BODY);
    await expect.poll(() => nearFigures(b, remote.id), { timeout: 15_000 }).toEqual([`hero_avatar_${DEFAULT_BODY}`]);
  } finally {
    await setPrivacy(false).catch(() => undefined);
    await saveBody(a, DEFAULT_BODY, "burgundy").catch(() => undefined);
    await Promise.all([ctxA.close(), ctxB.close()]);
  }
});
