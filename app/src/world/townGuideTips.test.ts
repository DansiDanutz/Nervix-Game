// The town guide's tips are content, so they are tested as content: shape and voice first, then
// every fact that can be read back out of the code. A failing pin means the game changed and the
// tip must be rewritten to match, never the other way round (the rule of ui/handbookContent.test.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GUIDE_GREETINGS, GUIDE_TIPS, QUEST_TIPS, type GuideTip } from "./townGuide.ts";
import { keysIn, plainText, wordCount } from "../ui/handbookModel.ts";
import { HANDBOOK, SECTION_TITLES } from "../ui/handbookContent.ts";
import { LANDMARKS, landmarkById } from "./landmarks.ts";
import { QUEST_STEPS, QUEST_TITLE } from "./questFlow.ts";
import { speaksOfErrand } from "./questErrand.ts";
import { JOURNAL_COPY } from "./journal.ts";
import { whereFrom } from "./bearing.ts";
import { VENUE_LABEL } from "./place.ts";
import { SEAT_TARGET_ANNOUNCEMENT } from "./announce.ts";
import { SAY_MAX_CHARS } from "../net/presenceChat.ts";
import { canEnterBusinesses, needsProfile } from "../profile/access.ts";
import { TOWN_GUIDE } from "../scene/plazaWalkers.ts";
import { PLAQUE_KEY, plaquePromptLabel } from "./plaques.ts";
import { EMOTES } from "./emotes.ts";
import { EMOTE_KEYS } from "../input/keys.ts";
import { WISH_COPY } from "./fountainWish.ts";
import { WALKING_TOURS } from "./walkingTourLeaflets.ts";
import { NOTICE_COPY } from "./noticeBoard.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "..");
const REPO = join(HERE, "..", "..", "..");
const src = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf8");
const repo = (...parts: string[]) => readFileSync(join(REPO, ...parts), "utf8");

const ALL_TIPS: readonly GuideTip[] = [...Object.values(QUEST_TIPS), ...GUIDE_TIPS];
const ALL_TEXT = [...ALL_TIPS.map((t) => t.text), ...GUIDE_GREETINGS];
const ALL_PLAIN = plainText(ALL_TEXT.join(" "));
const tipText = (id: string): string => {
  const found = ALL_TIPS.find((t) => t.id === id);
  assert.ok(found, `tip ${id}`);
  return found.text;
};
const name = (landmarkId: string) => landmarkById(landmarkId)?.name ?? `no landmark ${landmarkId}`;

// --- Shape and voice -------------------------------------------------------

test("there are 23 to 26 rotating tips, each 12 to 30 words, and the quest tips keep to the same length", () => {
  assert.ok(GUIDE_TIPS.length >= 23 && GUIDE_TIPS.length <= 26, `${GUIDE_TIPS.length} tips`);
  for (const t of ALL_TIPS) {
    const words = wordCount(t.text);
    assert.ok(words >= 12 && words <= 30, `${t.id}: ${words} words`);
  }
  for (const greeting of GUIDE_GREETINGS) assert.ok(wordCount(greeting) <= 16, `a greeting fits a speech bubble: ${greeting}`);
});

test("ids are unique and safe as attribute values; every text is one or two tidy sentences", () => {
  const ids = ALL_TIPS.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z][a-z0-9-]*$/, id);
  assert.equal(new Set(ALL_TEXT).size, ALL_TEXT.length, "nothing is said twice");
  for (const text of ALL_TEXT) {
    assert.equal(text, text.trim());
    assert.doesNotMatch(text, / {2}|\n|\t/, text);
    assert.match(text, /\.$/, text);
    assert.equal((text.match(/`/g) ?? []).length % 2, 0, `key marks are paired: ${text}`);
  }
});

test("the tips are frozen", () => {
  assert.ok(Object.isFrozen(GUIDE_TIPS) && Object.isFrozen(QUEST_TIPS) && Object.isFrozen(GUIDE_GREETINGS));
  for (const t of ALL_TIPS) assert.ok(Object.isFrozen(t), t.id);
});

test("plain British English: no exclamation marks, no marketing voice, no price, reward or nudge to gamble", () => {
  assert.doesNotMatch(ALL_PLAIN, /!/);
  assert.doesNotMatch(ALL_PLAIN, /\b(amazing|awesome|immersive|seamless|stunning|revolutionary|unleash|cutting-edge|world-class|effortless|delight\w*|magic\w*)\b/i);
  assert.doesNotMatch(ALL_PLAIN, /\b(color|colors|center|centers|traveler|travelers|catalog|catalogs|customize\w*|organize\w*|neighbor\w*|favorite\w*|gray)\b/i);
  assert.doesNotMatch(ALL_PLAIN, /\b(win|wins|winnings|jackpot|bet|bets|prize|prizes|reward|rewards|free money|pay|price|prices)\b|[$€£]/i);
});

test("no merchant is named: identity loads at run time, and the casino is only ever the casino", async () => {
  const { MERCHANTS } = (await import(new URL("../../../server/seed/fixtures/merchants.mjs", import.meta.url).href)) as { MERCHANTS: readonly (readonly [string, string, string, boolean])[] };
  const names = MERCHANTS.map(([, , merchant]) => merchant);
  assert.ok(names.length > 0);
  for (const merchant of names) assert.ok(!ALL_PLAIN.includes(merchant), `${merchant} is a fixture merchant`);
  assert.ok(!ALL_PLAIN.includes(VENUE_LABEL));
  assert.doesNotMatch(ALL_PLAIN, /OpenPlayers|OpenPoker|Test Builder/i);
});

test("the tips cover what the brief asked for", () => {
  const wanted: Readonly<Record<string, RegExp>> = {
    "the Lost Seals quest": /Lost Seals/,
    "the landmarks and the district guide": /district guide.*landmarks/,
    "the compass strip": /compass strip/,
    "the Traveller's Handbook": /Traveller's Handbook/,
    "the journal": /journal/,
    "postcards": /postcard/,
    "talking to merchants": /merchant's assistant/,
    "the casino door": /casino's tall doors/,
  };
  for (const [topic, pattern] of Object.entries(wanted)) assert.match(ALL_PLAIN, pattern, topic);
});

// --- Facts: keys -----------------------------------------------------------

/** Where each key a tip names is read in the client. */
const KEY_SOURCES: Readonly<Record<string, readonly [file: string, pattern: RegExp]>> = Object.freeze({
  G: ["input/keys.ts", /if \(key === "g"\) return input\.repeat \? NONE : only\("toggle-guide"\)/],
  P: ["input/keys.ts", /if \(key === "p"\) return input\.repeat \? NONE : only\("toggle-postcard"\)/],
  E: ["input/keys.ts", /key === "e" \|\| key === "enter"/],
  Enter: ["input/keys.ts", /key === "e" \|\| key === "enter"/],
  Esc: ["input/keys.ts", /key === "escape"/],
  Z: ["input/keys.ts", /keyName\(e\) === "z"/],
  Shift: ["input/movement.ts", /run: held\.has\("shift"\)/],
  T: ["ui/playerChatModel.ts", /key === "t"\) return "focus"/],
  F: ["input/keys.ts", /if \(key === "f"\) return !input\.repeat && input\.canReadPlaque \? only\("read-plaque"\)/],
  M: ["input/keys.ts", /if \(key === "m"\) return input\.repeat \|\| !input\.atPlaza \? NONE : only\("toggle-map"\)/],
  "1": ["input/keys.ts", /if \(EMOTE_KEYS\.includes\(key\)\) return input\.repeat \? NONE : only\("emote"\)/],
  "4": ["input/keys.ts", /if \(EMOTE_KEYS\.includes\(key\)\) return input\.repeat \? NONE : only\("emote"\)/],
});

test("every key a tip names is a real key, read where the tip says", () => {
  const named = [...new Set(ALL_TEXT.flatMap(keysIn))];
  for (const key of ["G", "P", "E", "Esc", "Shift", "Z", "T", "F", "M", "1", "4"]) assert.ok(named.includes(key), `a tip names ${key}`);
  for (const key of named) {
    const source = KEY_SOURCES[key];
    assert.ok(source, `"${key}" has no known source`);
    assert.match(src(source[0]), source[1], `${key} in ${source[0]}`);
  }
  const keyOf = (id: string) => keysIn(tipText(id));
  assert.deepEqual(keyOf("district-guide"), ["G"]);
  assert.deepEqual(keyOf("postcards"), ["P", "Esc"]);
  assert.deepEqual(keyOf("running"), ["Shift"]);
  assert.deepEqual(keyOf("zoom"), ["Z"]);
  assert.deepEqual(keyOf("chat"), ["T"]);
  assert.deepEqual(keyOf("casino-door"), ["E", "Enter"]);
  assert.deepEqual(keyOf("plaque-key"), ["F"]);
  assert.deepEqual(keyOf("town-map"), ["M"]);
  assert.deepEqual(keyOf("emotes"), ["1", "4"]);
  assert.deepEqual(keyOf("close-panels"), ["Esc"]);
  assert.deepEqual(keyOf("next-tip"), ["E"]);
});

// --- Facts: the quest tips -------------------------------------------------

test("the quest tips send the player where the quest does, in the quest's order", () => {
  assert.ok(tipText("quest-fountain").includes(QUEST_TITLE));
  assert.ok(tipText("quest-none").includes(QUEST_TITLE));
  assert.equal(QUEST_STEPS[0].where, "fountain");
  assert.ok(tipText("quest-fountain").includes(name("fountain")));
  // From where the guide stands the fountain is west, along the street.
  const [x, z] = TOWN_GUIDE.path[0];
  assert.match(whereFrom(Math.hypot(x, z), -x, -z), /^\d+ m west$/);
  assert.match(tipText("quest-fountain"), /Walk west along this street/);
  // Step 2 is the district guide, opened with G on the square (App.tsx), not this figure.
  assert.match(QUEST_STEPS[1].text, /Consult the city guide/);
  assert.match(src("App.tsx"), /guideOpen: showGuide && place\.kind === "plaza"/);
  const consult = tipText("quest-guide");
  assert.match(consult, /consult the city guide/);
  assert.match(consult, /district guide/);
  assert.match(consult, /on the square/);
  assert.deepEqual(keysIn(consult), ["G"]);
  // The seals: first, second and third at the landmarks the quest steps name.
  const sealSteps = QUEST_STEPS.filter((s) => s.id.startsWith("seal-"));
  assert.deepEqual(sealSteps.map((s) => s.where), ["arcade", "cafe", "casino"]);
  ["first", "second", "third"].forEach((ordinal, i) => {
    const where = sealSteps[i].where;
    const text = tipText(`quest-${where}`);
    assert.ok(text.includes(`${ordinal} seal`), `${where}: ${ordinal}`);
    assert.ok(text.includes(name(where)), `${where}: ${name(where)}`);
    assert.equal(landmarkById(where)?.seal?.id, sealSteps[i].id);
    assert.ok(keysIn(text).includes("E"), `${where}: E recovers it`);
  });
});

test("no quest tip contradicts its landmark, and the prompt can be tapped", () => {
  const shared: Readonly<Record<string, RegExp>> = {
    arcade: /west of the café/,
    cafe: /south side of the square/,
    casino: /north side/,
  };
  for (const [id, phrase] of Object.entries(shared)) {
    assert.match(landmarkById(id)?.hint ?? "", phrase, `${id}: landmarks.ts`);
    assert.match(tipText(`quest-${id}`), phrase, `${id}: the tip`);
  }
  assert.match(landmarkById("cafe")?.hint ?? "", /teal awning/i);
  assert.match(tipText("quest-cafe"), /teal awning/);
  const hud = src("ui", "Hud.tsx");
  assert.match(hud, /<button type="button" className="hud__prompt hud__prompt--action" data-testid="seal-prompt" onClick=\{onRecoverSeal\}>/);
  assert.match(tipText("quest-arcade"), /tap the prompt/);
});

test("the quest has five steps and three seals, and its card sits under the title", () => {
  assert.equal(QUEST_STEPS.length, 5);
  assert.equal(QUEST_STEPS.filter((s) => s.id.startsWith("seal-")).length, 3);
  const none = tipText("quest-none");
  assert.match(none, /five steps/);
  assert.match(none, /seals out of three/);
  const hud = src("ui", "Hud.tsx");
  assert.match(hud, /<span className="hud__quest-count">\{seals\}\/\{SEAL_COUNT\}<\/span>/);
  assert.match(hud, /<strong>Nervix World<\/strong>[\s\S]*<QuestCard open=\{questOpen\}/, "the quest card follows the title");
});

// --- Facts: the rotating tips ----------------------------------------------

test("the district guide lists seven landmarks with a distance and a compass direction, and tells their stories", () => {
  assert.equal(LANDMARKS.length, 7);
  assert.match(tipText("district-guide"), /seven landmarks/);
  assert.equal(whereFrom(25.4, -18, 18), "25 m south-west");
  const panel = src("ui", "GuidePanel.tsx");
  assert.match(panel, /<strong>District guide<\/strong>/);
  assert.match(panel, /<summary>Hear its story<\/summary>/);
  assert.ok(tipText("landmark-stories").includes("Hear its story"));
  // The second story is told only once the quest is complete (world/guideEntries.ts).
  assert.match(src("world", "guideEntries.ts"), /const epilogue = input\.quest\?\.completed \? l\.epilogue : null;/);
  for (const l of LANDMARKS) assert.ok(l.epilogue.length > 0, `${l.id} has a second story`);
  assert.match(tipText("landmark-stories"), /once all three seals are back/);
});

test("the compass strip sits near the top, turns with the player and marks the quest's destination", () => {
  assert.match(src("ui", "CompassStrip.css"), /\.compass \{[^}]*\bposition: absolute;\s*top: \d+px;/);
  const strip = src("ui", "CompassStrip.tsx");
  assert.match(strip, /data-facing=\{view\.facing\}/);
  assert.match(strip, /data-destination=\{wanted\?\.id\}/);
  assert.match(src("world", "compass.ts"), /wanted: input\.destination === l\.id/);
  const tip = tipText("compass-strip");
  assert.match(tip, /near the top of the screen/);
  assert.match(tip, /marks the one your quest wants next/);
});

test("the handbook and the journal are in the menu under those names, and are what the tips say", () => {
  assert.equal(HANDBOOK.title, "Traveller's Handbook");
  assert.match(src("features", "handbookPanel.tsx"), />Handbook<\/button>/);
  assert.match(src("ui", "HandbookPanel.tsx"), /Search the handbook/);
  for (const heading of ["Getting around", "Places in District 01", "The Lost Seals of the City", "Questions people ask"]) {
    assert.ok((SECTION_TITLES as readonly string[]).includes(heading), heading);
  }
  const handbook = tipText("handbook");
  assert.match(handbook, /^Handbook in the menu opens the Traveller's Handbook/);
  for (const word of [/controls/, /places/, /quest\b/, /questions people ask/, /search box/]) assert.match(handbook, word);

  assert.match(src("features", "journalPanel.tsx"), /^\s*Journal$/m);
  assert.match(JOURNAL_COPY.intro, /The landmarks you have walked up to, kept with your account/);
  const journal = tipText("journal");
  assert.match(journal, /each landmark you walk up to/);
  assert.match(journal, /saved with your account/);
  assert.match(journal, /Open Journal in the menu/);
  assert.match(src("world", "journal.ts"), /`\$\{found\} of \$\{total\} found`/);
});

test("photo mode hides the interface, saves a postcard and is left with Done or Esc", () => {
  const mode = src("ui", "PostcardMode.tsx");
  assert.match(mode, />Save postcard<\/button>/);
  assert.match(mode, /aria-keyshortcuts="Escape P" onClick=\{leave\}>Done<\/button>/);
  assert.match(src("ui", "PostcardMode.css"), /\.app\.is-postcard \.hud,/);
  const tip = tipText("postcards");
  for (const phrase of ["photo mode", "hides the interface", "Save postcard", "Done"]) assert.ok(tip.includes(phrase), phrase);
});

test("a merchant's assistant talks privately and in captions; the casino needs a display name", () => {
  assert.match(src("ui", "talkToMerchantModel.ts"), /This conversation is private to you and the merchant's assistant/);
  assert.match(repo("server", "src", "routes", "agent.mjs"), /captionsOnly: true/);
  const talk = tipText("merchants");
  assert.match(talk, /private to you/);
  assert.match(talk, /text captions/);

  assert.match(landmarkById("casino")?.hint ?? "", /tall doors .* on the north side/);
  assert.match(tipText("casino-door"), /tall doors are on the north side of the square/);
  // An explorer (no display name yet) is asked to finish the profile at the door; browse goes in.
  assert.equal(canEnterBusinesses("explore"), false);
  assert.equal(needsProfile("explore"), true);
  assert.equal(canEnterBusinesses("browse"), true);
  assert.match(src("App.tsx"), /if \(needsProfile\(me\?\.level\)\) profile\.askForDoor\(next\);/);
  assert.match(tipText("casino-door"), /needs a display name/);
});

test("the casino has two poker tables to sit at with E, and the table opens in its own window", () => {
  const seats = JSON.parse(repo("shared", "contracts", "venues", "openpoker_seats.json")) as { tables: unknown[] };
  assert.equal(seats.tables.length, 2);
  assert.equal(SEAT_TARGET_ANNOUNCEMENT, "Take a seat at the poker table, E");
  assert.match(src("world", "tableAppLauncher.ts"), /The window opens blank and is then sent to the app/);
  const tip = tipText("poker-seat");
  assert.match(tip, /two poker tables/);
  assert.match(tip, /opens in its own window/);
  assert.deepEqual(keysIn(tip), ["E"]);
});

test("running, zoom and chat work as the tips say", () => {
  const pad = src("ui", "TouchControls.tsx");
  assert.match(pad, /aria-pressed=\{pad\.run\} onClick=\{toggleTouchRun\}>\s*Run/);
  assert.match(tipText("running"), /tap Run on the pad: it stays on until you tap it again/);
  const controls = repo("docs", "CONTROLS.md");
  assert.match(controls, /Scroll down over the world to pull the camera back/);
  assert.match(controls, /Double-click the world \| Reset the zoom/);
  assert.match(tipText("zoom"), /double-click/);
  assert.equal(SAY_MAX_CHARS, 140);
  assert.ok(tipText("chat").includes(`${SAY_MAX_CHARS} characters`));
  assert.match(repo("server", "src", "presence.mjs"), /stay inside one place's room/);
  assert.match(tipText("chat"), /everyone in the same place as you and nobody else/);
});

test("townsfolk point the way every second time, and privacy has the two switches named", () => {
  assert.deepEqual([0, 1, 2, 3].map(speaksOfErrand), [false, true, false, true]);
  assert.match(tipText("townsfolk"), /every second thing they say points the way/);
  assert.match(src("features", "privacyPanel.tsx"), /label="Privacy"/);
  const panel = src("ui", "PrivacySettings.tsx");
  const privacy = tipText("privacy");
  for (const label of ["Hide my name", "Go anonymous"]) {
    assert.ok(panel.includes(`label: "${label}"`), label);
    assert.ok(privacy.includes(label), label);
  }
  assert.match(panel, /you get a different look each visit/);
  assert.match(repo("server", "src", "presence-privacy.mjs"), /ANON_NAME = "Anonymous"/);
  assert.match(privacy, /shows you as Anonymous/);
});

// --- Facts: the newer tips -------------------------------------------------

/** The tips added for a livelier town, in the order they join the rotation (after the first fourteen). */
const NEWER_TIPS: readonly string[] = Object.freeze([
  "plaque-key", "town-map", "emotes", "fountain-wish", "tally", "walking-tours", "notices", "close-panels", "next-tip", "market-corner",
]);

test("the newer tips join the end of the rotation, so the first tips keep their turns", () => {
  const ids = GUIDE_TIPS.map((t) => t.id);
  assert.deepEqual(ids.slice(0, 3), ["district-guide", "landmark-stories", "compass-strip"]);
  assert.deepEqual(ids.slice(-NEWER_TIPS.length), [...NEWER_TIPS]);
});

test("the plaque tip names the plaque key and the prompt's own words", () => {
  assert.equal(PLAQUE_KEY, "F");
  assert.equal(plaquePromptLabel(false), "Read the plaque");
  const tip = tipText("plaque-key");
  assert.ok(tip.includes(`\`${PLAQUE_KEY}\``), tip);
  assert.ok(tip.includes(plaquePromptLabel(false)), tip);
  assert.equal(LANDMARKS.length, 7);
  assert.match(tip, /each of the seven/i);
});

test("the town map tip works only on the square, as M does, and the map marks the guide", () => {
  assert.match(src("features", "townMapPanel.tsx"), />Town map \(M\)<\/button>/);
  assert.match(src("ui", "TownMapPanel.tsx"), /data-testid="town-map-guide"/);
  const tip = tipText("town-map");
  assert.match(tip, /^On the square, press `M` or open Town map in the menu/);
  assert.match(tip, /town guide/);
});

test("the emote tip names every emote by its own label and key", () => {
  assert.deepEqual([...EMOTE_KEYS], ["1", "2", "3", "4"]);
  assert.deepEqual(EMOTES.map((e) => e.key), [...EMOTE_KEYS]);
  const tip = tipText("emotes");
  for (const e of EMOTES) assert.ok(tip.includes(e.label), e.label);
  assert.match(src("ui", "EmoteBar.tsx"), /title="Emotes \(keys 1 to 4\)" onClick=\{[^\n]*\}>\s*Emote\s*</);
  assert.match(tip, /tap Emote/);
  assert.match(tip, /everyone in the same place/i);
});

test("the fountain tip uses the wish button's words and its one-a-day rule", () => {
  const tip = tipText("fountain-wish");
  assert.ok(tip.includes(WISH_COPY.button), tip);
  assert.ok(tip.includes(WISH_COPY.kept), tip);
  assert.match(tip, /fountain's plaque/);
});

test("the tally tip lists the tally's own lines and says where it is kept", () => {
  const tally = src("world", "tally.ts");
  const labels = ["Landmarks visited", "Plaques read", "Townsfolk heard", "Distance walked", "Postcards saved"];
  for (const label of labels) assert.ok(tally.includes(`"${label}"`), label);
  const panel = src("ui", "JournalTally.tsx");
  assert.match(panel, />Tally<\/h3>/);
  assert.match(panel, /Kept in this browser/);
  const tip = tipText("tally");
  assert.match(tip, /^The Tally in your journal counts/);
  for (const label of labels) assert.ok(tip.includes(label.toLowerCase()), label);
  assert.match(tip, /kept in this browser/);
});

test("the walks tip counts the tours and names the buttons and the card's distance", () => {
  assert.equal(WALKING_TOURS.length, 3);
  const walks = src("ui", "TownMapWalks.tsx");
  assert.match(walks, />Walks<\/h3>/);
  assert.match(walks, /: "Start"/);
  assert.match(src("ui", "TourCard.tsx"), /data-testid="tour-distance"/);
  const tip = tipText("walking-tours");
  assert.match(tip, /The town map has Walks: three walking tours/);
  assert.match(tip, /Press Start/);
  assert.match(tip, /distance/);
});

test("the notices tip names the board's own headings", () => {
  assert.equal(NOTICE_COPY.title, "Notices");
  assert.match(src("features", "noticeBoardPanel.tsx"), /\{NOTICE_COPY\.title\}/);
  const tip = tipText("notices");
  assert.ok(tip.startsWith(`${NOTICE_COPY.title} in the menu`), tip);
  assert.ok(tip.includes(NOTICE_COPY.today.toLowerCase()), NOTICE_COPY.today);
  assert.ok(tip.includes(NOTICE_COPY.houses.toLowerCase()), NOTICE_COPY.houses);
});

test("Esc closes a panel before anything else, then leaves a house for the square", () => {
  const keys = src("input", "keys.ts");
  assert.match(keys, /if \(input\.panelsOpen\) return only\("close-panels"\);/);
  assert.match(keys, /return input\.atPlaza \? only\("close-guide"\) : only\("close-guide", "leave-place"\);/);
  assert.match(src("input", "useShellKeys.ts"), /action === "leave-place"\) k\.goPlaza\(\)/);
  const tip = tipText("close-panels");
  assert.match(tip, /^`Esc` closes an open panel first/);
  assert.match(tip, /back out onto the square/);
});

test("the next-tip tip names E and the card's Next tip button", () => {
  assert.match(src("input", "keys.ts"), /key === "e" && !input\.repeat && input\.guideTalking \? only\("next-tip"\)/);
  assert.match(src("ui", "TownGuideCard.tsx"), /Next tip <kbd aria-hidden="true">E<\/kbd>/);
  const tip = tipText("next-tip");
  assert.match(tip, /press `E` or tap Next tip/);
});

test("a tip points to the Market Corner and says its notes are free learning notes, not advice", () => {
  const tip = tipText("market-corner");
  assert.match(tip, /Market Corner/);
  assert.match(tip, /east end of the arrival street/);
  assert.match(tip, /press `E`/i);
  assert.match(tip, /SemeOS/);
  assert.match(tip, /for learning, not advice/);
});
