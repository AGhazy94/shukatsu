import { describe, expect, it } from "vitest";
import { z } from "zod";
import { tools } from "./tools";

/** Every property name and every literal or enum value an input schema accepts, with where it sits. */
function words(schema: unknown, at: string, out: { at: string; word: string }[] = []) {
  if (Array.isArray(schema)) for (const [i, item] of schema.entries()) words(item, `${at}[${i}]`, out);
  else if (schema && typeof schema === "object")
    for (const [key, value] of Object.entries(schema)) {
      if (key === "description") continue;
      if (key === "properties" && value && typeof value === "object")
        for (const name of Object.keys(value)) out.push({ at, word: name });
      if (key === "const" || key === "enum") for (const v of [value].flat()) out.push({ at, word: String(v) });
      words(value, `${at}.${key}`, out);
    }
  return out;
}

const ONE_OFF = /\b(once|one off|this time|just this)\b/;
/** `answerOnce`, `this_time` and `just-this` all read as words. */
const spaced = (word: string) =>
  word
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[^a-z]+/g, " ");

describe("no tool takes a one-off answer", () => {
  it("no input schema has a field or value for 'once' or 'this time'", () => {
    const found = Object.entries(tools).flatMap(([name, tool]) =>
      words(z.toJSONSchema(tool.input, { io: "input", unrepresentable: "any" }), name).filter(({ word }) =>
        ONE_OFF.test(spaced(word)),
      ),
    );
    expect(found).toEqual([]);
  });

  it("the scan sees the answer fields it would have to catch", () => {
    const all = words(z.toJSONSchema(tools.save_answer.input, { io: "input" }), "save_answer").map((w) => w.word);
    expect(all).toEqual(expect.arrayContaining(["question", "answer", "onExisting", "fail", "replace"]));
  });
});
