/**
 * Landmark plaques: something to read in the square itself. Each of the district's landmarks
 * carries a plaque; standing at one, the HUD prompt offers it (F, or the prompt's button) and a
 * small card shows the landmark's name, its story and a second paragraph written for the plaque.
 *
 * "At a landmark" is decided once, by the player controller (scene/marker.ts nearestMarker, the
 * same reach the landmark prompt uses), and arrives here as the id of the landmark in reach. This
 * file decides the rest: when a plaque is on offer, when an open one closes, and what the key and
 * the button do. Pure (node --test): types only are imported.
 */
import type { Landmark } from "./landmarks";

/** The key that reads the plaque in reach, as the prompt prints it (input/keys.ts reads "f"). */
export const PLAQUE_KEY = "F";
/** The length every plaque's lore keeps to, in words. */
export const PLAQUE_LORE_WORDS = Object.freeze({ min: 40, max: 70 });

/** The second paragraph of each plaque, by landmark id: town lore told nowhere else. */
export const PLAQUE_LORE: Readonly<Record<string, string>> = Object.freeze({
  "compass-rose":
    "A brass disc is set flush beside the star's eastern point. It reads: 'Set down your bag. You have arrived.' " +
    "Carters used to rest their loads on this spot while they asked the way, and the paving is a shade darker " +
    "where the crates stood. Children still hop the eight points in order, north first, for luck before a long walk.",
  fountain:
    "The plaque on the basin's rim records that the water comes down from the hills by the old aqueduct and has " +
    "not failed in living memory. The lowest tier was cut wide on purpose, so that a child can reach the water " +
    "and a tired carter can fill a flask without asking anyone. Coins left in the basin are gathered at " +
    "midsummer to mend the benches.",
  cafe:
    "A small enamel plaque by the door lists the house rules in a careful hand: nobody is asked to leave over " +
    "an empty cup, the first pot of the morning is for the street sweepers, and chairs go back where they were " +
    "found. The vines on the pergola were raised from a single cutting, and the keeper will show you which " +
    "stem is the oldest.",
  casino:
    "The plaque at the foot of the steps is older than the doors above it. It asks visitors to wipe their " +
    "boots, mind the carpet and leave their quarrels on the pavement. The stone urns on either side were a " +
    "gift from the district's gardeners, who replant them every spring; the bougainvillea along the front grew " +
    "from what they had left over.",
  arcade:
    "Count the arches and you will find a plaque for each, set at eye level on the pier. Each names the trade " +
    "first practised under it: a cooper, a lamp maker, a seller of thread and buttons. The trades have changed " +
    "and the plaques have stayed, so a newcomer may find a bookshop under the cooper's arch and think nothing of it.",
  "merchant-house":
    "The brass plaque beside the door frame is blank on purpose. When a house changes keeper the signboard " +
    "above is repainted, but the plaque is only polished, so that it shows the face of whoever stands in front " +
    "of it. The doorstep dips in the middle, worn by everyone who ever stopped here to read the sign before going in.",
  "street-arch":
    "The plaque inside the arch faces west, towards the road that is not there yet. It carries one line: " +
    "'Further, in good time.' Below it the masons left their marks, one for each who worked on the arch, and " +
    "a row of empty squares for those who will build what comes next. Swallows nest above the banners every spring.",
});

/** What the card shows: the landmark's name, then its story and its lore. */
export type Plaque = Readonly<{ id: string; name: string; paragraphs: readonly [story: string, lore: string] }>;

/** The plaque of a landmark, or null for an unknown id or a landmark nobody has written lore for. */
export function plaqueOf(landmarks: readonly Landmark[], id: string | null): Plaque | null {
  const landmark = id === null ? undefined : landmarks.find((l) => l.id === id);
  const lore = landmark && Object.hasOwn(PLAQUE_LORE, landmark.id) ? PLAQUE_LORE[landmark.id] : undefined;
  if (!landmark || !lore) return null;
  return Object.freeze({ id: landmark.id, name: landmark.name, paragraphs: Object.freeze([landmark.story, lore] as const) });
}

export interface PlaqueInput {
  /** The player has walked off the spawn: nothing is offered on the first untouched frame (AGENTS.md). */
  readonly exploring: boolean;
  /** world/place.ts Place kind: plaques stand on the plaza only. */
  readonly placeKind: string;
  /** Sitting at a poker table: world keys are off. */
  readonly seated: boolean;
  /** The landmark in reach (the marker the HUD prompt names), or null. */
  readonly nearbyId: string | null;
  /** A seal can be recovered here right now: the prompt is the seal's button, and the plaque waits. */
  readonly sealWaiting: boolean;
  /** Photo mode hides the HUD (ui/PostcardMode.css): a card nobody can see must not open or take Esc. */
  readonly photoMode: boolean;
}

/** The plaque the player may read from where they stand, or null. */
export function plaqueOffer(landmarks: readonly Landmark[], input: PlaqueInput): Plaque | null {
  if (!input.exploring || input.placeKind !== "plaza" || input.seated || input.sealWaiting || input.photoMode) return null;
  return plaqueOf(landmarks, input.nearbyId);
}

/** The plaque still open given what is on offer now: it closes when the player walks away, and an offer alone opens nothing. */
export function nextOpenPlaque(openId: string | null, offer: Plaque | null): string | null {
  return openId !== null && offer?.id === openId ? openId : null;
}

/** What F or the prompt's button leaves open: the plaque on offer, or nothing when it was already open. */
export function togglePlaque(openId: string | null, offer: Plaque | null): string | null {
  if (!offer) return null;
  return openId === offer.id ? null : offer.id;
}

/** The prompt button's first word, which is all a narrow screen has room for. */
export function plaquePromptVerb(open: boolean): string {
  return open ? "Close" : "Read";
}

/** The prompt button's words: what pressing it will do. */
export function plaquePromptLabel(open: boolean): string {
  return `${plaquePromptVerb(open)} the plaque`;
}
