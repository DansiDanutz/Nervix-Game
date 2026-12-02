/**
 * The player's errand (W2 follow-up): what the Lost Seals quest is waiting on, as something a
 * townsperson can point the way to. Set by the shell (shell/useQuestFlow.ts), read inside the
 * canvas by the pedestrians (scene/Pedestrians.tsx). Pure apart from the module store.
 */

/** Where the quest sends the player next: a landmark, or the city guide. */
export type Errand = "fountain" | "guide" | "arcade" | "cafe" | "casino";

export const ERRANDS: readonly Errand[] = Object.freeze(["fountain", "guide", "arcade", "cafe", "casino"] as const);

/** What townsfolk say about each errand: directions that are true of the district as built. */
export const ERRAND_LINES: Readonly<Record<Errand, readonly string[]>> = Object.freeze({
  fountain: Object.freeze([
    "Looking for the fountain? Follow the street west. You will hear it first.",
    "The fountain stands at the middle of the square, straight down this street.",
    "Everyone begins at the fountain. Keep walking west and you cannot miss it.",
  ]),
  guide: Object.freeze([
    "You want the city guide. Open your guide and ask about the seals.",
    "The guide keeps every story in the district. Have a word before you search.",
    "Nobody finds a seal without the guide. Consult the guide first.",
  ]),
  arcade: Object.freeze([
    "A seal in the Merchant Quarter? Try the long arcade, west of the café.",
    "They say something gold hangs before the arcade, on the south side.",
    "Walk the arcade on the south side of the street, and look up as you go.",
  ]),
  cafe: Object.freeze([
    "The café's seal? Look by the terrace, south of the fountain.",
    "Something is shining in front of the café, under the teal awning.",
    "Try the café. The keeper swears a seal has hung there for years.",
  ]),
  casino: Object.freeze([
    "The last seal is at the casino steps, north of the fountain.",
    "Look to the foot of the casino steps. Something gold catches the light.",
    "North side, by the casino steps. You are nearly done.",
  ]),
});

/** The quest step ids (server/src/quests.mjs) and the errand each one is; the tests pin them to questFlow. */
const ERRAND_OF_STEP: Readonly<Record<string, Errand>> = Object.freeze({
  "find-fountain": "fountain",
  "meet-guide": "guide",
  "seal-court": "arcade",
  "seal-cafe": "cafe",
  "seal-venue": "casino",
});

/** The errand for the quest's current step (a questFlow row id), or null when there is none. */
export function errandOfStep(stepId: string | null): Errand | null {
  return stepId ? ERRAND_OF_STEP[stepId] ?? null : null;
}

/**
 * Whether a walker's next line should be about the errand: every second thing it says (it greets
 * first), so a townsperson is still themselves and not a signpost.
 */
export function speaksOfErrand(spokenCount: number): boolean {
  return spokenCount % 2 === 1;
}

/** The errand line a walker says: its own pick of the errand's lines, moving on each time it is asked again. */
export function errandLine(errand: Errand, seed: number, spokenCount: number): string {
  const lines = ERRAND_LINES[errand];
  return lines[(seed + Math.floor(spokenCount / 2)) % lines.length];
}

export interface ErrandStore {
  get: () => Errand | null;
  set: (next: Errand | null) => void;
}

export function createErrandStore(): ErrandStore {
  let value: Errand | null = null;
  return Object.freeze({
    get: () => value,
    set: (next: Errand | null) => {
      value = next;
    },
  });
}

/** The running client's errand: read each time a walker is about to speak, so it needs no subscribers. */
export const questErrand = createErrandStore();
