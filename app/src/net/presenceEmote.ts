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

type Sender = (frame: ReturnType<typeof emoteMessage>) => void;
type EmoteModel = Pick<typeof Model, "initialEmoteState" | "pressEmote" | "seeEmote" | "withShownAs" | "withoutExpired">;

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
  /** The room after a server frame: decides whether anyone can see this player, and under which name. */
  setRoom: (room: readonly RoomMember[], selfHandle: string | null, place: string | null) => void;
  /** The place changed: its captions go at once, and nobody sees the player until the next room arrives. */
  leavePlace: () => void;
  /** One `emote` frame from the server. */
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

  const set = (next: EmoteState) => {
    if (next === state) return;
    state = next;
    listeners.forEach((l) => l());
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
    setRoom: (room: readonly RoomMember[], selfHandle: string | null, place: string | null) =>
      set(model.withShownAs(state, shownNameIn(room, selfHandle, place))),
    leavePlace: () => set(model.withShownAs(state, null)),
    receive: (frame: unknown, room: readonly RoomMember[], selfHandle: string | null, place: string | null) => {
      const seen = emoteSeenIn(frame, room, selfHandle, place);
      if (!seen) return;
      const step = model.seeEmote(state, seen, deps.now());
      set(step.state);
      if (step.announce) deps.announce(step.announce);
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
