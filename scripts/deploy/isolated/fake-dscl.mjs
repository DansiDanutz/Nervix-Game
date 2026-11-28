#!/usr/bin/env node
/**
 * Test double for dscl / sysadminctl / dseditgroup (create-user.test.mjs only).
 * State lives in the JSON file named by FAKE_DS: { users: {name: attrs}, groups: {...}, members: {group: [user]} }.
 * Every mutating call is appended to FAKE_DS + ".log". Invoked as:
 *   fake-dscl.mjs dscl . -read|-list|-create|-delete|-search ...
 *   fake-dscl.mjs sysadminctl -addUser NAME ... (FAKE_SYSADMINCTL=refuse|create)
 *   fake-dscl.mjs dseditgroup -o checkmember|edit ...
 */

import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

const file = process.env.FAKE_DS;
const state = JSON.parse(readFileSync(file, "utf8"));
const save = () => writeFileSync(file, JSON.stringify(state, null, 2));
const record = (line) => appendFileSync(`${file}.log`, `${line}\n`);
const [tool, ...args] = process.argv.slice(2);

const table = (path) => {
  const [, kind, name] = path.split("/");
  return { records: kind === "Users" ? state.users : state.groups, name };
};

function dscl([, op, path, ...rest]) {
  const { records, name } = table(path);
  if (op === "-read") {
    const rec = records[name];
    if (!rec) return 56;
    const keys = rest.length ? rest : Object.keys(rec);
    for (const k of keys) if (k in rec) console.log(`${k}: ${rec[k]}`);
    if (rest.length && !(rest[0] in rec) && rest[0] !== "RecordName") return 181;
    if (rest[0] === "RecordName") console.log(`RecordName: ${name}`);
    return 0;
  }
  if (op === "-list") {
    for (const [n, rec] of Object.entries(records)) console.log(`${n}${rest[0] ? ` ${rec[rest[0]] ?? ""}` : ""}`);
    return 0;
  }
  if (op === "-search") {
    for (const [n, rec] of Object.entries(records)) if (String(rec[rest[0]]) === rest[1]) console.log(`${n}\t\t${rest[0]} = (${rest[1]})`);
    return 0;
  }
  if (op === "-delete") {
    const rec = records[name];
    if (!rec || (rest.length && !(rest[0] in rec))) return 181;
    if (rest.length) delete rec[rest[0]];
    else delete records[name];
    save();
    record(`dscl -delete ${path} ${rest.join(" ")}`.trim());
    return 0;
  }
  if (op === "-create") {
    records[name] = { ...(records[name] ?? {}), ...(rest.length ? { [rest[0]]: rest[1] } : {}) };
    save();
    record(`dscl -create ${path} ${rest.join(" ")}`.trim());
    return 0;
  }
  return 2;
}

function sysadminctl(argv) {
  record(`sysadminctl ${argv.join(" ")}`);
  if (process.env.FAKE_SYSADMINCTL !== "create") return 1;
  const opt = (flag) => argv[argv.indexOf(flag) + 1];
  // Like the real one without -password: a ShadowHash authority on the record.
  state.users[opt("-addUser")] = { UniqueID: opt("-UID"), PrimaryGroupID: "20", UserShell: "/bin/zsh", NFSHomeDirectory: "/Users/x", AuthenticationAuthority: ";ShadowHash;HASHLIST:<SALTED-SHA512-PBKDF2>" };
  state.members.staff = [...(state.members.staff ?? []), opt("-addUser")];
  save();
  return 0;
}

function dseditgroup(argv) {
  const op = argv[1];
  if (op === "checkmember") {
    const user = argv[argv.indexOf("-m") + 1];
    return (state.members[argv.at(-1)] ?? []).includes(user) ? 0 : 1;
  }
  if (op === "edit") {
    const user = argv[argv.indexOf("-d") + 1];
    const group = argv.at(-1);
    state.members[group] = (state.members[group] ?? []).filter((u) => u !== user);
    save();
    record(`dseditgroup -d ${user} ${group}`);
    return 0;
  }
  return 2;
}

const handlers = { dscl, sysadminctl, dseditgroup };
process.exit(handlers[tool](args));
