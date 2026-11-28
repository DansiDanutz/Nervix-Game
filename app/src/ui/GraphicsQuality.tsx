import { useId, useSyncExternalStore, type ChangeEvent } from "react";
import { QUALITY_OVERRIDES, parseQualityOverride } from "../render/graphicsSettings";
import { graphicsSettingsStore, useQuality } from "../render/qualityStore";
import type { QualityOverride } from "../render/qualityTier";

const LABEL: Readonly<Record<QualityOverride, string>> = Object.freeze({
  auto: "Auto (recommended)",
  ultra: "Ultra",
  high: "High",
  medium: "Medium",
  low: "Low",
});

const BACKEND_LABEL = Object.freeze({ webgpu: "WebGPU", webgl: "WebGL" });

/**
 * Graphics quality, saved in this browser only (graphicsSettings.ts). "Auto" picks the tier from
 * the GPU and a short frame-time probe and lowers it if the frame rate drops; a fixed tier stays.
 */
export function GraphicsQuality() {
  const id = useId();
  const hintId = useId();
  const choice = useSyncExternalStore(graphicsSettingsStore.subscribe, graphicsSettingsStore.get);
  const quality = useQuality();
  const onChange = (e: ChangeEvent<HTMLSelectElement>) => graphicsSettingsStore.set(parseQualityOverride(e.target.value));
  const now = quality.backend ? `Now ${LABEL[quality.tier]} on ${BACKEND_LABEL[quality.backend]}.` : "";
  return (
    <div className="control-settings__row">
      <label htmlFor={id}>Graphics quality</label>
      <select id={id} value={choice} onChange={onChange} aria-describedby={hintId} data-testid="graphics-quality">
        {QUALITY_OVERRIDES.map((q) => (
          <option key={q} value={q}>{LABEL[q]}</option>
        ))}
      </select>
      <small id={hintId} className="control-settings__hint">{now}</small>
    </div>
  );
}
