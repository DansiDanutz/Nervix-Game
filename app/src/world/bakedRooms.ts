/**
 * Rooms built and lit in Blender for one house, instead of the shared K2 room (InteriorRoom).
 * Frame as in InteriorRoom: x to the right of someone coming in, the entrance at +z, metres.
 * Furniture boxes come from the room's script (blender/scripts/room_library.py). Pure and frozen.
 */
import type { Box } from "../player/cameraRig";
import type { InteriorTemplate, K2Slot, Vec3 } from "./interiorTemplate";

export interface BakedRoom {
  readonly id: string;
  /** Files under public/kits/rooms/. */
  readonly glb: string;
  readonly light: string;
  readonly reflection: string;
  /** Baked light = texel x this. */
  readonly lightScale: number;
  readonly bounds: Box;
  readonly obstacles: readonly Box[];
  /** Towards the main light, for the soft shadow under figures. */
  readonly sun: Vec3;
  /** The wall screen that shows the merchant's name: centre, width and height. */
  readonly screen: { readonly centre: Vec3; readonly size: readonly [number, number]; readonly line: string };
  readonly template: Pick<InteriorTemplate, "npcStation" | "displaySlots">;
}

const box = (minX: number, maxX: number, minZ: number, maxZ: number): Box => Object.freeze({ minX, maxX, minZ, maxZ });
const slot = (index: number, x: number): K2Slot =>
  Object.freeze({ node: `slot_${index}`, index, position: Object.freeze([x, 1.02, -2.5]) as Vec3, surface: "table", maxExtent: Object.freeze([0.3, 0.4, 0.26]) as Vec3 });

const LIBRARY: BakedRoom = Object.freeze({
  id: "library",
  glb: "library.glb",
  light: "library_light.webp",
  reflection: "library_reflection.jpg",
  lightScale: 6,
  bounds: box(-4.35, 4.75, -4.3, 4.3),
  obstacles: Object.freeze([
    box(-2.3, 2.3, -3.24, -2.26), // the desk
    box(-3.35, -2.55, -4.3, -3.45), box(2.55, 3.35, -4.3, -3.45), // planters beside the screen
    box(-4.35, -3.3, 3.35, 4.3), // the planter by the door
    box(2.95, 4.0, 1.05, 2.05), // the armchair
    box(3.65, 4.75, 2.55, 3.35), // the reading table
  ]),
  sun: Object.freeze([0.5, 0.82, 0.12]) as Vec3,
  screen: Object.freeze({ centre: Object.freeze([0, 2.45, -4.455]) as Vec3, size: Object.freeze([3.7, 2] as const), line: "Check the link" }),
  template: Object.freeze({
    npcStation: Object.freeze({ position: Object.freeze([0, 0, -3.72]) as Vec3, facing: Object.freeze([0, 0, 1]) as Vec3 }),
    displaySlots: Object.freeze([slot(1, -0.85), slot(2, -0.15), slot(3, 0.65), slot(4, 1.25)]),
  }),
});

/** Our own products only: any other merchant gets the shared room. */
const ROOM_OF_PROPERTY: Readonly<Record<string, BakedRoom>> = Object.freeze({ prop_fakereal: LIBRARY });

export function bakedRoomFor(propertyId: string | null | undefined): BakedRoom | null {
  return propertyId && Object.hasOwn(ROOM_OF_PROPERTY, propertyId) ? ROOM_OF_PROPERTY[propertyId] : null;
}

export const BAKED_ROOMS: readonly BakedRoom[] = Object.freeze([LIBRARY]);

const EXIT_REACH = 2.2;
const FRONT_EXIT = Object.freeze({ x: 0, z: 4.3 });
const BACK_EXIT = Object.freeze({ x: 0, z: -4.0 });

/** Every house has the front exit; the shared room also has one at the back, where a baked room may have furniture. */
export function atHouseExit(propertyId: string, x: number, z: number): boolean {
  const exits = bakedRoomFor(propertyId) ? [FRONT_EXIT] : [FRONT_EXIT, BACK_EXIT];
  return exits.some((e) => Math.hypot(e.x - x, e.z - z) < EXIT_REACH);
}
