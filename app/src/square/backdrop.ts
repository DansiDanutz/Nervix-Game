/**
 * Where the painted sky and hills hang around the round square (pictures: blender/scripts/square_backdrop.py).
 * Bearings run clockwise from north (-z), in degrees. No imports: unit-tested with Node type stripping.
 */

/** `colours`: red, green, blue and how solid. */
export interface Surface { positions: number[]; uvs: number[]; colours: number[]; indices: number[] }

const RAD = Math.PI / 180;
export const SKY = Object.freeze({ radius: 380, columns: 72, below: -12 });
const SKY_ROWS = Object.freeze([SKY.below, 0, 10, 20, 30, 40, 50, 60, 70, 80, 90]);

const pointAt = (radius: number, bearing: number, y: number) => [radius * Math.sin(bearing * RAD), y, -radius * Math.cos(bearing * RAD)];

function grid(columns: number, rows: number, first: number, indices: number[]) {
  for (let c = 0; c < columns; c++) for (let r = 0; r < rows; r++) {
    const a = first + c * (rows + 1) + r;
    const b = a + rows + 1;
    indices.push(a, b, a + 1, b, b + 1, a + 1);
  }
}

/** A dome whose picture runs once round and from level to straight up. Under level its lowest row goes on. */
export function skyDome(): Surface {
  const out: Surface = { positions: [], uvs: [], colours: [], indices: [] };
  for (let c = 0; c <= SKY.columns; c++) for (const up of SKY_ROWS) {
    const bearing = (c / SKY.columns) * 360;
    out.positions.push(...pointAt(SKY.radius * Math.cos(up * RAD), bearing, SKY.radius * Math.sin(up * RAD)));
    out.uvs.push(c / SKY.columns, Math.max(up, 0) / 90);
    out.colours.push(1, 1, 1, 1);
  }
  grid(SKY.columns, SKY_ROWS.length - 1, 0, out.indices);
  return out;
}

/** The hills' picture, in pixels of the full size. `ridge`: the highest row any hill reaches, the temple's apart. */
export const PICTURE = Object.freeze({ wide: 2172, tall: 330, ridge: 48, all: 530 });
/** Under the hills the same picture holds the ridge with its pale mountains, for the farthest strips. `from`: its first row in the hills' own count, `at`: in the file.
 * Ten empty rows are left out, or the smaller copies of the picture would draw the row above as a line in the sky. */
const MOUNTAINS = Object.freeze({ from: 58, at: 340, tall: 190 });

/** One strip of hills. `columns`: the part of the picture; `level`: its row at eye height; `ends`: degrees over which it sinks and fades on both sides, 0 where it goes on in its neighbour. */
export interface Strip { columns: readonly [number, number]; mirrored?: boolean; mountains?: boolean; middle: number; perDegree: number; level: number; radius: number; ends: number; tint: readonly [number, number, number] }

type Look = Omit<Strip, "middle" | "mirrored" | "perDegree" | "ends">;
const QUARTER = 90;
/** Four copies, every other one mirrored: each ends in the column its neighbour starts with, so the ring has no ends at all. */
const ring = (look: Look, first: number): Strip[] => [0, 1, 2, 3].map((n) => ({
  ...look, middle: first + n * QUARTER, mirrored: n % 2 === 1, perDegree: (look.columns[1] - look.columns[0]) / QUARTER, ends: 0,
}));
/** Far to near: they are blended in this order. */
export const STRIPS: readonly Strip[] = Object.freeze([
  ...ring({ columns: [330, 1330], mountains: true, level: 205, radius: 290, tint: [0.9, 0.74, 0.86] }, 15),
  ...ring({ columns: [0, 1330], level: 235, radius: 235, tint: [1, 0.84, 0.78] }, 190),
  { columns: [0, 2125], middle: 8, perDegree: 16, level: 240, radius: 210, ends: 34, tint: [1, 0.88, 0.8] },
]);
/** How far a strip sinks at its very end, in degrees. Gently, or the hills look smeared; it has faded out by then. */
const SINK = 5;
const STEP = 2;

const smooth = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
export const spanOf = (s: Strip) => (s.columns[1] - s.columns[0]) / s.perDegree;

/** Degrees the strip has sunk at a bearing, or null where it does not reach. */
export function sinkAt(s: Strip, bearing: number): number | null {
  const half = spanOf(s) / 2;
  const off = Math.abs(((bearing - s.middle + 540) % 360) - 180);
  if (off > half + 1e-9) return null;
  return SINK * (1 - standing(s, half - off));
}

/** 1 where a strip stands in full, 0 at its very end; `inside`: degrees from its nearer end. */
const standing = (s: Strip, inside: number) => (s.ends === 0 ? 1 : smooth(inside / s.ends));
/** How solid a strip is; it is gone a little faster than it sinks. */
export const coverAt = (s: Strip, inside: number) => smooth(standing(s, inside) * 1.4);

export function hillStrips(strips: readonly Strip[] = STRIPS): Surface {
  const out: Surface = { positions: [], uvs: [], colours: [], indices: [] };
  for (const s of strips) {
    const span = spanOf(s);
    const count = Math.ceil(span / STEP);
    const first = out.positions.length / 3;
    const metres = s.radius * RAD; // per degree, so the picture keeps its proportions
    for (let c = 0; c <= count; c++) {
      const share = c / count;
      const bearing = s.middle - span / 2 + share * span;
      const column = s.mirrored ? s.columns[1] - share * (s.columns[1] - s.columns[0]) : s.columns[0] + share * (s.columns[1] - s.columns[0]);
      const inside = Math.min(share, 1 - share) * span;
      const sink = SINK * (1 - standing(s, inside));
      const [top, foot, at] = s.mountains ? [MOUNTAINS.from, MOUNTAINS.from + MOUNTAINS.tall, MOUNTAINS.at] : [0, PICTURE.tall, 0];
      for (const row of [foot, top]) {
        out.positions.push(...pointAt(s.radius, bearing, ((s.level - row) / s.perDegree - sink) * metres));
        out.uvs.push(column / PICTURE.wide, 1 - (row - top + at) / PICTURE.all);
        out.colours.push(...s.tint, coverAt(s, inside));
      }
    }
    grid(count, 1, first, out.indices);
  }
  return out;
}
