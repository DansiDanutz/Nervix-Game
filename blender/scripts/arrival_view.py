"""Game view exposure of the arrival slice (pure Python, no Blender needed; tested in blender/tests).

The bake and the Blender renders are graded under AgX at build_arrival_slice.EXPOSURE stops. The
game frame read dark and hazy against A01, so the game view adds GAME_EXPOSURE_LIFT stops on top
(clarity plan A2, x1.3: view exposure 1.2311 -> 1.6). Chosen by measurement with 16x anisotropy:
both backends' A01 first-frame scores rose with no clipped lamp or dome pixel; 1.75 was measured
too and rejected by judgement (docs/evidence/clarity-a/README.md). Kept here so a re-export keeps it.
"""

# log2(1.6) - 0.3 to five places: 2 ** (0.3 + lift) = 1.599998, which rounds to exactly 1.6.
GAME_EXPOSURE_LIFT = 0.37807
VIEW_EXPOSURE_DIGITS = 4


def view_exposure(exposure_stops):
    """Linear view exposure for the manifest's lighting.view: the grade plus the game lift."""
    return round(2.0 ** (exposure_stops + GAME_EXPOSURE_LIFT), VIEW_EXPOSURE_DIGITS)
