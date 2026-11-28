import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { formatLine, mergeEnv, parseArgs, renderEnvFile } from "./env-file.mjs";

const SCRIPT = join(import.meta.dirname, "env-file.mjs");

describe("env-file", () => {
  test("merges: base, minus --unset, plus --set (set wins)", () => {
    const merged = mergeEnv({ A: "1", B: "2", SECRET: "s" }, parseArgs(["--set", "B=3", "--set", "C=x=y", "--unset", "A"]));
    assert.deepEqual({ ...merged }, { B: "3", SECRET: "s", C: "x=y" });
  });

  test("does not mutate the base object", () => {
    const base = Object.freeze({ A: "1" });
    mergeEnv(base, { set: { A: "2" } });
    assert.equal(base.A, "1");
  });

  test("quotes each value with a quote character it does not contain", () => {
    assert.equal(formatLine("A", "plain"), "A='plain'");
    assert.equal(formatLine("A", "it's"), `A="it's"`);
    assert.equal(formatLine("A", `it's "q"`), "A=`it's \"q\"`");
    assert.equal(formatLine("URL", "postgres:///d?host=%2Fx&port=5433"), "URL='postgres:///d?host=%2Fx&port=5433'");
  });

  test("refuses newlines and unquotable values, naming only the key", () => {
    assert.throws(() => formatLine("K", "a\nb"), (e) => /K has a newline/.test(e.message) && !e.message.includes("a\nb"));
    assert.throws(() => formatLine("K", `'"\``), /K contains every quote/);
    assert.throws(() => formatLine("1BAD", "x"), /invalid variable name/);
    assert.throws(() => mergeEnv([], {}), /JSON object/);
  });

  test("node --env-file reads back exactly the values written (round trip)", () => {
    const dir = mkdtempSync("/private/tmp/nxiso-env-");
    try {
      const values = { PLAIN: "v", URL: "postgres:///nervix_world_demo?host=%2Fusr%2Flocal%2Fnervix-demo%2Fstate%2Fpgsock&port=5433", HASH: "a#b c", QUOTE: "it's", BOTH: `it's "x"`, DOLLAR: "$HOME" };
      const file = join(dir, "t.env");
      writeFileSync(file, renderEnvFile(values));
      const out = spawnSync(process.execPath, [`--env-file=${file}`, "-p", `JSON.stringify(Object.fromEntries(${JSON.stringify(Object.keys(values))}.map((k) => [k, process.env[k]])))`], { encoding: "utf8", env: {} });
      assert.equal(out.status, 0, out.stderr);
      assert.deepEqual(JSON.parse(out.stdout), values);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("CLI: plutil-style JSON on stdin to a sorted env file; never echoes values on error", () => {
    const ok = spawnSync(process.execPath, [SCRIPT, "--set", "PORT=28810"], { input: JSON.stringify({ Z: "z", A: "a" }), encoding: "utf8" });
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(ok.stdout, "A='a'\nPORT='28810'\nZ='z'\n");
    const bad = spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify({ TOKEN: "sekrit\nline" }), encoding: "utf8" });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /TOKEN has a newline/);
    assert.doesNotMatch(bad.stderr + bad.stdout, /sekrit/);
    const notJson = spawnSync(process.execPath, [SCRIPT], { input: "nope", encoding: "utf8" });
    assert.equal(notJson.status, 1);
    assert.match(notJson.stderr, /stdin is not JSON/);
  });
});
