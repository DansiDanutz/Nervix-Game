/**
 * Everything the WebGPU path needs, in one lazily loaded chunk: WebGL viewers never download
 * three/webgpu or the TSL effect nodes (see nodeKit.ts).
 */
export { WebGPURenderer, PMREMGenerator } from "three/webgpu";
export { waterNodeMaterial } from "./waterNodes";
export { skyNodeMaterial } from "./skyNodes";
export { bakedDetailNodeMaterial } from "./bakedDetailNodes";
export { buildArrivalPipeline, type ArrivalPipeline } from "./postPipeline";
export { characterRimNodeMaterial } from "./characterRimNodes";
