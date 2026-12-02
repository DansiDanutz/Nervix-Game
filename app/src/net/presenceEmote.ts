/**
 * Emotes over presence, client side: the frame that is sent, the server's broadcast as it is
 * read, and the store behind the keys, the buttons and the scene's captions. The rules live in
 * world/emotes.ts and are handed in (`model`), so this module has no relative value imports and
 * no clock of its own, and `node --test` loads it as is.
 *
 * The say path, for emotes: `usePresence` gives the store the live socket's sender and every
 * `emote` frame; a press spends a local token and sends `{ type: "emote", emote }`; the caption
 * is drawn when the server broadcasts it back, to the sender as to everyone else in the room.
 */
import type * as Model from "../world/emotes";
import type { EmoteId, EmoteRefusal, EmoteSeen, EmoteState } from "../world/emotes";

/** The frame type, both ways. */
export const EMOTE_FRAME = "emote";

/** The frame a press sends. Identity comes from the socket, so it carries the slug and nothing else. */
export function emoteMessage(emote: EmoteId) {
  return { type: EMOTE_FRAME, emote } as const;
}

/** As much of a room entry (RemotePlayer) as emotes read. */
interface RoomMember {
  readonly id: string;
  readonly name: string;
  readonly place: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.length > 0;

const memberIn = (room: readonly RoomMember[], id: string | null, place: string | null): RoomMember | null =>
  (id === null || place === null ? null : room.find((p) => p.id === id && p.place === place) ?? null);

/**
 * The server's `{ type: "emote", id, emote }` broadcast as an emote seen in this place, or null:
 * a malformed frame, or a handle this place's room does not list. `id` is the sender's
 * per-connection handle, never a user id (server/src/presence-privacy.mjs), so the name is the one
 * the room already shows for that handle. The slug stays untrusted: world/emotes.ts decides.
 */
export function emoteSeenIn(frame: unknown, room: readonly RoomMember[], selfHandle: string | null, place: string | null): EmoteSeen | null {
  if (!isRecord(frame) || frame.type !== EMOTE_FRAME || !isText(frame.id) || typeof frame.emote !== "string") return null;
  const sender = memberIn(room, frame.id, place);
  if (!sender) return null;
  return Object.freeze({ playerId: sender.id, slug: frame.emote, name: sender.name, self: sender.id === selfHandle });
}

/** The name the others in this place see over this connection, or null while the server holds it in no room. */
export function shownNameIn(room: readonly RoomMember[], selfHandle: string | null, place: string | null): string | null {
  return memberIn(room, selfHandle, place)?.name ?? null;
}

/*
 * An emote that arrives before its sender. The server broadcasts an emote at once, but tells a
 * room who joined or changed place only on its next tick (server/src/presence.mjs), so the first
 * emote of a newcomer can be here before the delta that names them. It is held for a moment and
 * shown when the room lists its sender, instead of being lost.
 */

/**
 * How long such an emote waits: a little over two of the server's room ticks
 * (server/src/presence-transport.mjs DEFAULT_TICK_MS = 100), so one late tick still makes it.
 */
export const EMOTE_HOLD_MS = 250;
/** At most this many wait at once: frames are untrusted, and a flood from unknown handles must not grow memory. */
export const EMOTE_HOLD_MAX = 8;
/** A handle is "p_" and twelve characters; nothing much longer is kept. */
const HELD_ID_MAX_CHARS = 64;

export interface HeldEmote {
  readonly id: string;
  readonly emote: string;
  /** The place it was heard in: it is shown there or nowhere. */
  readonly place: string;
  /** Dropped from this time on. */
  readonly until: number;
}

const NONE_HELD: readonly HeldEmote[] = Object.freeze([]);

/**
 * The held emotes after one whose sender this place's room does not list. Nothing is kept that
 * could never be shown (no room, a malformed frame, a slug the client does not own). One per
 * handle, the newer; what has run out goes; past the cap the oldest go. Oldest first.
 */
export function holdEmote(held: readonly HeldEmote[], frame: unknown, place: string | null, now: number, isKnownSlug: (slug: unknown) => boolean): readonly HeldEmote[] {
  if (place === null || !isRecord(frame) || frame.type !== EMOTE_FRAME || !isText(frame.id) || frame.id.length > HELD_ID_MAX_CHARS) return held;
  if (typeof frame.emote !== "string" || !isKnownSlug(frame.emote)) return held;
  const { id } = frame;
  const entry: HeldEmote = Object.freeze({ id, emote: frame.emote, place, until: now + EMOTE_HOLD_MS });
  const kept = held.filter((h) => h.id !== id && h.until > now);
  return Object.freeze([...kept, entry].slice(-EMOTE_HOLD_MAX));
}

export interface Released {
  /** The held emotes whose sender this place's room now lists, oldest first. */
  readonly seen: readonly EmoteSeen[];
  /** What still waits. The same list when nothing changed. */
  readonly held: readonly HeldEmote[];
}

/** The room changed: what can be shown now, and what still waits. What ran out or was heard in another place is dropped. */
export function releaseHeld(held: readonly HeldEmote[], room: readonly RoomMember[], selfHandle: string | null, place: string | null, now: number): Released {
  if (held.length === 0) return Object.freeze({ seen: Object.freeze([]), held });
  const live = held.filter((h) => h.until > now && h.place === place);
  const found = live.map((h) => emoteSeenIn({ type: EMOTE_FRAME, id: h.id, emote: h.emote }, room, selfHandle, place));
  const waiting = live.filter((_, i) => found[i] === null);
  return Object.freeze({
    seen: Object.freeze(found.filter((seen): seen is EmoteSeen => seen !== null)),
    held: waiting.length === held.length ? held : Object.freeze(waiting),
  });
}

type Sender = (frame: ReturnType<typeof emoteMessage>) => void;
type EmoteModel = Pick<typeof Model, "emoteBySlug" | "initialEmoteState" | "pressEmote" | "seeEmote" | "withShownAs" | "withoutExpired">;

export interface EmoteStoreDeps {
  readonly now: () => number;
  /** Speaks through the page's polite live region (world/announce.ts). */
  readonly announce: (text: string) => void;
}

export type PressResult = { readonly ok: true } | { readonly ok: false; readonly reason: EmoteRefusal };

export interface EmoteStore {
  get: () => EmoteState;
  subscribe: (listener: () => void) => () => void;
  /** The live socket's sender while connected, null while offline. */
  setSender: (sender: Sender | null) => void;
  /** The room after a server frame: decides whether anyone can see this player, and under which name, and shows the held emotes of who just arrived. */
  setRoom: (room: readonly RoomMember[], selfHandle: string | null, place: string | null) => void;
  /** The place changed: its captions and held emotes go at once, and nobody sees the player until the next room arrives. */
  leavePlace: () => void;
  /** One `emote` frame from the server. From a sender the room does not list yet, it is held for EMOTE_HOLD_MS. */
  receive: (frame: unknown, room: readonly RoomMember[], selfHandle: string | null, place: string | null) => void;
  /** A key or button press. */
  press: (id: EmoteId) => PressResult;
  /** Drops the captions that have run out. */
  expire: () => void;
}

const SENT: PressResult = Object.freeze({ ok: true });
const refused = (reason: EmoteRefusal): PressResult => Object.freeze({ ok: false, reason });

export function createEmoteStore(model: EmoteModel, deps: EmoteStoreDeps): EmoteStore {
  let state = model.initialEmoteState(deps.now());
  let listeners: ReadonlyArray<() => void> = [];
  let sender: Sender | null = null;
  let held: readonly HeldEmote[] = NONE_HELD;
  const isKnownSlug = (slug: unknown) => model.emoteBySlug(slug) !== null;

  const set = (next: EmoteState) => {
    if (next === state) return;
    state = next;
    listeners.forEach((l) => l());
  };

  const show = (seen: EmoteSeen) => {
    const step = model.seeEmote(state, seen, deps.now());
    set(step.state);
    if (step.announce) deps.announce(step.announce);
  };

  return Object.freeze({
    get: () => state,
    subscribe: (listener: () => void) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
    setSender: (next: Sender | null) => {
      sender = next;
    },
    setRoom: (room: readonly RoomMember[], selfHandle: string | null, place: string | null) => {
      set(model.withShownAs(state, shownNameIn(room, selfHandle, place)));
      const released = releaseHeld(held, room, selfHandle, place, deps.now());
      held = released.held;
      released.seen.forEach(show);
    },
    leavePlace: () => {
      held = NONE_HELD;
      set(model.withShownAs(state, null));
    },
    receive: (frame: unknown, room: readonly RoomMember[], selfHandle: string | null, place: string | null) => {
      const seen = emoteSeenIn(frame, room, selfHandle, place);
      if (seen) return show(seen);
      held = holdEmote(held, frame, place, deps.now(), isKnownSlug);
    },
    press: (id: EmoteId): PressResult => {
      if (!sender) return refused("unseen");
      const step = model.pressEmote(state, id, deps.now());
      if (step.send === null) return refused(step.refused ?? "unseen");
      set(step.state);
      sender(emoteMessage(step.send));
      return SENT;
    },
    expire: () => set(model.withoutExpired(state, deps.now())),
  });
}
