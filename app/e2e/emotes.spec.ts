import { test, expect, devices, type Page } from "@playwright/test";
import { layout, placeOf, signInAs, walkIntoOpenPoker } from "./helpers/walk";
import { walkOffSpawn } from "./helpers/newVisitor";
import { whileFrozen } from "./helpers/freeze";
import { holdPad } from "./helpers/touchWalk";
import { EMOTES, EMOTE_LIMIT, EMOTE_SHOW_MS } from "../src/world/emotes";

/**
 * Emotes, on fixture sessions. A (the fixture "Visitor") and B share a place: A presses 1 and both
 * see the caption "waves" over A, in the world's speech bubble, for its lifetime. Digits typed into
 * the chat never emote; a burst is held to the server's limit; another place sees nothing; the
 * touch buttons sit clear of every other control; a hidden name stays hidden.
 *
 * Reads the DEV-only hooks `window.__nervixPresence` (net/presence.ts: this connection's handle and
 * the handles it shows) and `window.__nervixEmotes` (net/presenceEmoteStore.ts: the name the others
 * see and who is emoting). Captions live for 2.5 s, so what a page showed and when is recorded in
 * the page (`watch`) and read afterwards, instead of raced with polls. All pages share this
 * machine's wall clock, so a press in one and a caption in another are compared directly.
 */

const VISITOR = "sess_fixture_visitor";
const TEST = "sess_fixture_test";
/** The fixture display names (server/seed/fixtures/users.mjs). */
const VISITOR_NAME = "Visitor";
const ANONYMOUS = "Anonymous";

/** "B sees a bubble within a second or two." */
const SEEN_WITHIN_MS = 2_000;
/** The caption's time on screen, measured in the page: a late first frame shortens it, a late timer lengthens it. */
const SHOWN_AT_LEAST_MS = EMOTE_SHOW_MS - 1_000;
const SHOWN_AT_MOST_MS = EMOTE_SHOW_MS + 1_500;
/** Long enough for a frame to cross the server and be drawn, when the claim is that nothing arrives. */
const QUIET_MS = 1_500;
/** The local cooldown after a burst: one token a second plus its slack (world/emotes.ts), with headroom. */
const COOLDOWN_MS = 1_500;
const MIN_TARGET_PX = 44;

type PresenceDebug = { self: string | null; place: string | null; players: string[] };
type EmotesDebug = { shownAs: string | null; emoting: { playerId: string; emote: string; self: boolean; name: string }[] };
type EmoteFrame = { type: string; id?: string; emote?: unknown };
type Seen = { player: string | null; emote: string | null; self: string | null; text: string; italic: boolean; onScreen: boolean };
type Sample = { t: number; emotes: Seen[]; chat: string[]; live: string };

const presence = (page: Page) => page.evaluate(() => (window as unknown as { __nervixPresence?: PresenceDebug }).__nervixPresence ?? null);
const emotes = (page: Page) => page.evaluate(() => (window as unknown as { __nervixEmotes?: EmotesDebug }).__nervixEmotes ?? null);
const selfOf = async (page: Page) => (await presence(page))?.self ?? null;
const bubble = (page: Page) => page.getByTestId("emote-bubble");

async function shows(page: Page, other: Page) {
  const [mine, theirs] = await Promise.all([presence(page), selfOf(other)]);
  return Boolean(mine && theirs && mine.players.includes(theirs));
}

/** The emote frames a page's presence socket sends and receives. Call before the page loads. */
function emoteFrames(page: Page) {
  const frames = { sent: [] as EmoteFrame[], received: [] as EmoteFrame[] };
  const emoteOf = (payload: string | Buffer): EmoteFrame | null => {
    try {
      const frame = JSON.parse(String(payload)) as EmoteFrame;
      return frame?.type === "emote" ? frame : null;
    } catch {
      return null;
    }
  };
  page.on("websocket", (ws) => {
    if (!new URL(ws.url()).pathname.endsWith("/presence")) return;
    ws.on("framesent", (f) => { const e = emoteOf(f.payload); if (e) frames.sent.push(e); });
    ws.on("framereceived", (f) => { const e = emoteOf(f.payload); if (e) frames.received.push(e); });
  });
  return frames;
}

/** Records, in the page, every change of the emote bubbles, the chat bubbles and the live region, with the time. */
const watch = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __emoteWatch?: { log: Sample[] } };
    if (w.__emoteWatch) return;
    const log: Sample[] = [];
    w.__emoteWatch = { log };
    const onScreen = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < window.innerWidth && r.top < window.innerHeight;
    };
    const read = (): Omit<Sample, "t"> => ({
      emotes: [...document.querySelectorAll('[data-testid="emote-bubble"]')].map((el) => ({
        player: el.getAttribute("data-player"), emote: el.getAttribute("data-emote"), self: el.getAttribute("data-self"),
        text: (el.textContent ?? "").replace(/\s+/g, " ").trim(), italic: getComputedStyle(el).fontStyle === "italic", onScreen: onScreen(el),
      })),
      chat: [...document.querySelectorAll('[data-testid^="chat-bubble-"]')].map((el) => el.getAttribute("data-testid") ?? ""),
      live: `${document.querySelector('[data-testid="live-region"]')?.getAttribute("data-seq") ?? ""}:${document.querySelector('[data-testid="live-region"]')?.textContent ?? ""}`,
    });
    let last = "";
    window.setInterval(() => {
      const now = read();
      const key = JSON.stringify(now);
      if (key === last) return;
      last = key;
      log.push({ t: Date.now(), ...now });
    }, 20);
  });

const logOf = (page: Page) => page.evaluate(() => (window as unknown as { __emoteWatch: { log: Sample[] } }).__emoteWatch.log);

/** The first caption shown at or after `since`: when it came, what it was (once on screen) and when it went. */
function episode(log: readonly Sample[], since: number) {
  const from = log.findIndex((s) => s.t >= since && s.emotes.length > 0);
  if (from < 0) return null;
  const gone = log.findIndex((s, i) => i > from && s.emotes.length === 0);
  const shown = log.slice(from, gone < 0 ? undefined : gone);
  return { shownAt: log[from].t, goneAt: gone < 0 ? null : log[gone].t, seen: shown.flatMap((s) => s.emotes).find((e) => e.onScreen) ?? log[from].emotes[0] };
}

/** What the live region said at or after `since`, in order, each announcement once. */
const spoken = (log: readonly Sample[], since: number) =>
  [...new Set(log.filter((s) => s.t >= since).map((s) => s.live))].map((entry) => entry.slice(entry.indexOf(":") + 1)).filter(Boolean);

/** Waits until the page has shown a caption after `since` and taken it away again; returns that episode. */
async function shownAndGone(page: Page, since: number) {
  await expect.poll(async () => episode(await logOf(page), since)?.goneAt ?? null, { timeout: EMOTE_SHOW_MS + 6_000 }).not.toBeNull();
  return episode(await logOf(page), since)!;
}

function expectLifetime(e: NonNullable<ReturnType<typeof episode>>, pressedAt: number, who: string) {
  expect(e.shownAt - pressedAt, `${who} sees the caption within two seconds`).toBeLessThanOrEqual(SEEN_WITHIN_MS);
  const shownFor = e.goneAt! - e.shownAt;
  expect(shownFor, `${who}: the caption stays about its lifetime`).toBeGreaterThanOrEqual(SHOWN_AT_LEAST_MS);
  expect(shownFor, `${who}: the caption goes after its lifetime`).toBeLessThanOrEqual(SHOWN_AT_MOST_MS);
}

/** A and B on the plaza, each showing the other, A a step ahead of B so B's camera has A in view. */
async function together(a: Page, b: Page) {
  // Boot both together: a world page booted beside a live SwiftShader page never gets a GPU adapter.
  await Promise.all([signInAs(a, VISITOR), signInAs(b, TEST)]);
  await walkOffSpawn(a);
  await expect.poll(() => shows(b, a), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => shows(a, b), { timeout: 15_000 }).toBe(true);
  await expect.poll(async () => (await emotes(a))?.shownAs, { timeout: 10_000 }).toBe(VISITOR_NAME);
  await Promise.all([watch(a), watch(b)]);
}

test("A presses 1: B sees “waves” over A within two seconds, A sees their own, and both captions run out", async ({ browser }, testInfo) => {
  test.setTimeout(150_000);
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  try {
    const framesA = emoteFrames(a);
    const framesB = emoteFrames(b);
    await together(a, b);
    const handleA = (await selfOf(a))!;

    const pressedAt = Date.now();
    await a.keyboard.press("1");
    // The world's speech bubble, in real DOM text, while it is up (2.5 s): a screenshot for the eye.
    await expect(bubble(b)).toBeVisible({ timeout: SEEN_WITHIN_MS });
    await b.screenshot({ path: testInfo.outputPath("b-sees-a-wave.png") });

    const onB = await shownAndGone(b, pressedAt);
    expect(onB.seen).toEqual({ player: handleA, emote: "wave", self: "false", text: `${VISITOR_NAME} waves`, italic: true, onScreen: true });
    expectLifetime(onB, pressedAt, "B");
    const onA = await shownAndGone(a, pressedAt);
    expect(onA.seen).toEqual({ player: "self", emote: "wave", self: "true", text: `${VISITOR_NAME} waves`, italic: true, onScreen: true });
    expectLifetime(onA, pressedAt, "A");
    await expect(bubble(a)).toHaveCount(0);
    await expect(bubble(b)).toHaveCount(0);
    expect((await emotes(b))?.emoting).toEqual([]);

    // The wire: one frame out with the slug alone; one broadcast in, carrying A's handle and never a user id.
    expect(framesA.sent).toEqual([{ type: "emote", emote: "wave" }]);
    expect(framesB.received).toEqual([{ type: "emote", id: handleA, emote: "wave" }]);
    expect(framesA.received, "the sender hears their own emote back").toEqual([{ type: "emote", id: handleA, emote: "wave" }]);
    expect(JSON.stringify(framesB.received)).not.toMatch(/usr_|demo_/);

    // Announced once each, through the polite live region.
    expect(spoken(await logOf(b), pressedAt).filter((s) => /waves?$/.test(s))).toEqual([`${VISITOR_NAME} waves`]);
    expect(spoken(await logOf(a), pressedAt).filter((s) => /waves?$/.test(s))).toEqual(["You wave"]);
    await expect(b.getByTestId("live-region")).toHaveAttribute("aria-live", "polite");
  } finally {
    await Promise.all([ctxA.close(), ctxB.close()]);
  }
});

test("typing 1 into the chat never emotes, and a chat line and an emote never show over a player together", async ({ browser }) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  try {
    const frames = emoteFrames(page);
    await signInAs(page, VISITOR);
    await expect.poll(async () => (await emotes(page))?.shownAs, { timeout: 15_000 }).toBe(VISITOR_NAME);
    await watch(page);
    const input = page.getByTestId("player-chat-input");

    await page.locator("canvas").click();
    await page.keyboard.press("t");
    await expect(input).toBeFocused();
    await page.keyboard.type("1234 1");
    await expect(input).toHaveValue("1234 1");
    await page.waitForTimeout(QUIET_MS);
    expect(frames.sent, "digits typed into the chat send no emote").toEqual([]);
    await expect(bubble(page)).toHaveCount(0);

    // The line is said: its chat bubble is up for 6 s.
    const saidAt = Date.now();
    await page.keyboard.press("Enter");
    await expect(input).not.toBeFocused();
    await expect(page.getByTestId("chat-bubble-self")).toHaveCount(1, { timeout: 5_000 });
    // The page's own record must hold the line before the emote replaces it: it samples every 20 ms.
    await expect.poll(async () => (await logOf(page)).some((s) => s.t >= saidAt && s.chat.includes("chat-bubble-self"))).toBe(true);

    // Back in the world the same key emotes: the newer replaces the older, then the line returns.
    const pressedAt = Date.now();
    await page.keyboard.press("2");
    const bow = await shownAndGone(page, pressedAt);
    expect(bow.seen).toMatchObject({ player: "self", emote: "bow", text: `${VISITOR_NAME} bows`, italic: true });
    expect(frames.sent).toEqual([{ type: "emote", emote: "bow" }]);
    const log = (await logOf(page)).filter((s) => s.t >= saidAt);
    expect(log.filter((s) => s.emotes.length > 0 && s.chat.length > 0), "never both over the same player").toEqual([]);
    const firstEmote = log.findIndex((s) => s.emotes.length > 0);
    expect(log.slice(0, firstEmote).some((s) => s.chat.includes("chat-bubble-self")), "the line showed first").toBe(true);
    expect(log.some((s) => s.t > bow.goneAt! - 1 && s.chat.includes("chat-bubble-self")), "and came back when the emote ran out").toBe(true);
  } finally {
    await ctx.close();
  }
});

test("five quick presses show what the server's limit allows: no error, no stuck caption, and it works again after the cooldown", async ({ browser }) => {
  test.setTimeout(150_000);
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on("pageerror", (e) => errors.push(e.message));
  try {
    const framesA = emoteFrames(a);
    const framesB = emoteFrames(b);
    await together(a, b);
    const handleA = (await selfOf(a))!;

    const pressedAt = Date.now();
    for (let i = 0; i < 5; i += 1) await a.keyboard.press("1");
    const pressedFor = Date.now() - pressedAt;
    // The server's bucket: a burst, then one a second. The client holds itself to the same.
    const allowed = EMOTE_LIMIT.burst + Math.floor((pressedFor / 1000) * EMOTE_LIMIT.perSecond);
    await a.waitForTimeout(QUIET_MS);
    expect(framesA.sent.length, `sent in ${pressedFor} ms`).toBeLessThanOrEqual(allowed);
    expect(framesA.sent.length).toBeGreaterThanOrEqual(EMOTE_LIMIT.burst);
    expect(framesB.received.length, "the server dropped none of what the client offered").toBe(framesA.sent.length);
    expect(framesB.received.every((f) => f.id === handleA && f.emote === "wave")).toBe(true);
    // A burst is one announcement, not three: at most one a second.
    const waves = (await logOf(b)).filter((s) => s.t >= pressedAt && s.live.endsWith(`:${VISITOR_NAME} waves`));
    expect(new Set(waves.map((s) => s.live)).size).toBeLessThanOrEqual(1 + Math.floor(pressedFor / 1000));
    expect(new Set(waves.map((s) => s.live)).size).toBeGreaterThanOrEqual(1);

    // No stuck caption: one bubble over A at most, gone after its lifetime on both pages.
    const logB = await logOf(b);
    expect(Math.max(...logB.map((s) => s.emotes.length)), "one bubble per player").toBe(1);
    await expect(bubble(a)).toHaveCount(0, { timeout: EMOTE_SHOW_MS + 4_000 });
    await expect(bubble(b)).toHaveCount(0, { timeout: EMOTE_SHOW_MS + 4_000 });
    expect((await emotes(a))?.emoting).toEqual([]);
    expect((await emotes(b))?.emoting).toEqual([]);
    expect(await selfOf(a), "the socket was not closed for it").toBe(handleA);
    expect(errors).toEqual([]);

    // After the cooldown it works as before.
    await a.waitForTimeout(COOLDOWN_MS);
    const again = Date.now();
    await a.keyboard.press("3");
    const cheer = await shownAndGone(b, again);
    expect(cheer.seen).toMatchObject({ player: handleA, emote: "cheer", text: `${VISITOR_NAME} cheers` });
    expectLifetime(cheer, again, "B");
  } finally {
    await Promise.all([ctxA.close(), ctxB.close()]);
  }
});

test("a player in another place sees and hears nothing: B is in the casino, A on the plaza", async ({ browser }) => {
  test.setTimeout(240_000);
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  try {
    const framesA = emoteFrames(a);
    const framesB = emoteFrames(b);
    await Promise.all([signInAs(a, VISITOR), signInAs(b, TEST)]);
    const L = await layout(b);
    // A stays connected but frozen (no frames) while B walks the plaza and loads the salon.
    await whileFrozen([a], () => walkIntoOpenPoker(b, L));
    await expect.poll(async () => (await presence(b))?.place, { timeout: 15_000 }).toBe("openpoker");
    await expect.poll(() => shows(a, b), { timeout: 15_000 }).toBe(false);
    await expect.poll(async () => (await emotes(b))?.shownAs, { timeout: 15_000 }).not.toBeNull();
    await expect.poll(async () => (await emotes(a))?.shownAs, { timeout: 15_000 }).toBe(VISITOR_NAME);
    await Promise.all([watch(a), watch(b)]);

    // A waves on the plaza: A sees it, the casino does not.
    const waved = Date.now();
    await a.keyboard.press("1");
    expect((await shownAndGone(a, waved)).seen).toMatchObject({ player: "self", emote: "wave" });
    await b.waitForTimeout(QUIET_MS);
    expect(framesB.received, "no emote frame reaches the casino").toEqual([]);
    expect(episode(await logOf(b), waved), "no caption in the casino").toBeNull();
    expect(spoken(await logOf(b), waved).filter((s) => /waves$/.test(s))).toEqual([]);

    // B bows in the casino: B sees it, the plaza does not.
    const received = framesA.received.length;
    const bowed = Date.now();
    await b.keyboard.press("2");
    expect((await shownAndGone(b, bowed)).seen).toMatchObject({ player: "self", emote: "bow" });
    await a.waitForTimeout(QUIET_MS);
    expect(framesA.received.length, "no emote frame reaches the plaza").toBe(received);
    expect(episode(await logOf(a), bowed), "no caption on the plaza").toBeNull();
    expect(await placeOf(b)).toBe("venue");
  } finally {
    await Promise.all([ctxA.close(), ctxB.close()]);
  }
});

/** Every other control an emote button could sit on: the pad, the HUD chips, the menu, the name chip, the badge, the compass, the chat and the hints. */
const OTHERS = '[data-testid="touch-controls"] button, .hud__wordmark, .hud__seals, .hud__quest, .app__menu, [data-testid="name-chip"], [data-testid="repo-badge"] a, .compass, .player-chat__log > *, .player-chat__notice, .player-chat__input, .player-chat__toggle, .hint-stack > *, .hud__prompt';

/**
 * In landscape on a phone the chat field itself already lies across the compass strip and under the
 * open quest card (both passive there), so the toggle at the end of its row does too: there the
 * buttons are measured against everything a finger can press.
 */
const PRESSABLE = '[data-testid="touch-controls"] button, .hud__quest-toggle, .app__menu, [data-testid="name-chip"], [data-testid="repo-badge"] a, .player-chat__log > *, .player-chat__notice, .player-chat__input, .player-chat__toggle, .hud__prompt--action';

/** The emote controls on screen: their sizes, what each overlaps, and whether each is the thing under its own centre. */
const clearance = (page: Page, list = OTHERS) =>
  page.evaluate((others) => {
    const mine = [...document.querySelectorAll<HTMLElement>(".emote-bar__toggle, .emote-bar__emote")];
    const boxes = mine.map((m) => m.getBoundingClientRect());
    const hint = document.querySelector<HTMLElement>(".emote-bar__hint")?.getBoundingClientRect();
    const all = hint ? [...boxes, hint] : boxes;
    const overlaps = (a: DOMRect, b: DOMRect) => b.width > 0 && b.height > 0 && a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom;
    const visible = [...document.querySelectorAll<HTMLElement>(others)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    const round = (n: number) => Math.round(n * 10) / 10;
    return {
      controls: mine.map((m) => m.textContent?.trim() ?? ""),
      smallest: Math.min(...boxes.flatMap((b) => [b.width, b.height])),
      onTop: mine.every((m) => { const r = m.getBoundingClientRect(); return m.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }),
      inView: all.every((b) => b.x >= 0 && b.y >= 0 && b.right <= window.innerWidth && b.bottom <= window.innerHeight),
      amongThemselves: boxes.some((p, i) => boxes.some((q, j) => i < j && overlaps(p, q))),
      covered: visible.filter((e) => all.some((b) => overlaps(b, e.getBoundingClientRect()))).map((e) => e.getAttribute("data-testid") ?? e.getAttribute("aria-label") ?? e.className),
      // How many other controls were measured: guards against a selector list that matches nothing.
      measured: visible.length,
      where: mine.map((m) => { const r = m.getBoundingClientRect(); return `${m.textContent?.trim()}: x ${round(r.x)}-${round(r.right)}, y ${round(r.y)}-${round(r.bottom)} of ${window.innerWidth}x${window.innerHeight}`; }),
    };
  }, list);

const CLEAR = { onTop: true, inView: true, amongThemselves: false, covered: [] };
const toggle = (page: Page) => page.getByTestId("emote-toggle");
const row = (page: Page) => page.getByRole("group", { name: "Emotes" });
const LABELS = EMOTES.map((e) => e.label);

test.describe("on a desktop", () => {
  test("nothing on the first frame; then a toggle by the chat opens four named buttons with their keys, clear of the HUD at 1280 px", async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    await signInAs(page, VISITOR);
    // AGENTS.md, the first untouched frame: no emote control until the player has started exploring.
    await expect(page.getByTestId("emote-bar")).toHaveCount(0);
    await expect(page.getByTestId("player-chat-input")).toBeVisible();
    const before = (await page.getByTestId("player-chat-input").boundingBox())!;
    await walkOffSpawn(page);
    await expect(toggle(page)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
    await expect(row(page)).toHaveCount(0);
    // The chat field keeps its place: the toggle takes the end of its row.
    const after = (await page.getByTestId("player-chat-input").boundingBox())!;
    expect([after.x, after.y, after.height]).toEqual([before.x, before.y, before.height]);
    expect(after.width).toBeLessThan(before.width);
    expect(await clearance(page)).toMatchObject({ ...CLEAR, controls: ["Emote"] });
    await page.screenshot({ path: testInfo.outputPath("desktop-1280-closed.png") });

    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
    await expect(row(page)).toBeVisible();
    for (const e of EMOTES) {
      const button = row(page).getByRole("button", { name: e.label, exact: true });
      await expect(button).toBeEnabled();
      await expect(button).toHaveAttribute("aria-keyshortcuts", e.key);
      await expect(button.locator("kbd")).toBeVisible();
      await expect(button.locator("kbd")).toHaveText(e.key);
    }
    await expect(page.getByTestId("emote-hint")).toHaveText(`Everyone here sees it over “${VISITOR_NAME}”.`);
    const open = await clearance(page);
    expect(open, open.where.join("; ")).toMatchObject({ ...CLEAR, controls: ["Emote", ...EMOTES.map((e) => `${e.key}${e.label}`)] });
    expect(open.smallest).toBeGreaterThanOrEqual(MIN_TARGET_PX);
    expect(open.measured).toBeGreaterThanOrEqual(4);
    testInfo.annotations.push({ type: "emote buttons at 1280x720", description: open.where.join("; ") });
    await page.screenshot({ path: testInfo.outputPath("desktop-1280-open.png") });

    // Esc closes the row first, and does nothing else.
    await page.keyboard.press("Escape");
    await expect(row(page)).toHaveCount(0);
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
    expect(await placeOf(page)).toBe("plaza");

    // A click emotes like its key, closes the row and keeps focus on the toggle.
    await watch(page);
    await toggle(page).click();
    const clicked = Date.now();
    await row(page).getByRole("button", { name: "Bow", exact: true }).click();
    await expect(row(page)).toHaveCount(0);
    await expect(toggle(page)).toBeFocused();
    expect((await shownAndGone(page, clicked)).seen).toMatchObject({ player: "self", emote: "bow", text: `${VISITOR_NAME} bows` });

    // Photo mode hides the buttons with the rest of the HUD, and brings them back.
    await page.keyboard.press("p");
    await expect(page.getByTestId("postcard")).toBeVisible();
    await expect(toggle(page)).toBeHidden();
    await page.keyboard.press("p");
    await expect(toggle(page)).toBeVisible();
  });
});

test.describe("on a phone", () => {
  const { defaultBrowserType: _browser, ...pixel } = devices["Pixel 7"];
  test.use({ ...pixel, viewport: { width: 390, height: 844 } });

  test("the toggle and its four buttons are 44 px, without key hints, and clear of the pad, the chat and the HUD at 320 and 390 px and in landscape", async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await signInAs(page, VISITOR);
    await expect(page.getByTestId("emote-bar")).toHaveCount(0);
    // Walking is held until the square is drawn (signInAs waits for it); then a held pad button is a walk.
    await holdPad(page, "Forward", 900);
    await expect(toggle(page)).toBeVisible({ timeout: 10_000 });

    for (const [width, height] of [[390, 844], [320, 640], [844, 390]]) {
      await page.setViewportSize({ width, height });
      const size = `${width}x${height}`;
      const others = height > width ? OTHERS : PRESSABLE;
      await expect.poll(() => clearance(page, others), { message: `${size}, closed` }).toMatchObject({ ...CLEAR, controls: ["Emote"] });
      await toggle(page).tap();
      await expect(row(page)).toBeVisible();
      await expect(row(page).locator("kbd").first()).toBeHidden();
      for (const label of LABELS) await expect(row(page).getByRole("button", { name: label, exact: true })).toBeVisible();
      await expect.poll(() => clearance(page, others), { message: `${size}, open` }).toMatchObject({ ...CLEAR, controls: ["Emote", ...EMOTES.map((e) => `${e.key}${e.label}`)] });
      const open = await clearance(page, others);
      expect(open.smallest, `${size}: ${open.where.join("; ")}`).toBeGreaterThanOrEqual(MIN_TARGET_PX);
      expect(open.measured, size).toBeGreaterThanOrEqual(6);
      testInfo.annotations.push({ type: `emote buttons at ${size}`, description: open.where.join("; ") });
      await page.screenshot({ path: testInfo.outputPath(`phone-${size}-open.png`) });
      await toggle(page).tap();
      await expect(row(page)).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath(`phone-${size}-closed.png`) });
    }

    // A tap waves, and the row closes behind it.
    await page.setViewportSize({ width: 390, height: 844 });
    await watch(page);
    await toggle(page).tap();
    const tapped = Date.now();
    await row(page).getByRole("button", { name: "Wave", exact: true }).tap();
    await expect(row(page)).toHaveCount(0);
    expect((await shownAndGone(page, tapped)).seen).toMatchObject({ player: "self", emote: "wave", text: `${VISITOR_NAME} waves` });
  });
});

test("a player who hides their name waves as Anonymous: the bar says so, and nobody is shown the name", async ({ browser }) => {
  test.setTimeout(150_000);
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  const setHidden = async (hideName: boolean) => expect((await a.request.put("/api/me/privacy", { data: { hideName, anonymous: false } })).ok()).toBe(true);
  try {
    const framesB = emoteFrames(b);
    await together(a, b);
    const handleA = (await selfOf(a))!;
    await toggle(a).click();
    await expect(a.getByTestId("emote-hint")).toHaveText(`Everyone here sees it over “${VISITOR_NAME}”.`);

    // Saved privacy reaches the room without a reconnect (C9); the bar follows what the others now see.
    await setHidden(true);
    await expect(a.getByTestId("emote-hint")).toHaveText(`Everyone here sees it over “${ANONYMOUS}”.`, { timeout: 15_000 });
    await expect(row(a).getByRole("button", { name: "Wave", exact: true })).toBeEnabled();

    const pressedAt = Date.now();
    await row(a).getByRole("button", { name: "Wave", exact: true }).click();
    const onB = await shownAndGone(b, pressedAt);
    expect(onB.seen).toMatchObject({ player: handleA, emote: "wave", text: `${ANONYMOUS} waves` });
    expect((await shownAndGone(a, pressedAt)).seen).toMatchObject({ player: "self", text: `${ANONYMOUS} waves` });
    expect(spoken(await logOf(b), pressedAt).filter((s) => /waves$/.test(s))).toEqual([`${ANONYMOUS} waves`]);
    // Nothing B was shown or sent names the hidden player.
    const logB = (await logOf(b)).filter((s) => s.t >= pressedAt);
    expect(JSON.stringify(logB)).not.toContain(VISITOR_NAME);
    expect(JSON.stringify(framesB.received)).not.toMatch(new RegExp(`${VISITOR_NAME}|usr_`));
  } finally {
    await setHidden(false).catch(() => undefined);
    await Promise.all([ctxA.close(), ctxB.close()]);
  }
});
