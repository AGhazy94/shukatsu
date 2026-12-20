import { describe, expect, it } from "vitest";
import { WRITING_RULE_IDS } from "../domain";
import { BODY_MAX_WORDS, checkText, countText, TITLE_MAX_CHARACTERS, WRITING_RULES } from "./writing";
import { GENERATED_LETTERS } from "./writing.fixtures";

const body = (text: string, limit: Parameters<typeof checkText>[0]["limit"] = { kind: "none" }) =>
  checkText({ text, kind: "body", limit });
const title = (text: string, limit: Parameters<typeof checkText>[0]["limit"] = { kind: "none" }) =>
  checkText({ text, kind: "title", limit });
const wordsOf = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");

describe("countText", () => {
  it("counts words on whitespace and characters as a form's maxlength does", () => {
    expect(countText("  two   words \n")).toEqual({ words: 2, characters: 15 });
    expect(countText("")).toEqual({ words: 0, characters: 0 });
    expect(countText("a\r\nb")).toEqual({ words: 2, characters: 3 });
    expect(countText("😀")).toEqual({ words: 1, characters: 2 });
  });

  it("counts Arabic words and every mark a form counts", () => {
    expect(countText("مرحبا بالعالم")).toEqual({ words: 2, characters: 13 });
    expect(countText("مُحَمَّد")).toEqual({ words: 1, characters: 8 });
  });

  it("does not count a dash or a bullet standing alone as a word", () => {
    expect(countText("Cairo — Dubai").words).toBe(2);
    expect(countText("• Led the move").words).toBe(3);
  });
});

describe("checkText limits", () => {
  it("passes a body under 100 words and fails one at 100", () => {
    expect(BODY_MAX_WORDS).toBe(99);
    expect(body(wordsOf(99))).toMatchObject({ passes: true, maxWords: 99, maxCharacters: null });
    expect(body(wordsOf(100))).toMatchObject({ passes: false, overBy: { words: 1, characters: 0 } });
  });

  it("lets a field's lower limit win, and never a higher one", () => {
    expect(body(wordsOf(60), { kind: "words", max: 50 })).toMatchObject({ passes: false, maxWords: 50 });
    expect(body(wordsOf(99), { kind: "words", max: 300 })).toMatchObject({ passes: true, maxWords: 99 });
    expect(body("a".repeat(201), { kind: "characters", max: 200 })).toMatchObject({
      passes: false,
      maxWords: 99,
      maxCharacters: 200,
      overBy: { words: 0, characters: 1 },
    });
  });

  it("applies the user's letter limit when it is the lowest, beside a field's character limit", () => {
    const letter = (text: string, limit: Parameters<typeof checkText>[0]["limit"], maxLetterWords: number) =>
      checkText({ text, kind: "body", limit, maxLetterWords });
    expect(letter(wordsOf(61), { kind: "none" }, 60)).toMatchObject({
      passes: false,
      maxWords: 60,
      overBy: { words: 1, characters: 0 },
    });
    expect(letter(wordsOf(60), { kind: "none" }, 60)).toMatchObject({ passes: true, maxWords: 60 });
    expect(letter(wordsOf(60), { kind: "words", max: 40 }, 60)).toMatchObject({ passes: false, maxWords: 40 });
    expect(letter(wordsOf(99), { kind: "none" }, 300)).toMatchObject({ passes: true, maxWords: 99 });
    expect(letter(wordsOf(61), { kind: "characters", max: 2000 }, 60)).toMatchObject({
      passes: false,
      maxWords: 60,
      maxCharacters: 2000,
    });
  });

  it("passes a title under 30 characters and prefers one word", () => {
    expect(TITLE_MAX_CHARACTERS).toBe(29);
    expect(title("Engineer")).toMatchObject({ passes: true, oneWord: true, maxCharacters: 29, maxWords: null });
    expect(title("Backend Engineer")).toMatchObject({ passes: true, oneWord: false });
    expect(title("x".repeat(29)).passes).toBe(true);
    expect(title("x".repeat(30))).toMatchObject({ passes: false, overBy: { words: 0, characters: 1 } });
    expect(title("Platform Lead", { kind: "characters", max: 10 })).toMatchObject({ passes: false, maxCharacters: 10 });
    expect(title("Platform Lead", { kind: "words", max: 1 })).toMatchObject({ passes: false, maxWords: 1 });
  });
});

describe("checkText rules table", () => {
  it("has a rule for every id", () => {
    expect(Object.keys(WRITING_RULES).sort()).toEqual([...WRITING_RULE_IDS].sort());
  });

  for (const id of WRITING_RULE_IDS) {
    const rule = WRITING_RULES[id];
    it(`${id}: flags its failing sample where the pattern sits`, () => {
      const hits = body(rule.fail).hits.filter((h) => h.rule === id);
      expect(hits.length).toBeGreaterThan(0);
      for (const hit of hits) expect(rule.fail.slice(hit.start, hit.end)).toBe(hit.text);
      expect(hits[0]?.why).toBe(rule.why);
    });
    it(`${id}: passes its passing sample with no hit of any rule`, () => {
      expect(body(rule.pass)).toMatchObject({ passes: true, hits: [] });
    });
  }

  it("matches whole words only and in any case", () => {
    expect(body("The pivotal step.").hits.map((h) => h.text)).toEqual(["pivotal"]);
    expect(body("PIVOTAL").hits).toHaveLength(1);
    expect(body("The pivotally named file.").hits).toEqual([]);
  });

  it("reads a curly apostrophe like a straight one", () => {
    expect(body("I’m writing to apply for the role.").hits.map((h) => h.rule)).toEqual(["letter_opener"]);
  });

  it("does not flag a date range's en dash", () => {
    expect(body("Jan 2022 – Present").hits).toEqual([]);
  });

  it("returns hits in text order", () => {
    const { hits } = body("Moreover, I leveraged Redis — it was pivotal!");
    expect(hits.map((h) => h.start)).toEqual([...hits.map((h) => h.start)].sort((a, b) => a - b));
    expect(hits.map((h) => h.rule)).toEqual([
      "transition_opener",
      "inflated_verb",
      "long_dash",
      "ai_vocabulary",
      "exclamation",
    ]);
  });
});

describe("known generated-sounding letters", () => {
  for (const [i, { generated, rewrite }] of GENERATED_LETTERS.entries()) {
    it(`letter ${i + 1}: the generated one fails and the hand-written rewrite passes`, () => {
      expect(body(generated).passes).toBe(false);
      const check = body(rewrite);
      expect(check.hits).toEqual([]);
      expect(check.passes).toBe(true);
    });
  }
});
