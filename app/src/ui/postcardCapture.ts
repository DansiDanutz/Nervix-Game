/**
 * Postcards (W5): takes the picture and hands it to the browser as a download. Nothing leaves the
 * browser: the world's canvas is copied onto a 2D canvas, the caption band is painted under it,
 * the result is encoded to PNG in memory and saved through a blob: link.
 *
 * Neither renderer keeps its drawing buffer after a frame is presented (render/createRenderer.ts),
 * so the copy is made in the task of a draw: the fiber calls its after-effects once the frame's
 * useFrame owners have drawn (WebGpuPost on WebGPU, the composer or a plain render on WebGL) and
 * before the browser presents it, where both backends still hold the pixels. The copy is then
 * checked for a picture and taken again on the next frame if it is blank (ui/postcardFrame.ts).
 */
import { postcardSize, type PostcardFailure, type PostcardSize } from "../world/postcard";
import { grabAfterDraw, isBlankPixels, type FrameLoop } from "./postcardFrame";

export type SaveResult = Readonly<{ ok: true }> | Readonly<{ ok: false; reason: PostcardFailure }>;

export interface PostcardRequest {
  /** Finds the world's canvas when the picture is taken: a new place draws on a new canvas. */
  readonly findCanvas: () => HTMLCanvasElement | null;
  readonly caption: string;
  readonly fileName: string;
}

/** Shows through where the world drew nothing; a blank frame is all of it (isBlankPixels). */
const BACKDROP = "#000000";
const PAPER = "#f6efe0";
const INK = "#2b2118";
/** System faces only: a web font would be a network request. */
const CAPTION_FAMILY = 'Georgia, "Iowan Old Style", "Times New Roman", serif';
/** The caption's type size as a share of the band's height. */
const CAPTION_SIZE_RATIO = 0.42;
/** Clear paper on each side of the caption, as a share of the width. */
const CAPTION_MARGIN_RATIO = 0.04;
const MIN_CAPTION_PX = 6;
/** The picture is sampled down to this square to tell a drawn frame from a blank one. */
const PROBE_PX = 32;
const PNG_TYPE = "image/png";
/** The blob: link is released once the browser has long since copied the file. */
const REVOKE_AFTER_MS = 60_000;

const SAVED: SaveResult = Object.freeze({ ok: true });
const failure = (reason: PostcardFailure): SaveResult => Object.freeze({ ok: false, reason });

/** The canvas the world is drawn on (createRenderer.ts tags it with its backend). */
export const worldCanvas = (): HTMLCanvasElement | null => document.querySelector<HTMLCanvasElement>("canvas[data-backend]");

/**
 * The fiber's frame loop. Imported here, on the first save, and never statically: the 3D code is a
 * lazy chunk (App.tsx) that is already loaded by now, and a static import would pull three into
 * the first paint.
 */
async function fiberLoop(): Promise<FrameLoop> {
  const { addAfterEffect, invalidate } = await import("@react-three/fiber");
  return { afterDraw: (callback) => addAfterEffect(() => callback()), requestFrame: () => invalidate() };
}

/** Copies the world's canvas onto the card, sized for it now; null when it holds no picture. */
function takePicture(source: HTMLCanvasElement | null, card: HTMLCanvasElement, probe: CanvasRenderingContext2D): PostcardSize | null {
  const size = source ? postcardSize(source.width, source.height) : null;
  const paint = card.getContext("2d");
  if (!source || !size || !paint) return null;
  // Setting the size also clears the card, so a second try never draws over the first.
  card.width = size.width;
  card.height = size.height;
  paint.fillStyle = BACKDROP;
  paint.fillRect(0, 0, size.picture.width, size.picture.height);
  paint.imageSmoothingQuality = "high";
  paint.drawImage(source, 0, 0, size.picture.width, size.picture.height);
  probe.drawImage(card, 0, 0, size.picture.width, size.picture.height, 0, 0, PROBE_PX, PROBE_PX);
  return isBlankPixels(probe.getImageData(0, 0, PROBE_PX, PROBE_PX).data) ? null : size;
}

const captionFont = (px: number): string => `italic 500 ${px}px ${CAPTION_FAMILY}`;

/** The caption band: paper under the picture, the caption centred on it and shrunk to fit one line. */
function paintBand(paint: CanvasRenderingContext2D, size: PostcardSize, caption: string) {
  const { top, height } = size.band;
  paint.fillStyle = PAPER;
  paint.fillRect(0, top, size.width, height);
  const room = size.width * (1 - 2 * CAPTION_MARGIN_RATIO);
  const wanted = height * CAPTION_SIZE_RATIO;
  paint.font = captionFont(wanted);
  const measured = paint.measureText(caption).width;
  const fitted = measured > room ? (wanted * room) / measured : wanted;
  paint.font = captionFont(Math.max(MIN_CAPTION_PX, Math.floor(fitted)));
  paint.fillStyle = INK;
  paint.textAlign = "center";
  paint.textBaseline = "middle";
  paint.fillText(caption, size.width / 2, top + height / 2, room);
}

const toPng = (card: HTMLCanvasElement): Promise<Blob | null> => new Promise((resolve) => card.toBlob(resolve, PNG_TYPE));

/** Saves through a blob: link, so the bytes go from memory to the player's disk and nowhere else. */
function download(png: Blob, fileName: string) {
  const url = URL.createObjectURL(png);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
}

/** Takes the postcard and downloads it. Resolves with why it could not, never rejects. */
export async function savePostcard({ findCanvas, caption, fileName }: PostcardRequest): Promise<SaveResult> {
  if (!findCanvas()) return failure("no-canvas");
  try {
    const card = document.createElement("canvas");
    const probeCanvas = document.createElement("canvas");
    probeCanvas.width = PROBE_PX;
    probeCanvas.height = PROBE_PX;
    const probe = probeCanvas.getContext("2d", { willReadFrequently: true });
    if (!probe) return failure("encode");
    let taken: PostcardSize | null = null;
    const outcome = await grabAfterDraw({
      loop: await fiberLoop(),
      grab: () => {
        taken = takePicture(findCanvas(), card, probe);
        return taken !== null;
      },
    });
    const size = taken as PostcardSize | null;
    const paint = card.getContext("2d");
    if (outcome !== "drawn" || !size || !paint) return failure(outcome === "drawn" ? "encode" : outcome);
    paintBand(paint, size, caption);
    const png = await toPng(card);
    if (!png) return failure("encode");
    download(png, fileName);
    return SAVED;
  } catch (error) {
    console.error("[postcard] the postcard could not be saved", error);
    return failure("encode");
  }
}
