/** A named point of interest the player can stand near (Hud prompt, GuidePanel list, seal collection). */
export interface Marker {
  id: string;
  kind: string | null;
  slot: string | null;
  position: [number, number, number];
}
