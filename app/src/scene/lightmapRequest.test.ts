import test from "node:test";
import assert from "node:assert/strict";
import { lightmapRequested } from "./lightmapRequest.ts";

const flagged = { lightmap: true };

test("a material that asks for a lightmap always requests one (a missing uv1 stays a reportable export error)", () => {
  assert.equal(lightmapRequested(flagged, [], false), true);
  assert.equal(lightmapRequested(flagged, [{}], true), true);
});

test("an object-level flag applies only to primitives whose material carries a uv1 lightmap texture", () => {
  // e.g. arcade_upper_windows_glass: the object is flagged, its glow primitive is deliberately unbaked.
  assert.equal(lightmapRequested({ uv_scale: 2 }, [flagged], false), false);
  assert.equal(lightmapRequested({ uv_scale: 2 }, [{}, flagged], true), true);
});

test("nothing flagged requests nothing", () => {
  assert.equal(lightmapRequested({}, [{}, null, undefined], true), false);
  assert.equal(lightmapRequested(undefined, [], false), false);
});
