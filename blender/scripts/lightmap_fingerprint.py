"""Fingerprint of a lightmap UV layout: the atlas a bake writes is only valid for this exact layout.

Pure Python (no bpy) so it is unit-tested outside Blender; arrival_bake.py feeds it the loop UVs.
Each object's UVs are hashed in loop order (a face reorder samples other texels per loop, so it
counts as a different layout), objects in name order, every coordinate rounded to a QUANTUM grid.
The rounding is not a noise tolerance: a value sitting on a half-quantum boundary can still flip.
It is exact for what it guards, since the unwrap is deterministic (build-district --check).
"""

import hashlib
import struct
from typing import Iterable, Mapping, Sequence, Tuple

QUANTUM = 2.0 ** -20


def uv_fingerprint(named_uvs: Iterable[Tuple[str, Sequence[float]]]) -> str:
    """sha256 hex over (name, flat loop UVs) pairs, independent of the order the pairs arrive in."""
    digest = hashlib.sha256()
    for name, uvs in sorted(named_uvs, key=lambda pair: pair[0]):
        quantized = [int(round(v / QUANTUM)) for v in uvs]
        digest.update(name.encode("utf-8") + b"\0")
        digest.update(struct.pack("<q", len(quantized)))
        digest.update(struct.pack(f"<{len(quantized)}q", *quantized))
    return digest.hexdigest()


def check_reusable(meta: Mapping, names: Sequence[str], fingerprint: str, image_sha256: str, source: str) -> None:
    """SystemExit unless the atlas described by meta was baked for exactly these objects and layout,
    and the atlas image on disk is the one that bake wrote (image_sha256 of the JPEG)."""
    if sorted(names) != meta["objects"]:
        missing = sorted(set(meta["objects"]) - set(names))
        extra = sorted(set(names) - set(meta["objects"]))
        raise SystemExit(f"bake set differs from {source} (missing {missing[:5]}, extra {extra[:5]}): "
                         "rebake without --reuse")
    recorded = meta.get("uv_sha256")
    if recorded is None:
        raise SystemExit(f"{source} records no uv_sha256 (baked before the layout check); "
                         f"current layout is {fingerprint}: rebake without --reuse")
    if recorded != fingerprint:
        raise SystemExit(f"lightmap UV layout differs from the one {source} was baked against "
                         f"(recorded {recorded}, current {fingerprint}): rebake without --reuse")
    if meta.get("image_sha256") != image_sha256:
        raise SystemExit(f"atlas image is not the one {source} describes (recorded "
                         f"{meta.get('image_sha256')}, on disk {image_sha256}): rebake without --reuse")
