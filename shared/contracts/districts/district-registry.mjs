/**
 * The district registry: every district spec that passed its own checks and the cross-spec
 * rules, looked up by id. check-world keeps its own loader and output; it shares only the
 * spec-file rule (NOT_SPECS, isSpecFile) with this module.
 *
 * A district has one canonical id (its spec file is `<id>.json`) and scoped aliases. The
 * presence alias is the district's name on the presence wire (the app's `district` in join).
 * The schema pins `version` to 1, so a spec of any other version is refused, never migrated.
 */
import { readdirSync } from "node:fs";
import { basename, join } from "node:path";

import { crossSpecConsistency, loadSpec } from "./district-spec.mjs";

/** The district a client gets when it names none. */
export const DEFAULT_DISTRICT_ID = "nervix_city_district_01";
/** Files in the spec dir that are not district specs. */
export const NOT_SPECS = Object.freeze(new Set(["district.schema.json", "known-drift.json"]));
/** Is `name` (a plain file name in the spec dir) a district spec? */
export const isSpecFile = (name) => name.endsWith(".json") && !NOT_SPECS.has(name);

const presenceAlias = (spec) => spec.aliases.find((a) => a.scope === "presence")?.id;
const nameErrors = (file, spec) => (file === `${spec.id}.json` ? [] : [`the file name must be ${spec.id}.json`]);
/** The file a cross-spec message blames: its "<file>: " prefix. */
const blamedFile = (message) => message.slice(0, message.indexOf(": "));

/**
 * loaded is [{ file, spec, errors }] (errors: the spec's own schema and consistency errors).
 * Returns a frozen { ids, errors, defaultId, get(id), byPresenceName(name), presenceNameOf(id) }.
 * A spec with its own errors, a misnamed file or a cross-spec clash is left out of `ids`.
 * The file-name check runs only on a schema-valid spec, so invalid content (e.g. `null`) is reported, not thrown.
 */
export function createRegistry(loaded) {
  const checked = loaded.map(({ file, spec, errors }) => ({ file, spec, errors: errors.length ? [...errors] : nameErrors(file, spec) }));
  const own = checked.flatMap(({ file, errors }) => errors.map((m) => `${file}: ${m}`));
  const passing = checked.filter(({ errors }) => errors.length === 0);
  const cross = crossSpecConsistency(passing);
  const blamed = new Set(cross.map(blamedFile));
  const specs = new Map(passing.filter(({ file }) => !blamed.has(file)).map(({ spec }) => [spec.id, spec]));
  const byName = new Map([...specs.values()].flatMap((spec) => [[spec.id, spec], [presenceAlias(spec), spec]]).filter(([name]) => name));
  return Object.freeze({
    ids: Object.freeze([...specs.keys()].sort()),
    errors: Object.freeze([...own, ...cross]),
    defaultId: DEFAULT_DISTRICT_ID,
    get: (id) => specs.get(id),
    byPresenceName: (name) => byName.get(name),
    presenceNameOf: (id) => (specs.has(id) ? presenceAlias(specs.get(id)) : undefined),
  });
}

/** Loads every spec file in `specDir` (not recursive) plus `extraPaths`, then builds the registry. */
export function loadRegistry(specDir, schemaPath = join(specDir, "district.schema.json"), extraPaths = []) {
  const paths = [...readdirSync(specDir).filter(isSpecFile).sort().map((f) => join(specDir, f)), ...extraPaths];
  return createRegistry(paths.map((path) => ({ file: basename(path), ...loadSpec(path, schemaPath) })));
}
