/** The layout of ?view=square: the live manifest with the square's places, light and first model. DEV only. */
import factsText from "../../../assets/models/nervix_square.json?raw";
import { LIGHTING } from "../corner/cornerLook";
import { DEFAULT_SLICE_BASE, parseSliceManifest, type SliceLayout, type SliceSource } from "../scene/slice";
import { squareDevice } from "./device";
import { modelUrl } from "./squareFiles";
import { squareManifest, type SquareFacts } from "./squareFacts";

export const SQUARE = JSON.parse(factsText) as SquareFacts;

export async function loadSquareLayout({ base = DEFAULT_SLICE_BASE, district }: SliceSource): Promise<SliceLayout> {
  const url = `${base}manifest.json`;
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`slice manifest ${url}: HTTP ${answer.status}`);
  const layout = parseSliceManifest(squareManifest(await answer.json(), SQUARE), url, district);
  if (!layout.plaza) throw new Error("the live manifest has no plaza to put the square into");
  // The game's own loader downloads `glb` behind its progress bar, from a path inside the district folder.
  const glb = `..${modelUrl("heart", squareDevice().detail)}`;
  return { ...layout, plaza: { ...layout.plaza, glb, floors: SQUARE.floors, ownCasino: SQUARE.casino === "casino_front", lighting: LIGHTING } };
}
