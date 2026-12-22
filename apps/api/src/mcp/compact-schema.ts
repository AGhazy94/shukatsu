import { isDeepStrictEqual } from "node:util";

export type JsonSchema = { [key: string]: unknown };

const isSchema = (value: unknown): value is JsonSchema =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const fixedWords = (s: unknown): unknown[] | null =>
  isSchema(s) && "const" in s ? [s.const] : isSchema(s) && Array.isArray(s.enum) ? s.enum : null;

/** Two object choices that differ only in the fixed word of one field, as one choice; null when they differ in more. */
function joined(a: JsonSchema, b: JsonSchema): JsonSchema | null {
  const { properties: left, ...restA } = a;
  const { properties: right, ...restB } = b;
  if (!isSchema(left) || !isSchema(right) || !isDeepStrictEqual(restA, restB)) return null;
  const keys = Object.keys(left);
  if (!isDeepStrictEqual(keys, Object.keys(right))) return null;
  const [key, ...more] = keys.filter((k) => !isDeepStrictEqual(left[k], right[k]));
  if (key === undefined || more.length) return null;
  const [one, two] = [fixedWords(left[key]), fixedWords(right[key])];
  if (!one || !two || [...one, ...two].some((word) => typeof word !== "string")) return null;
  return { ...restA, properties: { ...left, [key]: { type: "string", enum: [...one, ...two] } } };
}

function joinChoices(choices: unknown[]): unknown[] {
  const out: unknown[] = [];
  for (const choice of choices) {
    const at = out.findIndex((o) => isSchema(o) && isSchema(choice) && joined(o, choice) !== null);
    if (at < 0) out.push(choice);
    else out[at] = joined(out[at] as JsonSchema, choice as JsonSchema);
  }
  return out;
}

const mapValues = (o: JsonSchema, change: (value: unknown) => unknown): JsonSchema =>
  Object.fromEntries(Object.entries(o).map(([key, value]) => [key, change(value)]));

/** The same schema in fewer tokens: every client pays for each tool's schema, and the server checks the full one on every call. */
export function compactSchema(schema: JsonSchema): JsonSchema {
  const walk = (value: unknown): unknown =>
    Array.isArray(value) ? value.map(walk) : isSchema(value) ? compactSchema(value) : value;
  const { $schema: _dialect, properties, ...rest } = schema;
  const out = mapValues(rest, walk);
  // Field names are the caller's own words, so a field called "pattern" or "maximum" is never read as a keyword.
  if (isSchema(properties)) out.properties = mapValues(properties, walk);
  if (typeof out.format === "string") delete out.pattern;
  if (out.maximum === Number.MAX_SAFE_INTEGER) delete out.maximum;
  for (const key of ["oneOf", "anyOf"]) {
    const choices = out[key];
    if (!Array.isArray(choices)) continue;
    const left = joinChoices(choices);
    if (left.length === 1 && Object.keys(out).length === 1) return left[0] as JsonSchema;
    out[key] = left;
  }
  return out;
}
