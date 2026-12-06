import { MARKET_COPY } from "./MarketNotes";
import "./MarketPanel.css";

export const MARKET_SEAT_COPY = Object.freeze({
  title: `Seated at the ${MARKET_COPY.title}`,
  read: "Read the tips (E)",
  stand: "Stand up (Esc)",
});

/**
 * While the player sits at the Market Corner: the two things to do from the seat, as buttons for
 * touch and pointer (E and Esc do the same from the keyboard). Nothing shows while standing, so
 * the first untouched frame is unchanged. It does not take focus: the keys keep working.
 */
export function MarketSeatCard({ seated, onRead, onStand }: { seated: boolean; onRead: () => void; onStand: () => void }) {
  if (!seated) return null;
  return (
    <div className="market-seat-card" role="group" aria-labelledby="market-seat-title" data-testid="market-seat-card">
      <p id="market-seat-title" className="market-seat-card__title">{MARKET_SEAT_COPY.title}</p>
      <div className="market-seat-card__actions">
        <button type="button" className="market-seat-card__read" onClick={onRead} data-testid="market-read">{MARKET_SEAT_COPY.read}</button>
        <button type="button" className="market-seat-card__stand" onClick={onStand} data-testid="market-stand">{MARKET_SEAT_COPY.stand}</button>
      </div>
    </div>
  );
}
