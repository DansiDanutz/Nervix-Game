/**
 * Emotes: a greeting without typing. A player presses 1 to 4 (or a button) and, for a couple of
 * seconds, a short caption shows over their avatar for everyone in the same place. Captions only:
 * no sound and no animation.
 *
 * The server owns the rules (server/src/presence.mjs): it rate-limits `{ type: "emote", emote }`
 * per socket and broadcasts `{ type: "emote", id: <handle>, emote: <slug> }` to the sender's room,
 * the sender included. A well-formed slug is relayed as sent, so this list is closed on this side:
 * a slug that is not in it shows nothing, and no text from the wire is ever rendered.
 *
 * Pure: no React, no DOM, no clock of its own and no relative value imports, so `node --test`
 * loads it as is. Every function returns new frozen data.
 */

export type EmoteId = "wave" | "bow" | "cheer" | "thanks";

export interface Emote {
  /** The slug sent on the wire. */
  readonly id: EmoteId;
  /** The number key that sends it. */
  readonly key: string;
  /** The button's label and accessible name. */
  readonly label: string;
  /** What the bubble reads, after the name: "waves". */
  readonly caption: string;
  /** The same in the second person, for the player's own announcement: "wave". */
  readonly own: string;
}

const emote = (id: EmoteId, key: string, label: string, caption: string, own: string): Emote =>
  Object.freeze({ id, key, label, caption, own });

export const EMOTES: readonly Emote[] = Object.freeze([
  emote("wave", "1", "Wave", "waves", "wave"),
  emote("bow", "2", "Bow", "bows", "bow"),
  emote("cheer", "3", "Cheer", "cheers", "cheer"),
  emote("thanks", "4", "Thank you", "says thank you", "say thank you"),
]);

/** How long a caption stays over an avatar. */
export const EMOTE_SHOW_MS = 2500;
/** At most one emote is announced to a screen reader in this long; the rest are dropped. */
export const EMOTE_ANNOUNCE_GAP_MS = 1000;
const MS_PER_SECOND = 1000;
const OWN_SUBJECT = "You";

export function emoteByKey(key: unknown): Emote | null {
  return EMOTES.find((e) => e.key === key) ?? null;
}

/** The emote a wire slug names, or null: an unknown slug is nothing to show. */
export function emoteBySlug(slug: unknown): Emote | null {
  return EMOTES.find((e) => e.id === slug) ?? null;
}

/** What a screen reader hears: "Mira waves", or "You wave" for the player's own. */
export function emoteAnnouncement(e: Emote, name: string, self = false): string {
  return self ? `${OWN_SUBJECT} ${e.own}` : `${name} ${e.caption}`;
}

/* The local cooldown. It mirrors the server's per-socket bucket, so the UI never offers what the server will drop. */

export interface RateLimit {
  readonly burst: number;
  readonly perSecond: number;
}

/** server/src/presence-config.mjs DEFAULT_EMOTE_LIMIT. */
export const EMOTE_LIMIT: RateLimit = Object.freeze({ burst: 3, perSecond: 1 });
/**
 * Refilling starts this long after a take. The server times frames as they arrive, so two frames
 * that left a full second apart can arrive a little closer; the slack keeps this side the stricter.
 */
export const EMOTE_COOLDOWN_SLACK_MS = 120;

/** `tokens` left right after the last take, and when that take was. */
export interface TokenBucket {
  readonly tokens: number;
  readonly at: number;
}

export function fullBucket(now: number, limit: RateLimit = EMOTE_LIMIT): TokenBucket {
  return Object.freeze({ tokens: limit.burst, at: now });
}

/** The tokens in the bucket at `now`: refilled since the last take, never past the burst. */
export function tokensAt(bucket: TokenBucket, now: number, limit: RateLimit = EMOTE_LIMIT, slackMs = EMOTE_COOLDOWN_SLACK_MS): number {
  const refillMs = Math.max(0, now - bucket.at - slackMs);
  return Math.min(limit.burst, bucket.tokens + (refillMs / MS_PER_SECOND) * limit.perSecond);
}

/** When the next token is ready (the time of the last take when one already is). */
export function readyAt(bucket: TokenBucket, limit: RateLimit = EMOTE_LIMIT, slackMs = EMOTE_COOLDOWN_SLACK_MS): number {
  if (bucket.tokens >= 1) return bucket.at;
  return bucket.at + slackMs + ((1 - bucket.tokens) / limit.perSecond) * MS_PER_SECOND;
}

export interface Take {
  readonly ok: boolean;
  readonly bucket: TokenBucket;
}

/** Spends one token when there is one. A refused take returns the same bucket. */
export function takeToken(bucket: TokenBucket, now: number, limit: RateLimit = EMOTE_LIMIT, slackMs = EMOTE_COOLDOWN_SLACK_MS): Take {
  const tokens = tokensAt(bucket, now, limit, slackMs);
  if (tokens < 1) return Object.freeze({ ok: false, bucket });
  return Object.freeze({ ok: true, bucket: Object.freeze({ tokens: tokens - 1, at: now }) });
}

/* Who is emoting now. */

export interface ActiveEmote {
  /** Opaque presence handle of the player (RemotePlayer.id). */
  readonly playerId: string;
  readonly emote: EmoteId;
  /** The name the room shows for them. */
  readonly name: string;
  readonly self: boolean;
  readonly at: number;
  readonly expiresAt: number;
}

/** An emote as it arrives: the slug is still untrusted. */
export interface EmoteSeen {
  readonly playerId: string;
  readonly slug: unknown;
  readonly name: string;
  readonly self: boolean;
}

export type EmotingEvent =
  | ({ readonly type: "seen"; readonly now: number } & EmoteSeen)
  | { readonly type: "expire"; readonly now: number }
  | { readonly type: "clear" };

const NOBODY: readonly ActiveEmote[] = Object.freeze([]);

/** The emotes still showing at `now`, oldest first. */
export function liveEmotes(state: readonly ActiveEmote[], now: number): readonly ActiveEmote[] {
  const live = state.filter((e) => e.expiresAt > now);
  return live.length === state.length ? state : Object.freeze(live);
}

/** When the next caption runs out, or null when nobody is emoting. */
export function nextEmoteExpiry(state: readonly ActiveEmote[]): number | null {
  return state.length > 0 ? Math.min(...state.map((e) => e.expiresAt)) : null;
}

function withSeen(state: readonly ActiveEmote[], seen: EmoteSeen, now: number): readonly ActiveEmote[] {
  const known = emoteBySlug(seen.slug);
  if (!known || seen.playerId === "") return state;
  const entry: ActiveEmote = Object.freeze({
    playerId: seen.playerId, emote: known.id, name: seen.name, self: seen.self, at: now, expiresAt: now + EMOTE_SHOW_MS,
  });
  // One per player: their newer emote replaces the older. What ran out goes too, so a crowd cannot grow the list.
  return Object.freeze([...state.filter((e) => e.playerId !== seen.playerId && e.expiresAt > now), entry]);
}

/** Who is emoting, keyed by player handle, after one event. Returns the same state when nothing changes. */
export function emotingReducer(state: readonly ActiveEmote[], event: EmotingEvent): readonly ActiveEmote[] {
  if (event.type === "seen") return withSeen(state, event, event.now);
  if (event.type === "expire") return liveEmotes(state, event.now);
  return state.length === 0 ? state : NOBODY;
}

/* The whole client state: who is emoting, the cooldown, the last announcement and who can see this player. */

export interface EmoteState {
  readonly emoting: readonly ActiveEmote[];
  readonly bucket: TokenBucket;
  /** When an emote was last announced; null before the first. */
  readonly announcedAt: number | null;
  /** The name the others in this place see over this player; null while nobody can see them (offline, or in no room). */
  readonly shownAs: string | null;
}

export function initialEmoteState(now: number): EmoteState {
  return Object.freeze({ emoting: NOBODY, bucket: fullBucket(now), announcedAt: null, shownAs: null });
}

/** The room changed: the name others see, or null for no room, which also clears the captions of the room just left. */
export function withShownAs(state: EmoteState, shownAs: string | null): EmoteState {
  if (shownAs === state.shownAs) return state;
  return Object.freeze({ ...state, shownAs, emoting: shownAs === null ? NOBODY : state.emoting });
}

export function withoutExpired(state: EmoteState, now: number): EmoteState {
  const emoting = liveEmotes(state.emoting, now);
  return emoting === state.emoting ? state : Object.freeze({ ...state, emoting });
}

/** Why a press sent nothing: nobody can see the player, or the cooldown has no token. */
export type EmoteRefusal = "unseen" | "cooldown";

export interface PressStep {
  readonly state: EmoteState;
  /** The slug to send, or null. */
  readonly send: EmoteId | null;
  readonly refused: EmoteRefusal | null;
}

/** One press of a key or button. It shows nothing by itself: the caption comes with the server's broadcast. */
export function pressEmote(state: EmoteState, id: EmoteId, now: number): PressStep {
  if (state.shownAs === null) return Object.freeze({ state, send: null, refused: "unseen" });
  const taken = takeToken(state.bucket, now);
  if (!taken.ok) return Object.freeze({ state, send: null, refused: "cooldown" });
  return Object.freeze({ state: Object.freeze({ ...state, bucket: taken.bucket }), send: id, refused: null });
}

export interface SeenStep {
  readonly state: EmoteState;
  /** What the live region says, or null: unknown slugs and everything inside the announcement gap stay silent. */
  readonly announce: string | null;
}

/** One emote broadcast by the server, the player's own included. */
export function seeEmote(state: EmoteState, seen: EmoteSeen, now: number): SeenStep {
  const emoting = emotingReducer(state.emoting, { type: "seen", ...seen, now });
  const known = emoteBySlug(seen.slug);
  if (emoting === state.emoting || !known) return Object.freeze({ state, announce: null });
  const quiet = state.announcedAt !== null && now - state.announcedAt < EMOTE_ANNOUNCE_GAP_MS;
  if (quiet) return Object.freeze({ state: Object.freeze({ ...state, emoting }), announce: null });
  return Object.freeze({
    state: Object.freeze({ ...state, emoting, announcedAt: now }),
    announce: emoteAnnouncement(known, seen.name, seen.self),
  });
}

/* One bubble per player (world3d/ChatBubbles.tsx). */

interface ChatBubbleLike {
  readonly playerId: string;
  readonly expiresAt: number;
}

export interface OnePerPlayer<C> {
  readonly chat: readonly C[];
  readonly emotes: readonly ActiveEmote[];
}

/**
 * An emote and a chat line from the same player never overlap: the newer replaces the older.
 * An emote sent after a line covers the line while the emote lasts (the line then returns for
 * what is left of it); a line said after an emote ends the emote at once. `chat` is the live chat
 * bubbles, each `chatShowMs` long.
 */
export function onePerPlayer<C extends ChatBubbleLike>(chat: readonly C[], emotes: readonly ActiveEmote[], chatShowMs: number, now: number): OnePerPlayer<C> {
  const saidAt = new Map(chat.map((c) => [c.playerId, c.expiresAt - chatShowMs] as const));
  const shown = liveEmotes(emotes, now).filter((e) => e.at >= (saidAt.get(e.playerId) ?? -Infinity));
  const emoting = new Set(shown.map((e) => e.playerId));
  return Object.freeze({ chat: Object.freeze(chat.filter((c) => !emoting.has(c.playerId))), emotes: Object.freeze(shown) });
}

/** An emote as a speech bubble: the caption under the name, tagged with its emote (world/chatBubbleAnchors.ts). */
export interface EmoteBubble {
  readonly playerId: string;
  readonly self: boolean;
  readonly name: string;
  readonly text: string;
  readonly emote: EmoteId;
}

export function emoteBubbles(emotes: readonly ActiveEmote[]): readonly EmoteBubble[] {
  return Object.freeze(emotes.flatMap((e) => {
    const known = emoteBySlug(e.emote);
    return known ? [Object.freeze({ playerId: e.playerId, self: e.self, name: e.name, text: known.caption, emote: known.id })] : [];
  }));
}
