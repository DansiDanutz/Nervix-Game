import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ACCESS_LEVELS, HANDBOOK, SECTION_TITLES, type HandbookEntry, type HandbookSection } from "./handbookContent.ts";
import { handbookText, handbookWordCount, keysIn, plainText, wordCount } from "./handbookModel.ts";
import { LOG_MAX, SAY_MAX_CHARS } from "../net/presenceChat.ts";
import { VENUE_LABEL } from "../world/place.ts";
import { STEPS as DEED_STEPS, STEP_TITLES } from "../features/deedWizard/deedModel.ts";
import { THEMES } from "../net/api/deed.ts";
import { STEPS as PASSPORT_STEPS } from "./passportModel.ts";
import { QUALITY_TIERS } from "../render/qualityTier.ts";
import { MOVE_ROWS, TURN_BUTTONS } from "./touchControlsModel.ts";
import { DISTRICTS } from "../scene/districts.ts";
import { LANDMARKS } from "../world/landmarks.ts";
import { QUEST_STEPS, QUEST_TITLE } from "../world/questFlow.ts";
import { whereFrom } from "../world/bearing.ts";
import { TOWN_GUIDE } from "../scene/plazaWalkers.ts";
import { PLAQUE_KEY, PLAQUE_LORE } from "../world/plaques.ts";
import { NOTICES, NOTICE_COPY } from "../world/noticeBoard.ts";
import { GUIDE_NAME, GUIDE_TIPS } from "../world/townGuide.ts";
import { EMOTE_KEYS } from "../input/keys.ts";
import { EMOTES, EMOTE_SHOW_MS } from "../world/emotes.ts";
import { EMOTE_COOLDOWN_HINT, EMOTE_UNSEEN_HINT } from "./emoteBarModel.ts";
import { TALLY_TITLES, tallyNoticeText } from "../world/tally.ts";
import { WISH_COPY, WISH_LANDMARK_ID } from "../world/fountainWish.ts";
import { WALKING_TOURS } from "../world/walkingTourLeaflets.ts";
import { JOURNAL_COPY, noticeText } from "../world/journal.ts";
import { ROLE_LABELS } from "../world/townsfolkLines.ts";
import { WORLD_NAME } from "../world/postcard.ts";

/**
 * The Traveller's Handbook (W3) is content, so it is tested as content: shape
 * and size first, then every fact that can be read back out of the code or
 * the docs it describes. A failing pin means the game changed and the
 * handbook must be rewritten to match, never the other way round.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "..");
const REPO = join(HERE, "..", "..", "..");
const read = (...parts: string[]) => readFileSync(join(REPO, ...parts), "utf8");

const section = (id: string): HandbookSection => {
  const found = HANDBOOK.sections.find((s) => s.id === id);
  assert.ok(found, `section ${id}`);
  return found;
};
const entry = (sectionId: string, id: string): HandbookEntry => {
  const found = section(sectionId).entries.find((e) => e.id === id);
  assert.ok(found, `entry ${id}`);
  return found;
};
const textOf = (s: HandbookSection) => plainText([s.title, s.intro ?? "", ...s.entries.flatMap((e) => [e.title, e.body])].join(" "));
const ALL_TEXT = handbookText(HANDBOOK);
const ALL_PLAIN = plainText(ALL_TEXT.join(" "));
/** Sentences end with a full stop or question mark followed by a space or the end (so "AGPL-3.0" is no stop). */
const sentenceCount = (text: string) => (plainText(text).match(/[.?](?=\s|$)/g) ?? []).length;

// --- Shape -----------------------------------------------------------------

test("the eleven sections are present, in order, under their headings", () => {
  assert.deepEqual(HANDBOOK.sections.map((s) => s.title), [
    "Getting around",
    "Who can do what",
    "Places in District 01",
    "Meeting people",
    "Opening a business house",
    "The Lost Seals of the City",
    "Around the square",
    "The Market Corner",
    "Keepsakes",
    "Questions people ask",
    "Glossary",
  ]);
  assert.deepEqual(HANDBOOK.sections.map((s) => s.title), [...SECTION_TITLES]);
  assert.equal(HANDBOOK.title, "Traveller's Handbook");
});

test("ids are unique across the whole handbook and safe to use as element ids", () => {
  const ids = HANDBOOK.sections.flatMap((s) => [s.id, ...s.entries.map((e) => e.id)]);
  assert.equal(new Set(ids).size, ids.length, "duplicate id");
  for (const id of ids) assert.match(id, /^[a-z][a-z0-9-]*$/, id);
  for (const s of HANDBOOK.sections) for (const e of s.entries) assert.ok(e.id.startsWith(`${s.id}-`), `${e.id} belongs to ${s.id}`);
});

test("no title, intro or body is empty, padded or double-spaced", () => {
  for (const s of HANDBOOK.sections) {
    assert.ok(s.entries.length > 0, `${s.id} has entries`);
    assert.notEqual(s.intro, "", `${s.id}: an absent intro is null, never empty`);
  }
  for (const text of ALL_TEXT) {
    assert.ok(text.trim().length > 0, "empty text");
    assert.equal(text, text.trim(), `padded: ${text}`);
    assert.doesNotMatch(text, / {2}|\n|\t/, `spacing: ${text}`);
  }
  for (const s of HANDBOOK.sections) for (const e of s.entries) assert.match(e.body, /[.?]$/, `${e.id} ends a sentence`);
});

test("the handbook is frozen all the way down", () => {
  assert.ok(Object.isFrozen(HANDBOOK));
  assert.ok(Object.isFrozen(HANDBOOK.sections));
  for (const s of HANDBOOK.sections) {
    assert.ok(Object.isFrozen(s), s.id);
    assert.ok(Object.isFrozen(s.entries), s.id);
    for (const e of s.entries) assert.ok(Object.isFrozen(e), e.id);
  }
  assert.ok(Object.isFrozen(ACCESS_LEVELS));
  assert.ok(Object.isFrozen(SECTION_TITLES));
  assert.throws(() => { (HANDBOOK.sections[0] as { title: string }).title = "x"; }, TypeError);
});

test("the text is 1,100 to 3,600 words, however the titles are counted", () => {
  const all = handbookWordCount(HANDBOOK);
  const bodiesOnly = HANDBOOK.sections.reduce((n, s) => n + wordCount(s.intro ?? "") + s.entries.reduce((m, e) => m + wordCount(e.body), 0), 0);
  assert.ok(bodiesOnly >= 1100, `bodies and intros: ${bodiesOnly} words`);
  // The ceiling rose from 1,600 when the landmarks and the playable quest (W1) had to be explained, and from
  // 1,900 when the square gained things to do: plaques, the town map, the town guide's tips and the notice board,
  // and from 2,100 when the handbook caught up with the town: emotes, walks, the wish, the townsfolk, the
  // journal, postcards and the tally each got a chapter of their own, and to 3,600 for the Market Corner's.
  assert.ok(all <= 3600, `with every title: ${all} words`);
});

test("there are at least 12 questions (with headroom) and 14 glossary terms", () => {
  const questions = section("questions").entries;
  assert.ok(questions.length >= 14, `${questions.length} questions: two above the minimum of 12`);
  for (const q of questions) assert.match(q.title, /\?$/, q.id);
  const terms = section("glossary").entries;
  assert.ok(terms.length >= 14, `${terms.length} terms`);
  for (const t of terms) assert.equal(sentenceCount(t.body), 1, `${t.id} is one sentence`);
  const names = terms.map((t) => t.title.toLowerCase());
  assert.equal(new Set(names).size, names.length, "a term is defined once");
  for (const wanted of ["District", "Plot", "Deed", "Business Passport", "Seal", "Salon", "Presence", "Listing", "Membership", "Verified merchant", "Quality tier", "Landmark"]) {
    assert.ok(terms.some((t) => t.title === wanted), `glossary has ${wanted}`);
  }
});

test("Places names the seven landmarks as the game names them, in guide order, then the salon", () => {
  const places = section("places").entries;
  assert.equal(LANDMARKS.length, 7);
  assert.deepEqual(places.map((p) => p.id), [...LANDMARKS.map((l) => `places-${l.id}`), "places-salon"]);
  assert.deepEqual(places.slice(0, LANDMARKS.length).map((p) => p.title), LANDMARKS.map((l) => l.name));
  for (const p of places) {
    const n = sentenceCount(p.body);
    assert.ok(n >= 1 && n <= 3, `${p.id}: ${n} sentences`);
  }
  const intro = section("places").intro ?? "";
  assert.match(intro, /seven landmarks/);
  assert.match(intro, /bearing/);
  assert.match(intro, /story/);
});

test("no place contradicts its landmark: the same side of the square, and never its story copied", () => {
  /** A phrase the landmark's own hint or story uses, which the handbook's entry repeats. */
  const shared: Readonly<Record<string, RegExp>> = {
    "compass-rose": /eight-pointed star/,
    fountain: /[Tt]hree stone tiers/,
    cafe: /south side of the square/,
    casino: /north side/,
    arcade: /west of the café/,
    "merchant-house": /beside the arrival street/,
    "street-arch": /far west end of the street/,
  };
  for (const l of LANDMARKS) {
    const body = entry("places", `places-${l.id}`).body;
    assert.match(`${l.hint} ${l.story}`, shared[l.id], `${l.id}: landmarks.ts`);
    assert.match(body, shared[l.id], `${l.id}: the handbook`);
    // The stories belong to the guide: no sentence of one is repeated here.
    for (const sentence of l.story.split(/(?<=\.)\s+/)) assert.ok(!ALL_PLAIN.includes(sentence), `${l.id}: "${sentence}" is the guide's to tell`);
  }
  // The bearings put the café south and the casino north (world/bearing.ts: north is -z).
  assert.equal(whereFrom(25, 0, 25), "25 m south");
  assert.equal(whereFrom(25, 0, -25), "25 m north");
});

// --- Voice -----------------------------------------------------------------

test("no exclamation marks, no marketing voice", () => {
  assert.doesNotMatch(ALL_PLAIN, /!/);
  assert.doesNotMatch(ALL_PLAIN, /\b(amazing|awesome|immersive|seamless|stunning|revolutionary|unleash|cutting-edge|world-class|effortless|delight\w*|magic\w*)\b/i);
});

test("British spelling, like the rest of the repository", () => {
  // "licensed" (verb) is British; the noun is "licence".
  assert.doesNotMatch(ALL_PLAIN, /\b(color|colors|center|centers|traveler|travelers|catalog|catalogs|customize\w*|organize\w*|neighbor\w*|favorite\w*|gray|license)\b/i);
  assert.match(ALL_PLAIN, /\bcolour\b/);
});

test("every key mark is paired", () => {
  for (const text of ALL_TEXT) assert.equal((text.match(/`/g) ?? []).length % 2, 0, text);
});

// --- Facts: controls -------------------------------------------------------

/** First-column cells of the Keyboard table in docs/CONTROLS.md, split into single keys ("W / ↑" gives W). */
function documentedKeys(): readonly string[] {
  const doc = read("docs", "CONTROLS.md");
  const table = doc.slice(doc.indexOf("## Keyboard"), doc.indexOf("### Rules that apply to every key"));
  return table.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| Key") && !l.startsWith("|---"))
    .flatMap((l) => l.split("|")[1].split("/")).map((cell) => cell.replace(/\(held\)/, "").trim());
}

/** Where each key the handbook names is read in the client. */
const KEY_SOURCES: Readonly<Record<string, readonly [file: string, pattern: RegExp]>> = Object.freeze({
  W: ["input/movement.ts", /held\.has\("w"\)/],
  A: ["input/movement.ts", /held\.has\("a"\)/],
  S: ["input/movement.ts", /held\.has\("s"\)/],
  D: ["input/movement.ts", /held\.has\("d"\)/],
  Shift: ["input/movement.ts", /run: held\.has\("shift"\)/],
  Q: ["input/movement.ts", /turn: axis\(held\.has\("q"\), held\.has\("r"\)\)/],
  R: ["input/movement.ts", /turn: axis\(held\.has\("q"\), held\.has\("r"\)\)/],
  Z: ["input/keys.ts", /keyName\(e\) === "z"/],
  E: ["input/keys.ts", /key === "e" \|\| key === "enter"/],
  Enter: ["input/keys.ts", /key === "e" \|\| key === "enter"/],
  Esc: ["input/keys.ts", /key === "escape"/],
  G: ["input/keys.ts", /key === "g"/],
  F: ["input/keys.ts", /key === "f"/],
  M: ["input/keys.ts", /key === "m"/],
  T: ["ui/playerChatModel.ts", /key === "t"\) return "focus"/],
  P: ["input/keys.ts", /key === "p"\) return input\.repeat \? NONE : only\("toggle-postcard"\)/],
  // The four emote keys share one line: the list is EMOTE_KEYS itself, pinned to EMOTES below.
  ...Object.fromEntries(EMOTE_KEYS.map((key) => [key, ["input/keys.ts", /EMOTE_KEYS\.includes\(key\)\) return input\.repeat \? NONE : only\("emote"\)/] as const] as const)),
});
/**
 * Chat's key is not in docs/CONTROLS.md; its source is the chat model and the box's own placeholder.
 * Nor, yet, are the postcard key and the four emote keys: their source is input/keys.ts alone.
 */
const UNDOCUMENTED_KEYS: readonly string[] = ["T", "P", ...EMOTE_KEYS];

test("every key the handbook names is a real key: in docs/CONTROLS.md and in the input source", () => {
  const named = [...new Set(ALL_TEXT.flatMap(keysIn))];
  const documented = documentedKeys();
  assert.ok(documented.includes("W") && documented.includes("Esc"), `the Keyboard table was parsed: ${documented.join(" ")}`);
  for (const key of named) {
    const source = KEY_SOURCES[key];
    assert.ok(source, `"${key}" has no known source`);
    assert.match(readFileSync(join(SRC, source[0]), "utf8"), source[1], `${key} in ${source[0]}`);
    if (!UNDOCUMENTED_KEYS.includes(key)) assert.ok(documented.includes(key), `${key} is in docs/CONTROLS.md`);
  }
  assert.match(readFileSync(join(SRC, "ui", "PlayerChat.tsx"), "utf8"), /: "Press T to chat"\}/);
});

test("Getting around covers walking, running, turning, looking, zoom, E, the guide, chat and Esc", () => {
  const around = section("getting-around");
  const keys = new Set(around.entries.flatMap((e) => keysIn(e.body)));
  for (const key of ["W", "A", "S", "D", "Shift", "Q", "R", "Z", "E", "Enter", "G", "T", "Esc"]) assert.ok(keys.has(key), key);
  const text = textOf(around);
  for (const word of [/arrow keys/, /\brun\b/, /\bturn\b/i, /\blook\b/, /\bzoom\b/i, /\bguide\b/, /\bchat\b/, /\bpinch\b/, /double-click/]) assert.match(text, word);
});

test("the arrow keys, the mouse and the touch pad do what the handbook says", () => {
  const movement = readFileSync(join(SRC, "input", "movement.ts"), "utf8");
  for (const arrow of ["arrowup", "arrowdown", "arrowleft", "arrowright"]) assert.match(movement, new RegExp(`held\\.has\\("${arrow}"\\)`));
  const controls = read("docs", "CONTROLS.md");
  assert.match(controls, /Scroll down over the world to pull the camera back/);
  assert.match(controls, /Double-click the world \| Reset the zoom/);
  assert.match(controls, /Each new place starts at normal zoom/);
  assert.match(controls, /Click a door[^|]*\| Enter that door/);
  // Mouse steering is on by default and has its switch in the Controls panel.
  assert.match(readFileSync(join(SRC, "ui", "controlSettingsModel.ts"), "utf8"), /mouseSteer: true,/);
  assert.match(readFileSync(join(SRC, "ui", "ControlSettings.tsx"), "utf8"), /label="Steer with the mouse while walking"/);
  // The pad: four direction buttons, two turn buttons and a Run toggle (a mode, not a hold).
  assert.equal(MOVE_ROWS.flat().length, 4);
  assert.equal(TURN_BUTTONS.length, 2);
  const pad = readFileSync(join(SRC, "ui", "TouchControls.tsx"), "utf8");
  assert.match(pad, /aria-pressed=\{pad\.run\} onClick=\{toggleTouchRun\}/);
  const touch = entry("getting-around", "getting-around-touch").body;
  assert.match(touch, /four direction buttons/);
  assert.match(touch, /two turn buttons/);
  assert.match(touch, /Run/);
});

// --- Facts: access ---------------------------------------------------------

test("the access levels are the server's, in rank order, and the client's", () => {
  const entitlement = read("server", "src", "entitlement.mjs");
  const block = entitlement.slice(entitlement.indexOf("export const LEVELS"), entitlement.indexOf("const RANK"));
  const serverLevels = [...block.matchAll(/:\s*"([a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...ACCESS_LEVELS], serverLevels);
  const client = readFileSync(join(SRC, "profile", "access.ts"), "utf8");
  const clientLevels = new Set([...client.matchAll(/level === "([a-z_]+)"/g)].map((m) => m[1]));
  assert.deepEqual([...clientLevels].sort(), ["browse", "build", "explore"]);
  for (const level of clientLevels) assert.ok(ACCESS_LEVELS.includes(level as (typeof ACCESS_LEVELS)[number]), level);
});

test("Who can do what has one entry per level, each naming its level", () => {
  const access = section("access");
  assert.equal(access.entries.length, ACCESS_LEVELS.length);
  ACCESS_LEVELS.forEach((level, i) => assert.ok(access.entries[i].title.includes(`(${level})`), `${access.entries[i].title} names ${level}`));
});

test("a display name is 2 to 40 characters, as the server's policy says", async () => {
  const policy = (await import(new URL("../../../server/src/display-name.mjs", import.meta.url).href)) as { DISPLAY_NAME_MIN: number; DISPLAY_NAME_MAX: number };
  assert.match(textOf(section("access")), new RegExp(`${policy.DISPLAY_NAME_MIN} to ${policy.DISPLAY_NAME_MAX} characters`));
});

// --- Facts: places ---------------------------------------------------------

test("place names are the contract's, and no fixture merchant is named: identity loads at runtime", async () => {
  const contract = JSON.parse(read("shared", "contracts", "place-ids.json")) as { places: { id: string; label: string }[] };
  const label = (id: string) => contract.places.find((p) => p.id === id)?.label;
  assert.equal(label("plaza"), "Fountain Square");
  assert.equal(label("openpoker"), VENUE_LABEL);
  assert.ok((section("places").intro ?? "").includes("Fountain Square"));
  assert.ok(entry("places", "places-casino").body.includes(`Enter ${VENUE_LABEL}`), "the door prompt as shell/HintStack.tsx writes it");
  assert.match(readFileSync(join(SRC, "shell", "HintStack.tsx"), "utf8"), /`Enter \$\{target\.label\}`/);
  const { MERCHANTS } = (await import(new URL("../../../server/seed/fixtures/merchants.mjs", import.meta.url).href)) as { MERCHANTS: readonly (readonly [string, string, string, boolean])[] };
  const fixtureNames = MERCHANTS.map(([, , name]) => name);
  // A merchant's name is data the server sends (AGENTS.md); e2e/world-houses.spec.ts forbids baking
  // one into app/src. The venue's own label is the platform's, not a merchant's, and is removed
  // before looking, as that spec does.
  assert.ok(fixtureNames.length > 0);
  const withoutVenue = ALL_PLAIN.split(VENUE_LABEL).join("");
  for (const name of fixtureNames) assert.ok(!withoutVenue.includes(name), `${name} is a fixture merchant and must not be in the handbook`);
});

test("District 01 is the only district the client can load", () => {
  assert.equal(Object.keys(DISTRICTS).length, 1);
  assert.match(section("places").intro ?? "", /the one district built so far/);
});

test("the salon has two poker tables and the skyline lies outside the walkable square", () => {
  const seats = JSON.parse(read("shared", "contracts", "venues", "openpoker_seats.json")) as { tables: unknown[] };
  assert.equal(seats.tables.length, 2);
  assert.match(entry("places", "places-salon").body, /two poker tables/);
  const manifest = JSON.parse(read("app", "public", "slice", "manifest.json")) as { runtime_layout: { plaza: { bounds: { minX: number } }; plots: { id: string; door: number[] }[] } };
  const skyline = read("blender", "scripts", "arrival_skyline.py");
  const aqueductX = Number(/AQUEDUCT_X = (-?[\d.]+)/.exec(skyline)?.[1]);
  assert.ok(aqueductX < manifest.runtime_layout.plaza.bounds.minX, "the aqueduct stands beyond the plaza's walk bounds");
  // The café front (blender/scripts/arrival_frontage.py CAFE_X) carries no plot door: it cannot be entered.
  const frontage = read("blender", "scripts", "arrival_frontage.py");
  const [x0, x1] = /CAFE_X = \((-?[\d.]+), (-?[\d.]+)\)/.exec(frontage)!.slice(1).map(Number);
  assert.deepEqual(manifest.runtime_layout.plots.filter((p) => p.door[0] > x0 && p.door[0] < x1 && p.door[2] > 0).map((p) => p.id), []);
  // landmarks.ts tells of a door behind the terrace; the handbook only says it does not open.
  assert.match(entry("places", "places-cafe").body, /door does not open for players yet/);
  assert.match(entry("places", "places-street-arch").body, /see .*aqueduct.* but not reach/);
});

// --- Facts: people ---------------------------------------------------------

test("the chat numbers are the code's", async () => {
  const chat = entry("people", "people-chat").body;
  assert.ok(chat.includes(`${SAY_MAX_CHARS} characters`));
  assert.ok(chat.includes(`last ${LOG_MAX} lines`));
  const limits = (await import(new URL("../../../server/src/presence-chat-limits.mjs", import.meta.url).href)) as { DEFAULT_SAY_LIMIT: { burst: number; perSecond: number } };
  assert.deepEqual({ ...limits.DEFAULT_SAY_LIMIT }, { burst: 3, perSecond: 0.5 });
  assert.match(chat, /three quick lines/);
  assert.match(chat, /one every two seconds/);
  const server = read("server", "src", "presence-chat.mjs");
  assert.match(server, /keeps nothing: no history, no log of the text/);
  assert.match(server, /if \(hasLink\(text\) \|\| isDenied\(text\)\) return rejected\("moderated"\)/);
});

test("presence shares only the public fields, and privacy offers the two switches named", () => {
  const privacy = read("server", "src", "presence-privacy.mjs");
  assert.match(privacy, /PUBLIC_FIELDS = Object\.freeze\(\["id", "name", "preset", "body", "place", "x", "z", "yaw"\]\)/);
  const panel = readFileSync(join(SRC, "ui", "PrivacySettings.tsx"), "utf8");
  const people = textOf(section("people"));
  for (const label of ["Hide my name", "Go anonymous"]) {
    assert.ok(panel.includes(`label: "${label}"`), label);
    assert.ok(people.includes(label), label);
  }
  assert.match(privacy, /ANON_NAME = "Anonymous"/);
});

test("a merchant's assistant answers in captions, privately, and the conversation is stored", () => {
  assert.match(readFileSync(join(SRC, "ui", "talkToMerchantModel.ts"), "utf8"), /This conversation is private to you and the merchant's assistant/);
  const routes = read("server", "src", "routes", "agent.mjs");
  assert.match(routes, /captionsOnly: true/);
  assert.match(routes, /saveConversation\(who\.property\.id, who\.user\.id/);
  const talk = entry("people", "people-assistant").body;
  assert.match(talk, /captions/);
  assert.match(talk, /private/);
  assert.match(talk, /stores/);
});

test("the town guide stands where the handbook says, and is not the quest's city guide", () => {
  const manifest = JSON.parse(read("app", "public", "slice", "manifest.json")) as { runtime_layout: { plaza: { spawn: { x: number; z: number } } } };
  const { spawn } = manifest.runtime_layout.plaza;
  const [x, z] = TOWN_GUIDE.path[0];
  assert.match(whereFrom(Math.hypot(x - spawn.x, z - spawn.z), x - spawn.x, z - spawn.z), /^\d m east$/, "a few steps east of the spawn");
  assert.equal(LANDMARKS.find((l) => l.source.kind === "spawn")?.name, "The Compass Rose");
  const guide = entry("quest", "quest-guide").body;
  assert.match(guide, /The town guide east of The Compass Rose only gives tips/);
  // Walking up to the figure reports nothing to the quest: only the guide panel does (shell/useQuestFlow.ts).
  assert.doesNotMatch(readFileSync(join(SRC, "scene", "TownGuide.tsx"), "utf8") + readFileSync(join(SRC, "world", "tellTownGuide.ts"), "utf8"), /guide-opened|api\.|advance\(/);
});

// --- Facts: business -------------------------------------------------------

test("the deed steps, interiors and passport parts are the client's own lists", () => {
  const deed = entry("business", "business-deed").body;
  assert.equal(DEED_STEPS.length, 5);
  assert.match(deed, /five steps/);
  for (const step of DEED_STEPS) assert.ok(deed.includes(STEP_TITLES[step]), STEP_TITLES[step]);
  assert.equal(THEMES.length, 4);
  assert.match(entry("places", "places-cafe").body, /four interiors/);
  assert.deepEqual([...PASSPORT_STEPS], ["nervixpay", "website", "offer"]);
  assert.match(entry("business", "business-passport").body, /three checks/);
});

test("the plan names are the server's", async () => {
  const config = (await import(new URL("../../../server/src/membership-config.mjs", import.meta.url).href)) as {
    loadMembershipConfig: (env: Record<string, string>) => unknown; publicPlans: (config: unknown) => { name: string }[];
  };
  const names = config.publicPlans(config.loadMembershipConfig({})).map((p) => p.name);
  assert.deepEqual(names, ["Free", "Creator", "Merchant", "Both"]);
  const membership = entry("business", "business-membership").body;
  for (const name of names) assert.ok(membership.includes(name), name);
});

test("what the public demo switches off is what the route policy lists", () => {
  const policy = read("server", "src", "routes", "public-demo-policy.mjs");
  const disabled = policy.slice(policy.indexOf("export const PUBLIC_DEMO_DISABLED = "), policy.indexOf("export const PUBLIC_DEMO_LIMITED"));
  for (const route of [
    "POST /orders", "POST /memberships/checkout", "POST /memberships/trial",
    "POST /merchants/:merchantId/passport/check", "GET /me/passport",
    "POST /plots/:plotId/hold", "PATCH /houses/:propertyId/draft", "POST /houses/:propertyId/publish",
  ]) assert.ok(disabled.includes(`"${route}"`), route);
  const allowed = policy.slice(policy.indexOf("export const PUBLIC_DEMO_ALLOWED"));
  for (const route of ["POST /progress", "PUT /me/avatar", "PUT /me/privacy", "POST /me/profile"]) assert.ok(allowed.includes(`"${route}"`), route);
  assert.match(entry("business", "business-demo").body, /Live payments are off/);
});

test("the menu entries the handbook sends you to exist under those names", () => {
  const labels: Readonly<Record<string, string>> = {
    Privacy: "features/privacyPanel.tsx",
    Appearance: "features/avatarPanel.tsx",
    Membership: "features/membershipPanel.tsx",
    "Build a shop": "features/deedWizardPanel.tsx",
    "Controls and accessibility": "features/controlSettingsPanel.tsx",
  };
  for (const [label, file] of Object.entries(labels)) {
    assert.ok(readFileSync(join(SRC, file), "utf8").includes(label), `${label} in ${file}`);
    assert.ok(ALL_PLAIN.includes(label), `the handbook names ${label}`);
  }
  assert.match(readFileSync(join(SRC, "ui", "HouseEditor.tsx"), "utf8"), /<h3>Customise your house<\/h3>/);
  assert.ok(ALL_PLAIN.includes("Customise your house"));
  assert.match(readFileSync(join(SRC, "ui", "GraphicsQuality.tsx"), "utf8"), />Graphics quality</);
  assert.ok(ALL_PLAIN.includes("Graphics quality"));
  // The picker offers bodies, and colours for the classic body only.
  const picker = readFileSync(join(SRC, "ui", "AvatarPicker.tsx"), "utf8");
  assert.match(picker, />Colours \(classic body\)</);
  assert.match(entry("questions", "questions-look").body, /colours for the classic body/);
});

// --- Facts: quest ----------------------------------------------------------

test("the quest is the server's: its title, step ids and order, and its three seals", async () => {
  const { QUEST } = (await import(new URL("../../../server/src/quests.mjs", import.meta.url).href)) as {
    QUEST: { title: string; steps: readonly { id: string }[]; seals: readonly string[] };
  };
  const quest = section("quest");
  assert.equal(quest.title, QUEST.title);
  assert.equal(QUEST_TITLE, QUEST.title);
  assert.deepEqual(QUEST_STEPS.map((s) => s.id), QUEST.steps.map((s) => s.id), "the client plays the server's steps in the server's order");
  assert.deepEqual(QUEST_STEPS.map((s) => s.id), ["find-fountain", "meet-guide", "seal-court", "seal-cafe", "seal-venue"]);
  assert.deepEqual([...QUEST.seals], ["seal-court", "seal-cafe", "seal-venue"]);
  const text = textOf(quest);
  assert.match(text, /five steps/i);
  assert.match(text, /three seals/);
  assert.match(quest.intro ?? "", /The server defines/);
  // The steps are listed as the quest card words them (world/questFlow.ts), in order.
  const steps = entry("quest", "quest-steps").body;
  const at = QUEST_STEPS.map((s) => plainText(steps).indexOf(s.text));
  assert.ok(at.every((i) => i >= 0), `every step text, word for word: ${at.join(" ")}`);
  assert.deepEqual([...at].sort((a, b) => a - b), at, "in the quest's order");
});

test("each seal is recovered at the landmark that holds it, in the server's order", async () => {
  const { QUEST } = (await import(new URL("../../../server/src/quests.mjs", import.meta.url).href)) as { QUEST: { seals: readonly string[] } };
  const holders = QUEST.seals.map((seal) => LANDMARKS.find((l) => l.seal?.id === seal));
  assert.deepEqual(holders.map((l) => l?.id), ["arcade", "cafe", "casino"]);
  // questFlow sends the player to the same landmark for that step.
  for (const l of holders) assert.equal(QUEST_STEPS.find((s) => s.id === l?.seal?.id)?.where, l?.id);
  const seals = entry("quest", "quest-seals").body;
  const order = holders.map((l) => seals.indexOf(l!.name));
  assert.ok(order.every((i) => i >= 0), "the quest section names the three landmarks");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "in the order the seals unlock");
  // Places says the same of each landmark, and of no other.
  const ordinal = ["first seal", "second seal", "third seal"];
  for (const l of LANDMARKS) {
    const body = entry("places", `places-${l.id}`).body;
    const index = holders.indexOf(l);
    if (index >= 0) assert.ok(body.includes(ordinal[index]), `${l.name} holds the ${ordinal[index]}`);
    else assert.doesNotMatch(body, /\bseal\b/, `${l.name} holds no seal`);
  }
});

test("the quest is played as the handbook says: the fountain, the guide panel, then E at a landmark", () => {
  // Step 1 is passed by standing at the fountain; step 2 has no place: the guide panel is the city guide.
  assert.equal(QUEST_STEPS[0].where, "fountain");
  assert.equal(QUEST_STEPS[1].where, null);
  assert.match(QUEST_STEPS[1].text, /Consult the city guide/);
  const flow = readFileSync(join(SRC, "shell", "useQuestFlow.ts"), "utf8");
  assert.match(flow, /if \(guideOpen\) report\(\{ kind: "guide-opened" \}\)/);
  assert.match(readFileSync(join(SRC, "App.tsx"), "utf8"), /guideOpen: showGuide && place\.kind === "plaza"/);
  const guide = entry("quest", "quest-guide").body;
  assert.match(guide, /town guide .* only gives tips/);
  assert.match(guide, /district guide is the city guide/);
  assert.match(guide, /on the square/);
  // A seal that can be recovered turns the prompt into a button; E or the button recovers it; its line shows for 9 s.
  const hud = readFileSync(join(SRC, "ui", "Hud.tsx"), "utf8");
  assert.match(hud, /<button type="button" className="hud__prompt hud__prompt--action" data-testid="seal-prompt" onClick=\{onRecoverSeal\}>/);
  assert.match(hud, /Press E to recover the seal/);
  assert.match(hud, /"Press G for its story"/);
  assert.match(hud, /touch \? "Tap to recover the seal"/, "no keyboard words for a finger");
  assert.match(flow, /const NOTICE_MS = 9000;/);
  assert.match(readFileSync(join(SRC, "input", "useShellKeys.ts"), "utf8"), /action === "collect-seal"\) k\.recoverSeal\(\)/);
  const seals = entry("quest", "quest-seals").body;
  assert.ok(keysIn(seals).includes("E"));
  assert.match(seals, /button/);
  assert.match(seals, /a few seconds/);
  // A seal is locked until the quest reaches its step (questFlow.sealAt, and the server's seal_locked).
  assert.match(readFileSync(join(SRC, "world", "questFlow.ts"), "utf8"), /return indexOf\(landmarkSeal\) <= q\.stepIndex \? landmarkSeal : null;/);
  assert.match(read("server", "src", "quests.mjs"), /if \(stepIndex > progress\.stepIndex\) return \{ progress, error: "seal_locked" \};/);
  assert.match(entry("quest", "quest-locked").body, /locked until the quest reaches its step/);
});

test("the guide is what the handbook says: seven landmarks, a bearing from where you stand, a story to open", () => {
  const panel = readFileSync(join(SRC, "ui", "GuidePanel.tsx"), "utf8");
  assert.match(panel, /guideEntries\(\{ landmarks: LANDMARKS, markers, position, quest, destination: questDestination\(quest\) \}, TOOLS\)/);
  assert.match(panel, /<summary>Hear its story<\/summary>/);
  assert.match(panel, /e\.wanted \? "guide__row is-wanted"/, "the place the quest wants next is marked");
  // The handbook's example bearing is one the guide can print.
  assert.equal(whereFrom(25.4, -18, 18), "25 m south-west");
  const guide = entry("getting-around", "getting-around-guide-chat").body;
  assert.match(guide, /seven landmarks/);
  assert.ok(guide.includes("25 m south-west"));
  assert.ok(keysIn(guide).includes("G"));
  // E at a door wins over E at a landmark (input/keys.ts useActions), so the prompt button is the way there.
  assert.match(readFileSync(join(SRC, "input", "keys.ts"), "utf8"), /if \(input\.hasTarget\) return only\("activate-target"\);\s*return key === "e" && input\.canCollectSeal \? only\("collect-seal"\) : NONE;/);
  const doors = entry("getting-around", "getting-around-doors").body;
  assert.match(doors, /seal/);
  assert.match(doors, /takes the door/);
});

// --- Facts: questions and glossary -----------------------------------------

test("nothing in the client or the server asks for a wallet", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(ts|tsx|mjs)$/.test(name) && !/handbook/i.test(name) ? [path] : [];
  });
  const offenders = [...files(SRC), ...files(join(REPO, "server", "src"))].filter((f) => /wallet/i.test(readFileSync(f, "utf8")));
  assert.deepEqual(offenders, []);
  assert.match(entry("questions", "questions-wallet").body, /^No\./);
});

test("the licence, the quality tiers and the repository badge are as described", () => {
  const pkg = JSON.parse(read("app", "package.json")) as { license: string };
  assert.equal(pkg.license, "AGPL-3.0-only");
  assert.match(read("LICENSE"), /GNU AFFERO GENERAL PUBLIC LICENSE/);
  assert.ok(entry("questions", "questions-open-source").body.includes("AGPL-3.0"));
  const tiers = entry("glossary", "glossary-quality-tier").body;
  assert.equal(QUALITY_TIERS.length, 4);
  for (const tier of QUALITY_TIERS) assert.ok(tiers.includes(tier[0].toUpperCase() + tier.slice(1)), tier);
  assert.match(readFileSync(join(SRC, "App.tsx"), "utf8"), /<RepoBadge variant="corner"/);
});

test("the questions the brief asked for are answered", () => {
  const titles = section("questions").entries.map((q) => q.title);
  for (const wanted of [
    "Is it free?", "Do I need a wallet?", "Can others see me?", "Why can't I enter a shop?",
    "How do I run on a phone?", "Is my chat stored?", "What is open source here?",
    "How do I find a place?", "Why can't I take a seal yet?",
  ]) assert.ok(titles.includes(wanted), wanted);
});

// --- Facts: things to do on the square ---------------------------------------

test("a plaque is read as the handbook says: F or the prompt's button at any of the seven landmarks, Esc to close", () => {
  const body = entry("getting-around", "getting-around-square").body;
  assert.equal(PLAQUE_KEY, "F");
  assert.ok(keysIn(body).includes(PLAQUE_KEY) && keysIn(body).includes("Esc"));
  assert.equal(Object.keys(PLAQUE_LORE).length, LANDMARKS.length, "every landmark has a plaque");
  assert.equal(LANDMARKS.length, 7);
  assert.match(plainText(body), /At a landmark/);
  // The prompt is a button too, and an open plaque is a panel to Esc.
  assert.match(readFileSync(join(SRC, "ui", "LandmarkPlaque.tsx"), "utf8"), /<button\b/);
  assert.match(readFileSync(join(SRC, "input", "keys.ts"), "utf8"), /key === "f"\) return !input\.repeat && input\.canReadPlaque \? only\("read-plaque"\) : NONE;/);
});

test("the town map is what the handbook says: M on the square, or its menu entry", () => {
  const body = entry("getting-around", "getting-around-square").body;
  assert.ok(keysIn(body).includes("M"));
  assert.match(readFileSync(join(SRC, "input", "keys.ts"), "utf8"), /key === "m"\) return input\.repeat \|\| !input\.atPlaza \? NONE : only\("toggle-map"\);/, "only in the square");
  assert.ok(readFileSync(join(SRC, "features", "townMapPanel.tsx"), "utf8").includes("Town map (M)"));
  assert.ok(ALL_PLAIN.includes("Town map"));
  const panel = readFileSync(join(SRC, "ui", "TownMapPanel.tsx"), "utf8");
  for (const shown of [/landmark/i, /door/i, /quest/i, /player/i]) assert.match(panel, shown);
  for (const word of [/landmarks/, /open doors/, /quest/, /where you stand/]) assert.match(plainText(body), word);
});

test("the town guide's tips and the notice board are as the handbook says", () => {
  const body = entry("getting-around", "getting-around-square").body;
  assert.equal(GUIDE_NAME, "Town guide");
  assert.ok(GUIDE_TIPS.length >= 12);
  assert.match(plainText(body), /town guide/);
  assert.match(readFileSync(join(SRC, "input", "keys.ts"), "utf8"), /key === "e" && !input\.repeat && input\.guideTalking \? only\("next-tip"\)/, "E asks for the next tip");
  assert.equal(NOTICE_COPY.title, "Notices");
  assert.ok(ALL_PLAIN.includes("Notices"));
  assert.ok(NOTICES.length >= 28, "a different notice for each day of a month");
  assert.equal(NOTICE_COPY.houses, "Open houses");
  assert.match(plainText(entry("questions", "questions-to-do").body), /plaque/);
});

test("docs/CONTROLS.md lists the plaque key, the map key and what E does at the guide", () => {
  const controls = read("docs", "CONTROLS.md");
  assert.match(controls, /\| F \| Read the plaque of the landmark in reach/);
  assert.match(controls, /\| M \| Toggle the town map/);
  assert.match(controls, /\| E \|[^\n]*next tip/);
});

// --- Facts: around the square and keepsakes ------------------------------------

/** The chapters that caught the handbook up with the town, each entry by id. */
const NEW_CHAPTERS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  square: ["square-emotes", "square-walks", "square-wish", "square-townsfolk", "square-notices"],
  keepsakes: ["keepsakes-journal", "keepsakes-postcards", "keepsakes-tally"],
});
/** A source file's text with its comment margins folded away, so a sentence that wraps can still be found. */
const prose = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf8").replace(/\s*\n\s*\*?\s*/g, " ");
const bodyOf = (sectionId: string, id: string) => plainText(entry(sectionId, id).body);

test("the square's pastimes and the keepsakes each have a chapter with a title, a lead and a body", () => {
  for (const [sectionId, ids] of Object.entries(NEW_CHAPTERS)) {
    const s = section(sectionId);
    assert.ok(s.title.length > 0 && (s.intro ?? "").length > 0, `${sectionId} has a heading and a lead`);
    assert.deepEqual(s.entries.map((e) => e.id), [...ids], `${sectionId}: its chapters, in order`);
    for (const e of s.entries) {
      assert.ok(e.title.length > 0, `${e.id} has a title`);
      assert.ok(wordCount(e.body) >= 40, `${e.id} says enough to act on: ${wordCount(e.body)} words`);
      assert.ok(wordCount(e.body) <= 260, `${e.id} stays a chapter, not an essay: ${wordCount(e.body)} words`);
    }
    // These are things to do and things to keep: none of them pays out, so no word may suggest one does.
    assert.doesNotMatch(textOf(s), /\b(rewards?|rewarded|prizes?|bonus\w*|points|wins?|winnings?)\b/i, sectionId);
  }
});

test("emotes are as the handbook says: four of them on 1 to 4 or the Emote button, seen by everyone in your place", () => {
  const raw = entry("square", "square-emotes").body;
  const body = plainText(raw);
  assert.deepEqual([...EMOTE_KEYS], EMOTES.map((e) => e.key), "the keys and the emotes are one list");
  for (const e of EMOTES) {
    assert.ok(keysIn(raw).includes(e.key), `key ${e.key}`);
    assert.ok(body.includes(e.label), e.label);
  }
  assert.match(body, /Emote button/);
  assert.match(readFileSync(join(SRC, "ui", "EmoteBar.tsx"), "utf8"), /title="Emotes \(keys 1 to 4\)"/);
  // A caption over your head for a couple of seconds, refused while nobody can see you or after too many at once.
  assert.ok(EMOTE_SHOW_MS >= 2000 && EMOTE_SHOW_MS <= 3000, `${EMOTE_SHOW_MS} ms is a couple of seconds`);
  assert.match(body, /a couple of seconds/);
  assert.ok(body.includes(EMOTE_UNSEEN_HINT), "the unseen hint, quoted");
  assert.match(EMOTE_COOLDOWN_HINT, /Wait a moment/);
  assert.match(body, /wait a moment/i);
  assert.match(prose("world", "emotes.ts"), /One emote broadcast by the server, the player's own included/);
  assert.match(body, /everyone in your place/i);
});

test("the walking tours are as the handbook says: three written walks, started from the map's Walks list", () => {
  const body = bodyOf("square", "square-walks");
  assert.equal(WALKING_TOURS.length, 3);
  assert.match(body, /three/i);
  for (const tour of WALKING_TOURS) {
    assert.ok(body.includes(tour.title), tour.title);
    assert.ok(tour.stops.length >= 4 && tour.stops.length <= 5, `${tour.title}: ${tour.stops.length} stops`);
  }
  assert.match(body, /four or five/);
  const walks = readFileSync(join(SRC, "ui", "TownMapWalks.tsx"), "utf8");
  for (const word of ["Walks", "Start", "End walk", "Walk again", "Walked"]) {
    assert.ok(walks.includes(word), `TownMapWalks: ${word}`);
    assert.ok(body.includes(word), `the handbook: ${word}`);
  }
  assert.ok(body.includes("Town map"));
  assert.match(readFileSync(join(SRC, "world", "walkingTours.ts"), "utf8"), /action: phase === "walking" \? null : phase === "reading" \? "Next stop" : "Close"/);
  assert.ok(body.includes("Next stop"));
  // A walk is remembered by the browser, per signed-in user, and nothing is sent or granted.
  assert.match(prose("world", "walkingTours.ts"), /keepsake per signed-in user: nothing is sent anywhere, nothing is granted/);
  assert.match(body, /signed in/);
});

test("the fountain's wish is as the handbook says: one a day, on the plaque card, and the server is not told", () => {
  const body = bodyOf("square", "square-wish");
  assert.equal(WISH_LANDMARK_ID, "fountain");
  assert.ok(body.includes(WISH_COPY.button), WISH_COPY.button);
  assert.match(body, /one wish a day/i);
  assert.match(body, /plaque/);
  const wish = prose("world", "fountainWish.ts");
  assert.match(wish, /it gives nothing, takes nothing and changes nothing in the game/);
  assert.match(wish, /The server is not told/);
  assert.match(body, /gives nothing, takes nothing and changes nothing/);
});

test("the townsfolk are as the handbook says: four kinds of walker, in written captions only", () => {
  const body = bodyOf("square", "square-townsfolk");
  for (const label of Object.values(ROLE_LABELS)) assert.ok(body.includes(label), label);
  assert.equal(Object.keys(ROLE_LABELS).length, 4);
  assert.match(prose("world", "townsfolkLines.ts"), /Captions only, never audio/);
  assert.match(body, /caption/);
  assert.match(body, /no voice/i);
  assert.match(prose("world", "questErrand.ts"), /what the Lost Seals quest is waiting on, as something a townsperson can point the way to/);
  assert.match(body, /quest/);
});

test("the notice board is as the handbook says: today's notice, the open houses and your errand", () => {
  const body = bodyOf("square", "square-notices");
  for (const words of [NOTICE_COPY.title, NOTICE_COPY.today, NOTICE_COPY.houses, NOTICE_COPY.errand, NOTICE_COPY.unread]) {
    assert.ok(body.includes(words), words);
  }
  assert.match(prose("world", "noticeBoard.ts"), /one of 31 written here, turned over with the calendar date/);
  assert.equal(NOTICES.length, 31);
});

test("the journal is as the handbook says: the landmarks you have found, kept with your account", () => {
  const body = bodyOf("keepsakes", "keepsakes-journal");
  assert.match(JOURNAL_COPY.intro, /kept with your account as a keepsake/);
  assert.match(body, /Journal/);
  assert.match(body, /kept with your account/);
  assert.match(JOURNAL_COPY.signedOut, /^Sign in to keep a journal/);
  assert.match(body, /sign in/i);
  assert.ok(body.includes(JOURNAL_COPY.notFound), JOURNAL_COPY.notFound);
  assert.equal(noticeText(LANDMARKS, { id: LANDMARKS[0].id, foundAt: "2026-01-01T00:00:00Z" }), `Added to your journal: ${LANDMARKS[0].name}`);
  assert.match(body, /a short notice that says so/);
  assert.match(readFileSync(join(SRC, "ui", "JournalPanel.tsx"), "utf8"), /foundDate\(entry\.foundAt, DATE_LOCALE\)/, "each find shows its date");
});

test("postcards are as the handbook says: P or the menu, Save postcard and Done, and the picture stays in the browser", () => {
  const raw = entry("keepsakes", "keepsakes-postcards").body;
  const body = plainText(raw);
  assert.ok(keysIn(raw).includes("P") && keysIn(raw).includes("Esc"));
  const mode = readFileSync(join(SRC, "ui", "PostcardMode.tsx"), "utf8");
  for (const button of ["Save postcard", "Done"]) {
    assert.match(mode, new RegExp(`>${button}</button>`));
    assert.ok(body.includes(button), button);
  }
  assert.ok(readFileSync(join(SRC, "features", "postcardPanel.tsx"), "utf8").includes("Postcard (P)"));
  assert.ok(body.includes(WORLD_NAME), "the caption's last words");
  assert.match(prose("ui", "PostcardMode.tsx"), /The picture never leaves the browser/);
  assert.match(body, /never leaves your browser/);
});

test("the tally is as the handbook says: five lines and their titles, kept by the browser and granting nothing", () => {
  const body = bodyOf("keepsakes", "keepsakes-tally");
  for (const title of TALLY_TITLES) assert.ok(body.includes(title.name), title.name);
  assert.equal(new Set(TALLY_TITLES.map((t) => t.line)).size, 5);
  assert.match(body, /Tally/);
  assert.match(body, /Journal/);
  assert.match(readFileSync(join(SRC, "ui", "JournalTally.tsx"), "utf8"), />Tally</);
  const tally = prose("world", "tally.ts");
  assert.match(tally, /The browser keeps it, per signed-in user; the server never hears of it and nothing is granted from it/);
  assert.match(body, /server never hears of it/);
  // Distance is walked on the square only, and a completed line is announced once.
  assert.match(prose("shell", "useTally.ts"), /adds the distance walked on the square, announces a title once/);
  assert.match(body, /steps you take on the square/);
  assert.equal(tallyNoticeText("walk-500"), "New in your tally: Stretched your legs");
  assert.match(body, /New in your tally/);
  assert.match(section("keepsakes").intro ?? "", /nothing/);
});

test("the Market Corner chapter says where it is, how to read, who can read, when it refreshes, and that it is not advice", () => {
  const s = section("market-corner");
  assert.equal(s.title, "The Market Corner");
  const text = textOf(s);
  assert.match(text, /east end of the arrival street/);
  assert.match(text, /four stools/i);
  assert.match(text, /press `E`|press E/i);
  assert.match(text, /landing page/);
  assert.match(text, /no sign-in/);
  assert.match(text, /every 4 hours/);
  assert.match(text, /every 12 hours/);
  assert.match(text, /SemeOS/);
  assert.match(text, /not financial advice/i);
  assert.match(text, /first draft/);
  assert.match(text, /1000 stars on GitHub/);
  assert.match(text, /proper room/);
});
