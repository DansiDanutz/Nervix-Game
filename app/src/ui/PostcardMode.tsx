import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Marker } from "../scene/marker";
import { useEscapeLayer } from "../input/useEscapeLayer";
import { landmarkById } from "../world/landmarks";
import { VENUE_LABEL, type Place } from "../world/place";
import {
  canSavePostcard, leavePostcard, postcardCaption, postcardFailed, postcardFileName, postcardPlaceName, postcardSaved, postcardStatus, startPostcardSave,
} from "../world/postcard";
import { tallyStore } from "../world/tallyStore";
import { savePostcard, worldCanvas } from "./postcardCapture";
import { postcardStore, usePostcardState } from "./usePostcardMode";
import "./PostcardMode.css";

/** The element that has focus now, when it is a real one (not the page itself). */
function focusedElement(): HTMLElement | null {
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
}

/** Focus goes to `target` on entering and back to where it was on leaving. */
function useBorrowedFocus(target: RefObject<HTMLElement | null>) {
  // Read while rendering, before this commit hides the side column: a menu button that opened
  // photo mode still has focus then, and gets it back.
  const [before] = useState(focusedElement);
  useEffect(() => {
    target.current?.focus({ preventScroll: true });
    // By this cleanup the hidden pieces are shown again, so `before` can take focus.
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [before, target]);
}

/**
 * Photo mode (W5), mounted only while it is on (App.tsx): a thin frame, the caption the saved
 * postcard will carry, and Save postcard / Done. The HUD, hints, chat, side column and badge are
 * hidden in CSS (`.app.is-postcard`), so they come back exactly as they were. The overlay takes no
 * pointer events outside its bar: walking and looking keep working. Esc leaves through the escape
 * layers; P again and Done leave too. The picture never leaves the browser (postcardCapture.ts).
 */
export function PostcardMode({ place, nearby }: { place: Place; nearby: Marker | null }) {
  const state = usePostcardState();
  const save = useRef<HTMLButtonElement>(null);
  const mounted = useRef(true);
  const leave = useCallback(() => postcardStore.apply(leavePostcard), []);
  useEscapeLayer(true, leave);
  useBorrowedFocus(save);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const placeName = postcardPlaceName(place, VENUE_LABEL);
  // Landmarks belong to the plaza; the marker in reach names the spot the player stands at.
  const landmarkName = place.kind === "plaza" && nearby ? landmarkById(nearby.id)?.name ?? null : null;
  const caption = postcardCaption(placeName, landmarkName);

  const onSave = useCallback(async () => {
    if (!canSavePostcard(postcardStore.get())) return;
    postcardStore.apply(startPostcardSave);
    const fileName = postcardFileName(placeName, new Date(), landmarkName);
    const result = await savePostcard({ findCanvas: worldCanvas, caption, fileName });
    // The file is saved whether or not the player stayed: the traveller's tally counts it.
    if (result.ok) tallyStore.dispatch({ type: "postcard" });
    // A result for a photo mode the player has already left belongs to nobody.
    if (!mounted.current) return;
    postcardStore.apply((s) => (result.ok ? postcardSaved(s, fileName) : postcardFailed(s, result.reason)));
  }, [caption, placeName, landmarkName]);

  return (
    <section className="postcard" aria-label="Postcard" data-testid="postcard" data-phase={state.phase}>
      <div className="postcard__frame" aria-hidden="true" />
      <div className="postcard__top">
        <div className="postcard__bar">
          <button ref={save} type="button" className="postcard__button postcard__button--save" aria-disabled={state.phase === "saving"} onClick={onSave}>Save postcard</button>
          <button type="button" className="postcard__button" aria-keyshortcuts="Escape P" onClick={leave}>Done</button>
        </div>
        <p className="postcard__status" role="status" data-testid="postcard-status">{postcardStatus(state)}</p>
      </div>
      <p className="postcard__caption" data-testid="postcard-caption">{caption}</p>
    </section>
  );
}
