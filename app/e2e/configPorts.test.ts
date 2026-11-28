import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_E2E } from "./ports.ts";

const config = readFileSync(new URL("../playwright.config.ts", import.meta.url), "utf8");

test("playwright.config takes its ports and database from e2ePorts, so E2E_* overrides apply", () => {
  assert.match(config, /e2ePorts\(/);
});

test("playwright.config hard-codes none of the default ports or the default database", () => {
  for (const literal of [String(DEFAULT_E2E.apiPort), String(DEFAULT_E2E.webPort), DEFAULT_E2E.db]) {
    assert.equal(config.includes(literal), false, `${literal} is hard-coded in playwright.config.ts`);
  }
});
