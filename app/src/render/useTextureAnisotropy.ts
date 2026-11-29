/**
 * React bindings for textureAnisotropy.ts: the shared anisotropy level clamped to this renderer
 * (WebGL `capabilities.getMaxAnisotropy()`, WebGPU 16), and a pass over a loaded GLB's textures.
 */
import { useMemo } from "react";
import { useThree } from "@react-three/fiber";
import { anisotropyLevel, rendererMaxAnisotropy, sharpenTextures, type AnisotropyRenderer, type TextureHost } from "./textureAnisotropy";

export function useAnisotropy(): number {
  const gl = useThree((s) => s.gl);
  return useMemo(() => anisotropyLevel(rendererMaxAnisotropy(gl as unknown as AnisotropyRenderer)), [gl]);
}

/**
 * Raises every image texture under `root` to the shared level before its first draw. Runs during
 * render (not in an effect) so material copies made later in effects inherit the setting.
 */
export function useSharpTextures(root: TextureHost | null | undefined): void {
  const level = useAnisotropy();
  useMemo(() => {
    if (root) sharpenTextures(root, level);
  }, [root, level]);
}
