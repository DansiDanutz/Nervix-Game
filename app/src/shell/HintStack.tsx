import type { Place } from "../world/place";
import { placeKey } from "../world/place";
import type { Target } from "../world/targets";
import { placeLabel } from "../world/placeLabel";
import { usePointerModality } from "../input/usePointerModality";
import { useControlSettings } from "../ui/useControlSettings";

function promptOf(target: Target): string {
  if (target.kind === "exit") return "Return to the plaza";
  return target.kind === "seat" || target.kind === "market-seat" ? "Take a seat" : `Enter ${target.label}`;
}

/** One stacked hint region: the place/controls hint and the privacy note never overlap. */
export function HintStack({ place, target, settled }: { place: Place; target: Target | null; settled: boolean }) {
  const controls = useControlSettings();
  const touch = usePointerModality() === "coarse";
  const prompt = target ? `${touch ? "" : "E / Enter or click · "}${promptOf(target)}` : placeLabel(place, { ...controls, touch });
  return (
    <div className="hint-stack" data-testid="hint-stack">
      <div className={`place-hint${settled && !target ? " is-faded" : ""}`} data-testid="place-hint" data-place={placeKey(place)}>
        {prompt}
      </div>
      {place.kind !== "house" && <div className={`controls-hint${settled ? " is-faded" : ""}`} data-testid="controls-hint">Merchant conversations are private</div>}
    </div>
  );
}
