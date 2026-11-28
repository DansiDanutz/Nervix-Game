/**
 * The display's frame cadence, sampled once at page start while nothing heavy draws: the interval
 * between requestAnimationFrame callbacks (60 Hz, 120 Hz ProMotion, or 30 Hz when the browser
 * throttles rAF, as Safari does in Low Power Mode). The quality probe and guard scale their budget
 * by it (qualityTier.ts), so a capped cadence is not mistaken for GPU load.
 */
import { DISPLAY_60HZ_MS, displayIntervalOf } from "./qualityTier";

/** Intervals sampled; ~0.7 s at 60 Hz. */
const SAMPLE_FRAMES = 40;

let interval = DISPLAY_60HZ_MS;
let started = false;

export function startDisplayCadence(): void {
  if (started || typeof requestAnimationFrame !== "function") return;
  started = true;
  let samples: readonly number[] = [];
  let last = -1;
  const tick = (t: number) => {
    if (last >= 0) samples = [...samples, t - last];
    last = t;
    if (samples.length < SAMPLE_FRAMES) {
      requestAnimationFrame(tick);
      return;
    }
    interval = displayIntervalOf(samples);
  };
  requestAnimationFrame(tick);
}

/** The sampled frame interval (ms); 60 Hz until the sample completes. */
export function displayInterval(): number {
  return interval;
}
