"""Step E: the pre-arrival M0/M1 builders are retired (pure Python, no Blender needed).

The arrival pipeline (scripts/build-district.mjs) is the only district builder. These scripts
built or overwrote the district .blend outside it, so they must not come back, and no runbook,
CI file or script may tell anyone to run them.

Run:  python3 -m unittest discover -s blender/tests -p 'test_no_legacy_builders.py' -v
"""

import os
import re
import unittest

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
RETIRED = (
    "build_district.py",
    "build_m0.py",
    "export_glb.py",
    "edit_building.py",
    "validate_scene.py",
    "validate_district.py",
)
# Places that tell someone (or something) to run a script. History (PROGRESS.md) and the
# architecture notes that record the retirement are deliberately not scanned.
RUNBOOKS = ("BLENDER_GUIDE.md", "README.md", os.path.join("docs", "ENVIRONMENT.md"))
CODE_DIRS = ("scripts", ".github", os.path.join("blender", "scripts"), os.path.join("blender", "tests"))
CODE_EXT = (".py", ".mjs", ".js", ".ts", ".yml", ".yaml", ".json", ".sh")
THIS_FILE = os.path.abspath(__file__)
SCRIPT_REF = re.compile(r"(?:blender/)?scripts/[\w.-]+\.(?:py|mjs)")
# Named by a runbook ahead of its PR. scripts/build-district.mjs lands with Step B (PR #36);
# remove it from this tuple once that merges.
PENDING_SCRIPTS = ("scripts/build-district.mjs",)


def _code_files():
    for top in CODE_DIRS:
        for dirpath, dirnames, filenames in os.walk(os.path.join(ROOT, top)):
            dirnames[:] = [d for d in dirnames if d != "__pycache__"]
            for name in filenames:
                path = os.path.join(dirpath, name)
                if name.endswith(CODE_EXT) and os.path.abspath(path) != THIS_FILE:
                    yield path


def _mentions(path):
    with open(path, encoding="utf-8", errors="replace") as handle:
        text = handle.read()
    return [name for name in RETIRED if name in text]


class LegacyBuildersRetired(unittest.TestCase):
    def test_retired_scripts_are_gone(self):
        present = [n for n in RETIRED if os.path.exists(os.path.join(ROOT, "blender", "scripts", n))]
        self.assertEqual(present, [], "retired builders still in blender/scripts")

    def test_no_runbook_runs_a_retired_script(self):
        hits = {}
        for rel in RUNBOOKS:
            path = os.path.join(ROOT, rel)
            if os.path.exists(path) and _mentions(path):
                hits[rel] = _mentions(path)
        self.assertEqual(hits, {}, "runbooks still name retired builders")

    def test_no_code_or_ci_references_a_retired_script(self):
        hits = {os.path.relpath(p, ROOT): _mentions(p) for p in _code_files() if _mentions(p)}
        self.assertEqual(hits, {}, "code or CI still names retired builders")

    def test_every_script_a_runbook_names_exists(self):
        named = set()
        for runbook in RUNBOOKS:
            path = os.path.join(ROOT, runbook)
            if os.path.exists(path):
                with open(path, encoding="utf-8") as fh:
                    named.update(SCRIPT_REF.findall(fh.read()))
        missing = sorted(
            n for n in named if n not in PENDING_SCRIPTS and not os.path.exists(os.path.join(ROOT, n))
        )
        self.assertEqual(missing, [], "runbooks name scripts that do not exist")


if __name__ == "__main__":
    unittest.main()
