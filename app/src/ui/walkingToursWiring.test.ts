// Run from app/: node --test src/ui/walkingToursWiring.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Source-level guards for the walking tours (.tsx cannot run under node --test).
// The rules are tested in world/walkingTours.test.ts and the behaviour in app/e2e/walking-tours.spec.ts.
const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const TOUR_SOURCES = [
  "world/walkingTours.ts", "world/walkingTourLeaflets.ts", "world/walkingTourStore.ts", "shell/useWalkingTour.ts", "ui/TourCard.tsx", "ui/TownMapWalks.tsx",
];

test("the shell walks the tour with one hook, fed what tells the arrival shot from exploring", () => {
  const app = read("App.tsx");
  assert.match(app, /useWalkingTour\(\{ exploring: entered && exploring, placeKind: place\.kind, markers \}\);/);
  assert.equal(app.match(/\buseWalkingTour\(/g)?.length, 1, "one call");
  assert.match(app, /\{entered && <TourCard markers=\{markers\} photoMode=\{photo\.on\} \/>\}/);
  assert.ok(app.indexOf("<CompassStrip") < app.indexOf("<TourCard") && app.indexOf("<TourCard") < app.indexOf("<Hud"), "under the strip, and the HUD draws over it");
  assert.doesNotMatch(app, /walksStore|playerPose/, "the shell never re-renders for a step of the walk");
});

test("no tour starts before the player has moved, and none outlasts the square", () => {
  const hook = read("shell/useWalkingTour.ts");
  assert.match(hook, /const allowed = exploring && placeKind === "plaza";/);
  assert.match(hook, /walksStore\.dispatch\(\{ type: "allow", allowed \}\)/);
  const model = read("world/walkingTours.ts");
  assert.match(model, /return state\.allowed && tourById\(tours, event\.tourId\) \? setOut\(state, event\.tourId, 0\) : state;/);
  assert.match(model, /active: event\.allowed \? active : null/, "leaving the square ends the walk");
  assert.match(read("world/walkingTourStore.ts"), /createWalksStore\(WALKING_TOURS\)/);
  assert.match(model, /export const INITIAL_WALKS: WalksState = Object\.freeze\(\{ active: null, allowed: false,/, "nothing on the first untouched frame");
});

test("arriving is measured from the slow pose store, and each stop is announced once through the page's own live region", () => {
  const hook = read("shell/useWalkingTour.ts");
  assert.match(hook, /playerPose\.subscribe\(measure\)/);
  assert.match(hook, /measure\(\);\n\s*return playerPose\.subscribe/, "measured at once too: the store is silent while the player stands still");
  assert.match(hook, /stopDistance\(walksStore\.get\(\)\.active, world, pose\)/);
  assert.doesNotMatch(hook, /useFrame|requestAnimationFrame|setInterval/);
  assert.match(hook, /const text = tourAnnouncement\(active, worldNow\.current\);\n\s*if \(text\) announcer\.announce\(text\);\n\s*\}, \[active\]\);/, "only when the walk moves on");
  const card = read("ui/TourCard.tsx");
  assert.doesNotMatch(card, /aria-live|role="(status|alert|dialog)"|aria-modal|announcer/, "the card is not a second live region, and not a dialog");
  assert.doesNotMatch(card, /\.focus\(/, "focus is never taken from a walking player");
});

test("the card can be ended by its button, and by Esc only while it has focus; photo mode takes it away", () => {
  const card = read("ui/TourCard.tsx");
  assert.match(card, /useEscapeLayer\(focus\.inside, endTour, /);
  assert.match(card, /data-testid="tour-end" onClick=\{endTour\}>End walk<\/button>/);
  assert.match(card, /data-testid="tour-next" onClick=\{nextStop\}>\{view\.action\}<\/button>/);
  assert.equal(card.match(/<button type="button"/g)?.length, 2);
  assert.match(card, /return active && tourCardShown\(active, photoMode\) \? <Card active=\{active\} markers=\{markers\} \/> : null;/, "unmounted, so it holds no Esc");
  assert.match(read("world/walkingTours.ts"), /export const tourCardShown = \(active: ActiveTour \| null, photoMode: boolean\): boolean => active !== null && !photoMode;/);
  assert.match(card, /useSyncExternalStore\(playerPose\.subscribe, playerPose\.get\)/, "the live distance re-renders the card alone");
});

test("the card sits under the compass strip, takes the pointer only on its buttons and fits a phone", () => {
  const css = read("ui/TourCard.css");
  const root = /\n\.tour-card \{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(root, /pointer-events: none;/);
  assert.match(root, /width: min\(360px, calc\(100vw - 32px\)\);/);
  assert.match(root, /overflow-wrap: anywhere;/);
  assert.match(root, /max-height: calc\(100dvh - var\(--tour-top\) - 16px\);/);
  assert.doesNotMatch(root, /z-index|transform/, "no stacking context: the menu's panels draw over it");
  assert.match(css, /\.tour-card__end,\n\.tour-card__next \{[^}]*pointer-events: auto;/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /@media \(pointer: coarse\) \{[^@]*min-height: 44px;/);
});

test("the map lists the walks and starts one without closing; the compass and the map mark the next stop in their own way", () => {
  const panel = read("ui/TownMapPanel.tsx");
  assert.match(panel, /<TownMapWalks markers=\{markers\} \/>/);
  assert.match(panel, /useSyncExternalStore\(walksStore\.subscribe, tourStopNow\)/);
  assert.match(panel, /townMapView\(\{ plaza, landmarks: LANDMARKS, markers, doors, destination, guide, tourStop \}\)/);
  assert.match(panel, /className="townmap__ring townmap__ring--tour"/);
  const walks = read("ui/TownMapWalks.tsx");
  assert.match(walks, /<h3 id=\{headingId\} className="townmap__walks-title">Walks<\/h3>/);
  assert.match(walks, /walksStore\.dispatch\(\{ type: "start", tourId: row\.id \}\)/);
  assert.match(walks, /aria-disabled=\{!row\.active && !row\.canStart\}/);
  assert.doesNotMatch(walks, /townMapOpen/, "starting closes nothing");
  assert.match(read("ui/TownMapPanel.css"), /\.townmap__ring--tour \{[^}]*stroke-dasharray:/);
  const strip = read("ui/CompassStrip.tsx");
  assert.match(strip, /useSyncExternalStore\(walksStore\.subscribe, tourStopNow\)/);
  assert.match(strip, /p\.destination \? "compass-destination" : p\.tourStop \? "compass-tour-stop" : "compass-pip"/, "the quest's pip keeps its own name and look");
  assert.match(strip, /data-testid="compass-tour-arrow"/);
  const css = read("ui/CompassStrip.css");
  assert.match(css, /\.compass__pip--tour \.compass__dot \{[^}]*border-radius: 50%;/, "round, where the quest's is a diamond");
  assert.match(css, /--compass-tour: #9fe8dc;/);
});

test("the record is kept under the signed-in user's own key, read back through the model, and merged across tabs", () => {
  const hook = read("shell/useWalkingTour.ts");
  assert.match(hook, /const userId = useSyncExternalStore\(tallyStore\.subscribe, \(\) => tallyStore\.get\(\)\.userId\);/, "the account the tally is open for");
  assert.match(hook, /walksKey\(userId\)/);
  assert.match(hook, /walksFrom\(readKept\(key\), WALKING_TOURS\)/);
  assert.equal(hook.match(/writeKept\(/g)?.length, 2, "one definition, one call");
  assert.match(hook, /walksStore\.dispatch\(\{ type: "merge", walked: walksFrom\(raw, WALKING_TOURS\) \}\);[\s\S]*?writeKept\(key, /, "what is stored is merged in before it is written over");
  assert.match(hook, /window\.addEventListener\("storage", onStorage\)/);
  assert.match(hook, /window\.removeEventListener\("storage", onStorage\)/);
  assert.match(hook, /event\.key !== key/);
  assert.match(hook, /type: "merge", walked: walksFrom\(event\.newValue, WALKING_TOURS\)/);
  assert.doesNotMatch(hook, /JSON\.parse/, "parsing is the model's, where it is validated");
  const tally = read("ui/JournalTally.tsx");
  assert.match(tally, /<WalksLine \/>/);
  assert.match(tally, /data-testid="tally-walks"/);
  assert.match(tally, /walksLine\(walked, WALKING_TOURS\)/);
});

test("a keepsake: no server call, no quest, nothing granted, no fixture names, and a pure model", () => {
  for (const rel of TOUR_SOURCES) {
    const source = read(rel).replace(/^import type .*$/gm, "");
    assert.doesNotMatch(source, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|net\/api["/]|\bapi\./, rel);
    assert.doesNotMatch(source, /collectSeal|setQuest|entitlement|membership/, rel);
    assert.doesNotMatch(source, /OpenPlayers|Test Builder/, rel);
    assert.doesNotMatch(source, /dangerouslySetInnerHTML/, rel);
  }
  for (const rel of ["world/walkingTours.ts", "world/walkingTourLeaflets.ts"]) {
    const imports = read(rel).split("\n").filter((line) => /^import\b/.test(line));
    assert.ok(imports.every((line) => /^import type /.test(line)), `${rel}: ${imports.join(" ")}`);
    assert.doesNotMatch(read(rel), /localStorage|window\.|document\.|Date\.now|Math\.random/, `${rel} is pure`);
  }
});
