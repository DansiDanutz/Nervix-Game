/**
 * Blender's "AgX - Punchy" view (agxLook.ts) in TSL, for the WebGPU output transform. The same
 * maths as agxGlsl(): AgX inset, log2 encoding, the fitted Punchy shadow dip and power, the AgX
 * sigmoid, outset and the Rec.2020 -> sRGB return, followed by the sRGB transfer.
 */
import { Fn, clamp, float, log2, mat3, max, mix, pow, sRGBTransferOETF, step, vec3, vec4 } from "three/tsl";
import {
  AGX_CONTRAST, AGX_MAX_EV, AGX_MIN_EV, BLENDER_LOG_MIN, BLENDER_LOG_RANGE, INSET, OUTSET, PUNCHY, REC2020_TO_SRGB, SRGB_TO_REC2020, type AgxLook, type Mat3,
} from "../../scene/agxLook";

/** TSL's generic typings do not model matrix x vector or mixed-width maths, so node values are loose here. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Tsl = any;

const tslMat = (m: Mat3): Tsl => mat3(vec3(...m[0]), vec3(...m[1]), vec3(...m[2]));

/** Horner evaluation of the AgX sigmoid, componentwise. */
function contrast(x: Tsl): Tsl {
  let acc: Tsl = vec3(AGX_CONTRAST[0]);
  for (const c of AGX_CONTRAST.slice(1)) acc = acc.mul(x).add(c);
  return acc;
}

/** Exposed scene-linear sRGB -> display-linear sRGB (0..1). */
export function agxDisplay(color: Tsl, look: AgxLook): Tsl {
  const rec = tslMat(INSET).mul(tslMat(SRGB_TO_REC2020).mul(color));
  let ev: Tsl = log2(max(rec, vec3(1e-10)));
  if (look === "punchy") {
    const v = max(ev.sub(BLENDER_LOG_MIN).div(BLENDER_LOG_RANGE), vec3(0));
    const p = pow(v, vec3(PUNCHY.power));
    const t = clamp(p.sub(PUNCHY.pivot).div(PUNCHY.start - PUNCHY.pivot), 0, 1);
    const dipped = p.sub(t.mul(float(1).sub(t)).mul(PUNCHY.shadow * 4));
    ev = mix(ev, dipped.mul(BLENDER_LOG_RANGE).add(BLENDER_LOG_MIN), step(vec3(1e-6), v));
  }
  const x = clamp(ev.sub(AGX_MIN_EV).div(AGX_MAX_EV - AGX_MIN_EV), 0, 1);
  const outset = pow(max(vec3(0), tslMat(OUTSET).mul(contrast(x))), vec3(2.2));
  return clamp(tslMat(REC2020_TO_SRGB).mul(outset), 0, 1);
}

/** Final output: exposure, AgX (with the look) and the sRGB transfer, alpha kept. */
export function agxOutput(input: Tsl, exposure: Tsl, look: AgxLook): Tsl {
  const display: Tsl = sRGBTransferOETF(agxDisplay(input.rgb.mul(exposure), look));
  return (Fn as Tsl)(() => vec4(display, input.a))();
}
