/**
 * Small things that make the OpenPlayers Casino salon look in use (pure data and maths: no runtime
 * imports, unit-tested with Node type stripping): the painted sign over the OpenPlayers door, a crest
 * banner above it, and a hand in progress on each poker table (community cards, a dealer button and
 * a chip stack at every seat). SalonDetails.tsx draws them.
 *
 * Runtime frame (salon-local): x right, y up, z toward the entrance; Blender y = -z.
 */

/** Blender poker_table felt: r = TABLE_R - 0.1, top at 0.806 m (matches salonDressing TABLE_LAMP). */
export const FELT = Object.freeze({ radius: 0.75, topY: 0.806 });

/**
 * The OpenPlayers merchant-house sign board (openpoker_salon.py: 0.12 x 2.0 x 0.5 m box at
 * (6.94, -3.0, 3.25)). Its face toward the hall is at x 6.88; the painting sits just in front of it.
 * It shows the merchant house's name, so it follows the house when its owner renames it.
 */
export const SIGN = Object.freeze({
  x: 6.875,
  y: 3.25,
  z: 3.0,
  width: 1.96,
  height: 0.46,
  fallback: "OpenPlayers",
  maxChars: 24,
});

/** The house name as the sign shows it: one line, tidy spacing, never empty, never too long. */
export function signText(label: string | null): string {
  const clean = (label ?? "").replace(/\s+/g, " ").trim();
  if (clean === "") return SIGN.fallback;
  return clean.length <= SIGN.maxChars ? clean : `${clean.slice(0, SIGN.maxChars - 1)}…`;
}

/**
 * A velvet crest banner on the bare stone above the sign (east wall, inner face x 7.0). `archTopY`
 * is the alcove arch's height over the banner's far edge (arch r 2.5, springing 3.5 m, centred z 2.0),
 * so the banner is never cut by the arch seen from the hall.
 */
export const CREST = Object.freeze({ x: 6.985, y: 4.65, z: 3.0, width: 1.1, height: 1.3, archTopY: 5.4 });

export type Suit = "spade" | "heart" | "diamond" | "club";

export interface PlayingCard {
  readonly rank: string;
  readonly suit: Suit;
}

/** The flop, turn and river on every table: a fixed hand, one of each suit and a second spade. */
export const COMMUNITY_CARDS: readonly PlayingCard[] = Object.freeze([
  Object.freeze({ rank: "A", suit: "spade" as const }),
  Object.freeze({ rank: "K", suit: "heart" as const }),
  Object.freeze({ rank: "10", suit: "diamond" as const }),
  Object.freeze({ rank: "7", suit: "club" as const }),
  Object.freeze({ rank: "Q", suit: "spade" as const }),
]);

export const CARD = Object.freeze({ width: 0.07, height: 0.1, gap: 0.015, y: 0.818 });

export const CHIPS = Object.freeze({
  radius: 0.021,
  thickness: 0.0042,
  /** From the table centre toward each seat. */
  distance: 0.56,
  /** Two stacks side by side, this far either side of the line to the seat. */
  spread: 0.028,
  minPerStack: 2,
  maxPerSeat: 14,
  colours: Object.freeze(["#b3202f", "#f1ebdd", "#1f1d1d", "#2a6e3f", "#1f4f9a"]),
});

export const DEALER_BUTTON = Object.freeze({ radius: 0.034, thickness: 0.008, distance: 0.5, turnDeg: 25 });

export interface TableSpot {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  /** Blender-frame seat angles (seats.ts): the chair at a is at (x + r cos a, z - r sin a). */
  readonly seatAnglesDeg: readonly number[];
}

export interface Placed {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const DEG = Math.PI / 180;
const toward = (t: TableSpot, deg: number, d: number) => ({ x: t.x + d * Math.cos(deg * DEG), z: t.z - d * Math.sin(deg * DEG) });

export function communityCards(t: { readonly x: number; readonly z: number }): readonly (Placed & PlayingCard)[] {
  const pitch = CARD.width + CARD.gap;
  const first = -((COMMUNITY_CARDS.length - 1) * pitch) / 2;
  return Object.freeze(COMMUNITY_CARDS.map((card, i) => Object.freeze({ ...card, x: t.x + first + i * pitch, y: CARD.y, z: t.z })));
}

/** FNV-1a: a fixed number from a string, so each seat's stack is the same on every visit. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export interface Chip extends Placed {
  readonly seat: number;
  readonly colour: string;
}

/** Where the stacks go: how far out from the table centre, and the height of the surface they rest on. */
export interface StackPlacement {
  readonly distance: number;
  readonly baseY: number;
}

const ON_FELT: StackPlacement = Object.freeze({ distance: CHIPS.distance, baseY: FELT.topY });

/**
 * Two short stacks in front of each seat, heights and colours fixed per table and seat. By default
 * they sit on a poker felt; the roulette passes its own ring and height.
 */
export function chipStacks(t: TableSpot, at: StackPlacement = ON_FELT): readonly Chip[] {
  const perStackMax = CHIPS.maxPerSeat / 2;
  const chips: Chip[] = [];
  for (const deg of t.seatAnglesDeg) {
    const base = toward(t, deg, at.distance);
    // Perpendicular to the line from the centre to the seat (Blender angle +90 degrees).
    const side = { x: Math.cos((deg + 90) * DEG), z: -Math.sin((deg + 90) * DEG) };
    for (const [k, offset] of [-CHIPS.spread, CHIPS.spread].entries()) {
      const h = hash(`${t.id}:${deg}:${k}`);
      const count = CHIPS.minPerStack + (h % (perStackMax - CHIPS.minPerStack + 1));
      const colour = CHIPS.colours[(h >>> 8) % CHIPS.colours.length];
      for (let n = 0; n < count; n += 1) {
        chips.push(Object.freeze({
          seat: deg,
          colour,
          x: base.x + side.x * offset,
          y: at.baseY + CHIPS.thickness * (n + 0.5),
          z: base.z + side.z * offset,
        }));
      }
    }
  }
  return Object.freeze(chips);
}

/** The dealer button in front of the first seat, turned a little toward the next one. */
export function dealerButton(t: TableSpot): Placed {
  const at = toward(t, t.seatAnglesDeg[0] + DEALER_BUTTON.turnDeg, DEALER_BUTTON.distance);
  return Object.freeze({ x: at.x, y: FELT.topY + DEALER_BUTTON.thickness / 2, z: at.z });
}
