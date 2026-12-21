import { describe, expect, it } from "vitest";
import type { AnswerId, SavedAnswer, UtcDateTime } from "../domain";
import { anyText, forAll, latinWord, type Rng, randomCase, widthForms } from "../testing/generate";
import { asksForSignature, findExactAnswer, normaliseQuestion } from "./answers";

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

describe("asksForSignature, generated", () => {
  const SIGN_WORDS = /sign|attest|certif|declar|affirm|initial|swear|sworn/;
  const filler = (r: Rng, max: number) =>
    words(r, 0, max)
      .filter((w) => !SIGN_WORDS.test(w))
      .join(" ");
  const ASKS = [
    "type your full name to sign the statement above",
    "sign here by typing your name",
    "signature",
    "electronic signature",
    "e-signature (type your full legal name)",
    "your signature",
    "please sign below",
    "signed by",
    "initials",
    "type your initials to confirm",
    "i attest that the above is true",
    "i certify that the information provided is accurate",
    "applicant declaration: type your name",
    "i hereby declare that all answers are my own",
    "i affirm the statement above",
    "sworn statement",
    "التوقيع",
    "اكتب اسمك للتوقيع",
    "إقرار المتقدم",
  ];
  const PLAIN = [
    "full name",
    "first name",
    "last name",
    "legal name",
    "preferred name",
    "email address",
    "phone number",
    "city",
    "how did you hear about us",
    "are you willing to relocate",
    "do you have an aws certification",
    "are you aws certified",
    "الاسم الكامل",
  ];
  const DECOYS = [
    "sign in",
    "sign up",
    "sign-in",
    "signed in",
    "sign on bonus",
    "sign-on bonus",
    "signing bonus",
    "design",
    "designer",
    "signal",
    "assignment",
    "consignment",
    "resignation date",
    "significant",
  ];

  it("catches every way a form asks the applicant to sign or attest, however shown", () => {
    forAll(
      (r) => asShown(r, `${filler(r, 2)} ${r.pick(ASKS)} ${filler(r, 3)}`.trim()),
      (question) => expect(asksForSignature(question)).toBe(true),
    );
  });

  it("leaves plain identity and form questions alone, with sign-in, bonus and design words around them", () => {
    forAll(
      (r) => asShown(r, `${r.pick(PLAIN)} ${r.chance(0.6) ? r.pick(DECOYS) : ""} ${filler(r, 3)}`.trim()),
      (question) => expect(asksForSignature(question)).toBe(false),
    );
  });

  it("reads the normalised question: normalising first changes nothing", () => {
    forAll(
      (r) =>
        r.chance(0.3)
          ? anyText(r)
          : asShown(r, `${filler(r, 2)} ${r.pick([...ASKS, ...PLAIN, ...DECOYS])} ${filler(r, 2)}`.trim()),
      (question) => expect(asksForSignature(normaliseQuestion(question))).toBe(asksForSignature(question)),
    );
  });
});
