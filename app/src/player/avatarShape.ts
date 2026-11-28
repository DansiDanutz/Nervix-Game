/**
 * Avatar proportions and palette (no runtime imports: unit-tested with Node type stripping).
 *
 * The player is the skinned K1 figure (FIGURE_HEIGHT_M, like every figure in the world); this
 * stylised pawn is only its fallback when the kit fails, and is scaled to the same height. The
 * arrival camera is fixed by contract (3 m behind, eye 1.98 m, FOV 55, over the right shoulder),
 * which keeps the figure in the left third, below the horizon and clear of the fountain and the
 * cafe (cameraRig.test.ts, e2e/arrival.spec.ts). Collision (PLAYER_RADIUS) is unchanged.
 */


/** Full-size build in metres (head top at 1.63 m), before AVATAR_SCALE. */
export const AVATAR_BUILD = Object.freeze({
  legRadius: 0.085,
  legLength: 0.36,
  legY: 0.27,
  legX: 0.1,
  bodyRadius: 0.25,
  bodyLength: 0.42,
  bodyY: 0.86,
  beltY: 0.7,
  beltRadius: 0.262,
  beltHeight: 0.07,
  headRadius: 0.21,
  headY: 1.42,
  hairRadius: 0.222,
  /** Hair cap opening below the crown (rad from the top) and its backward tilt (rad). */
  hairCover: 1.45,
  hairTilt: -0.35,
  eyeY: 1.45,
  eyeX: 0.075,
  eyeRadius: 0.035,
});


/**
 * Every figure in the world stands this tall: the K1 kit's height_m (kits/k1/manifest.json),
 * doorways being 2.1 m (docs/ASSETS.md). The skinned player, NPCs, pedestrians and the remote
 * crowd (its K1 figure, the pawn stand-in and the far impostor) all use it.
 */
export const FIGURE_HEIGHT_M = 1.8;
/** Half the K1 shoulder width (m): the far crowd impostor's radius. */
export const FIGURE_RADIUS_M = 0.26;

/** Head-top height of the full-size build (m), before AVATAR_SCALE. */
export const AVATAR_BUILD_HEIGHT = AVATAR_BUILD.headY + AVATAR_BUILD.headRadius;
/** Uniform scale that stands the pawn build at FIGURE_HEIGHT_M. */
export const AVATAR_SCALE = FIGURE_HEIGHT_M / AVATAR_BUILD_HEIGHT;
/** Head-top height of the scaled avatar (m): FIGURE_HEIGHT_M. */
export const AVATAR_HEIGHT = AVATAR_BUILD_HEIGHT * AVATAR_SCALE;
/** Widest radius of the scaled avatar (m). */
export const AVATAR_RADIUS = AVATAR_BUILD.beltRadius * AVATAR_SCALE;

export interface AvatarPalette {
  tunic: string;
  trim: string;
  legs: string;
  skin: string;
  hair: string;
  eyes: string;
}

/** Local player: A01 teal tunic, gold belt, plum trousers. */
export const LOCAL_PALETTE: Readonly<AvatarPalette> = Object.freeze({
  tunic: "#2f7a76",
  trim: "#c9993f",
  legs: "#5a2a44",
  skin: "#e2b08a",
  hair: "#3b2418",
  eyes: "#2b2118",
});

/** Other players: terracotta tunic so they read apart from the local avatar. */
export const REMOTE_PALETTE: Readonly<AvatarPalette> = Object.freeze({
  tunic: "#b5651d",
  trim: "#e0c07a",
  legs: "#4a3328",
  skin: "#f0c9a0",
  hair: "#5b3a22",
  eyes: "#2b2118",
});
