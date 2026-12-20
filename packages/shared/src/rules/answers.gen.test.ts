import { describe, expect, it } from "vitest";
import type { AnswerId, SavedAnswer, UtcDateTime } from "../domain";
import { anyText, forAll, latinWord, type Rng, randomCase, widthForms } from "../testing/generate";
import { findExactAnswer, normaliseQuestion } from "./answers";

const SWAPS = [
  ["with sponsorship", "without sponsorship"],
  ["able", "unable"],
  ["willing", "unwilling"],
  ["require", "do not require"],
  ["are", "are not"],
  ["can", "cannot"],
  ["have", "have no"],
  ["eligible", "ineligible"],
  ["authorised", "not authorised"],
  ["full time", "part time"],
  ["before", "after"],
] as const;
const NUMBERING = ["", "1. ", "12) ", "Q3. ", "Q 4) ", "question 5: ", "7 - ", "8– "];
const TRAILING = ["", "?", ":", "*", " ?", "?*", " :*", "? "];

/** The same question as a form shows it: a number before it, marks after it, any case, some full-width letters. */
const asShown = (r: Rng, question: string) =>
  widthForms(r, `${r.pick(NUMBERING)}${randomCase(r, question)}${r.pick(TRAILING)}`);

const words = (r: Rng, min: number, max: number) =>
  Array.from({ length: min + r.int(max - min + 1) }, () => latinWord(r, 3, 8));

const at = "2026-12-20T00:00:00.000Z" as UtcDateTime;
const saved = (question: string): SavedAnswer => ({
  id: "ans_generated" as AnswerId,
  question,
  answer: { kind: "short_text", text: "Yes" },
  createdAt: at,
  updatedAt: at,
});

describe("normaliseQuestion, generated", () => {
  it("is idempotent", () => {
    forAll(
      (r) => (r.chance(0.5) ? anyText(r) : asShown(r, words(r, 1, 6).join(" "))),
      (question) => {
        const once = normaliseQuestion(question);
        expect(normaliseQuestion(once)).toBe(once);
      },
    );
  });
});

describe("findExactAnswer, generated", () => {
  const pair = (r: Rng) => {
    const [a, b] = r.pick(SWAPS);
    const before = words(r, 1, 3).join(" ");
    const after = words(r, 1, 4).join(" ");
    return { a: `${before} ${a} ${after}`, b: `${before} ${b} ${after}` };
  };

  it("finds the saved answer through numbering, trailing marks, case and width", () => {
    forAll(
      (r) => {
        const { a } = pair(r);
        return { saved: asShown(r, a), asked: asShown(r, a) };
      },
      ({ saved: question, asked }) => {
        expect(findExactAnswer([saved(question)], asked, "short_text", []).kind).toBe("exact");
      },
    );
  });

  it('never matches "with" to "without" or a question to its negation', () => {
    forAll(
      (r) => {
        const { a, b } = pair(r);
        return r.chance(0.5)
          ? { saved: asShown(r, a), asked: asShown(r, b) }
          : { saved: asShown(r, b), asked: asShown(r, a) };
      },
      ({ saved: question, asked }) => {
        expect(findExactAnswer([saved(question)], asked, "short_text", []).kind).toBe("none");
      },
    );
  });
});
