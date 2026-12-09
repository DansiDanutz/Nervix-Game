/**
 * Smooth NPC head/body turning and sculpted AV2 OpenPlayers Casino floor cast.
 *
 * Pure module (no Three.js import) so shortest-arc yaw smoothing and non-overlapping
 * seat placement are unit-tested directly against openpoker_seats.json.
 */

export interface SalonNpcSpec {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly heroId: "a13_merchant" | "a14_cafe_keeper" | "a15_traveler" | "ref3_artisan";
  readonly spot: readonly [number, number];
  readonly faces: readonly [number, number];
  readonly greetRadius: number;
  readonly lines: readonly string[];
}

/** Wrap an angle delta into [-pi, pi] for shortest-arc turning. */
export function shortestAngleDelta(fromRad: number, toRad: number): number {
  let d = (toRad - fromRad) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Advance `currentYaw` smoothly toward `targetYaw` without snapping or 360-degree wrap spins. */
export function stepNpcYaw(currentYaw: number, targetYaw: number, dtSec: number, rateRadPerSec = 3.2): number {
  const delta = shortestAngleDelta(currentYaw, targetYaw);
  const step = Math.min(Math.abs(delta), Math.max(0, dtSec) * rateRadPerSec);
  return currentYaw + Math.sign(delta) * step;
}

/**
 * Sculpted 14k-tri AV2 characters populating the OpenPlayers Casino floor.
 * Positioned intentionally clear of every player chair in shared/contracts/venues/openpoker_seats.json.
 */
export const SALON_CAST: readonly SalonNpcSpec[] = Object.freeze([
  {
    id: "salon_croupier",
    name: "Croupier",
    role: "Table One Dealer",
    heroId: "a13_merchant",
    // Open 270-degree dealer side of hall_table_1 (center [-3.6, 4.3], chair_radius 1.25)
    spot: [-3.6, 5.85],
    faces: [-3.6, 4.3],
    greetRadius: 3.4,
    lines: [
      "Welcome to Table One — take any open seat and test your hand.",
      "Fresh deck on the felt. Five-seat Hold'em runs all evening.",
      "Press E near a chair whenever you're ready to deal in.",
    ],
  },
  {
    id: "salon_vip_artisan",
    name: "Marco",
    role: "Roulette Regular",
    heroId: "ref3_artisan",
    // Standing clear northeast of hall_table_2 (center [-4.0, 0.7])
    spot: [-1.85, -0.45],
    faces: [-4.0, 0.7],
    greetRadius: 3.2,
    lines: [
      "Red seventeen hit twice before sundown — the wheel has a memory tonight.",
      "Best stone acoustics in Nervix. You can hear the chips from the gallery.",
    ],
  },
  {
    id: "salon_guest_traveler",
    name: "Elena",
    role: "Salon Guest",
    heroId: "a15_traveler",
    // East lounge side, well clear of the staircase and tables
    spot: [3.65, 1.35],
    faces: [0.0, 2.5],
    greetRadius: 3.2,
    lines: [
      "Try pressing N back on Fountain Square — Festival Night transforms the whole plaza.",
      "The hostess at the desk checks your demo chips if you want a seat at the felt.",
    ],
  },
]);
