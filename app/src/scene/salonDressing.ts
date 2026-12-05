/**
 * Round-4 dressing of the OpenPlayers Casino salon, drawn by the game on top of the Blender hall
 * (pure data and maths: no runtime imports, unit-tested with Node type stripping):
 * - a coffered ceiling: gold ribs on the flat plaster, laid out so each chandelier hangs mid-coffer;
 * - a low brass pendant over each poker table that throws a warm pool onto the felt;
 * - a painted golden-hour view of the city through the west windows and the gallery arches, which
 *   the GLB fills with a flat glow panel.
 *
 * Runtime frame (salon-local): x right, y up, z toward the entrance; Blender y = -z.
 * Dimensions mirror blender/scripts/openpoker_salon.py (_shell) and openpoker_reception.py.
 */

/** Inside faces of the hall's walls: Blender x -7..7 and y -7..9. */
export const HALL = Object.freeze({ minX: -7, maxX: 7, minZ: -9, maxZ: 7 });

/** The plaster ceiling's underside (Blender: 0.4 m slab centred at 7.8). */
export const CEILING = Object.freeze({ y: 7.6, panelColour: "#ead2a6", panelShade: "#c9a676" });

/**
 * Coffer grid. Pitches and anchors follow the chandeliers (x 0 and ±2.6; z -1.2 and 3.4), so every
 * ceiling rose sits in the middle of a coffer. Ribs closer than `edgeMargin` to a wall are dropped
 * in favour of the border rib on that wall.
 */
export const COFFERS = Object.freeze({
  pitchX: 2.6,
  anchorX: 0,
  pitchZ: 2.3,
  anchorZ: -1.2,
  edgeMargin: 0.8,
  ribWidth: 0.16,
  ribDepth: 0.14,
  /** The Blender ceiling rose radius each chandelier hangs from. */
  roseRadius: 0.45,
  colour: "#c99a52",
});

export interface CofferRib {
  /** "x": the rib runs along x at z = at; "z": it runs along z at x = at. */
  readonly axis: "x" | "z";
  readonly at: number;
}

function ribLine(anchor: number, pitch: number, min: number, max: number, margin: number): number[] {
  const first = anchor + pitch / 2 - Math.ceil((anchor + pitch / 2 - min) / pitch) * pitch;
  const inner: number[] = [];
  for (let at = first; at <= max; at += pitch) {
    const rounded = Math.round(at * 1000) / 1000;
    if (rounded > min + margin && rounded < max - margin) inner.push(rounded);
  }
  return [min, ...inner, max];
}

export function cofferRibs(): readonly CofferRib[] {
  const { pitchX, anchorX, pitchZ, anchorZ, edgeMargin } = COFFERS;
  const alongZ = ribLine(anchorX, pitchX, HALL.minX, HALL.maxX, edgeMargin).map((at) => Object.freeze({ axis: "z" as const, at }));
  const alongX = ribLine(anchorZ, pitchZ, HALL.minZ, HALL.maxZ, edgeMargin).map((at) => Object.freeze({ axis: "x" as const, at }));
  return Object.freeze([...alongZ, ...alongX]);
}

/** A brass pendant with a burgundy shade over each poker table; its light is painted on, not a real light. */
export const TABLE_LAMP = Object.freeze({
  shadeBottomY: 2.55,
  shadeHeight: 0.36,
  shadeTopRadius: 0.12,
  shadeBottomRadius: 0.42,
  rodRadius: 0.014,
  /** A standing player (and the camera boom just behind one) passes under this. */
  headClearance: 2.2,
  /** Blender poker_table: felt disc r = TABLE_R - 0.1 at 0.8 m, 12 mm thick. */
  feltRadius: 0.75,
  feltTopY: 0.806,
  feltPoolY: 0.812,
  feltPoolRadius: 0.72,
  feltPoolOpacity: 0.22,
  floorPoolRadius: 1.9,
  floorPoolY: 0.02,
  floorPoolOpacity: 0.12,
  shadeColour: "#4a121b",
  trimColour: "#c99a52",
  glowColour: "#ffd9a0",
  poolColour: "#ffcf8a",
});

export interface TableAt {
  readonly id: string;
  readonly x: number;
  readonly z: number;
}

export interface TableLampSpot {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly shadeBottomY: number;
}

/** One lamp straight over each table centre (seats.ts SEAT_SOURCE.tables, runtime x/z). */
export function tableLamps(tables: readonly TableAt[]): readonly TableLampSpot[] {
  return Object.freeze(tables.map((t) => Object.freeze({ id: t.id, x: t.x, z: t.z, shadeBottomY: TABLE_LAMP.shadeBottomY })));
}

/**
 * The painted view: one panorama, `wideMetres` by `tallMetres`, its bottom at floor level. Every
 * opening shows the stretch of it behind that opening, so the skyline lines up from window to window.
 */
export const VISTA = Object.freeze({
  wideMetres: 48,
  tallMetres: 10,
  horizonY: 2.0,
  /** Where the horizon appears in the gallery arches: seen from upstairs, it sits higher in the world. */
  archHorizonY: 5.0,
  skylineMaxHeight: 1.6,
  /** The gallery arches and the entrance loggias look other ways: each shows its own stretch. */
  archShift: 18,
  loggiaShift: -12,
  pixelsPerMetre: 80,
});

export interface VistaOpening {
  readonly id: string;
  /**
   * "east": a plane on the west wall facing into the hall (+x); "south": on the back wall facing +z;
   * "north": in the entrance wall's upper loggias, facing -z.
   */
  readonly facing: "east" | "south" | "north";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly width: number;
  readonly height: number;
}

/** Window panes sit at x -7.3 with mullions at -7.27; the view goes between them. */
const WINDOW_PLANE_X = -7.285;
/** The arch view panels sit at z -10.25..-10.35, behind the back wall (-9.0..-9.8). */
const ARCH_PLANE_Z = -10.2;
/**
 * The loggia recess panels are 0.1 m boxes centred at z 7.05, so their faces toward the hall are at
 * z 7.0, flush with the wall's inner face: the view hangs just in front of them.
 */
const LOGGIA_PLANE_Z = 6.99;
const OPENING_MARGIN = 0.1;

const windows = [3.5, -0.5, -4.5].map((z, i): VistaOpening => Object.freeze({
  id: `west_window_${i + 1}`, facing: "east", x: WINDOW_PLANE_X, y: 0.9 + 5.0 / 2, z,
  width: 1.6 + 2 * OPENING_MARGIN, height: 5.0 + 2 * OPENING_MARGIN,
}));
const arches = [-4.4, 0, 4.4].map((x, i): VistaOpening => Object.freeze({
  id: `gallery_arch_${i + 1}`, facing: "south", x, y: 4.4 + 3.1 / 2, z: ARCH_PLANE_Z,
  width: 2.2 + 2 * OPENING_MARGIN, height: 3.1 + 2 * OPENING_MARGIN,
}));
const loggias = [-4.6, 0, 4.6].map((x, i): VistaOpening => Object.freeze({
  id: `entrance_loggia_${i + 1}`, facing: "north", x, y: 4.4 + 2.8 / 2, z: LOGGIA_PLANE_Z,
  width: 2.4 + 2 * OPENING_MARGIN, height: 2.8 + 2 * OPENING_MARGIN,
}));
export const VISTA_OPENINGS: readonly VistaOpening[] = Object.freeze([...windows, ...arches, ...loggias]);

export interface VistaWindow {
  readonly offsetU: number;
  readonly offsetV: number;
  readonly repeatU: number;
  readonly repeatV: number;
}

/**
 * The texture window for one opening. Looking out of a west window, right is -z; out of a gallery
 * arch, +x; out of an entrance loggia, -x. The plane's own +u runs the same way, so the view is never
 * mirrored. The upstairs openings (arches, loggias) see the horizon at gallery height.
 */
export function vistaWindow(o: VistaOpening): VistaWindow {
  const along = o.facing === "east" ? -o.z : o.facing === "south" ? o.x + VISTA.archShift : -o.x + VISTA.loggiaShift;
  const left = (along - o.width / 2 + VISTA.wideMetres / 2) / VISTA.wideMetres;
  const lift = o.facing === "east" ? 0 : VISTA.archHorizonY - VISTA.horizonY;
  return Object.freeze({
    offsetU: left - Math.floor(left),
    offsetV: (o.y - o.height / 2 - lift) / VISTA.tallMetres,
    repeatU: o.width / VISTA.wideMetres,
    repeatV: o.height / VISTA.tallMetres,
  });
}

export type SkylineKind = "roof" | "dome" | "cypress" | "tower";

export interface SkylineShape {
  readonly kind: SkylineKind;
  /** Panorama metres from the left edge, and height above the horizon. */
  readonly x: number;
  readonly width: number;
  readonly height: number;
  /** 0 = nearest (darkest), 1 = farthest (palest). */
  readonly depth: number;
}

const SKYLINE_SEED = 0x5eed_ca51;

/** mulberry32: a small fixed PRNG, so the city outside looks the same on every visit. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SKYLINE_SIZES: Readonly<Record<SkylineKind, readonly [w0: number, w1: number, h0: number, h1: number]>> = Object.freeze({
  roof: [0.5, 1.3, 0.18, 0.55],
  dome: [0.5, 0.9, 0.6, 1.05],
  cypress: [0.1, 0.18, 0.55, 1.15],
  tower: [0.18, 0.3, 1.0, 1.6],
});

/** Two bands of rooftops along the horizon, with domes, bell towers and cypresses among them. */
export function skyline(): readonly SkylineShape[] {
  const rand = prng(SKYLINE_SEED);
  const between = (lo: number, hi: number) => lo + (hi - lo) * rand();
  const shapes: SkylineShape[] = [];
  for (const depth of [1, 0]) {
    let x = between(0, 0.4);
    while (x < VISTA.wideMetres - 1.4) {
      const r = rand();
      const kind: SkylineKind = r < 0.62 ? "roof" : r < 0.74 ? "dome" : r < 0.9 ? "cypress" : "tower";
      const [w0, w1, h0, h1] = SKYLINE_SIZES[kind];
      const scale = depth === 1 ? 0.7 : 1;
      const width = between(w0, w1) * scale;
      const height = Math.min(between(h0, h1) * scale, VISTA.skylineMaxHeight);
      shapes.push(Object.freeze({ kind, x, width, height, depth }));
      x += width + between(-0.05, 0.25);
    }
  }
  return Object.freeze(shapes);
}
