/**
 * Townsfolk voices (W2): what the ambient pedestrians on the arrival square say, and when.
 *
 * A figure the player walks up to shows one short caption bubble: a greeting, then remarks about
 * the district. Captions only, never audio (decision D8). scene/Pedestrians.tsx feeds this model
 * the player and walker positions and draws the bubble; everything here is pure.
 *
 * - Line choice is seeded by the walker id and how often that walker has spoken: no chance, no
 *   immediate repeat of a line or a topic.
 * - Nobody speaks until the player has walked off the spot they were first seen on, so the first
 *   untouched frame (AGENTS.md) never carries a bubble.
 * - A walker speaks inside TRIGGER_DISTANCE_M, re-arms only beyond REARM_DISTANCE_M (hysteresis),
 *   and rests WALKER_COOLDOWN_S between lines. One bubble at a time; the nearest speaker wins.
 *
 * Immutable: every step returns a new frozen state. No runtime imports: unit-tested with Node
 * type stripping.
 */

export type TownsfolkRole = "merchant" | "traveller" | "cafe_keeper" | "artisan";
export type LineTopic =
  | "greeting"
  | "fountain"
  | "cafe"
  | "casino_steps"
  | "aqueduct"
  | "merchant_houses"
  | "lost_seals"
  | "local_colour";

export const TOWNSFOLK_ROLES: readonly TownsfolkRole[] = Object.freeze(["merchant", "traveller", "cafe_keeper", "artisan"] as const);
const GREETING: LineTopic = "greeting";
/** What a walker remarks on after its greeting, in the order the remarks rotate. */
const REMARK_TOPICS: readonly LineTopic[] = Object.freeze([
  "fountain", "cafe", "casino_steps", "aqueduct", "merchant_houses", "lost_seals", "local_colour",
] as const);
export const LINE_TOPICS: readonly LineTopic[] = Object.freeze([GREETING, ...REMARK_TOPICS]);

/** The name shown in the bubble and read out with the line. */
export const ROLE_LABELS: Readonly<Record<TownsfolkRole, string>> = Object.freeze({
  merchant: "Merchant",
  traveller: "Traveller",
  cafe_keeper: "Café keeper",
  artisan: "Artisan",
});

/** AV2 hero body (WalkerPlan.hero) to speaker role: a figure talks like the person it looks like. */
const HERO_ROLES: ReadonlyMap<string, TownsfolkRole> = new Map([
  ["a13_merchant", "merchant"],
  ["a14_cafe_keeper", "cafe_keeper"],
  ["a15_traveler", "traveller"],
  ["ref3_artisan", "artisan"],
]);

/** The role of a walker wearing this hero body; null (a mute figure) for a body with no role. */
export function roleOfHero(heroId: string): TownsfolkRole | null {
  return HERO_ROLES.get(heroId) ?? null;
}

type Script = Readonly<Record<TownsfolkRole, Readonly<Record<LineTopic, readonly string[]>>>>;

/**
 * Every line, by role and topic. In-world and specific; British spelling; 4 to 16 words. Never a
 * price, a reward, winnings, a payment, a nudge to gamble, a promise about the game, or the name
 * of a company, a merchant or a person: only the game's own places (townsfolkLines.test.ts).
 */
const SCRIPT: Script = {
  merchant: {
    greeting: [
      "Good day to you! Welcome to Fountain Square.",
      "Well met, friend. The square is glad of new faces.",
      "A fine day for a stroll. Do look around.",
      "Welcome, friend. The notice board has today's news, if you're curious.",
    ],
    fountain: [
      "Meet me by the fountain, we always say. Everyone does.",
      "That fountain has overheard every handshake in this square.",
      "The fountain was here before the first stall was ever set up.",
      "I made my wish at the fountain this morning. One a day, mind.",
    ],
    cafe: [
      "I do my best thinking under the café's teal awning.",
      "The café keeps a table by the window for us traders.",
      "The café keeper knows my order before I sit down.",
      "The café awning makes a handsome postcard, if you have a moment.",
    ],
    casino_steps: [
      "The casino steps catch the evening sun better than anywhere.",
      "Half the town sits on the casino steps to watch the square.",
      "I shake hands on the casino steps; the stone keeps us honest.",
      "The plaque at the casino steps is older than the doors above it.",
    ],
    aqueduct: [
      "Those aqueduct arches have carried water here longer than any ledger.",
      "On a clear evening the hillside villas glow like lanterns.",
      "Carts once queued under the aqueduct from dawn until dusk.",
      "Ask any trader: the aqueduct feeds the fountain, and the fountain feeds trade.",
    ],
    merchant_houses: [
      "The merchant houses along the street each have a story.",
      "Look for the signboards; each merchant house hangs its own.",
      "Knock at the merchant houses; a trader likes a curious visitor.",
      "That blank brass plaque on the merchant house puzzles every new trader.",
    ],
    lost_seals: [
      "They say three ceremonial seals went missing. Odd business, that.",
      "The Lost Seals of the City? The guide knows more than I.",
      "Without its seals, the city signs nothing properly. A real nuisance.",
      "The notice board shows the next step for the Lost Seals, I hear.",
    ],
    local_colour: [
      "Mind the paving near the planters; it's worn smooth as glass.",
      "My coat's burgundy so my customers can find me in a crowd.",
      "Trade is mostly listening, I find. The talking comes last.",
      "My ledger counts handshakes. Your journal's tally counts every step you walk.",
    ],
  },
  traveller: {
    greeting: [
      "Hello there! I've only just arrived myself.",
      "Good day! Lovely to meet another wanderer.",
      "Oh, hello! Is this your first day in the square too?",
      "Hello! I'm following a walking tour from the town map. Join me?",
    ],
    fountain: [
      "I followed the sound of the fountain all the way in.",
      "I could watch that fountain for an hour and not tire.",
      "I rinsed the road dust off at the fountain. Bliss.",
      "I made a fountain wish for dry roads. It changes nothing, but still.",
    ],
    cafe: [
      "Someone told me to rest at the café with the teal awning.",
      "The smell from that café nearly made me drop my pack.",
      "I have promised myself a long sit under that teal awning.",
      "I've a postcard of the café awning tucked in my pack already.",
    ],
    casino_steps: [
      "I sat on the casino steps to rest my feet. Fine view.",
      "From the casino steps you can see the whole square.",
      "Someone was sketching on the casino steps when I passed.",
      "I read the plaque at the casino steps. The urns came from gardeners.",
    ],
    aqueduct: [
      "I walked in beneath the aqueduct. It's taller than it looks.",
      "The path down the hillside is all olive trees and birdsong.",
      "You can hear the aqueduct before you see it, a low hum.",
      "The walking tour sent me back towards the hillside, following the water.",
    ],
    merchant_houses: [
      "I mean to visit every merchant house before I move on.",
      "Such handsome doors on the merchant houses! Each one different.",
      "I keep losing count of the merchant houses. A happy problem.",
      "I stood on the dipped doorstep of a merchant house. So many feet!",
    ],
    lost_seals: [
      "Have you heard of the Lost Seals? I'm keeping my eyes open.",
      "A city that loses its seals must have quite a tale.",
      "If I find one of the Lost Seals, you'll hear me shout.",
      "The guide set me looking for the Lost Seals. Any sign of them?",
    ],
    local_colour: [
      "My shawl has seen four seasons on the road, and it shows.",
      "The evening light here turns the stone the colour of honey.",
      "My boots know more roads than I can name.",
      "My journal's tally says I've stretched my legs. My boots agree.",
    ],
  },
  cafe_keeper: {
    greeting: [
      "Welcome, welcome! You look like you've walked a long way.",
      "Good day to you! Mind the step, and make yourself at home.",
      "Good day! There's always room for one more in this square.",
      "Good day! Sit a while, and tell me what the notice board says.",
    ],
    fountain: [
      "I fill my morning jug at the fountain before the square wakes.",
      "On hot days the fountain spray reaches my nearest tables.",
      "The pigeons at the fountain know my baking days by heart.",
      "Folk make their wish at the fountain, then come to me for a cup.",
    ],
    cafe: [
      "That's my café, under the teal awning. You can't miss it.",
      "I stitched that teal awning myself, every last seam.",
      "Come by the café when the awning's shadow reaches the door.",
      "The café house rules are on its plaque. Do read them before you sit.",
    ],
    casino_steps: [
      "I carry a tray up the casino steps most evenings.",
      "The musicians used to gather on the casino steps at dusk.",
      "I sweep my step, then admire the casino steps. Theirs are grander.",
      "From under my awning I watch folk read the plaque by the casino steps.",
    ],
    aqueduct: [
      "My herbs come from the terraces under the aqueduct.",
      "When the hillside turns gold, I know it's time to light the lamps.",
      "The water in my kettle came down the aqueduct this morning.",
      "Rain or shine, the aqueduct keeps my kettle full and my planters green.",
    ],
    merchant_houses: [
      "The merchant houses keep me busy. Traders are thirsty folk.",
      "I know every merchant house on this street by its door.",
      "Each of the merchant houses takes its morning cup differently.",
      "I read the notice board each morning to see which merchant houses are open.",
    ],
    lost_seals: [
      "Everyone at my tables is whispering about the Lost Seals.",
      "Three seals gone, and not a soul saw a thing. Imagine!",
      "If those seals turn up under a table of mine, I'll faint.",
      "Bring me news of the Lost Seals and I'll put the kettle on.",
    ],
    local_colour: [
      "There's flour on my apron. There always is.",
      "A warm cup and a kind word, that's my whole trade.",
      "I can tell the hour by which tables are in the sun.",
      "Half my tables are full of folk sorting through their postcard albums.",
    ],
  },
  artisan: {
    greeting: [
      "Good day! Forgive my dusty hands, I've been at the workbench.",
      "Hello, friend. Take your time; this square is best seen slowly.",
      "Good day to you! Do step over my chalk lines, if you please.",
      "Good day! Start at the compass rose; its brass disc says you've arrived.",
    ],
    fountain: [
      "Look closely at the fountain's rim. Every leaf was carved by hand.",
      "I come to study the fountain's stonework. It never grows old.",
      "The fountain's basin is one stone, turned and hollowed. Remarkable.",
      "The lowest tier of the fountain is cut wide, so children can reach.",
    ],
    cafe: [
      "The café's teal awning was dyed in a workshop near mine.",
      "I sketch at the café most mornings. The light is kind there.",
      "I mended a chair for the café last week. Third table along.",
      "Every vine on the café pergola grew from one cutting. Patient work, that.",
    ],
    casino_steps: [
      "Count the casino steps as you climb. The mason cut each one true.",
      "The casino steps are good pale stone, quarried from our own hillside.",
      "The gilding above the casino steps needs a patient brush.",
      "Look at the lettering on the plaque by the casino steps. Old work.",
    ],
    aqueduct: [
      "Whoever raised that aqueduct understood an arch better than I do.",
      "The banners on the aqueduct were woven here in the square.",
      "Not a drop of mortar in the old aqueduct arches. Only fit.",
      "From the west arch you can see the aqueduct stride along the hillside.",
    ],
    merchant_houses: [
      "I painted two of the signboards on the merchant houses. Guess which.",
      "A good door tells you about the merchant house behind it.",
      "The merchant houses share a wall, yet no two cornices match.",
      "Each merchant house plaque is left blank and polished, so it shows your face.",
    ],
    lost_seals: [
      "The Lost Seals were fine work, they say. I'd love to see one.",
      "Ceremonial seals take a steady hand to cut. Someone treasured those.",
      "Seals are carved backwards, you know, so that they print true.",
      "Should the Lost Seals turn up, I'd study every line of their carving.",
    ],
    local_colour: [
      "The tiles underfoot are older than my grandmother's grandmother.",
      "Run a hand along that wall. You can feel the chisel marks.",
      "A workshop is never tidy. Tidy means nothing is being made.",
      "Each arcade arch has a plaque naming the first trade practised beneath it.",
    ],
  },
};

export interface TownsfolkLine {
  readonly role: TownsfolkRole;
  readonly topic: LineTopic;
  readonly text: string;
}

const linesAbout = (role: TownsfolkRole, topic: LineTopic): readonly TownsfolkLine[] =>
  SCRIPT[role][topic].map((text) => Object.freeze({ role, topic, text }));

interface RolePool {
  readonly greetings: readonly TownsfolkLine[];
  /** Interleaved by topic, so two neighbours are never about the same thing. */
  readonly remarks: readonly TownsfolkLine[];
}

function poolOf(role: TownsfolkRole): RolePool {
  const byTopic = REMARK_TOPICS.map((topic) => linesAbout(role, topic));
  const deepest = Math.max(...byTopic.map((lines) => lines.length));
  const remarks = Array.from({ length: deepest }, (_, turn) => byTopic.flatMap((lines) => lines.slice(turn, turn + 1))).flat();
  return Object.freeze({ greetings: Object.freeze(linesAbout(role, GREETING)), remarks: Object.freeze(remarks) });
}

const POOLS: ReadonlyMap<TownsfolkRole, RolePool> = new Map(TOWNSFOLK_ROLES.map((role) => [role, poolOf(role)] as const));

function pool(role: TownsfolkRole): RolePool {
  const found = POOLS.get(role);
  if (!found) throw new RangeError(`townsfolk: no lines for role "${role}"`);
  return found;
}

/** Every line, flat, for listings and tests: each role's greetings, then its remarks. */
export const TOWNSFOLK_LINES: readonly TownsfolkLine[] = Object.freeze(
  TOWNSFOLK_ROLES.flatMap((role) => [...pool(role).greetings, ...pool(role).remarks]),
);

/** FNV-1a, 32 bit: a stable seed from a walker id, so each walker starts its remarks somewhere else. */
const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

function seedOf(walkerId: string): number {
  return Array.from(walkerId).reduce((hash, char) => Math.imul(hash ^ (char.codePointAt(0) ?? 0), FNV_PRIME), FNV_OFFSET_BASIS) >>> 0;
}

/**
 * The line a walker says the `spokenCount`-th time it speaks (from 0). It greets, works through
 * every remark of its role starting at its own seeded place, then greets again with the next
 * greeting: a line or a topic is never repeated straight away.
 */
export function lineFor(walkerId: string, role: TownsfolkRole, spokenCount: number): TownsfolkLine {
  if (!Number.isInteger(spokenCount) || spokenCount < 0) {
    throw new RangeError(`townsfolk: spoken count must be a whole number from 0, got ${spokenCount}`);
  }
  const { greetings, remarks } = pool(role);
  const seed = seedOf(walkerId);
  const roundLength = remarks.length + 1;
  const turn = spokenCount % roundLength;
  if (turn === 0) return greetings[(seed + Math.floor(spokenCount / roundLength)) % greetings.length];
  return remarks[(seed + turn - 1) % remarks.length];
}

/** A walker speaks once the player is within this ground distance (m). */
export const TRIGGER_DISTANCE_M = 4;
/**
 * A walker who has spoken re-arms only once the player is farther than this (m), so standing at the
 * edge of the trigger never sets them off again. A showing bubble also closes beyond it.
 */
export const REARM_DISTANCE_M = 6;
/**
 * How far the player must walk from where they were first seen before anyone speaks (m): the
 * length of the arrival shot (EXPLORE_DISTANCE in App.tsx). Walkers pass within the trigger
 * distance of the street spawn, so without this the first untouched frame could carry a bubble.
 */
export const WAKE_DISTANCE_M = 1;
/** How long a bubble stays (s): time to read 16 words. */
export const BUBBLE_LIFETIME_S = 5;
/** The least time between two lines from the same walker (s), however often the player comes back. */
export const WALKER_COOLDOWN_S = 30;

export interface GroundPoint {
  readonly x: number;
  readonly z: number;
}

/** A walker that can speak, where it stands now. */
export interface Speaker extends GroundPoint {
  readonly id: string;
  readonly role: TownsfolkRole;
}

/** A bubble about the player's quest errand (world/questErrand.ts), not one of the role's own topics. */
export const ERRAND_TOPIC = "errand";
export type BubbleTopic = LineTopic | typeof ERRAND_TOPIC;

/** What a walker says instead of its own next line, or null to say its own (the caller supplies the errand). */
export type ErrandSpeech = (walkerSeed: number, spokenCount: number) => string | null;

export interface TownsfolkBubble {
  readonly walkerId: string;
  readonly role: TownsfolkRole;
  readonly topic: BubbleTopic;
  readonly text: string;
  /** 1 for the first bubble of this visit, then 2, 3...: tells two bubbles apart. */
  readonly seq: number;
  /** The bubble closes at this time (s, the clock of TownsfolkInput.nowS). */
  readonly untilS: number;
}

export interface WalkerVoice {
  /** False from speaking until the player has left past REARM_DISTANCE_M. */
  readonly armed: boolean;
  /** Lines said so far: the count that seeds the next one. */
  readonly spoken: number;
  /** The cooldown ends at this time (s). */
  readonly readyAtS: number;
}

export interface TownsfolkState {
  /** Where the player was first seen (the spawn); null before the first valid step. */
  readonly origin: GroundPoint | null;
  /** Latched once the player has walked WAKE_DISTANCE_M from the origin. */
  readonly awake: boolean;
  /** Walkers that have spoken, by id; a walker not listed is fresh. */
  readonly voices: ReadonlyMap<string, WalkerVoice>;
  readonly bubble: TownsfolkBubble | null;
  /** Bubbles shown so far. */
  readonly bubbleCount: number;
}

export interface TownsfolkInput {
  /** A clock in seconds that only moves forward. */
  readonly nowS: number;
  readonly player: GroundPoint;
  readonly speakers: readonly Speaker[];
  /** The player's quest errand as speech: asked each time a walker is about to speak. Absent = no errand. */
  readonly errand?: ErrandSpeech;
}

const FRESH_VOICE: WalkerVoice = Object.freeze({ armed: true, spoken: 0, readyAtS: 0 });

export const INITIAL_TOWNSFOLK: TownsfolkState = Object.freeze({
  origin: null,
  awake: false,
  voices: new Map<string, WalkerVoice>(),
  bubble: null,
  bubbleCount: 0,
});

interface Heard {
  readonly speaker: Speaker;
  readonly distanceM: number;
}

const isPlaced = (p: GroundPoint) => Number.isFinite(p.x) && Number.isFinite(p.z);
const distance = (a: GroundPoint, b: GroundPoint) => Math.hypot(a.x - b.x, a.z - b.z);
const voiceOf = (voices: ReadonlyMap<string, WalkerVoice>, id: string) => voices.get(id) ?? FRESH_VOICE;

/** Walkers the player has now left behind get their voice back (the cooldown still applies). */
function rearmed(voices: ReadonlyMap<string, WalkerVoice>, heard: readonly Heard[]): ReadonlyMap<string, WalkerVoice> {
  const left = heard.filter((h) => h.distanceM > REARM_DISTANCE_M && !voiceOf(voices, h.speaker.id).armed);
  if (left.length === 0) return voices;
  return new Map([...voices, ...left.map((h) => [h.speaker.id, Object.freeze({ ...voiceOf(voices, h.speaker.id), armed: true })] as const)]);
}

/** The showing bubble, unless its time is up, its speaker is gone or the player has walked away. */
function stillShowing(bubble: TownsfolkBubble | null, heard: readonly Heard[], nowS: number): TownsfolkBubble | null {
  if (!bubble || nowS >= bubble.untilS) return null;
  const speaker = heard.find((h) => h.speaker.id === bubble.walkerId);
  return speaker && speaker.distanceM <= REARM_DISTANCE_M ? bubble : null;
}

const nearer = (a: Heard, b: Heard) =>
  b.distanceM < a.distanceM || (b.distanceM === a.distanceM && b.speaker.id < a.speaker.id) ? b : a;

/** The nearest walker in range that is armed and rested; ties go to the lower id. */
function nextSpeaker(voices: ReadonlyMap<string, WalkerVoice>, heard: readonly Heard[], nowS: number): Heard | null {
  const ready = heard.filter((h) => {
    const voice = voiceOf(voices, h.speaker.id);
    return h.distanceM <= TRIGGER_DISTANCE_M && voice.armed && nowS >= voice.readyAtS;
  });
  return ready.length > 0 ? ready.reduce(nearer) : null;
}

/**
 * One step of the voices: wake on the first steps off the spawn, re-arm walkers left behind, close
 * a finished bubble and, when none is showing, let the nearest ready walker speak. A step with a
 * non-finite clock or player position changes nothing; a speaker with a non-finite position is
 * treated as absent.
 */
export function stepTownsfolk(state: TownsfolkState, input: TownsfolkInput): TownsfolkState {
  const { nowS, player } = input;
  if (!Number.isFinite(nowS) || !isPlaced(player)) return Object.freeze({ ...state });
  const origin = state.origin ?? Object.freeze({ x: player.x, z: player.z });
  const awake = state.awake || distance(player, origin) > WAKE_DISTANCE_M;
  const heard = input.speakers.filter(isPlaced).map((speaker) => ({ speaker, distanceM: distance(player, speaker) }));
  const voices = rearmed(state.voices, heard);
  const showing = stillShowing(state.bubble, heard, nowS);
  const next = awake && !showing ? nextSpeaker(voices, heard, nowS) : null;
  if (!next) return Object.freeze({ origin, awake, voices, bubble: showing, bubbleCount: state.bubbleCount });

  const { id, role } = next.speaker;
  const voice = voiceOf(voices, id);
  const aboutErrand = input.errand?.(seedOf(id), voice.spoken) ?? null;
  const line: { readonly topic: BubbleTopic; readonly text: string } = aboutErrand !== null ? { topic: ERRAND_TOPIC, text: aboutErrand } : lineFor(id, role, voice.spoken);
  const bubbleCount = state.bubbleCount + 1;
  const bubble = Object.freeze({ walkerId: id, role, topic: line.topic, text: line.text, seq: bubbleCount, untilS: nowS + BUBBLE_LIFETIME_S });
  const spoke = Object.freeze({ armed: false, spoken: voice.spoken + 1, readyAtS: nowS + WALKER_COOLDOWN_S });
  return Object.freeze({ origin, awake, voices: new Map([...voices, [id, spoke] as const]), bubble, bubbleCount });
}

/**
 * What the polite live region should read going from `prev` to `next`: the new bubble's speaker
 * and line, once, when it appears. The same bubble on later steps, and a bubble closing, are silent.
 */
export function spokenAnnouncement(prev: TownsfolkState, next: TownsfolkState): string | null {
  const bubble = next.bubble;
  if (!bubble || bubble.seq === prev.bubble?.seq) return null;
  return `${ROLE_LABELS[bubble.role]}: ${bubble.text}`;
}
