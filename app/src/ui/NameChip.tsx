import "./NameChip.css";

/**
 * "Choose your name": a small, non-blocking offer of the profile card for an
 * explorer. It sits in the side column under the Menu button, clear of the
 * fountain and cafe sightline, and appears only after the arrival shot
 * (profile/access.ts showsNameChip), so the first untouched frame stays clean.
 */
export function NameChip({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="name-chip" data-testid="name-chip" onClick={onOpen}>
      Choose your name
    </button>
  );
}
