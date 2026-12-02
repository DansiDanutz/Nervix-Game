import { useEffect, useState } from "react";
import { progressFraction, progressLabel } from "./arrivalLoad";
import { skipArrivalWait, useArrivalLoad } from "./arrivalStore";
import { sceneAssets } from "./sceneAssets";
import { arrivalCompile } from "../scene/arrivalCompile";
import "./ArrivalLoader.css";

/** After this long the overlay explains the wait and offers to enter anyway. */
export const ARRIVAL_SLOW_MS = 45_000;
/** Fade-out length; matches .arrival-loader transition in ArrivalLoader.css. */
const FADE_MS = 450;
/** Frames the canvas must stay drawn with no asset in flight before the overlay lifts. */
const SETTLE_FRAMES = 12;
/** Longest wait, once the square is in, for the rest of the scene before lifting anyway. */
const SCENE_WAIT_MS = 20_000;

/**
 * Calls onDone once the scene's canvas exists, three.js has had nothing in
 * flight and no shader precompile holds the canvas (scene/arrivalCompile.ts) for
 * SETTLE_FRAMES frames (the district, facades and characters are in and the
 * first frames are drawn), or after SCENE_WAIT_MS.
 */
function afterSceneSettles(onDone: () => void): () => void {
  const startedAt = performance.now();
  let settled = 0;
  let id = 0;
  const tick = () => {
    const drawn = document.querySelector("canvas") !== null && sceneAssets.idle() && !arrivalCompile.active();
    settled = drawn ? settled + 1 : 0;
    if (settled >= SETTLE_FRAMES || performance.now() - startedAt > SCENE_WAIT_MS) return onDone();
    id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(id);
}

type Stage = "showing" | "leaving" | "skipped" | "gone";

/**
 * The branded arrival overlay: real download progress of the arrival square,
 * then a fade once the square is in the canvas, so players never see an empty
 * plaza. Shown only if the square was still loading when the player entered.
 * After ARRIVAL_SLOW_MS it says so and offers to enter anyway: the scene then
 * mounts at once and a small status line keeps the progress until the square is in.
 */
export function ArrivalLoader({ active }: { active: boolean }) {
  const load = useArrivalLoad();
  const done = load.phase === "ready" || load.phase === "failed";
  const [pendingSeen, setPendingSeen] = useState(false);
  const [stage, setStage] = useState<Stage>("showing");
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (active && !done) setPendingSeen(true);
  }, [active, done]);

  useEffect(() => {
    if (!active || done) return;
    const timer = window.setTimeout(() => setSlow(true), ARRIVAL_SLOW_MS);
    return () => window.clearTimeout(timer);
  }, [active, done]);

  useEffect(() => {
    if (!active || !done || stage !== "showing") return;
    return afterSceneSettles(() => setStage("leaving"));
  }, [active, done, stage]);

  useEffect(() => {
    if (stage !== "leaving") return;
    const timer = window.setTimeout(() => setStage("gone"), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [stage]);

  if (!active || stage === "gone" || (done && !pendingSeen)) return null;
  const fraction = progressFraction(load);
  const label = progressLabel(load);
  if (stage === "skipped") {
    return done ? null : (
      <p className="arrival-loader__pill" role="status" data-testid="arrival-loading-pill">
        Still loading the square. It appears as soon as it arrives. {label}
      </p>
    );
  }
  return (
    <div className={`arrival-loader${stage === "leaving" ? " arrival-loader--leaving" : ""}`} data-testid="arrival-loading" data-phase={load.phase}>
      <div className="arrival-loader__card">
        <p className="arrival-loader__brand">Nervix World</p>
        <h2 className="arrival-loader__title">Arriving at Fountain Square</h2>
        <div
          className="arrival-loader__track"
          role="progressbar"
          aria-label="Loading the arrival square"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)}
          aria-valuetext={label}
        >
          <div className={`arrival-loader__bar${fraction === null ? " arrival-loader__bar--unknown" : ""}`} style={{ transform: `scaleX(${fraction ?? 0.3})` }} />
        </div>
        <p className="arrival-loader__label" aria-hidden="true">{label}</p>
        {slow && !done && (
          <div className="arrival-loader__slow" role="status">
            <p>The square is taking longer than usual to load. On a slow connection this can take a minute.</p>
            <button type="button" onClick={() => { skipArrivalWait(); setStage("skipped"); }}>Enter now</button>
          </div>
        )}
      </div>
    </div>
  );
}
