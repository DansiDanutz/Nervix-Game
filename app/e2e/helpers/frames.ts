import { expect, type Page } from "@playwright/test";

/**
 * Frame-aware reads of the DEV-only `window.__nervixPlayer` hook (PlayerController.tsx). The hook is
 * written once per presented frame, and walking runs on simulated time that can differ from wall
 * time (the arrival hold, the 250 ms catch-up limit). These helpers let specs wait for the world to be
 * drawn, for a frame that has applied every input sent so far, and for a given amount of simulated
 * turning or walking, instead of trusting wall-clock waits on a loaded machine.
 */
export type FramePose = {
  x: number; z: number; yaw: number;
  /** Frame time (ms, performance.now() timeline) this pose reflects. */
  t: number;
  /** Whether walking is held until the world is drawn. */
  held: boolean;
  /** Cumulative simulated seconds of signed Q/R turning, and of walking forward or back. */
  turnS: number; walkS: number;
};
export type SimulatedClock = "turnS" | "walkS";

/** Generous bound for frames under SwiftShader on a loaded machine (a wait, not a test timeout). */
const FRAME_WAIT_MS = 30_000;
/** The arrival square (GLB plus first draws) can take this long to show under SwiftShader. */
const WORLD_WAIT_MS = 60_000;
const STILL_WAIT_MS = 15_000;

const readPose = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nervixPlayer?: FramePose }).__nervixPlayer ?? null);

/** Wait until the arrival world is drawn and walking is no longer held. */
export async function worldReady(page: Page) {
  await expect.poll(async () => (await readPose(page))?.held, { timeout: WORLD_WAIT_MS }).toBe(false);
}

/** Wait for a frame presented after this call, so every key or pointer edge sent before it is applied. */
export async function nextFrame(page: Page) {
  const t0 = await page.evaluate(() => performance.now());
  await page.waitForFunction(
    (since) => ((window as unknown as { __nervixPlayer?: { t: number } }).__nervixPlayer?.t ?? -Infinity) >= since,
    t0,
    { polling: "raf", timeout: FRAME_WAIT_MS },
  );
}

/** The pose from a frame presented after this call. */
export async function freshPose(page: Page): Promise<FramePose> {
  await nextFrame(page);
  const pose = await readPose(page);
  if (!pose) throw new Error("__nervixPlayer disappeared after a frame was presented");
  return pose;
}

/** Wait until the simulated `clock` has moved at least `seconds` away from `from` (either sign). */
export async function untilSimulated(page: Page, clock: SimulatedClock, from: number, seconds: number) {
  await page.waitForFunction(
    ({ key, start, amount }) => {
      const p = (window as unknown as { __nervixPlayer?: Record<string, number> }).__nervixPlayer;
      return !!p && Math.abs(p[key] - start) >= amount;
    },
    { key: clock, start: from, amount: seconds },
    { polling: "raf", timeout: FRAME_WAIT_MS },
  );
}

const samePose = (a: FramePose, b: FramePose) => a.x === b.x && a.z === b.z && a.yaw === b.yaw;

/** Wait until two consecutive fresh frames show the same pose (braking has finished); returns it. */
export async function standStill(page: Page): Promise<FramePose> {
  await expect.poll(async () => samePose(await freshPose(page), await freshPose(page)), { timeout: STILL_WAIT_MS }).toBe(true);
  return freshPose(page);
}

/** The documented Q/R and pad turn rate (docs/CONTROLS.md), rad per simulated second. */
const TURN_RATE = 1.8;
/** Hold a turn until this much simulated turning (s) has happened, whatever the frame rate. */
export const TURN_HOLD_S = 0.5;
/** Yaw error allowed against rate x simulated time (rad); the hook rounds yaw to 0.001. */
const TURN_RATE_TOLERANCE = 0.02;

/** The turn between two fresh poses was driven in direction `sign` for TURN_HOLD_S or more, at TURN_RATE. */
export function expectTurnedAtRate(before: FramePose, after: FramePose, sign: 1 | -1, label: string) {
  const turnedFor = after.turnS - before.turnS;
  expect(sign * turnedFor, `${label} drove at least ${TURN_HOLD_S} s of turning`).toBeGreaterThanOrEqual(TURN_HOLD_S);
  expect(Math.abs(after.yaw - before.yaw - TURN_RATE * turnedFor), `${label} turns at ${TURN_RATE} rad/s`).toBeLessThan(TURN_RATE_TOLERANCE);
}
