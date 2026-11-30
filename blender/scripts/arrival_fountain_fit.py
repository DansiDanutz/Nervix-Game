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
The water is attached to the fitted landmarks here too (water_layout, stream_points,
curtain_sheets), so the attachment maths is tested without Blender.
"""

import math
from dataclasses import dataclass

TAU = 2 * math.pi

BASIN_R = 4.0               # octagon circumradius of the A01 basin
WALL_T = 0.32
POOL_FLOOR = 0.42

TARGET_LOWER_LIP_R = 2.3    # wide lower bowl: falls land in open water well inside the wall
TARGET_LOWER_LIP_Z = 1.78   # same lip height as the former lathe bowl (frieze and urns stay in scale)
# Review r1: a 1.1 z scale against a 2.4 radial scale read as a squashed stem. The stem and the
# upper bowl now keep a z/r aspect of about 0.75 (a uniform fit is 1.0). The lower section cannot
# follow: its z scale is fixed by the pool floor and the 1.78 lip, its radial scale by the 2.30 lip.
STEM_Z_SCALE = 1.5          # baluster stem
UPPER_Z_SCALE = 1.8         # upper bowl and finial
STEM_R_SCALE = 2.0
UPPER_R_SCALE = 2.5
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
    # Water surfaces (downward raycasts): the lower bowl's rim top is flat from r 0.60 to 0.68 at
    # z -0.251 and its floor drops below -0.29 inside r 0.55, so the surface sits just under the
    # rim and its edge hides under it; the upper bowl is shallow (0.47 to 0.49), so it brims.
    lower_water_z: float
    lower_water_r: float
    upper_water_z: float
    upper_water_r: float


SOURCE = SourceProfile(
    base_z=-0.9424, base_r=0.394,
    lower_lip_z=-0.251, lower_lip_r=0.726, lower_inner_r=0.60,
    stem_top_z=0.30,
    upper_lip_z=0.489, upper_lip_r=0.285, upper_inner_r=0.21,
    top_z=0.9381,
    lower_water_z=-0.27, lower_water_r=0.62,
    upper_water_z=0.493, upper_water_r=0.26,
)

# Runtime mesh-name contract (export, bake and app/src/scene/fountainWater.ts match on these).
MESH_BASIN = "fountain_basin"       # manifest fountain.radius
MESH_TIERS = "fountain_tiers"       # manifest fountain.top_y
MESH_WATER = "fountain_water"       # pool shader, never baked
MESH_FALLS = "fountain_falls"       # stream shader, never baked
MESH_CURTAIN = "fountain_falls_curtain"  # faint curtain shader (review r1), never baked
MESH_SPLASH = "fountain_splash"     # foam shader, never baked
URN_PREFIX = "fountain_urn_"

CURTAIN_SHEETS = 8                  # review r1: a closed 360 deg curtain hid the lower bowl
CURTAIN_SHEET_DEG = 18.0            # each sheet; 8 x 18 deg leaves 60% of the lip open
CURTAIN_COLS = 3                    # quads across one sheet
CURTAIN_OUT = 0.3                   # how far the sheet bows out from the lip (m)
CURTAIN_ROWS = (0.0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1.0)
CROWN_FRACTION = 0.8                # crown arcs land at this fraction of the upper inner radius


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


@dataclass(frozen=True)
class WaterLayout:
    lower_z: float
    lower_r: float
    upper_z: float
    upper_r: float
    crown_r: float          # where the crown arcs land in the upper water


def water_layout(fit, src=SOURCE):
    marks = landmarks(fit, src)
    return WaterLayout(
        lower_z=fit.z(src.lower_water_z), lower_r=src.lower_water_r * fit.r_scale(src.lower_water_z),
        upper_z=fit.z(src.upper_water_z), upper_r=src.upper_water_r * fit.r_scale(src.upper_water_z),
        crown_r=CROWN_FRACTION * marks.upper_inner_r,
    )


def fall_point(lip_r, lip_z, land_z, out, t):
    """(r, z) at t in [0, 1] of a fall that leaves the lip and lands out metres further out."""
    return lip_r + out * t ** 0.6, lip_z - (lip_z - land_z) * t * t


def stream_points(lip_r, lip_z, land_z, angle, out, n=8):
    """Polyline (x, y, z) of a stream leaving the lip at angle and landing on land_z."""
    pts = []
    for k in range(n):
        r, z = fall_point(lip_r, lip_z, land_z, out, k / (n - 1))
        pts.append((r * math.cos(angle), r * math.sin(angle), z))
    return tuple(pts)


def curtain_sheets(lip_r, lip_z, land_z, sheets=CURTAIN_SHEETS, width_deg=CURTAIN_SHEET_DEG,
                   cols=CURTAIN_COLS, out=CURTAIN_OUT, rows=CURTAIN_ROWS):
    """Narrow sheets of falling water around the lip, with open gaps between them.

    Returns a tuple of quads (four (x, y, z) points), grouped sheet by sheet."""
    half = math.radians(width_deg) / 2
    profile = [fall_point(lip_r, lip_z, land_z, out, t) for t in rows]
    quads = []
    for s in range(sheets):
        mid = TAU * s / sheets
        angles = [mid - half + 2 * half * c / cols for c in range(cols + 1)]
        for (r0, z0), (r1, z1) in zip(profile, profile[1:]):
            for a0, a1 in zip(angles, angles[1:]):
                quads.append(((r0 * math.cos(a0), r0 * math.sin(a0), z0), (r0 * math.cos(a1), r0 * math.sin(a1), z0),
                              (r1 * math.cos(a1), r1 * math.sin(a1), z1), (r1 * math.cos(a0), r1 * math.sin(a0), z1)))
    return tuple(quads)
