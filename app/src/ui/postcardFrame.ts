/**
 * Postcards (W5): reading the world's canvas in the task of a draw.
 *
 * Neither renderer keeps its drawing buffer (render/createRenderer.ts sets no preserveDrawingBuffer,
 * and a WebGPU canvas texture expires when its frame is presented), so a canvas read from a click
 * handler can come back blank. Inside the frame, right after the draw and before the browser
 * presents it, the pixels are still there on both backends. `grabAfterDraw` runs the read there,
 * checks that it holds a picture, and tries the next frame when it does not (the square draws
 * nothing while its pipelines compile).
 *
 * Pure (node --test): the frame loop and the timers are passed in; ui/postcardCapture.ts supplies
 * the fiber's.
 */
export interface FrameLoop {
  /** Calls back in the same task as each draw of the world, right after it (never while subscribing). Returns the unsubscribe. */
  readonly afterDraw: (callback: () => void) => () => void;
  /** Asks for one more frame: the loop may be drawing on demand only. */
  readonly requestFrame: () => void;
}

export interface GrabTimers {
  readonly set: (fn: () => void, ms: number) => unknown;
  readonly clear: (id: unknown) => void;
}

/** drawn: the grab holds a picture. blank: frames were drawn but every read was empty. no-frame: nothing drew in time. */
export type GrabOutcome = "drawn" | "blank" | "no-frame";

/** Frames to try before calling the picture blank (a second at 60 fps, half of one at 120). */
export const GRAB_MAX_FRAMES = 60;
/** How long to wait for the frames: a hidden tab or a missing world never draws. */
export const GRAB_TIMEOUT_MS = 4000;

const BROWSER_TIMERS: GrabTimers = Object.freeze({
  set: (fn: () => void, ms: number) => setTimeout(fn, ms),
  clear: (id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>),
});

export interface GrabOptions {
  readonly loop: FrameLoop;
  /** Reads the canvas, synchronously; true when what it read is a picture. */
  readonly grab: () => boolean;
  readonly maxFrames?: number;
  readonly timeoutMs?: number;
  readonly timers?: GrabTimers;
}

/**
 * Runs `grab` right after the world's next draw, in that draw's task, and again on later frames
 * while it reports a blank one. A grab that throws rejects the promise; it never throws into the
 * frame loop.
 */
export function grabAfterDraw({ loop, grab, maxFrames = GRAB_MAX_FRAMES, timeoutMs = GRAB_TIMEOUT_MS, timers = BROWSER_TIMERS }: GrabOptions): Promise<GrabOutcome> {
  return new Promise<GrabOutcome>((resolve, reject) => {
    let frames = 0;
    let settled = false;
    const finish = (settle: () => void) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      timers.clear(deadline);
      settle();
    };
    const onDraw = () => {
      if (settled) return;
      frames += 1;
      try {
        if (grab()) finish(() => resolve("drawn"));
        else if (frames >= maxFrames) finish(() => resolve("blank"));
        else loop.requestFrame();
      } catch (error) {
        finish(() => reject(error));
      }
    };
    const unsubscribe = loop.afterDraw(onDraw);
    const deadline = timers.set(() => finish(() => resolve(frames > 0 ? "blank" : "no-frame")), timeoutMs);
    loop.requestFrame();
  });
}

const CHANNELS = 4;

/**
 * True when RGBA pixels hold no picture: every one is black or fully transparent, which is what a
 * cleared or expired drawing buffer reads as once it is laid over black.
 */
export function isBlankPixels(rgba: ArrayLike<number>): boolean {
  for (let i = 0; i + CHANNELS <= rgba.length; i += CHANNELS) {
    if (rgba[i] !== 0 || rgba[i + 1] !== 0 || rgba[i + 2] !== 0) return false;
  }
  return true;
}
