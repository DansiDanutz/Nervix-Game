/**
 * AnimationActions for a skinned figure, created and released as one pair.
 *
 * React 19 StrictMode (dev) runs every effect mount -> cleanup -> mount. The cleanup must
 * uncache the root (or each remount leaks bindings), and three.js never resets a binding's
 * _cacheIndex on uncache, so an action that outlives uncacheRoot() throws in
 * AnimationMixer._lendBinding when it plays again. Creating the actions here, inside the
 * effect, gives every mount fresh actions; the effect cleanup calls release().
 */
import * as THREE from "three";

export interface NamedAction<N extends string> {
  readonly name: N;
  readonly action: THREE.AnimationAction;
}

export interface BoundActions<N extends string> {
  /** One playing action per clip found, in `names` order, at weight 0. */
  readonly actions: readonly NamedAction<N>[];
  /** Stops every action and uncaches `root`; the actions must not be used afterwards. */
  readonly release: () => void;
}

export function bindClipActions<N extends string>(
  mixer: THREE.AnimationMixer,
  root: THREE.Object3D,
  animations: readonly THREE.AnimationClip[],
  names: readonly N[],
): BoundActions<N> {
  const actions = names.flatMap((name) => {
    const clip = THREE.AnimationClip.findByName(animations as THREE.AnimationClip[], name);
    return clip ? [Object.freeze({ name, action: mixer.clipAction(clip, root) })] : [];
  });
  actions.forEach(({ action }) => action.reset().setEffectiveWeight(0).play());
  const release = () => {
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
  };
  return Object.freeze({ actions: Object.freeze(actions), release });
}

/**
 * Effective weight of each action still scheduled in its mixer. Not isRunning(): the gait clips
 * are posed by hand at time scale 0, which isRunning() reports as stopped.
 */
export function actionWeights<N extends string>(actions: readonly NamedAction<N>[]): readonly { readonly name: N; readonly weight: number }[] {
  return actions.map(({ name, action }) => ({ name, weight: action.enabled && action.isScheduled() ? action.getEffectiveWeight() : 0 }));
}
