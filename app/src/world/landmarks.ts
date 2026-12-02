/**
 * Landmarks of District 01 (W1): the places worth walking to, each with a name, a one-line hint
 * for the guide and a short story. They replace the points of interest that came from the root
 * manifest retired with CityScene (E1), which left the guide empty and the Lost Seals unreachable.
 *
 * A landmark has no coordinates of its own. Its footprint comes from the Blender export at run
 * time: from the slice layout (spawn, fountain, the plaza merchant door) or from the bounding box
 * of named objects in the arrival GLB (scene/useLandmarkFootprints.ts). Nothing here can drift
 * from the scene. Pure (node --test): no three, no React.
 */
import type { Marker } from "../scene/marker";

/** A ground rectangle in the district frame (runtime x, z). */
export type Footprint = Readonly<{ minX: number; maxX: number; minZ: number; maxZ: number }>;

/** The seals of the Lost Seals quest (server/src/quests.mjs `QUEST.seals`). */
export type SealId = "seal-court" | "seal-cafe" | "seal-venue";

export type LandmarkSource =
  | Readonly<{ kind: "spawn" }>
  | Readonly<{ kind: "fountain" }>
  | Readonly<{ kind: "merchant-door" }>
  /** The union of these objects' bounding boxes in the arrival GLB. */
  | Readonly<{ kind: "objects"; names: readonly string[] }>;

export interface Landmark {
  readonly id: string;
  readonly name: string;
  /** One line for the guide list: what to look for. */
  readonly hint: string;
  /** What the city guide tells you about it. */
  readonly story: string;
  /** What the guide adds once all three seals are back: the part kept for those who earned it. */
  readonly epilogue: string;
  readonly source: LandmarkSource;
  /** The seal recovered here, and what the guide says when it is. */
  readonly seal?: Readonly<{ id: SealId; name: string; recovered: string }>;
}

const landmark = (l: Landmark): Landmark => Object.freeze({ ...l, source: Object.freeze(l.source), seal: l.seal && Object.freeze(l.seal) });

export const LANDMARKS: readonly Landmark[] = Object.freeze([
  landmark({
    id: "compass-rose",
    name: "The Compass Rose",
    hint: "The eight-pointed star set into the paving where every traveller arrives.",
    story:
      "Every visit to the district begins on this star. The street runs west from here to the fountain, " +
      "with the casino's rose-coloured domes on your right and a merchant's house on your left. The masons " +
      "who laid the paving say the long point of the star aims at the fountain, so that nobody who arrives " +
      "after dark has to ask the way. Stand on it and turn slowly: almost everything in District 01 can be " +
      "seen from this one spot.",
    epilogue:
      "With the seals returned, the masons have re-cut the star's worn points. They say the rose was laid the " +
      "year the district took its first merchant, and that its shortest point aims at the house where the first " +
      "deed was signed. Nobody agrees which house that is, and every merchant on the street will tell you it is theirs.",
    source: { kind: "spawn" },
  }),
  landmark({
    id: "fountain",
    name: "The Fountain",
    hint: "Three stone tiers of running water at the middle of Fountain Square.",
    story:
      "The square is named for it and every street is measured from it. Water climbs the central column, " +
      "spills over three tiers and gathers in the wide basin, where the olive trees and the stone urns " +
      "stand around the rim. Merchants agree to meet here because it cannot be missed, and travellers " +
      "sit on the benches beside it to decide which door to try first. When the district is quiet the " +
      "fountain is the only sound in it.",
    epilogue:
      "The three seals were once kept in a niche under the fountain's lowest tier, where anyone could see them " +
      "and nobody could carry one off unnoticed. The niche is still there, on the side that faces the café. Now " +
      "that the seals are back, the district is deciding whether to trust it again.",
    source: { kind: "fountain" },
  }),
  landmark({
    id: "cafe",
    name: "The Café",
    hint: "A teal awning over a terrace on the south side of the square, under a pergola of vines.",
    story:
      "The café keeps the south side of the square. Its terrace sits under a teal awning and a pergola " +
      "thick with vines, with planters along the edge and a lantern over the door that is lit before the " +
      "others. Nobody is hurried here. It is where a deal made at the fountain is talked over a second " +
      "time, and where a newcomer can watch the whole square without being in anyone's way. The door " +
      "behind the terrace leads to the counter.",
    epilogue:
      "The Seal of the Open Table was the café's by right. Its first keeper fed the masons who built the square " +
      "and asked for nothing but a place on it. The seal is the reason the terrace has never had a gate to " +
      "close, and why the table by the pergola is kept for whoever arrived last.",
    source: { kind: "objects", names: ["cafe_terrace"] },
    seal: {
      id: "seal-cafe",
      name: "The Seal of the Open Table",
      recovered:
        "Tucked under the awning's valance, where the café keeper swears it has hung for years: the Seal of " +
        "the Open Table, given to the house that never turned a traveller away.",
    },
  }),
  landmark({
    id: "casino",
    name: "The Casino Steps",
    hint: "Red carpet, stone urns and tall doors under the rose domes on the north side.",
    story:
      "OpenPoker is the district's own house, the one building here that belongs to the platform rather " +
      "than to a merchant. Its doors stand at the top of a short flight of steps on the north side of the " +
      "square, under ribbed domes the colour of dried roses, with banners over the portal and bougainvillea " +
      "along the front. There are two ways in, and both lead to the Grand Salon and its reception. Nothing " +
      "is wagered in this world; the tables are a place to sit down together.",
    epilogue:
      "The Seal of the Evening was struck for the lamplighters, who gathered on these steps at dusk before the " +
      "lamps had keepers of their own. The house behind them was built later and took its hours from theirs. " +
      "When the lanterns over the portal are lit before any others, that is why.",
    source: { kind: "objects", names: ["casino_perron_W"] },
    seal: {
      id: "seal-venue",
      name: "The Seal of the Evening",
      recovered:
        "Set into the cheek of the steps, worn smooth by a great many hands: the Seal of the Evening, " +
        "which the district lit its lamps by.",
    },
  }),
  landmark({
    id: "arcade",
    name: "The Merchants' Arcade",
    hint: "A long row of arches with hanging lanterns and shop awnings, west of the café.",
    story:
      "West of the café the south side of the street becomes one long arcade. Shop fronts sit back under " +
      "the arches, each with its own awning, and lanterns hang from the vaults between garlands and flower " +
      "boxes. This is the Merchant Quarter: the plots along it are where verified merchants open their " +
      "houses, and a doorway that is dark today may carry a signboard tomorrow. Walk its whole length " +
      "once. The goods stacked outside change the further you go.",
    epilogue:
      "The Seal of Fair Measure hung in the arcade so that any buyer could ask for a scale to be checked against " +
      "it, and any merchant could ask the same of a rival. The quarter's rule comes from it: a house has one " +
      "verified owner, and that owner answers for everything on its shelves.",
    source: { kind: "objects", names: ["arcade_arches"] },
    seal: {
      id: "seal-court",
      name: "The Seal of Fair Measure",
      recovered:
        "Pressed into the keystone of an arch, at the height of a merchant's raised hand: the Seal of Fair " +
        "Measure, by which every scale in the quarter was once checked.",
    },
  }),
  landmark({
    id: "merchant-house",
    name: "The Merchant's House",
    hint: "The door with a signboard beside the arrival street; the sign names who keeps it.",
    story:
      "This is what a business looks like in the district: a house with one owner. The signboard over the " +
      "door carries the merchant's own name, and everything inside, the welcome, the shelves and what is " +
      "on them, was set out by that merchant and nobody else. Visitors may walk in, look and ask questions; " +
      "they cannot move so much as a jar. A house appears on a plot only after its owner has been verified.",
    epilogue:
      "Every merchant's house keeps a copy of its deed behind the door. The original names the plot, the owner " +
      "and the day the house was opened, and it cannot change hands without the district knowing. The oldest " +
      "deeds carry all three seals in the margin, pressed so hard they show on the other side.",
    source: { kind: "merchant-door" },
  }),
  landmark({
    id: "street-arch",
    name: "The West Arch",
    hint: "The bannered arch at the far west end of the street, with the aqueduct beyond it.",
    story:
      "The street ends at a tall arch hung with banners. Beyond it the ground falls away, and across the " +
      "valley an aqueduct strides along the hillside among cypress trees and tiled roofs, catching the " +
      "last of the sun. Nobody has walked out there yet; the road past the arch has not been laid. It is " +
      "the best place in the district to stand when the light turns gold, and the furthest you can go.",
    epilogue:
      "The road past the West Arch is surveyed but not laid. The banners on the arch are changed whenever the " +
      "district grows, and there is room on the crossbar for more. People say the next street will begin here. " +
      "Nobody has said when, and the surveyors only smile.",
    source: { kind: "objects", names: ["street_arch"] },
  }),
]);

export const landmarkById = (id: string): Landmark | null => LANDMARKS.find((l) => l.id === id) ?? null;

/** Every object name the landmarks need a bounding box for (asked of the arrival GLB once). */
export const LANDMARK_OBJECTS: readonly string[] = Object.freeze(
  LANDMARKS.flatMap((l) => (l.source.kind === "objects" ? [...l.source.names] : [])),
);

/** What the slice layout gives directly (scene/slice.ts PlazaLayout, only the fields read here). */
export interface LandmarkLayout {
  readonly spawn: { readonly x: number; readonly z: number };
  readonly fountain: { readonly x: number; readonly z: number; readonly radius: number };
  readonly testBuilderDoor: { readonly x: number; readonly z: number };
}

const point = (x: number, z: number): Footprint => ({ minX: x, maxX: x, minZ: z, maxZ: z });

function union(boxes: readonly Footprint[]): Footprint | null {
  if (boxes.length === 0) return null;
  return boxes.reduce((a, b) => ({
    minX: Math.min(a.minX, b.minX),
    maxX: Math.max(a.maxX, b.maxX),
    minZ: Math.min(a.minZ, b.minZ),
    maxZ: Math.max(a.maxZ, b.maxZ),
  }));
}

/** The ground a landmark covers, or null while the object it is anchored to has not been measured. */
export function footprintOf(l: Landmark, layout: LandmarkLayout, objects: Readonly<Record<string, Footprint>>): Footprint | null {
  const s = l.source;
  if (s.kind === "spawn") return point(layout.spawn.x, layout.spawn.z);
  if (s.kind === "merchant-door") return point(layout.testBuilderDoor.x, layout.testBuilderDoor.z);
  if (s.kind === "fountain") {
    const { x, z, radius } = layout.fountain;
    return { minX: x - radius, maxX: x + radius, minZ: z - radius, maxZ: z + radius };
  }
  const known = s.names.map((n) => objects[n]).filter((b): b is Footprint => b !== undefined);
  return known.length === s.names.length ? union(known) : null;
}

const centre = (f: Footprint): [number, number] => [(f.minX + f.maxX) / 2, (f.minZ + f.maxZ) / 2];

/**
 * The landmarks as HUD/guide markers, in guide order. A landmark whose object has not been
 * measured yet (the GLB is still loading) is left out rather than guessed.
 */
export function landmarkMarkers(layout: LandmarkLayout, objects: Readonly<Record<string, Footprint>>): Marker[] {
  return LANDMARKS.flatMap((l) => {
    const footprint = footprintOf(l, layout, objects);
    if (!footprint) return [];
    const [x, z] = centre(footprint);
    return [{ id: l.id, kind: "landmark", slot: null, position: [x, 0, z] as [number, number, number], footprint, seal: l.seal?.id }];
  });
}
