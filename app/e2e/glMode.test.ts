import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasHardwareGl } from "./helpers/glMode.ts";

test("only PW_GL=metal renders on the GPU; unset or any other value is SwiftShader", () => {
  assert.equal(hasHardwareGl({ PW_GL: "metal" }), true);
  assert.equal(hasHardwareGl({}), false);
  assert.equal(hasHardwareGl({ PW_GL: "" }), false);
  assert.equal(hasHardwareGl({ PW_GL: "swiftshader" }), false);
  assert.equal(hasHardwareGl({ PW_GL: "METAL" }), false);
});

test("playwright.config picks the GPU launch flags through hasHardwareGl, so specs and config agree", () => {
  const config = readFileSync(new URL("../playwright.config.ts", import.meta.url), "utf8");
  assert.match(config, /hasHardwareGl\(process\.env\)/);
  assert.equal(/process\.env\.PW_GL\s*===/.test(config), false, "playwright.config compares PW_GL itself");
});

test("street-walk skips with a reason on SwiftShader instead of failing its presented-frame checks", () => {
  const spec = readFileSync(new URL("./street-walk.spec.ts", import.meta.url), "utf8");
  assert.match(spec, /test\.skip\(!hasHardwareGl\(process\.env\)/);
});
