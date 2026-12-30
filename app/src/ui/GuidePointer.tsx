import { useSyncExternalStore } from "react";
import { usePointerModality } from "../input/usePointerModality";
import { GUIDE_POINTER_LINE, GUIDE_POINTER_TOUCH_LINE, pointerShowing } from "../world/guideFinder";
import { segmentsOf } from "./handbookModel";
import "./GuidePointer.css";

/**
 * "A town guide is waiting on the arrival street...": one line, once, for a player who has started
 * exploring and has never met the guide (shell/useGuidePointer.ts decides; world/guideFinder.ts
 * holds the rules). Like the journal's notice, the status region is always in the page, so a
 * screen reader hears the line arrive in it, and it draws nothing while empty: the first untouched
 * frame is exactly as it was.
 */
export function GuidePointer() {
  const showing = useSyncExternalStore(pointerShowing.subscribe, pointerShowing.get);
  const touch = usePointerModality() === "coarse";
  return (
    <div className="guide-pointer" role="status" data-testid="guide-pointer">
      {showing && (
        <p className="guide-pointer__text">
          {segmentsOf(touch ? GUIDE_POINTER_TOUCH_LINE : GUIDE_POINTER_LINE).map((s, i) => (s.key ? <kbd key={i}>{s.text}</kbd> : s.text))}
        </p>
      )}
    </div>
  );
}
