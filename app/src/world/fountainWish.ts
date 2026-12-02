/**
 * A wish at the fountain: one thing to do at a landmark besides reading it. The fountain's plaque
 * (world/plaques.ts) says coins left in the basin are gathered at midsummer to mend the benches;
 * its card carries a "Make a wish" button, and the town answers with one of the replies written
 * here. One wish a calendar day in each browser; the reply is picked from the date and a seed the
 * browser keeps, so it is the same all day.
 *
 * A wish is a line of text and nothing else: it gives nothing, takes nothing and changes nothing
 * in the game, and no reply says otherwise (fountainWish.test.ts holds the rules for the words).
 * The server is not told. What the browser stores is read back as untrusted input.
 *
 * Pure (node --test): nothing is imported.
 */

/** Where the browser keeps its seed and the day of its last wish (world/noticeBoard.ts names its key the same way). */
export const WISH_STORAGE_KEY = "nervix.wish.v1";
/** The one landmark whose plaque offers a wish. */
export const WISH_LANDMARK_ID = "fountain";
/** The length every reply keeps to, in words. */
export const WISH_REPLY_WORDS = Object.freeze({ min: 15, max: 35 });
/** A seed is a whole number from zero to this. */
export const WISH_SEED_MAX = 0xffff_ffff;

/** The card's own words. */
export const WISH_COPY = Object.freeze({
  button: "Make a wish",
  kept: "The fountain keeps one wish a day",
});

/** What the water, the square or an onlooker does in answer. Rules for what may be written here: fountainWish.test.ts. */
export const WISH_REPLIES: readonly string[] = Object.freeze([
  "The water takes your wish without a ripple. A sparrow on the rim looks at you, looks at the basin, and decides it is none of her business.",
  "A sweeper leaning on his broom nods at you. 'Good one,' he says, though you never said it aloud, and goes back to the paving.",
  "The top tier spills a little faster for a moment, or you imagine it does. Either way, the café keeper across the square waves a cloth at you.",
  "Your wish sinks among the others. The basin is full of them, the clerk says, and not one has ever complained about the company.",
  "A child on the lowest tier asks what you wished for. You say it is a secret. She nods gravely and tells you hers is about a goat.",
  "The water goes on falling exactly as before. A carter filling his flask says that is how you know it heard you, and he seems quite sure.",
  "A swallow dips over the basin, takes a drink and leaves. The square agrees that this was either a sign or a thirsty swallow.",
  "Nothing happens, which the old carters say is the proper answer. The fountain listens to everyone and repeats nothing, and that is why people trust it.",
  "Your reflection wobbles, steadies and looks rather pleased with itself. Behind it the three tiers go on pouring, unbothered, as they have since before the benches were new.",
  "A gardener passing with a watering can stops, bows slightly to the basin on your behalf, and carries on towards the urns by the casino steps.",
  "The spray drifts your way and dots your sleeve. On this square that counts as the fountain shaking your hand, so you may consider yourselves introduced.",
  "An old man on the nearest bench opens one eye and says the fountain always hears, and whether it minds is another matter. Then he closes the eye again.",
  "The water carries your wish once round the basin and sets it down by the rim, next to a leaf, where it seems content to stay.",
  "Somewhere up the hill the aqueduct sends down another mouthful of water. It was on its way anyway, but the timing is very polite.",
  "A café chair scrapes, a shutter bangs and the swallows change their minds about something. The square has answered, in its usual manner, about other things entirely.",
  "You close your eyes to wish and open them to find a pigeon standing on your boot. It does not move. Neither, for a while, do you.",
  "The clerk, crossing from the arcade, writes something in the day book as she passes. You suspect it is the weather. You hope it is the weather.",
  "The fountain keeps your wish with the rest, somewhere under the lowest tier. It is good at keeping things, the sweepers say, and better at keeping quiet.",
  "A small wave laps over the rim and wets the toe of your boot. The sweepers would tell you the paving on the south side is always like that.",
  "You wish. The water says what it always says, which is a long sentence with no full stop, and you find you rather agree with it.",
  "A traveller beside you makes a wish at the same moment. You glance at each other, say nothing, and both pretend to study the middle tier.",
  "The café keeper calls across that wishes go down best before the first pot of the morning. She says this at every hour of the day.",
  "Light off the water runs up the stone and across your hands. It does that for everybody, and everybody takes it personally, and nobody is wrong to.",
  "A dog drinking at the lowest tier lifts its head, considers your wish with great seriousness, sneezes and returns to the water.",
  "Your coin, if you had one, would have joined the others waiting for midsummer and the bench menders. The thought goes in instead and makes a smaller splash.",
  "A mason's apprentice on the rim tells you the stone remembers every wish made here. Her master, behind her, mouths the words 'it does not' and winks.",
  "The basin holds your wish for a moment the way it holds the sky, upside down and slightly rippled, and then a leaf sails across both.",
  "Two children hopping the compass rose stop to watch you. One whispers that grown people wish too slowly. The other says you did it right.",
  "The fountain says nothing, at length. A lamp trimmer under the arcade tips his cap to you anyway, on the principle that somebody should.",
  "A breeze turns the spray into a brief rainbow over the lowest tier. The gardeners say it is their doing, as they say of most things.",
  "You make your wish and the water folds over it. On the bench behind you somebody turns a page, and the square goes on with its day.",
]);

/** What the browser remembers: its seed and the day of its last wish. */
export type WishRecord = Readonly<{ seed: number; day: string }>;

const DAY_MS = 86_400_000;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
/** A record the game wrote is under 50 characters; anything much longer was not written by it. */
const MAX_STORED_CHARS = 120;

/** The calendar date in UTC, "2026-12-02" (world/noticeBoard.ts dayKey: the town turns its day over once for everyone). */
export function wishDayKey(date: Date): string {
  const ms = date.getTime();
  const day = Number.isFinite(ms) ? Math.floor(ms / DAY_MS) : 0;
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** True for the plaque that carries the wish button. */
export function wishOffered(plaqueId: string): boolean {
  return plaqueId === WISH_LANDMARK_ID;
}

function isSeed(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= WISH_SEED_MAX;
}

/** A day key that names a real date: "2026-02-30" is not one. */
function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !DAY_PATTERN.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && wishDayKey(new Date(ms)) === value;
}

/** The record in a stored string, or null for anything the game would not have written. Only the two fields are kept. */
export function parseWishRecord(raw: unknown): WishRecord | null {
  if (typeof raw !== "string" || raw.length > MAX_STORED_CHARS) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const seed: unknown = Object.hasOwn(parsed, "seed") ? (parsed as { seed: unknown }).seed : undefined;
  const day: unknown = Object.hasOwn(parsed, "day") ? (parsed as { day: unknown }).day : undefined;
  return isSeed(seed) && isDay(day) ? Object.freeze({ seed, day }) : null;
}

/** The string to store for a record. */
export function serializeWishRecord(record: WishRecord): string {
  return JSON.stringify({ seed: record.seed, day: record.day });
}

/** Which reply a browser with this seed hears on this day (FNV-1a over both, so neighbouring days and seeds differ). */
export function wishReplyIndex(seed: number, day: string): number {
  let hash = 0x811c9dc5;
  for (const char of `${seed}|${day}`) {
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193);
  }
  // A final mix: the low bits of FNV-1a alone follow the last character too closely.
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x2c1b3c6d);
  hash ^= hash >>> 12;
  return (hash >>> 0) % WISH_REPLIES.length;
}

/** The reply to the wish a record holds. */
export function wishReply(record: WishRecord): string {
  return WISH_REPLIES[wishReplyIndex(record.seed, record.day)];
}

/** Today's reply when a wish has been made today, else null: the button is on offer. */
export function todaysWish(record: WishRecord | null, now: Date): string | null {
  return record !== null && record.day === wishDayKey(now) ? wishReply(record) : null;
}

/**
 * The record after a wish. A browser keeps the seed it already has; `freshSeed` is used for its
 * first wish only. A wish already made today returns the same record: there is nothing to write.
 */
export function makeWish(record: WishRecord | null, now: Date, freshSeed: number): WishRecord {
  const day = wishDayKey(now);
  if (record !== null && record.day === day) return record;
  const seed = record?.seed ?? (isSeed(freshSeed) ? freshSeed : 0);
  return Object.freeze({ seed, day });
}

/** What the live region says once a wish is made (ui/LiveRegion.tsx). */
export function wishAnnouncement(reply: string): string {
  return `Wish made. ${reply}`;
}
