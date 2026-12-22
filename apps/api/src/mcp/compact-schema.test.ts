import { toJsonSchemaCompat } from "@modelcontextprotocol/sdk/server/zod-json-schema-compat.js";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";
import { SYNTHETIC_PROFILES } from "@shukatsu/shared/testing/profiles";
import { firstRulesInput, sampleRules } from "@shukatsu/shared/testing/rules";
import { tools } from "@shukatsu/shared/tools";
import { describe, expect, it } from "vitest";
import { SERVED_TOOLS } from "@/services";
import { job } from "../../test/round-fixtures";
import { compactSchema, type JsonSchema } from "./compact-schema";

const full = (name: (typeof SERVED_TOOLS)[number]) =>
  toJsonSchemaCompat(tools[name].input as never, { strictUnions: true, pipeStrategy: "input" }) as JsonSchema;

const facts = SYNTHETIC_PROFILES[0]?.facts;
const samples: [(typeof SERVED_TOOLS)[number], Record<string, unknown>][] = [
  ["save_rules", firstRulesInput(sampleRules())],
  ["save_profile", { baseRevision: 1, sections: [{ section: "identity", value: facts?.identity }], confirm: [] }],
  ["save_profile", { baseRevision: 1, sections: [{ section: "skills", value: facts?.skills }], confirm: ["skills"] }],
  ["claim_application", { origin: { kind: "elsewhere" }, job: job(["https://a.example/1"]), resolvedAsks: [] }],
];

/** Every copy of `value` with one leaf replaced or one key removed. */
function mutants(value: unknown): unknown[] {
  if (Array.isArray(value))
    return value.flatMap((item, i) => mutants(item).map((m) => value.map((v, j) => (j === i ? m : v))));
  if (value === null || typeof value !== "object") return ["zz-not-allowed", 7.5, null];
  return Object.entries(value).flatMap(([key, item]) => {
    const { [key]: _gone, ...rest } = value as Record<string, unknown>;
    return [rest, ...mutants(item).map((m) => ({ ...value, [key]: m }))];
  });
}

describe("compactSchema", () => {
  it("accepts and refuses the same inputs as the full schema, format spelling aside", () => {
    const ajv = new AjvJsonSchemaValidator();
    for (const [name, sample] of samples) {
      const fullCheck = ajv.getValidator(full(name) as never);
      const compactCheck = ajv.getValidator(compactSchema(full(name)) as never);
      expect(fullCheck(sample).valid, name).toBe(true);
      const all = [sample, ...mutants(sample)];
      expect(all.length).toBeGreaterThan(50);
      for (const input of all)
        expect(compactCheck(input).valid, `${name}: ${JSON.stringify(input).slice(0, 300)}`).toBe(
          fullCheck(input).valid,
        );
    }
  });

  it("changes nothing the second time", () => {
    for (const name of SERVED_TOOLS) {
      const once = compactSchema(full(name));
      expect(compactSchema(once)).toEqual(once);
    }
  });

  it("joins choices that differ only in one fixed word", () => {
    const choice = (state: string) => ({
      type: "object",
      properties: { state: { type: "string", const: state } },
      required: ["state"],
    });
    expect(compactSchema({ oneOf: [choice("a"), choice("b")] })).toEqual({
      type: "object",
      properties: { state: { type: "string", enum: ["a", "b"] } },
      required: ["state"],
    });
  });
});
