import { describe, expect, it } from "vitest";
import { WRITING_RULE_IDS } from "../domain";
import { ARABIC_WORDS, arabicVariant, forAll, latinWord, type Rng } from "../testing/generate";
import { checkText, countText, WRITING_RULES } from "./writing";

const WHITESPACE = [" ", "  ", "\t", "\n", "\r\n", "\u00a0", "\u3000", " \n "];
const PUNCTUATION = [",", ".", ";", ":", "!", "?", '"', "'", "(", ")", "…", "·", "؟", "،", "*"];

const word = (r: Rng) => (r.chance(0.6) ? latinWord(r) : arabicVariant(r, r.pick(ARABIC_WORDS)));
const joined = (r: Rng, words: string[]) =>
  (r.chance(0.3) ? r.pick(WHITESPACE) : "") +
  words.map((w, i) => (i ? r.pick(WHITESPACE) : "") + w).join("") +
  (r.chance(0.3) ? r.pick(WHITESPACE) : "");

describe("countText, generated", () => {
  it("gives the same word count however the words are spaced", () => {
    forAll(
      (r) => {
        const words = Array.from({ length: r.int(30) }, () => word(r));
        return { words, a: joined(r, words), b: joined(r, words) };
      },
      ({ words, a, b }) => {
        expect(countText(a).words).toBe(words.length);
        expect(countText(b).words).toBe(words.length);
      },
    );
  });

  it("gives the same word count with punctuation on the words, and counts each added character once", () => {
    forAll(
      (r) => {
        const words = Array.from({ length: 1 + r.int(20) }, () => word(r));
        const punctuated = words.map(
          (w) => (r.chance(0.3) ? r.pick(PUNCTUATION) : "") + w + (r.chance(0.4) ? r.pick(PUNCTUATION) : ""),
        );
        return { plain: words.join(" "), punctuated: punctuated.join(" ") };
      },
      ({ plain, punctuated }) => {
        const a = countText(plain);
        const b = countText(punctuated);
        expect(b.words).toBe(a.words);
        expect(b.characters - a.characters).toBe(punctuated.length - plain.length);
      },
    );
  });

  it("counts characters as the text's UTF-16 length with each CRLF read as one line break", () => {
    forAll(
      (r) =>
        joined(
          r,
          Array.from({ length: r.int(15) }, () => word(r)),
        ),
      (text) => expect(countText(text).characters).toBe(text.replace(/\r\n/g, "\n").length),
    );
  });
});

describe("checkText, generated", () => {
  it("points every hit at its own text, and finds each failing sample where it was put", () => {
    forAll(
      (r) => {
        let text = "";
        const placed: { rule: (typeof WRITING_RULE_IDS)[number]; at: number; length: number }[] = [];
        for (let i = 0; i < 1 + r.int(6); i++) {
          if (r.chance(0.5)) {
            const rule = r.pick(WRITING_RULE_IDS);
            const sample = WRITING_RULES[rule].fail;
            if (text) text += " ";
            placed.push({ rule, at: text.length, length: sample.length });
            text += sample;
          } else {
            text += (text ? r.pick(WHITESPACE) : "") + word(r);
          }
        }
        return { text, placed };
      },
      ({ text, placed }) => {
        const { hits } = checkText({ text, kind: "body", limit: { kind: "none" } });
        for (const hit of hits) expect(text.slice(hit.start, hit.end)).toBe(hit.text);
        for (const p of placed)
          expect(
            hits.some((h) => h.rule === p.rule && h.start >= p.at && h.end <= p.at + p.length),
            `${p.rule} at ${p.at}`,
          ).toBe(true);
      },
    );
  });
});
