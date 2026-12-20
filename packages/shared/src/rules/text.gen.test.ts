import { describe, expect, it } from "vitest";
import {
  ARABIC_WORDS,
  anyText,
  arabicVariant,
  embedded,
  forAll,
  latinWord,
  wordsAndRendering,
} from "../testing/generate";
import { containsWholeWords, normaliseForMatch } from "./text";

describe("normaliseForMatch, generated", () => {
  it("is idempotent on any text", () => {
    forAll(anyText, (text) => {
      const once = normaliseForMatch(text);
      expect(normaliseForMatch(once)).toBe(once);
    });
  });

  it("gives one value for random case, punctuation, whitespace, width forms and Arabic spellings", () => {
    forAll(wordsAndRendering, ({ plain, rendered }) => {
      expect(normaliseForMatch(rendered)).toBe(normaliseForMatch(plain));
    });
  });
});

describe("containsWholeWords, generated", () => {
  it("never matches a word embedded in a longer word", () => {
    forAll(embedded, ({ wanted, text }) => {
      expect(containsWholeWords(normaliseForMatch(text), normaliseForMatch(wanted))).toBe(false);
    });
  });

  it("matches a rendered phrase inside other words", () => {
    forAll(
      (r) => ({
        ...wordsAndRendering(r),
        before: r.chance(0.5) ? latinWord(r) : "",
        after: r.chance(0.5) ? latinWord(r) : "",
      }),
      ({ plain, rendered, before, after }) => {
        const text = normaliseForMatch(`${before} ${rendered} ${after}`);
        expect(containsWholeWords(text, normaliseForMatch(plain))).toBe(true);
      },
    );
  });

  it("matches an Arabic word with or without the article, and with و ف ب ك ل fused to the article", () => {
    forAll(
      (r) => {
        const word = r.pick(ARABIC_WORDS);
        const entry = r.chance(0.5) ? `ال${word}` : word;
        const written = r.pick(["", "ال", "وال", "فال", "بال", "كال", "لل"]) + word;
        return { entry, text: `${latinWord(r)} ${arabicVariant(r, written)} ${latinWord(r)}` };
      },
      ({ entry, text }) => {
        expect(containsWholeWords(normaliseForMatch(text), normaliseForMatch(entry))).toBe(true);
      },
    );
  });
});
