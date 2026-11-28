/**
 * Counts real draw calls of chosen objects (E2E measurement only).
 *
 * three.js calls `onAfterRender` once per main-pass draw of an object and `onAfterShadow` once per
 * shadow-map draw, in every render pass of the frame (scene pass, the post chain's own scene passes,
 * each shadow-casting light). Wrapping those hooks counts what was actually drawn, which
 * `renderer.info` cannot: with `autoReset` on it only holds the frame's last pass, which under the
 * post chain is one full-screen triangle.
 *
 * Pure: no three.js import, so it runs under plain `node --test`.
 */

type Hook = (...args: never[]) => void;

/** The two per-draw hooks of a three.js Object3D. */
export interface DrawHookTarget {
  onAfterRender: Hook;
  onAfterShadow: Hook;
}

export type DrawCounts = Readonly<{ main: number; shadow: number }>;

export interface DrawCounter {
  /** Starts counting the object's draws. Returns false if it was already attached. */
  attach(target: DrawHookTarget): boolean;
  /** Counts since the previous take (or since creation), then starts again from zero. */
  take(): DrawCounts;
}

export function createDrawCounter(): DrawCounter {
  const attached = new WeakSet<DrawHookTarget>();
  let main = 0;
  let shadow = 0;

  return {
    attach(target) {
      if (attached.has(target)) return false;
      attached.add(target);
      const ownRender = target.onAfterRender as (...args: unknown[]) => void;
      const ownShadow = target.onAfterShadow as (...args: unknown[]) => void;
      // three.js only exposes these hooks as properties, so wrapping them in place is the API.
      target.onAfterRender = function countRender(this: unknown, ...args: unknown[]) {
        main += 1;
        ownRender.apply(this, args);
      } as Hook;
      target.onAfterShadow = function countShadow(this: unknown, ...args: unknown[]) {
        shadow += 1;
        ownShadow.apply(this, args);
      } as Hook;
      return true;
    },
    take() {
      const counts = Object.freeze({ main, shadow });
      main = 0;
      shadow = 0;
      return counts;
    },
  };
}

/** The render half of `renderer.info` on either backend. */
export type RenderInfoLike = Readonly<{ calls: number; drawCalls?: number }>;

/**
 * This frame's draw calls. WebGL's `info.render.calls` is per frame; WebGPU's (three.js common/Info)
 * counts render() calls since start and keeps the frame's draws in `drawCalls` instead.
 */
export function frameDrawCalls(render: RenderInfoLike): number {
  return render.drawCalls ?? render.calls;
}
