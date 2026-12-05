/**
 * Round 4 of the OpenPlayers Casino salon (pure data and maths: no runtime imports, unit-tested with
 * Node type stripping): gilt-framed oil paintings on the bare stone walls, each under a brass picture
 * light, and the roulette wheel's numbers, ball and players' chips. SalonArt.tsx draws them.
 *
 * Runtime frame (salon-local): x right, y up, z toward the entrance; Blender y = -z.
 */

export type PaintingSubject = "stillLife" | "harbour";

/**
 * "entrance": on the entrance wall's inner face (z 7.0), facing the hall (-z). "back": on the back
 * wall under the gallery (z -9.0), facing +z.
 */
export type PaintingWall = "entrance" | "back";

export interface Painting {
  readonly id: string;
  readonly subject: PaintingSubject;
  readonly title: string;
  readonly wall: PaintingWall;
  /** Centre of the canvas. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** The canvas alone; the frame adds FRAME.border all round. */
  readonly width: number;
  readonly height: number;
}

/** The salon's walls and what stands against them (openpoker_salon.py, openpoker_reception.py). */
export const WALLS = Object.freeze({
  entranceFaceZ: 7.0,
  backFaceZ: -9.0,
  /** The gallery floor's underside over the back wall (openpoker_salon.py _gallery: slab 4.0..4.2 m). */
  gallerySoffitY: 4.0,
  /** The grand staircase's side flights run up to the gallery within |x| < 3.4 (openpoker_stair.py LANDING_HALF). */
  stairHalfWidth: 3.4,
  /** The entrance door opening: x -1.3..1.3, arch apex 3.6 m. */
  doorHalfWidth: 1.3,
  /** The upper loggias start here. */
  loggiaSillY: 4.4,
  /** Hall corners along each wall. */
  entranceEndX: 7.0,
  /**
   * Every hall column (openpoker_reception.py COLUMNS, runtime x, z). `r` is the shaft with its
   * gold base: the plinths below stay under the paintings.
   */
  columns: Object.freeze([
    [-2.8, 6.3], [2.8, 6.3], [-6.4, 1.5], [-6.4, -2.5], [4.5, 5.35], [4.5, -1.35], [6.4, -3.6],
  ].map(([x, z]) => Object.freeze({ x, z, r: 0.4 }))),
  /** The gold urns of bougainvillea in the entrance corners: flowers reach about 1.6 m. */
  cornerUrnsX: Object.freeze([-6.3, 6.3]) as readonly number[],
  /** The urn of bougainvillea in the back west corner (runtime x). */
  backUrnX: -6.3,
  urnTopY: 1.6,
});

/** Paintings hang a hand's width off the stone so the frame's back is never inside it. */
const OFF_WALL = 0.04;

export const FRAME = Object.freeze({ border: 0.13, depth: 0.07, lip: 0.03, liner: 0.035 });

export const PAINTINGS: readonly Painting[] = Object.freeze([
  Object.freeze({
    id: "painting_still_life", subject: "stillLife" as const, title: "Still life with a winning hand",
    wall: "entrance" as const, x: -5.65, y: 2.85, z: WALLS.entranceFaceZ - OFF_WALL, width: 1.2, height: 1.6,
  }),
  Object.freeze({
    id: "painting_harbour", subject: "harbour" as const, title: "The harbour at dusk",
    wall: "back" as const, x: -4.55, y: 2.3, z: WALLS.backFaceZ + OFF_WALL, width: 1.7, height: 1.2,
  }),
]);

/** Yaw that turns a plane (normal +z) to face the hall from its wall. */
export function paintingYaw(wall: PaintingWall): number {
  return wall === "entrance" ? Math.PI : 0;
}

/** How far a painting runs along its wall (x), frame included. */
export function alongWall(p: Painting): { readonly from: number; readonly to: number } {
  const half = p.width / 2 + FRAME.border;
  return Object.freeze({ from: p.x - half, to: p.x + half });
}

export interface FrameBar {
  /** Painting-local centre (x right, y up as seen from the hall) and size. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The four gilt bars around the canvas, overlapping at the corners like mitred moulding. */
export function frameBars(p: Pick<Painting, "width" | "height">): readonly FrameBar[] {
  const b = FRAME.border;
  const outerW = p.width + 2 * b;
  const outerH = p.height + 2 * b;
  return Object.freeze([
    Object.freeze({ x: 0, y: (p.height + b) / 2, width: outerW, height: b }),
    Object.freeze({ x: 0, y: -(p.height + b) / 2, width: outerW, height: b }),
    Object.freeze({ x: -(p.width + b) / 2, y: 0, width: b, height: outerH }),
    Object.freeze({ x: (p.width + b) / 2, y: 0, width: b, height: outerH }),
  ]);
}

/** A brass picture light over each frame, and the warm wash it throws down the canvas. */
export const PICTURE_LIGHT = Object.freeze({
  /** Above the frame's top edge. */
  rise: 0.1,
  /** How far the hood reaches out from the wall. */
  reach: 0.22,
  hoodLength: 0.55,
  hoodRadius: 0.045,
  colour: "#ffd9a0",
  washOpacity: 0.28,
});

/** Canvas texture size for a painting: about 360 px a metre, never more than 1024 on a side. */
export function paintingPixels(p: Pick<Painting, "width" | "height">): { readonly w: number; readonly h: number } {
  const perMetre = 360;
  const scale = Math.min(1, 1024 / (Math.max(p.width, p.height) * perMetre));
  return Object.freeze({ w: Math.round(p.width * perMetre * scale), h: Math.round(p.height * perMetre * scale) });
}

// ---- roulette -------------------------------------------------------------------------------

/**
 * The roulette wheel (openpoker_salon.py _roulette_local, s = 0.65 at Blender (-4.9, 4.6)): 37
 * pockets at r 1.2 s, pocket k at Blender angle 2 pi k / 37, green for k = 0, red for odd k, black
 * for even. Pocket tops at 1.10 m; the walnut wheel's top at 1.09; the flat rim ring (r 0.85..1.05)
 * at 1.05.
 */
export const ROULETTE = Object.freeze({
  x: -4.9,
  z: -4.6,
  pocketRadius: 0.78,
  pocketTopY: 1.1,
  wheelTopY: 1.09,
  /** The painted number ring, just inside the pockets and outside the gold spindle cup. */
  numbersInner: 0.52,
  numbersOuter: 0.73,
  ballRadius: 0.013,
  /** The last winning number: the ball rests in its pocket. */
  ballNumber: 17,
  rimTopY: 1.05,
  chipDistance: 0.95,
  /** The four stools (openpoker_salon.py stool_positions), Blender angles. */
  stoolAnglesDeg: Object.freeze([45, 135, 225, 315]) as readonly number[],
});

/**
 * The single-zero wheel's number sequence, starting at zero; pocket k shows WHEEL_ORDER[k]. A real
 * wheel runs this sequence clockwise; the Blender pockets count counter-clockwise, and their fixed
 * colours (odd k red) only line up with the sequence that way round, so this wheel is its mirror.
 */
export const WHEEL_ORDER: readonly number[] = Object.freeze([
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
  5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
]);

export const RED_NUMBERS: ReadonlySet<number> = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export type PocketColour = "green" | "red" | "black";

/** The colour of a number by the rules of the game. */
export function numberColour(n: number): PocketColour {
  return n === 0 ? "green" : RED_NUMBERS.has(n) ? "red" : "black";
}

/** The colour the Blender wheel paints pocket k. */
export function pocketColour(k: number): PocketColour {
  return k === 0 ? "green" : k % 2 === 1 ? "red" : "black";
}

/** Blender angle (radians, counter-clockwise from +x seen from above) of pocket k. */
export function pocketAngle(k: number): number {
  return (2 * Math.PI * k) / WHEEL_ORDER.length;
}

/** The ball, resting on the pocket of ROULETTE.ballNumber. */
export function rouletteBall(): { readonly x: number; readonly y: number; readonly z: number } {
  const k = WHEEL_ORDER.indexOf(ROULETTE.ballNumber);
  const a = pocketAngle(k);
  return Object.freeze({
    x: ROULETTE.x + ROULETTE.pocketRadius * Math.cos(a),
    y: ROULETTE.pocketTopY + ROULETTE.ballRadius,
    z: ROULETTE.z - ROULETTE.pocketRadius * Math.sin(a),
  });
}
