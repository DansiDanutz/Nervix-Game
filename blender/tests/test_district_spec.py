"""A1 drift test: the Blender side of the district spec (pure Python, no Blender needed).

shared/contracts/districts/<id>.json is the single source of truth. Until phase C switches the
scripts to read it, the values stay hardcoded in blender/scripts and this test binds each copy to
the spec. Modules that import bpy are read with ast (never imported); arrival_plots is pure and
is imported as the existing B2 test does.

Run:  python3 -m unittest discover -s blender/tests -p 'test_district_spec.py' -v
"""

import ast
import json
import math
import operator
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.join(HERE, "..", "scripts")
CONTRACTS = os.path.join(HERE, "..", "..", "shared", "contracts")
sys.path.insert(0, SCRIPTS)

import arrival_frontage as af  # noqa: E402
import arrival_plots as ap  # noqa: E402

SPEC_ID = "nervix_city_district_01"
TOL = 1e-6   # float tolerance; spec points carry 3 decimals, directions and yaws 6


def load_json(*parts):
    with open(os.path.join(CONTRACTS, *parts)) as fh:
        return json.load(fh)


SPEC = load_json("districts", f"{SPEC_ID}.json")

_OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv}


def literal(node, names=None):
    """Evaluates a constant expression: literals, + - * /, unary -, math.pi, X[i] and given names."""
    names = names or {}
    if isinstance(node, ast.Constant):
        return node.value
    if isinstance(node, (ast.Tuple, ast.List)):
        return tuple(literal(e, names) for e in node.elts)
    if isinstance(node, ast.Dict):
        return {literal(k, names): literal(v, names) for k, v in zip(node.keys, node.values)}
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
        return -literal(node.operand, names)
    if isinstance(node, ast.BinOp) and type(node.op) in _OPS:
        return _OPS[type(node.op)](literal(node.left, names), literal(node.right, names))
    if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id == "math":
        return getattr(math, node.attr)
    if isinstance(node, ast.Name) and node.id in names:
        return names[node.id]
    if isinstance(node, ast.Subscript):
        return literal(node.value, names)[literal(node.slice, names)]
    raise ValueError(f"not a constant expression: {ast.dump(node)[:120]}")


def parse(script):
    with open(os.path.join(SCRIPTS, script)) as fh:
        return ast.parse(fh.read(), filename=script)


def constants(script, names=None):
    """Top-level NAME = <constant> (and NAME_A, NAME_B = a, b) assignments of a script."""
    out = {}
    for node in parse(script).body:
        if not isinstance(node, ast.Assign) or len(node.targets) != 1:
            continue
        target = node.targets[0]
        try:
            value = literal(node.value, {**(names or {}), **out})
        except (ValueError, KeyError, TypeError, IndexError):
            continue
        if isinstance(target, ast.Name):
            out[target.id] = value
        elif isinstance(target, ast.Tuple) and all(isinstance(e, ast.Name) for e in target.elts):
            out.update({e.id: v for e, v in zip(target.elts, value)})
    return out


def markers(script, func, names):
    """Empties a build function creates: {object name: {location, custom props}}."""
    fn = next(n for n in parse(script).body if isinstance(n, ast.FunctionDef) and n.name == func)
    var_to_name, found = {}, {}
    for node in ast.walk(fn):
        if not isinstance(node, ast.Assign) or len(node.targets) != 1:
            continue
        t, v = node.targets[0], node.value
        if isinstance(t, ast.Name) and isinstance(v, ast.Call) and getattr(v.func, "attr", "") == "new":
            var_to_name[t.id] = v.args[0].value
            found[v.args[0].value] = {}
        elif isinstance(t, ast.Attribute) and isinstance(t.value, ast.Name) and t.attr == "location":
            found[var_to_name[t.value.id]]["location"] = literal(v, names)
        elif isinstance(t, ast.Subscript) and isinstance(t.value, ast.Name):
            found[var_to_name[t.value.id]][literal(t.slice)] = literal(v, names)
    return found


def dict_ids(script):
    """String values of every "id": "..." entry in dict literals of a script."""
    ids = set()
    for node in ast.walk(parse(script)):
        if isinstance(node, ast.Dict):
            for k, v in zip(node.keys, node.values):
                if isinstance(k, ast.Constant) and k.value == "id" and isinstance(v, ast.Constant):
                    ids.add(v.value)
    return ids


def by_id(kind, spec_id):
    """The spec's kind entry with this id, or a test failure that names it (not StopIteration)."""
    found = [x for x in SPEC[kind] if x["id"] == spec_id]
    if len(found) != 1:
        raise AssertionError(f"spec {kind} must hold exactly one {spec_id!r}, found {len(found)}")
    return found[0]


def door(spec_id):
    return by_id("doors", spec_id)


def venue(spec_id):
    return by_id("venues", spec_id)


class DriftCase(unittest.TestCase):
    def assertClose(self, got, want, msg=None):
        got, want = list(got), list(want)
        self.assertEqual(len(got), len(want), msg)
        for g, w in zip(got, want):
            self.assertAlmostEqual(g, w, delta=TOL, msg=f"{msg}: {got} != {want}")


class SpecHeaderTest(DriftCase):
    def test_spec_is_the_frozen_v1_contract_for_the_canonical_id(self):
        self.assertEqual((SPEC["contract"], SPEC["version"], SPEC["frozen"]), ("district", 1, True))
        self.assertEqual(SPEC["id"], SPEC_ID)

    def test_plot_district_is_an_alias(self):
        self.assertIn(SPEC["plot_district"], [a["id"] for a in SPEC["aliases"]])


class PlotSpecDriftTest(DriftCase):
    """arrival_plots.PLOT_SPECS (B2 door empties) against spec.plots."""

    def test_plot_ids_are_the_house_plots_contract_in_order(self):
        contract_ids = [p["id"] for p in load_json("house-plots.json")["plots"]]
        self.assertEqual([p["id"] for p in SPEC["plots"]], contract_ids)
        self.assertEqual([s.plot_id for s in ap.PLOT_SPECS], contract_ids)

    def test_plot_district_matches_arrival_plots(self):
        self.assertEqual(ap.DISTRICT, SPEC["plot_district"])

    def test_every_plot_matches_its_blender_spec(self):
        for s, p in zip(ap.PLOT_SPECS, SPEC["plots"], strict=True):
            self.assertEqual(s.facade, p["facade"], s.plot_id)
            self.assertEqual(ap.size_class(s.frontage), p["size_class"], s.plot_id)
            self.assertClose(s.door, p["door_blender"], f"{s.plot_id} door_blender")
            self.assertClose(s.outward, p["outward_blender"], f"{s.plot_id} outward_blender")
            self.assertEqual(ap.object_name(s), p["marker"], s.plot_id)

    def test_every_plot_matches_its_runtime_record(self):
        for s, p in zip(ap.PLOT_SPECS, SPEC["plots"], strict=True):
            rec = ap.plot_record(s)
            self.assertClose(rec["door"], p["door_runtime"], f"{s.plot_id} door_runtime")
            self.assertClose(rec["outward"], p["outward_runtime"], f"{s.plot_id} outward_runtime")
            self.assertAlmostEqual(rec["yaw"], p["yaw"], delta=TOL, msg=s.plot_id)


class ExporterDriftTest(DriftCase):
    """export_arrival_slice.py constants (imports bpy, so read with ast)."""

    @classmethod
    def setUpClass(cls):
        cls.c = constants("export_arrival_slice.py")

    def test_bounds(self):
        b = SPEC["bounds"]["blender"]
        self.assertClose(self.c["BOUNDS_BLENDER"], (b["x0"], b["x1"], b["y0"], b["y1"]), "BOUNDS_BLENDER")

    def test_spawn_yaw(self):
        self.assertAlmostEqual(self.c["SPAWN_YAW"], SPEC["spawn"]["yaw"], delta=TOL)

    def test_glb_budget(self):
        glb = SPEC["budgets"]["glb"]
        self.assertEqual(self.c["GLB"], glb["file"])
        self.assertEqual(self.c["MAX_BYTES"], glb["bytes_below"])
        self.assertEqual(self.c["MAX_TRIS"], glb["triangles_below"])
        self.assertIn(glb["asset_id"], dict_ids("export_arrival_slice.py"))

    def test_chunks(self):
        self.assertEqual(list(self.c["REQUIRED_CHUNKS"]), SPEC["chunks"]["required"])
        self.assertEqual(self.c["DISTRICT_CHUNK_COLLECTIONS"], SPEC["chunks"]["collections"])

    def test_openpoker_exporter_district_is_the_canonical_id(self):
        self.assertEqual(constants("export_openpoker_slice.py")["DISTRICT"], SPEC["id"])


class MarkerDriftTest(DriftCase):
    """build_arrival_slice.add_markers: the spawn and test builder door empties."""

    @classmethod
    def setUpClass(cls):
        names = {"HOUSE_DOOR_X": af.HOUSE_DOOR_X, "HOUSE_Y": af.HOUSE_Y}
        cls.m = markers("build_arrival_slice.py", "add_markers", names)

    def test_spawn_marker(self):
        self.assertClose(self.m["arrival_spawn"]["location"], SPEC["spawn"]["blender"], "arrival_spawn")

    def test_test_builder_door_marker(self):
        d = door("test_builder_door")
        got = self.m[d["marker"]]
        self.assertClose(got["location"], d["position_blender"], d["marker"])
        self.assertClose(got["outward_blender"][:2], d["outward_blender"], "outward_blender")
        self.assertEqual(got["nervix_slot"], d["slot"])

    def test_test_builder_door_is_the_plot_door(self):
        d = door("test_builder_door")
        plot = next(p for p in SPEC["plots"] if p["id"] == d["plot_id"])
        self.assertClose(plot["door_blender"], d["position_blender"], d["plot_id"])


class VenueDriftTest(DriftCase):
    """OpenPoker (the casino): openpoker_common + openpoker_facade + arrival_casino (ast)."""

    def test_threshold_is_facade_offset_plus_local_threshold(self):
        offset = constants("openpoker_common.py")["FACADE_OFFSET"]
        local = constants("openpoker_facade.py")["THRESHOLD_LOCAL"]
        got = [a + b for a, b in zip(offset, local)]
        self.assertClose(got, venue("openpoker")["threshold_blender"], "openpoker threshold")

    def test_arrival_casino_front_is_the_threshold_plane(self):
        front = constants("arrival_casino.py")["FRONT_Y1"]
        self.assertAlmostEqual(front, venue("openpoker")["threshold_blender"][1], delta=TOL)


class PlaceIdDriftTest(DriftCase):
    def test_spec_place_ids_are_contract_place_ids(self):
        known = {p["id"] for p in load_json("place-ids.json")["places"]}
        used = [SPEC["place_id"]] + [d["place_id"] for d in SPEC["doors"]] + [v["place_id"] for v in SPEC["venues"]]
        self.assertEqual([u for u in used if u not in known], [])


if __name__ == "__main__":
    unittest.main()
