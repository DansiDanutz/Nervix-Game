/**
 * The layout the page runs on: the live manifest or, in a DEV build opened with ?view=square, the round
 * square's places put into it (square/loadSquare.ts). The production build holds only the first.
 */
import { squareRequested } from "../square/squareFacts";
import { loadSliceLayout, type SliceLayout, type SliceSource } from "./slice";

export function loadLayout(source: SliceSource): Promise<SliceLayout> {
  if (import.meta.env.DEV && squareRequested(window.location.search)) return import("../square/loadSquare").then((m) => m.loadSquareLayout(source));
  return loadSliceLayout(source);
}
