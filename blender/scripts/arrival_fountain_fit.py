"""Fit of the Rodin fountain centrepiece into the A01 basin (pure Python, no Blender API).

The source mesh (blender/assets/fountain/rodin_fountain.glb, Z up, centred on the origin) is a
near-uniform classical piece: fluted pedestal, scalloped lower bowl, baluster stem, small upper
bowl, pinecone finial. A uniform scale either makes the lower bowl too narrow for the wide A01
basin or the stem a tower. So the fit is non-uniform and piecewise in source z:

  * height: three sections (lower = plinth to lower lip, stem = lower lip to upper-bowl foot,
    upper = upper bowl and finial), each with its own z scale; the stem is squashed most;
  * radius: a scale that is a piecewise-linear function of source z (wide for the lower bowl,
    narrower for the stem, in between for the upper bowl and finial).

SOURCE holds the landmarks measured on the decimated asset (radial max and downward raycasts).
"""

from dataclasses import dataclass

BASIN_R = 4.0               # octagon circumradius of the A01 basin
WALL_T = 0.32
POOL_FLOOR = 0.42

TARGET_LOWER_LIP_R = 2.3    # wide lower bowl: falls land in open water well inside the wall
TARGET_LOWER_LIP_Z = 1.78   # same lip height as the former lathe bowl (frieze and urns stay in scale)
STEM_Z_SCALE = 1.1          # baluster stem, squashed
UPPER_Z_SCALE = 1.6         # upper bowl and finial
STEM_R_SCALE = 2.4
UPPER_R_SCALE = 2.8
LIP_BAND = (-0.22, -0.12)   # source z over which the lower-bowl radius scale eases into the stem's
UPPER_BAND = (0.26, 0.32)   # source z over which the stem radius scale eases into the upper bowl's


@dataclass(frozen=True)
class SourceProfile:
    base_z: float           # underside of the plinth
    base_r: float           # plinth radius
    lower_lip_z: float      # top of the lower bowl rim
    lower_lip_r: float      # outer edge of the lower bowl rim
    lower_inner_r: float    # inner edge of the lower bowl rim (where the water surface meets it)
    stem_top_z: float       # foot of the upper bowl
    upper_lip_z: float
    upper_lip_r: float
    upper_inner_r: float
    top_z: float            # tip of the pinecone finial


SOURCE = SourceProfile(
    base_z=-0.9424, base_r=0.394,
    lower_lip_z=-0.251, lower_lip_r=0.726, lower_inner_r=0.60,
    stem_top_z=0.30,
    upper_lip_z=0.489, upper_lip_r=0.285, upper_inner_r=0.21,
    top_z=0.9381,
)


def piecewise(knots, x):
    """Linear interpolation through sorted (x, y) knots, clamped to the end values."""
    if x <= knots[0][0]:
        return knots[0][1]
    for (x0, y0), (x1, y1) in zip(knots, knots[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return knots[-1][1]


@dataclass(frozen=True)
class FountainFit:
    z_knots: tuple          # (source z, fitted z)
    r_knots: tuple          # (source z, radial scale)

    def z(self, src_z):
        return piecewise(self.z_knots, src_z)

    def r_scale(self, src_z):
        return piecewise(self.r_knots, src_z)

    def apply(self, x, y, z):
        s = self.r_scale(z)
        return x * s, y * s, self.z(z)

    def section_z_scale(self, section):
        k = {"lower": 0, "stem": 1, "upper": 2}[section]
        (z0, f0), (z1, f1) = self.z_knots[k], self.z_knots[k + 1]
        return (f1 - f0) / (z1 - z0)


@dataclass(frozen=True)
class FountainLandmarks:
    base_z: float
    lower_lip_r: float
    lower_lip_z: float
    lower_inner_r: float
    upper_lip_r: float
    upper_lip_z: float
    upper_inner_r: float
    top_z: float


def build_fit(src=SOURCE):
    lip_z = TARGET_LOWER_LIP_Z
    stem_z = lip_z + (src.stem_top_z - src.lower_lip_z) * STEM_Z_SCALE
    top = stem_z + (src.top_z - src.stem_top_z) * UPPER_Z_SCALE
    z_knots = ((src.base_z, POOL_FLOOR), (src.lower_lip_z, lip_z), (src.stem_top_z, stem_z), (src.top_z, top))
    lower = TARGET_LOWER_LIP_R / src.lower_lip_r
    r_knots = ((LIP_BAND[0], lower), (LIP_BAND[1], STEM_R_SCALE),
               (UPPER_BAND[0], STEM_R_SCALE), (UPPER_BAND[1], UPPER_R_SCALE))
    return FountainFit(z_knots=z_knots, r_knots=r_knots)


def landmarks(fit, src=SOURCE):
    def r(radius, z):
        return radius * fit.r_scale(z)

    return FountainLandmarks(
        base_z=fit.z(src.base_z),
        lower_lip_r=r(src.lower_lip_r, src.lower_lip_z), lower_lip_z=fit.z(src.lower_lip_z),
        lower_inner_r=r(src.lower_inner_r, src.lower_lip_z),
        upper_lip_r=r(src.upper_lip_r, src.upper_lip_z), upper_lip_z=fit.z(src.upper_lip_z),
        upper_inner_r=r(src.upper_inner_r, src.upper_lip_z),
        top_z=fit.z(src.top_z),
    )
