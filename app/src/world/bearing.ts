/**
 * Compass words for the guide (W1): where a place lies from where the player stands. The district
 * frame has north at -z and east at +x (the casino is north of the fountain, the café south, the
 * arrival street east). Pure (node --test).
 */
const WINDS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"] as const;
export type Wind = (typeof WINDS)[number];

/** Closer than this the place is "here": a bearing to something underfoot means nothing. */
export const HERE_M = 3;
const ROUND_TO_M = 5;

/** The eight-wind direction of the offset (dx east, dz south). */
export function wind(dx: number, dz: number): Wind {
  const turns = Math.atan2(dx, -dz) / (2 * Math.PI);
  return WINDS[((Math.round(turns * WINDS.length) % WINDS.length) + WINDS.length) % WINDS.length];
}

/** "here", or a rounded distance and a wind: "25 m south-west". */
export function whereFrom(distance: number, dx: number, dz: number): string {
  if (distance < HERE_M) return "here";
  const rounded = distance < ROUND_TO_M ? Math.round(distance) : Math.round(distance / ROUND_TO_M) * ROUND_TO_M;
  return `${rounded} m ${wind(dx, dz)}`;
}
