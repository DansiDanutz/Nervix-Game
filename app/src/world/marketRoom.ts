/**
 * The Market Corner on the arrival street: a big screen of free market notes and the seats that
 * face it. MARKET_ROOM_SOURCE is a TypeScript copy of shared/contracts/market-room.json
 * (marketRoom.test.ts checks drift); the contract's own test proves the spot is clear of every
 * collider, the town guide, the walkers, the plaques and the arrival camera's view.
 *
 * Also the limits the client holds GET /market to (net/api/market.ts), the disclaimer every view
 * shows, and the seat rules: which seat is in reach, which are taken, and where the screen answers
 * a click. No runtime imports: unit-tested with Node type stripping.
 */

export interface MarketSeat {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  /** The sitter's look yaw: forward is (-sin yaw, -cos yaw), toward the screen. */
  readonly yaw: number;
}

export interface MarketScreenSpot {
  /** The centre of the face, runtime metres. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** rotation.y of the face: its outward normal is (sin yaw, cos yaw). */
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
}

export interface MarketLimits {
  readonly text: Readonly<
    Record<
      | "headline" | "summary" | "zmarty" | "thesis" | "invalidation" | "risks" | "reason" | "watch" | "symbol"
      | "regime" | "timeframe" | "source" | "fear_greed_label" | "outcome_status",
      number
    >
  >;
  readonly lists: Readonly<Record<"setups" | "avoid" | "watch" | "sources" | "earlier", number>>;
  readonly symbol: RegExp;
  readonly directions: readonly string[];
  readonly coins: readonly string[];
  readonly scoreRange: readonly [number, number];
}

export interface MarketRoom {
  readonly seats: readonly MarketSeat[];
  readonly screen: MarketScreenSpot;
  readonly seatReach: number;
  readonly screenReach: number;
  readonly limits: MarketLimits;
  readonly disclaimer: string;
  readonly source: string;
  readonly refreshHours: number;
  readonly tipsScheduleHours: number;
}

export interface Positioned {
  readonly x: number;
  readonly z: number;
}

export const MARKET_ROOM_SOURCE = {
  contract: "market-room",
  version: 1,
  frozen: true,
  note: "The Market Corner: an open-air corner of the arrival street where players sit facing a big screen of free market notes (SemeOS tips, Fear & Greed, BTC, ETH and SOL). The server serves the notes at GET /market and enforces every limit here; the client renders them as text only and trusts nothing either (app/src/world/marketRoom.ts is the client's pinned copy). Limits are maximum lengths in characters after control characters are stripped and whitespace collapsed, and maximum list lengths. Runtime frame as in districts/: x east, z south (runtime = (bx, bz, -by)), metres. The screen's yaw is atan2(outward_x, outward_z) of its outward normal, the district spec's convention. A seat's yaw is the sitter's look yaw, as in venues/openpoker_seats.json and the spawn: forward is (-sin yaw, -cos yaw). seat_reach_m is how close a player must stand to take a seat; screen_reach_m is how close to the screen's anchor a click on the screen opens the notes. The corner is drawn in code, provisionally, behind the arrival camera (districts/market-room.test.mjs). Change anything in a new version.",
  district: "nervix_city_district_01",
  route: "/market",
  source: "SemeOS Trading Commander",
  refresh_hours: 4,
  tips_schedule_hours: 12,
  limits: {
    text: {
      headline: 160, summary: 600, zmarty: 600, thesis: 600, invalidation: 600, risks: 600, reason: 200, watch: 200, symbol: 12,
      regime: 40, timeframe: 20, source: 80, fear_greed_label: 40, outcome_status: 40,
    },
    lists: { setups: 6, avoid: 6, watch: 6, sources: 8, earlier: 3 },
    symbol_pattern: "^[A-Z0-9]{1,12}$",
    directions: ["LONG", "SHORT", "WAIT"],
    coins: ["BTC", "ETH", "SOL"],
    score_range: [0, 100],
  },
  disclaimer: "Free market notes for learning, written by SemeOS. Not financial advice: trading with leverage can lose more than you put in. Do your own research.",
  corner: {
    screen: { anchor: [32.45, 2.0, -2.6], outward: [0, 1], yaw: 0, width: 2.4, height: 1.5 },
    seats: [
      { id: "market-seat-1", position: [30.62, 1.62], yaw: -0.409174 },
      { id: "market-seat-2", position: [31.55, 1.92], yaw: -0.196544 },
      { id: "market-seat-3", position: [32.48, 2.0], yaw: 0.006522 },
      { id: "market-seat-4", position: [33.4, 1.9], yaw: 0.208056 },
    ],
    seat_reach_m: 1.3,
    screen_reach_m: 8.0,
  },
};

/** Another player standing this close to a seat sits on it (as at the casino tables, world/seats.ts). */
export const MARKET_OCCUPIED_RADIUS = 0.4;

function fail(what: string): never {
  throw new Error(`market-room.json: ${what}`);
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nums = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every(isNum);
const positive = (v: unknown): v is number => isNum(v) && v > 0;

function parseSeat(raw: unknown): MarketSeat {
  if (!isObj(raw) || typeof raw.id !== "string" || !nums(raw.position, 2) || !isNum(raw.yaw)) fail("each seat needs an id, a [x, z] position and a yaw");
  const [x, z] = raw.position as number[];
  return Object.freeze({ id: raw.id, x, z, yaw: raw.yaw as number });
}

function parseScreen(raw: unknown): MarketScreenSpot {
  if (!isObj(raw) || !nums(raw.anchor, 3) || !isNum(raw.yaw) || !positive(raw.width) || !positive(raw.height)) fail("the screen needs an anchor, a yaw and a positive size");
  const [x, y, z] = raw.anchor as number[];
  return Object.freeze({ x, y, z, yaw: raw.yaw as number, width: raw.width as number, height: raw.height as number });
}

function parseLimits(raw: unknown): MarketLimits {
  if (!isObj(raw) || !isObj(raw.text) || !isObj(raw.lists) || typeof raw.symbol_pattern !== "string") fail("limits need text, lists and a symbol pattern");
  const counts = (o: Record<string, unknown>) => {
    if (!Object.values(o).every((n) => Number.isInteger(n) && (n as number) > 0)) fail("every limit is a positive integer");
    return Object.freeze({ ...o }) as never;
  };
  const strings = (v: unknown) => (Array.isArray(v) && v.every((s) => typeof s === "string") ? Object.freeze([...v] as string[]) : fail("directions and coins are lists of strings"));
  const range = nums(raw.score_range, 2) ? (raw.score_range as number[]) : fail("score_range is [min, max]");
  return Object.freeze({
    text: counts(raw.text),
    lists: counts(raw.lists),
    symbol: new RegExp(raw.symbol_pattern, "u"),
    directions: strings(raw.directions),
    coins: strings(raw.coins),
    scoreRange: Object.freeze([range[0], range[1]] as const),
  });
}

export function parseMarketRoom(raw: unknown): MarketRoom {
  if (!isObj(raw) || raw.version !== 1) fail("version must be 1");
  const corner = isObj(raw.corner) ? raw.corner : fail("corner missing");
  if (!Array.isArray(corner.seats) || corner.seats.length === 0) fail("seats must be a non-empty list");
  if (!positive(corner.seat_reach_m) || !positive(corner.screen_reach_m)) fail("reaches must be positive");
  if (typeof raw.disclaimer !== "string" || typeof raw.source !== "string") fail("disclaimer and source are text");
  if (!positive(raw.refresh_hours) || !positive(raw.tips_schedule_hours)) fail("refresh hours must be positive");
  return Object.freeze({
    seats: Object.freeze(corner.seats.map(parseSeat)),
    screen: parseScreen(corner.screen),
    seatReach: corner.seat_reach_m as number,
    screenReach: corner.screen_reach_m as number,
    limits: parseLimits(raw.limits),
    disclaimer: raw.disclaimer,
    source: raw.source,
    refreshHours: raw.refresh_hours as number,
    tipsScheduleHours: raw.tips_schedule_hours as number,
  });
}

export const MARKET_ROOM: MarketRoom = parseMarketRoom(MARKET_ROOM_SOURCE);

/** The closest free seat within reach of (x, z), or null. */
export function nearestFreeMarketSeat(room: MarketRoom, x: number, z: number, occupied: ReadonlySet<string>): MarketSeat | null {
  let best: MarketSeat | null = null;
  let bestDist = room.seatReach;
  for (const s of room.seats) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d <= bestDist && !occupied.has(s.id)) {
      best = s;
      bestDist = d;
    }
  }
  return best;
}

/** Seats another player is sitting on (standing within MARKET_OCCUPIED_RADIUS). */
export function occupiedMarketSeats(room: MarketRoom, players: readonly Positioned[]): ReadonlySet<string> {
  const taken = room.seats.filter((s) => players.some((p) => Math.hypot(p.x - s.x, p.z - s.z) <= MARKET_OCCUPIED_RADIUS));
  return new Set(taken.map((s) => s.id));
}

/** A click on the screen opens the notes from here (every seat is in reach; the spawn is not). */
export function screenInReach(room: MarketRoom, x: number, z: number): boolean {
  return Math.hypot(room.screen.x - x, room.screen.z - z) <= room.screenReach;
}

interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A third-person camera for a player at `at` looking along `yaw` (player/cameraRig.ts thirdPersonFrame, passed in). */
export type FrameAt = (at: Positioned, yaw: number) => { readonly camera: Point3; readonly target: Point3 };

/** How far right of the camera's centre line `point` is, in radians (negative: to the left). */
export function bearingInFrame(frame: ReturnType<FrameAt>, point: Positioned): number {
  const fx = frame.target.x - frame.camera.x;
  const fz = frame.target.z - frame.camera.z;
  const length = Math.hypot(fx, fz);
  const [ux, uz] = [fx / length, fz / length];
  const rx = point.x - frame.camera.x;
  const rz = point.z - frame.camera.z;
  // Screen-right is forward turned a quarter to the right: (-forward.z, forward.x).
  return Math.atan2(rx * -uz + rz * ux, rx * ux + rz * uz);
}

/** Turning the look also swings the camera round the player, so the turn is found in a few passes. */
const CENTRE_STEPS = 24;
const CENTRED_RAD = 1e-7;

/**
 * The look yaw for a player seated at `seat`: the over-the-shoulder camera puts the screen in the
 * middle of the view, so a phone held upright shows all of it. The figure itself still faces the
 * screen (seat.yaw); only the camera turns, by what the shoulder offset costs (under 20 degrees).
 */
export function seatedLookYaw(seat: MarketSeat, screen: Positioned, frameAt: FrameAt): number {
  let yaw = seat.yaw;
  for (let i = 0; i < CENTRE_STEPS; i++) {
    const off = bearingInFrame(frameAt(seat, yaw), screen);
    if (!Number.isFinite(off)) return seat.yaw;
    if (Math.abs(off) < CENTRED_RAD) break;
    yaw -= off;
  }
  return yaw;
}
