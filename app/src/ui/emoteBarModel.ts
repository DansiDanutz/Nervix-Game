/**
 * What the emote buttons (ui/EmoteBar.tsx) offer and say, pure and tested. The bar never suggests
 * something the server will not do: it is off while nobody can see the player (offline, or held in
 * no room) and during the cooldown, and when it is on it names the player as the others see them,
 * which for a player who hides their name is "Anonymous" (server/src/presence-privacy.mjs).
 */

export interface EmoteOffer {
  /** The name the others in this place see over this player; null while nobody can see them. */
  readonly shownAs: string | null;
  /** False while the local cooldown has no token. */
  readonly ready: boolean;
}

export interface EmoteBarView {
  readonly enabled: boolean;
  /** One line under the buttons, also their accessible description. */
  readonly hint: string;
}

export const EMOTE_UNSEEN_HINT = "Nobody can see you here right now.";
export const EMOTE_COOLDOWN_HINT = "That was a lot at once. Wait a moment.";

const seenHint = (shownAs: string) => `Everyone here sees it over “${shownAs}”.`;

export function emoteBarView(offer: EmoteOffer): EmoteBarView {
  if (offer.shownAs === null) return Object.freeze({ enabled: false, hint: EMOTE_UNSEEN_HINT });
  if (!offer.ready) return Object.freeze({ enabled: false, hint: EMOTE_COOLDOWN_HINT });
  return Object.freeze({ enabled: true, hint: seenHint(offer.shownAs) });
}

export type EmoteBarEvent = "toggle" | "pick" | "escape";

/** Whether the row of four is open after an event: the toggle flips it, a pick or Esc closes it. */
export function nextOpen(open: boolean, event: EmoteBarEvent): boolean {
  return event === "toggle" ? !open : false;
}
