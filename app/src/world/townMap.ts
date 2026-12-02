/**
 * The town map: what the Map panel (ui/TownMapPanel.tsx) draws for the square the player is in.
 * Everything comes from data the client already holds: the plaza's bounds, obstacles and fountain
 * from the slice layout (scene/slice.ts), the landmarks as the guide places them
 * (world/landmarks.ts), the open doors of the house directory and the quest's next place. Nothing
 * here knows a merchant's name; door labels are passed in.
 *
 * The map uses the compass strip's frame (world/compass.ts): north is -z and is drawn at the top,
 * east is +x and is drawn to the right, and a heading is degrees clockwise from north.
 * Pure (node --test): types only are imported.
 */
import type { PlayerPose } from "../player/poseStore";
import type { Marker } from "../scene/marker";
import type { Landmark } from "./landmarks";

/** The drawing's width in its own units (the SVG viewBox); the panel scales it to the column. */
export const MAP_WIDTH = 320;
/** Clear margin around the ground, so a mark on its edge is drawn whole. */
export const MAP_PAD = 10;

const FULL_TURN_DEG = 360;
const DEG_PER_RAD = 180 / Math.PI;
/** Hundredths of a degree, as the compass strip rounds a heading. */
const ROUND = 100;

export type Bounds = Readonly<{ minX: number; maxX: number; minZ: number; maxZ: number }>;
export type MapPoint = Readonly<{ x: number; y: number }>;
export type MapRect = Readonly<{ x: number; y: number; width: number; height: number }>;

/** The part of the plaza layout the map reads (scene/slice.ts PlazaLayout). */
export interface MapPlaza {
  readonly bounds: Bounds;
  readonly obstacles: readonly Bounds[];
  readonly fountain: Readonly<{ x: number; z: number; radius: number }>;
}

/** A door as the house directory gives it (scene/HouseDoors.tsx HouseDoor): the label is the merchant's own. */
export interface MapDoorInput {
  readonly id: string;
  readonly label: string;
  readonly position: readonly [number, number, number];
}

/** How district metres become map units. */
export type Projection = Readonly<{ bounds: Bounds; scale: number; width: number; height: number; pad: number }>;

/** Fits the bounds to the width with one scale for both axes; null when there is nothing to draw. */
export function fitProjection(bounds: Bounds, width: number = MAP_WIDTH, pad: number = MAP_PAD): Projection | null {
  const spanX = bounds.maxX - bounds.minX;
  const spanZ = bounds.maxZ - bounds.minZ;
  const inner = width - 2 * pad;
  if (![spanX, spanZ, inner].every((n) => Number.isFinite(n) && n > 0)) return null;
  const scale = inner / spanX;
  return Object.freeze({ bounds, scale, width, height: spanZ * scale + 2 * pad, pad });
}

/** A ground point (district x, z) on the map: east to the right, north up. */
export function project(p: Projection, x: number, z: number): MapPoint {
  return { x: p.pad + (x - p.bounds.minX) * p.scale, y: p.pad + (z - p.bounds.minZ) * p.scale };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);
const within = (b: Bounds, x: number, z: number) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;

/** A ground point pinned to the ground's edge when it lies off it. */
function projectInside(p: Projection, x: number, z: number): MapPoint {
  return project(p, clamp(x, p.bounds.minX, p.bounds.maxX), clamp(z, p.bounds.minZ, p.bounds.maxZ));
}

/** A ground box on the map, clipped to the ground; null when none of it is on the ground. */
export function projectBox(p: Projection, box: Bounds): MapRect | null {
  const b = p.bounds;
  const [minX, maxX] = [Math.max(box.minX, b.minX), Math.min(box.maxX, b.maxX)];
  const [minZ, maxZ] = [Math.max(box.minZ, b.minZ), Math.min(box.maxZ, b.maxZ)];
  if (!(maxX > minX && maxZ > minZ)) return null;
  const at = project(p, minX, minZ);
  return Object.freeze({ x: at.x, y: at.y, width: (maxX - minX) * p.scale, height: (maxZ - minZ) * p.scale });
}

/** The compass heading of a look yaw in radians (compass.ts headingFromYaw; the tests hold the two together). */
export function headingOf(yaw: number): number {
  const deg = Math.round(-yaw * DEG_PER_RAD * ROUND) / ROUND;
  return ((deg % FULL_TURN_DEG) + FULL_TURN_DEG) % FULL_TURN_DEG;
}

/** Where the "you are here" dot goes and the way its wedge points; `inside` is false when the pose is off the ground. */
export type PlayerMark = Readonly<{ x: number; y: number; heading: number; inside: boolean }>;

export function playerMark(p: Projection, pose: PlayerPose): PlayerMark {
  const at = projectInside(p, pose.x, pose.z);
  return Object.freeze({ x: at.x, y: at.y, heading: headingOf(pose.yaw), inside: within(p.bounds, pose.x, pose.z) });
}

export type MapLandmark = Readonly<{
  id: string;
  /** Its number on the map and in the list beside it, from 1 in guide order. */
  number: number;
  name: string;
  /** The landmark's one line: what to look for. */
  hint: string;
  x: number;
  y: number;
  /** The quest's next place. */
  destination: boolean;
  /** The next stop of the walking tour under way. */
  tourStop: boolean;
}>;

export type MapDoor = Readonly<{ id: string; label: string; x: number; y: number }>;

export interface TownMapInput {
  /** Null while the layout has not loaded or carries no arrival square. */
  readonly plaza: MapPlaza | null;
  readonly landmarks: readonly Landmark[];
  /** The landmarks as placed (landmarks.ts landmarkMarkers); one with no marker is not measured yet. */
  readonly markers: readonly Marker[];
  readonly doors: readonly MapDoorInput[];
  /** The landmark the quest wants next (questFlow.questDestination), or null. */
  readonly destination: string | null;
  /** Where the town guide stands while the figure is in the scene (guideFinder.ts guideSpot), or null. */
  readonly guide?: Readonly<{ x: number; z: number }> | null;
  /** The next stop of the walking tour under way (walkingTours.nextStopOf), or null. */
  readonly tourStop?: string | null;
  readonly width?: number;
  readonly pad?: number;
}

export type TownMapView = Readonly<{
  projection: Projection;
  width: number;
  height: number;
  ground: MapRect;
  obstacles: readonly MapRect[];
  fountain: Readonly<{ x: number; y: number; r: number }>;
  landmarks: readonly MapLandmark[];
  doors: readonly MapDoor[];
  /** The quest's next place when it is on the map, or null. */
  destination: MapLandmark | null;
  /** Where the town guide's mark goes, or null when the guide is not in the scene. */
  guide: MapPoint | null;
  /** The walking tour's next stop when it is on the map, or null. */
  tourStop: MapLandmark | null;
  /** The drawing in words, for its <desc>. */
  description: string;
}>;

function landmarksOn(p: Projection, input: TownMapInput): readonly MapLandmark[] {
  const placed = input.landmarks.flatMap((l) => {
    const marker = input.markers.find((m) => m.id === l.id);
    return marker ? [{ landmark: l, marker }] : [];
  });
  return Object.freeze(placed.map(({ landmark, marker }, i) => {
    const at = projectInside(p, marker.position[0], marker.position[2]);
    return Object.freeze({ id: landmark.id, number: i + 1, name: landmark.name, hint: landmark.hint, x: at.x, y: at.y, destination: input.destination === landmark.id, tourStop: input.tourStop === landmark.id });
  }));
}

function doorsOn(p: Projection, doors: readonly MapDoorInput[]): readonly MapDoor[] {
  return Object.freeze(doors.map((d) => {
    const at = projectInside(p, d.position[0], d.position[2]);
    return Object.freeze({ id: d.id, label: d.label, x: at.x, y: at.y });
  }));
}

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function describe(landmarks: number, doors: number, guide: boolean): string {
  return (
    `North is at the top. ${counted(landmarks, "landmark is", "landmarks are")} numbered and ` +
    `${counted(doors, "open door is", "open doors are")} marked; your position is the dot with a wedge showing where you face.` +
    (guide ? " The town guide is the square marked G." : "")
  );
}

/** The guide's mark, pinned to the ground's edge like a landmark; null with no guide or a spot that is not a place. */
function guideOn(p: Projection, guide: TownMapInput["guide"]): MapPoint | null {
  if (!guide || !Number.isFinite(guide.x) || !Number.isFinite(guide.z)) return null;
  return Object.freeze(projectInside(p, guide.x, guide.z));
}

/** Everything the map draws apart from the player: ground, obstacles, fountain, landmarks, doors and the quest's place. */
export function townMapView(input: TownMapInput): TownMapView | null {
  if (!input.plaza) return null;
  const p = fitProjection(input.plaza.bounds, input.width, input.pad);
  if (!p) return null;
  const { fountain } = input.plaza;
  const landmarks = landmarksOn(p, input);
  const doors = doorsOn(p, input.doors);
  const obstacles = input.plaza.obstacles.flatMap((o) => projectBox(p, o) ?? []);
  const guide = guideOn(p, input.guide);
  return Object.freeze({
    projection: p,
    width: p.width,
    height: p.height,
    ground: projectBox(p, p.bounds)!,
    obstacles: Object.freeze(obstacles),
    fountain: Object.freeze({ ...project(p, fountain.x, fountain.z), r: fountain.radius * p.scale }),
    landmarks,
    doors,
    destination: landmarks.find((l) => l.destination) ?? null,
    guide,
    tourStop: landmarks.find((l) => l.tourStop) ?? null,
    description: describe(landmarks.length, doors.length, guide !== null),
  });
}

/** Whether the map is open: toggled by M (input/useShellKeys.ts) and its menu entry, read by the panel. */
export interface OpenStore {
  get: () => boolean;
  set: (next: boolean) => void;
  toggle: () => void;
  subscribe: (listener: () => void) => () => void;
}

export function createOpenStore(): OpenStore {
  let open = false;
  let listeners: ReadonlyArray<() => void> = [];
  const set = (next: boolean) => {
    if (next === open) return;
    open = next;
    listeners.forEach((l) => l());
  };
  return Object.freeze({
    get: () => open,
    set,
    toggle: () => set(!open),
    subscribe: (listener: () => void) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
  });
}

/** The running client's map: closed until the player opens it, so nothing of it is on the first frame. */
export const townMapOpen = createOpenStore();
