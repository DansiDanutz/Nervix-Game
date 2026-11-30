/**
 * District spec tooling with no dependencies: a validator for the subset of JSON Schema
 * draft 2020-12 that district.schema.json uses, and the cross-field consistency rules a
 * schema cannot express (runtime values are the converted Blender values, ids are unique).
 *
 * validateSchema throws on a keyword it does not implement, so the schema can never use a
 * rule that is silently ignored. Both functions return a list of "<path>: <problem>" strings.
 */
import { readFileSync } from "node:fs";

const ANNOTATIONS = new Set(["$schema", "$id", "$comment", "$defs", "title", "description", "default", "examples"]);
const KEYWORDS = new Set([
  "$ref", "type", "const", "enum", "properties", "required", "additionalProperties", "minProperties",
  "items", "prefixItems", "minItems", "maxItems", "uniqueItems", "minimum", "maximum",
  "exclusiveMinimum", "exclusiveMaximum", "pattern", "minLength",
]);

const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
const isType = (v, t) => (t === "integer" ? Number.isInteger(v) : t === "number" ? typeof v === "number" && Number.isFinite(v) : typeOf(v) === t);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const show = (v) => JSON.stringify(v);

function resolveRef(root, ref) {
  if (!ref.startsWith("#/")) throw new Error(`unsupported $ref ${ref}: only local #/ pointers`);
  const target = ref.slice(2).split("/").reduce((node, key) => node?.[key], root);
  if (target === undefined) throw new Error(`unresolved $ref ${ref}`);
  return target;
}

function checkKeywords(schema) {
  for (const key of Object.keys(schema)) {
    if (!KEYWORDS.has(key) && !ANNOTATIONS.has(key)) throw new Error(`unsupported schema keyword "${key}"`);
  }
}

function validateNumber(schema, value, path) {
  const out = [];
  if (schema.minimum !== undefined && value < schema.minimum) out.push(`${path}: ${value} is below the minimum ${schema.minimum}`);
  if (schema.maximum !== undefined && value > schema.maximum) out.push(`${path}: ${value} is above the maximum ${schema.maximum}`);
  if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) out.push(`${path}: ${value} must be above ${schema.exclusiveMinimum}`);
  if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum) out.push(`${path}: ${value} must be below ${schema.exclusiveMaximum}`);
  return out;
}

function validateString(schema, value, path) {
  const out = [];
  if (schema.minLength !== undefined && value.length < schema.minLength) out.push(`${path}: shorter than ${schema.minLength}`);
  if (schema.pattern !== undefined && !new RegExp(schema.pattern, "u").test(value)) out.push(`${path}: ${show(value)} does not match ${schema.pattern}`);
  return out;
}

function validateArray(root, schema, value, path) {
  const out = [];
  if (schema.minItems !== undefined && value.length < schema.minItems) out.push(`${path}: ${value.length} items, at least ${schema.minItems} required`);
  if (schema.maxItems !== undefined && value.length > schema.maxItems) out.push(`${path}: ${value.length} items, at most ${schema.maxItems} allowed`);
  if (schema.uniqueItems && new Set(value.map(show)).size !== value.length) out.push(`${path}: items are not unique`);
  const prefix = schema.prefixItems ?? [];
  value.forEach((item, i) => {
    const sub = i < prefix.length ? prefix[i] : schema.items;
    if (sub === undefined || sub === true) return;
    if (sub === false) out.push(`${path}[${i}]: no item allowed here`);
    else out.push(...validateAt(root, sub, item, `${path}[${i}]`));
  });
  return out;
}

function validateObject(root, schema, value, path) {
  const out = [];
  const props = schema.properties ?? {};
  for (const name of schema.required ?? []) {
    if (!(name in value)) out.push(`${path}: missing required property ${name}`);
  }
  if (schema.minProperties !== undefined && Object.keys(value).length < schema.minProperties) out.push(`${path}: fewer than ${schema.minProperties} properties`);
  for (const [name, item] of Object.entries(value)) {
    const sub = name in props ? props[name] : schema.additionalProperties;
    if (sub === undefined || sub === true) continue;
    if (sub === false) out.push(`${path}.${name}: unknown property`);
    else out.push(...validateAt(root, sub, item, `${path}.${name}`));
  }
  return out;
}

function validateAt(root, schema, value, path) {
  if (schema === true) return [];
  if (schema === false) return [`${path}: not allowed`];
  checkKeywords(schema);
  if (schema.$ref) return validateAt(root, resolveRef(root, schema.$ref), value, path);
  if (schema.type !== undefined) {
    const types = [].concat(schema.type);
    if (!types.some((t) => isType(value, t))) return [`${path}: expected ${types.join(" or ")}, got ${typeOf(value)} ${show(value)}`];
  }
  const out = [];
  if ("const" in schema && !same(value, schema.const)) out.push(`${path}: expected ${show(schema.const)}, got ${show(value)}`);
  if (schema.enum && !schema.enum.some((e) => same(e, value))) out.push(`${path}: ${show(value)} is not one of ${show(schema.enum)}`);
  if (typeof value === "number") out.push(...validateNumber(schema, value, path));
  if (typeof value === "string") out.push(...validateString(schema, value, path));
  if (Array.isArray(value)) out.push(...validateArray(root, schema, value, path));
  if (typeOf(value) === "object") out.push(...validateObject(root, schema, value, path));
  return out;
}

/** Validates value against schema; returns ["<path>: <problem>", ...], empty when valid. */
export function validateSchema(schema, value) {
  return validateAt(schema, schema, value, "$");
}

// ---- consistency ------------------------------------------------------------------------

const TOL = 1e-6;
const round = (v, digits) => Number(v.toFixed(digits)) + 0;

/** Blender Z-up point -> runtime Y-up point: (bx, bz, -by). */
export const toRuntimePoint = (b, digits = 3) => [round(b[0], digits), round(b[2], digits), round(-b[1], digits)];
/** Blender plan direction (x, y) -> runtime plan direction [x, z] = [x, -y]. */
export const toRuntimeDirection = (b, digits = 6) => [round(b[0], digits), round(-b[1], digits)];
/** Runtime yaw of a runtime plan direction: atan2(x, z). */
export const yawOf = (dir, digits = 6) => round(Math.atan2(dir[0], dir[1]), digits);

const close = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= TOL);

function duplicates(ids, what) {
  const seen = new Set();
  return ids.filter((id) => (seen.has(id) ? true : (seen.add(id), false))).map((id) => `duplicate ${what} id ${id}`);
}

/** Cross-field rules the schema cannot express. Assumes the spec already passed the schema. */
export function specConsistency(spec) {
  const out = [];
  const p = spec.coordinates.precision;
  const expect = (path, got, want) => {
    if (!close([].concat(got), [].concat(want))) out.push(`${path}: ${show(got)} is not the converted Blender value ${show(want)}`);
  };
  const b = spec.bounds.blender;
  const r = spec.bounds.runtime;
  expect("bounds.runtime", [r.minX, r.maxX, r.minZ, r.maxZ], [b.x0, b.x1, -b.y1, -b.y0]);
  if (b.x0 >= b.x1 || b.y0 >= b.y1) out.push("bounds.blender: x0 < x1 and y0 < y1 required");
  expect("spawn.runtime", spec.spawn.runtime, toRuntimePoint(spec.spawn.blender, p.point));
  spec.plots.forEach((plot, i) => {
    expect(`plots[${i}].door_runtime`, plot.door_runtime, toRuntimePoint(plot.door_blender, p.point));
    expect(`plots[${i}].outward_runtime`, plot.outward_runtime, toRuntimeDirection(plot.outward_blender, p.direction));
    expect(`plots[${i}].yaw`, plot.yaw, yawOf(toRuntimeDirection(plot.outward_blender, p.direction), p.yaw));
  });
  const plotIds = spec.plots.map((x) => x.id);
  spec.doors.forEach((door, i) => {
    const rt = toRuntimePoint(door.position_blender, p.point);
    const yaw = yawOf(toRuntimeDirection(door.outward_blender, p.direction), p.yaw);
    expect(`doors[${i}].runtime`, [door.runtime.x, door.runtime.z, door.runtime.yaw], [rt[0], rt[2], yaw]);
    if (!plotIds.includes(door.plot_id)) out.push(`doors[${i}].plot_id: ${door.plot_id} is not a spec plot`);
  });
  spec.venues.forEach((venue, i) => {
    expect(`venues[${i}].threshold_runtime`, venue.threshold_runtime, toRuntimePoint(venue.threshold_blender, p.point));
    expect(`venues[${i}].yaw`, venue.yaw, yawOf(toRuntimeDirection(venue.outward_blender, p.direction), p.yaw));
    if (!Object.values(spec.chunks.collections).includes(venue.chunk)) out.push(`venues[${i}].chunk: ${venue.chunk} is not a chunk collection`);
  });
  const chunkNames = Object.values(spec.chunks.collections);
  for (const c of spec.chunks.required) if (!chunkNames.includes(c)) out.push(`chunks.required: ${c} is not a chunk collection`);
  const plotAliases = spec.aliases.filter((a) => a.scope === "plots").map((a) => a.id);
  if (!same(plotAliases, [spec.plot_district])) out.push(`aliases: the plots alias must be exactly plot_district ${spec.plot_district}`);
  if (spec.aliases.some((a) => a.id === spec.id)) out.push(`aliases: an alias repeats the canonical id ${spec.id}`);
  out.push(...duplicates(plotIds, "plot"), ...duplicates(spec.doors.map((d) => d.id), "door"));
  out.push(...duplicates(spec.venues.map((v) => v.id), "venue"), ...duplicates(spec.aliases.map((a) => a.id), "alias"));
  return out;
}

/** Reads, validates and checks a spec file; returns { spec, errors }. */
export function loadSpec(specPath, schemaPath) {
  const spec = JSON.parse(readFileSync(specPath, "utf8"));
  const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
  const schemaErrors = validateSchema(schema, spec);
  return { spec, errors: schemaErrors.length ? schemaErrors : specConsistency(spec) };
}
