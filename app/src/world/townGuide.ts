/**
 * The town guide: one figure who stands on the arrival street (scene/plazaWalkers.ts TOWN_GUIDE)
 * and, when the player walks up, greets them and gives a short written tip about what there is to
 * do in town. Each approach, and each "next tip" (E or the card's button), brings the next one.
 * Captions only, never audio.
 *
 * - A round is the quest tip, then every tip of GUIDE_TIPS once, in order. The quest tip is chosen
 *   by what the Lost Seals quest waits on (world/questErrand.ts), so it is about the player's own
 *   next step and changes as the quest moves on.
 * - The guide talks inside GUIDE_ENTER_M and stops only beyond GUIDE_EXIT_M (hysteresis, the same
 *   reach as a merchant: world/npcTalk.ts).
 * - Every fact a tip states is pinned to the code in townGuideTips.test.ts, the way the handbook's
 *   are: a change to the game fails a test until the tip is rewritten to match. A key name is
 *   written between backticks, as in ui/handbookContent.ts.
 *
 * Immutable: every step returns a new frozen state, or the same object when nothing changed.
 * No runtime imports: unit-tested with Node type stripping.
 */
import type { Errand } from "./questErrand";

export interface GuideTip {
  /** Unique among all tips; shown as data-tip on the card. */
  readonly id: string;
  readonly text: string;
}

const tip = (id: string, text: string): GuideTip => Object.freeze({ id, text });

/** The name shown over the guide and on the card, and read out with each tip. */
export const GUIDE_NAME = "Town guide";

/** What the guide says over their head when the player walks up, by visit. */
export const GUIDE_GREETINGS: readonly string[] = Object.freeze([
  "Welcome to Fountain Square, traveller. Here is something worth knowing.",
  "Good to see you again. Here is another thing worth knowing.",
]);

/** What opens a round: the player's own next step in the quest, or the quest itself when nothing waits. */
export const QUEST_TIPS: Readonly<Record<Errand | "none", GuideTip>> = Object.freeze({
  fountain: tip("quest-fountain",
    "Your quest, The Lost Seals of the City, begins at the fountain. Walk west along this street until the prompt names The Fountain."),
  guide: tip("quest-guide",
    "Your quest now asks you to consult the city guide. That is the district guide: press `G` while you are on the square."),
  arcade: tip("quest-arcade",
    "Your first seal waits at The Merchants' Arcade, west of the café. Stand there and press `E`, or tap the prompt, to recover it."),
  cafe: tip("quest-cafe",
    "Your second seal waits at The Café, under the teal awning on the south side of the square. Press `E` there to recover it."),
  casino: tip("quest-casino",
    "Your third seal waits at The Casino Steps, on the north side of the square. Stand at the steps and press `E` to recover it."),
  none: tip("quest-none",
    "The city has one quest, The Lost Seals of the City. Its card under the title lists five steps and counts your seals out of three."),
});

/** The rotating tips, in the order they are told. */
export const GUIDE_TIPS: readonly GuideTip[] = Object.freeze([
  tip("district-guide",
    "Press `G` for the district guide. It lists the seven landmarks, each with its distance and compass direction from where you stand."),
  tip("landmark-stories",
    "Every landmark in the district guide has a story: open Hear its story. A second story follows once all three seals are back."),
  tip("compass-strip",
    "The compass strip near the top of the screen turns as you do. It shows the landmarks ahead and marks the one your quest wants next."),
  tip("handbook",
    "Handbook in the menu opens the Traveller's Handbook: the controls, the places, the quest and the questions people ask, with a search box."),
  tip("journal",
    "Your journal keeps each landmark you walk up to, saved with your account. Open Journal in the menu to see how many you have found."),
  tip("postcards",
    "Press `P` for photo mode. It hides the interface and frames the view; Save postcard keeps the picture, and Done or `Esc` brings everything back."),
  tip("merchants",
    "Inside a merchant's house you can talk to that merchant's assistant. The conversation is private to you, and the replies are text captions."),
  tip("casino-door",
    "The casino's tall doors are on the north side of the square. Press `E` or `Enter` at them; going inside needs a display name."),
  tip("poker-seat",
    "Press `E` in the casino to sit at one of the two poker tables. It opens in its own window and closing it returns you there."),
  tip("running",
    "Hold `Shift` while you walk to run. On a touch screen, tap Run on the pad: it stays on until you tap it again."),
  tip("zoom",
    "Scroll over the world to pull the camera back or bring it closer. Press `Z`, or double-click, to return to the normal view."),
  tip("chat",
    "Press `T` to chat. A line reaches everyone in the same place as you and nobody else, and can be up to 140 characters."),
  tip("townsfolk",
    "The townsfolk on the square speak when you walk up to them. While your quest waits on something, every second thing they say points the way."),
  tip("privacy",
    "Privacy in the menu has two switches. Hide my name shows you as Anonymous; Go anonymous also gives you a different look each visit."),
  tip("plaque-key",
    "Press `F` beside a landmark to read its plaque, or tap Read the plaque in the prompt. Each of the seven has a story of its own."),
  tip("town-map",
    "On the square, press `M` or open Town map in the menu to see the landmarks, where you stand, and where the town guide waits."),
  tip("emotes",
    "Press `1` to `4` to Wave, Bow, Cheer or say Thank you, or tap Emote. Everyone in the same place sees the caption over you."),
  tip("fountain-wish",
    "The fountain's plaque has a Make a wish button. The fountain keeps one wish a day, and the square answers it in its own way."),
  tip("tally",
    "The Tally in your journal counts landmarks visited, plaques read, townsfolk heard, distance walked and postcards saved, all kept in this browser."),
  tip("walking-tours",
    "The town map has Walks: three walking tours of the landmarks. Press Start on one and a card gives the way and the distance to each stop."),
  tip("notices",
    "Notices in the menu holds today's notice and the open houses, which lists the merchant doors that are open just now."),
  tip("close-panels",
    "`Esc` closes an open panel first. Inside a house or the casino, press it again to step back out onto the square."),
  tip("next-tip",
    "While we talk, press `E` or tap Next tip on this card, and you will hear something else worth knowing."),
  tip("market-corner",
    "The Market Corner, at the east end of the arrival street, has stools facing a big screen. Press `E` there to read SemeOS's free notes: for learning, not advice."),
]);

/** The guide starts talking inside this ground distance to the player (m). */
export const GUIDE_ENTER_M = 3.2;
/** And stops only beyond this one, so a player at the edge never flickers the tip. */
export const GUIDE_EXIT_M = 4.2;

export interface GuideState {
  /** The player is in reach and a tip is showing. */
  readonly talking: boolean;
  /** How often the player has walked up: picks the greeting. */
  readonly visits: number;
  /** Tips told so far: picks the next one. */
  readonly told: number;
  /** The tip showing now; null while nobody is in reach. */
  readonly tip: GuideTip | null;
}

export const INITIAL_GUIDE: GuideState = Object.freeze({ talking: false, visits: 0, told: 0, tip: null });

/** The tip told after `told` others: the quest tip opens each round, then the rotation in order. */
export function tipFor(told: number, errand: Errand | null): GuideTip {
  if (!Number.isInteger(told) || told < 0) throw new RangeError(`town guide: tips told must be a whole number from 0, got ${told}`);
  const turn = told % (GUIDE_TIPS.length + 1);
  return turn === 0 ? QUEST_TIPS[errand ?? "none"] : GUIDE_TIPS[turn - 1];
}

/** The greeting for the `visits`-th approach (from 1). */
export function greetingFor(visits: number): string {
  return GUIDE_GREETINGS[Math.max(0, Math.floor(visits) - 1) % GUIDE_GREETINGS.length];
}

export interface GuideInput {
  /** Ground distance from the player to the guide (m); not finite = nobody there. */
  readonly distanceM: number;
  /** What the quest waits on now, or null. */
  readonly errand: Errand | null;
}

const withNextTip = (state: GuideState, visits: number, errand: Errand | null): GuideState =>
  Object.freeze({ talking: true, visits, told: state.told + 1, tip: tipFor(state.told, errand) });

/** One step of the guide: start talking (with the next tip) when the player comes in reach, stop when they leave. */
export function stepGuide(state: GuideState, input: GuideInput): GuideState {
  const { distanceM } = input;
  const inReach = Number.isFinite(distanceM) && (state.talking ? distanceM <= GUIDE_EXIT_M : distanceM < GUIDE_ENTER_M);
  if (inReach === state.talking) return state;
  if (!inReach) return Object.freeze({ ...state, talking: false, tip: null });
  return withNextTip(state, state.visits + 1, input.errand);
}

/** "Next tip": moves on while the guide is talking; otherwise nothing changes. */
export function nextGuideTip(state: GuideState, errand: Errand | null): GuideState {
  return state.talking ? withNextTip(state, state.visits, errand) : state;
}

/** A tip as read aloud: key marks removed, key names kept. */
const spoken = (text: string) => text.replaceAll("`", "");

/**
 * What the polite live region should read going from `prev` to `next`: each new tip once, led by
 * the greeting when the player has just walked up. Leaving, and a step that changes nothing, are silent.
 */
export function guideAnnouncement(prev: GuideState, next: GuideState): string | null {
  if (!next.tip || next.told === prev.told) return null;
  const greeting = prev.talking ? "" : `${greetingFor(next.visits)} `;
  return `${GUIDE_NAME}: ${greeting}${spoken(next.tip.text)}`;
}

export interface GuideStore {
  get: () => GuideState;
  set: (next: GuideState) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createGuideStore(): GuideStore {
  let state = INITIAL_GUIDE;
  let listeners: ReadonlyArray<() => void> = [];
  return Object.freeze({
    get: () => state,
    set: (next: GuideState) => {
      if (next === state) return;
      state = next;
      listeners.forEach((l) => l());
    },
    subscribe: (listener: () => void) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
  });
}

/**
 * The running client's guide: written inside the canvas (scene/TownGuide.tsx), read by the card
 * (ui/TownGuideCard.tsx) and the E key. It outlives the canvas, so the tips carry on where they
 * stopped when the player comes back from a building.
 */
export const townGuide = createGuideStore();
