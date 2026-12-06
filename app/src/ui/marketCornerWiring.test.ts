import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SQUARE_ACTIVITIES, MARKET_PAGE } from "./accessGateContent.ts";

// Source-level guards for the Market Corner: .tsx cannot run under node --test. The rules are
// tested in world/marketRoom.test.ts, net/api/market.test.ts, world/marketNotes.test.ts,
// scene/marketScreenPaint.test.ts and world/marketCornerSpot.test.ts; the behaviour in
// app/e2e/market-corner.spec.ts.
const SRC = fileURLToPath(new URL("..", import.meta.url));
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf8");
const MARKET_FILES = [
  ["net", "api", "market.ts"], ["world", "marketRoom.ts"], ["world", "marketNotes.ts"], ["world", "marketFeed.ts"], ["world", "useMarketFeed.ts"],
  ["world", "useMarketSeat.ts"], ["scene", "marketScreenPaint.ts"], ["scene", "MarketScreen.tsx"], ["ui", "MarketNotes.tsx"], ["ui", "MarketPanel.tsx"],
  ["ui", "MarketPublicPage.tsx"], ["ui", "MarketSeatCard.tsx"], ["ui", "useMarketRoute.ts"], ["features", "marketPanel.tsx"],
];

test("every word is rendered as text: no markup, no outside host, and nothing of samanthaBriefing", () => {
  for (const file of MARKET_FILES) {
    const src = read(...file);
    assert.doesNotMatch(src, /dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|DOMParser/, `${file.join("/")} renders text only`);
    // CSP is connect-src 'self': the notes only ever come from GET /market on this origin.
    assert.doesNotMatch(src, /https?:\/\/|fetch\(|XMLHttpRequest|WebSocket/, `${file.join("/")} calls no host of its own`);
    assert.doesNotMatch(src, /samantha/i, `${file.join("/")} knows nothing of samanthaBriefing`);
  }
  assert.match(read("net", "api", "market.ts"), /call<unknown>\("\/market"\)/);
  assert.match(read("net", "api", "index.ts"), /\.\.\.marketEndpoints\(call, MARKET_ROOM\.limits\)/);
});

test("the corner is drawn in the plaza world, never in the first frame, with an unlit screen and no new lights", () => {
  // Not before the untouched arrival is over (AGENTS.md): no request, no paint and no mesh until the
  // player has walked off the spawn, like the emote bar, the landmark prompts and the compass strip.
  const app = read("App.tsx");
  assert.match(app, /onOpenMarket=\{exploring \? openMarketPanel : undefined\}/);
  assert.equal((app.match(/onOpenMarket=/g) ?? []).length, 1, "the scene gets the corner one way only");
  const scene = read("scene", "SceneView.tsx");
  assert.match(scene, /import \{ MarketScreen \} from "\.\/MarketScreen";/);
  assert.match(scene, /\{props\.onOpenMarket && <MarketScreen onOpen=\{props\.onOpenMarket\} \/>\}/);
  const corner = read("scene", "MarketScreen.tsx");
  assert.match(corner, /useSyncExternalStore\(arrivalDrawn\.subscribe, arrivalDrawn\.get\)/);
  assert.match(corner, /return drawn \? <Corner onOpen=\{onOpen\} \/> : null;/);
  assert.match(corner, /<meshBasicMaterial map=\{texture\} toneMapped=\{false\} \/>/);
  assert.doesNotMatch(corner, /<(point|spot|directional|ambient|hemisphere|rectArea)Light/, "no runtime lights");
  // Sampled at the world's one shared level (render/textureAnisotropy.ts), set on its own texture only.
  assert.match(corner, /t\.anisotropy = TEXTURE_ANISOTROPY;/);
  // A click opens the tips only when deliberate (not the end of a look drag) and from within reach.
  assert.match(corner, /if \(!isDeliberateClick\(e\.delta\)\) return;/);
  assert.match(corner, /if \(screenInReach\(MARKET_ROOM, p\.x, p\.z\)\) onOpenRef\.current\(\);/);
  assert.match(corner, /\}, \[model\.key, canvas, texture\]\);/, "repainted when what it shows changes");
});

test("the seats use the casino's seated mechanics: a plaza target, locked walking and look, the avatar lowered, Esc to stand", () => {
  const targets = read("world", "targets.ts");
  assert.match(targets, /\| \{ kind: "market-seat"; seat: MarketSeat; label: string \}/);
  assert.match(targets, /if \(house \|\| !layout\.plaza\) return house;/);
  assert.match(targets, /nearestFreeMarketSeat\(MARKET_ROOM, x, z, occupied\)/);
  const app = read("App.tsx");
  assert.match(app, /const market = useMarketSeat\(place\.kind, \{ teleport: teleportToSeat, sendMove: \(x, z\) => sendMoveRef\.current\(x, z\) \}\);/);
  assert.match(app, /const seated = table\.locked \|\| market\.seat !== null;/);
  assert.match(app, /else if \(t\.kind === "market-seat"\) market\.sit\(t\.seat\);/);
  assert.match(app, /const target = seated \? null : nearTarget;/);
  assert.match(app, /locked=\{seated\}/);
  assert.match(app, /seated=\{seatedAt \?\? market\.seat\}/);
  assert.match(app, /seated, leaveTable: table\.locked \? table\.leave : market\.stand,/);
  assert.match(app, /marketSeated: market\.seat !== null, openMarket: openMarketPanel,/);
  assert.match(app, /occupiedMarketSeats\(MARKET_ROOM, players\)/, "a seat another player sits on is never offered");
  assert.match(app, /<MarketSeatCard seated=\{market\.seat !== null\} onRead=\{openMarketPanel\} onStand=\{market\.stand\} \/>/);
  const seat = read("world", "useMarketSeat.ts");
  assert.doesNotMatch(seat, /casinoAdmission|seatAllowed|window\.open|tableApp/, "no chip check and no popup");
  // Leaving the square stands the player up quietly: the place announcement says where they are.
  assert.match(seat, /if \(placeKind !== "plaza"\) release\(false\);/);
  // Standing is read after the commit that stands the player up. Effects run children first, so it
  // follows the live region's own (ui/LiveRegion.tsx), which offers the stool again in that commit.
  assert.match(seat, /const stand = useCallback\(\(\) => release\(true\), \[release\]\);/);
  assert.match(seat, /announcer\.announce\(MARKET_STOOD_ANNOUNCEMENT\);\n\s*\}, \[seat\]\);/);
  assert.match(read("shell", "HintStack.tsx"), /target\.kind === "seat" \|\| target\.kind === "market-seat" \? "Take a seat"/);
});

test("the tips open as a registered side panel: from the menu, the screen, E at a seat or the seated card", () => {
  const side = read("features", "sidePanels.tsx");
  assert.match(side, /import \{ marketPanel \} from "\.\/marketPanel";/);
  assert.match(side, /register\(\w+, marketPanel\)/);
  const feature = read("features", "marketPanel.tsx");
  assert.match(feature, /MARKET_PANEL_ID = "market"/);
  assert.match(feature, /slot: "side", order: 14\.5,/);
  assert.match(feature, /entered && </, "no entry behind the gate");
  assert.match(feature, /className="app__account"/);
  const app = read("App.tsx");
  assert.match(app, /setMenuCommand\(\(prev\) => \(\{ open: true, panelId: MARKET_PANEL_ID, key: \(prev\?\.key \?\? 0\) \+ 1 \}\)\);/);
  assert.match(app, /onOpenMarket=\{exploring \? openMarketPanel : undefined\}/);
  assert.match(read("input", "useShellKeys.ts"), /else if \(action === "open-market"\) k\.openMarket\?\.\(\);/);
});

test("the panel is a named region with real headings that takes focus, gives it back and closes on Esc", () => {
  const panel = read("ui", "MarketPanel.tsx");
  assert.match(panel, /<section ref=\{root\} className="panel market" aria-labelledby=\{headingId\} data-testid="market-panel">/);
  // On a phone the sheet scrolls to show all of it, as it opens and again as the notes load.
  assert.match(panel, /const root = useRef<HTMLElement>\(null\);\n\s*useKeepInColumn\(root\);/);
  assert.doesNotMatch(panel, /aria-modal|role="dialog"/, "a side panel like its neighbours: the world keeps running");
  assert.match(panel, /<h2 id=\{headingId\} ref=\{heading\} tabIndex=\{-1\}/);
  assert.match(panel, /aria-label="Close market notes"/);
  assert.match(panel, /useEscapeLayer\(true, onClose\);/);
  assert.match(panel, /returnRef\.current\?\.\(\)\?\.focus\(\)/);
  const notes = read("ui", "MarketNotes.tsx");
  assert.ok((notes.match(/<h3 /g) ?? []).length >= 3, "the parts have headings");
  assert.match(notes, /\{MARKET_ROOM\.disclaimer\}/, "the contract's disclaimer, whatever the server says");
  // On a phone the side column is a sheet: the panel keeps to it like the notice board.
  assert.match(read("styles.css"), /\.app__side > \.panel\.market,/);
});

test("guests get the same notes from the landing page at #market: a link of its own, not an eighth activity", () => {
  assert.equal(SQUARE_ACTIVITIES.length, 7);
  assert.ok(SQUARE_ACTIVITIES.every((a) => !/market/i.test(`${a.id} ${a.title}`)));
  assert.equal(MARKET_PAGE.link, "Market Corner: today's free tips");
  const gate = read("ui", "AccessGate.tsx");
  assert.match(gate, /<a id="gate-market-link" href=\{MARKET_HASH\}[^>]*data-testid="gate-market-link">\s*\{MARKET_PAGE\.link\}/);
  assert.match(gate, /<div className="gate" inert=\{market\.open\}>/, "the landing page is inert behind the page");
  assert.match(gate, /\{market\.open && <MarketPublicPage onClose=\{market\.close\} /);
  const page = read("ui", "MarketPublicPage.tsx");
  assert.match(page, /role="dialog" aria-modal="true" aria-labelledby="market-page-title"/);
  assert.match(page, /<MarketNotes \/>/, "the same notes as the panel");
  assert.doesNotMatch(page, /session|signIn|authLogin/, "no sign-in");
});
