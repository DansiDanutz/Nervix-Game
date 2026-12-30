/** Reads what squareDetail.ts decides from. Asked once per page: the answer must not change while files load. */
import { graphicsSettingsStore } from "../render/qualityStore";
import { detailFor, type Detail, type DeviceFacts } from "./squareDetail";

function maxTexture(): number {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return 0;
  const size = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return size;
}

function read(): DeviceFacts {
  const memoryGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return {
    finePointer: matchMedia("(any-pointer: fine)").matches, coarsePrimary: matchMedia("(pointer: coarse)").matches,
    touchPoints: navigator.maxTouchPoints, memoryGb, maxTexture: maxTexture(), override: graphicsSettingsStore.get(),
  };
}

let known: { device: DeviceFacts; detail: Detail } | null = null;

export function squareDevice() {
  if (!known) {
    const device = read();
    known = { device, detail: detailFor(device) };
  }
  return known;
}
