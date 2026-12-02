import { useEffect, useRef } from "react";
import { WISH_COPY } from "../world/fountainWish";
import { useFountainWish } from "./useFountainWish";
import "./FountainWish.css";

/**
 * The foot of the fountain's plaque card: "Make a wish", or today's reply once a wish is made
 * (world/fountainWish.ts holds the rules). Pressing the button removes it, so focus moves to the
 * reply that takes its place; a card opened on an earlier wish leaves focus on the card's heading.
 */
export function FountainWish() {
  const { reply, makeWish } = useFountainWish();
  const replyText = useRef<HTMLParagraphElement>(null);
  const pressed = useRef(false);

  useEffect(() => {
    if (!pressed.current || reply === null) return;
    pressed.current = false;
    replyText.current?.focus({ preventScroll: true });
  }, [reply]);

  const onWish = () => {
    pressed.current = true;
    makeWish();
  };

  return (
    <div className="wish" data-testid="fountain-wish">
      {reply === null ? (
        <button type="button" className="wish__button" onClick={onWish}>{WISH_COPY.button}</button>
      ) : (
        <>
          <p ref={replyText} tabIndex={-1} className="wish__reply" data-testid="wish-reply">{reply}</p>
          <p className="wish__kept" data-testid="wish-kept">{WISH_COPY.kept}</p>
        </>
      )}
    </div>
  );
}
