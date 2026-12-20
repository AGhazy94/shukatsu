import { describe, expect, it } from "vitest";
import type { AnswerId, AnswerValue, SavedAnswer, UtcDateTime } from "../domain";
import { answerCandidates, answerFitsField, findExactAnswer, normaliseQuestion, typedFactTopic } from "./answers";

const at = "2026-12-20T00:00:00.000Z" as UtcDateTime;
const saved = (id: string, question: string, answer: AnswerValue): SavedAnswer => ({
  id: `ans_${id}` as AnswerId,
  question,
  answer,
  createdAt: at,
  updatedAt: at,
});
const relocate = saved("relocate1", "Are you willing to relocate?", { kind: "yes_no", yes: true });
const hear = saved("hearabout", "How did you hear about us?", { kind: "single_choice", option: "LinkedIn" });
const remoteOk = saved("remote001", "Are you willing to work remotely?", { kind: "yes_no", yes: true });
const bank = [relocate, hear, remoteOk];

describe("normaliseQuestion", () => {
  it("drops a question number and trailing marks, and never removes words", () => {
    expect(normaliseQuestion("3. Are you willing to relocate?*")).toBe("are you willing to relocate");
    expect(normaliseQuestion("Q12) Notice period:")).toBe("notice period");
    expect(normaliseQuestion("Do you need sponsorship")).not.toBe(normaliseQuestion("Do you need no sponsorship"));
    expect(normaliseQuestion("with sponsorship")).not.toBe(normaliseQuestion("without sponsorship"));
  });

  it("drops a question number written in full-width digits", () => {
    expect(normaliseQuestion("Ｑ３. Notice period？")).toBe("notice period");
    expect(normaliseQuestion("１2) Notice period")).toBe("notice period");
  });
});

describe("typedFactTopic", () => {
  it.each([
    ["What is your expected salary in AED?", "pay"],
    ["Current monthly compensation", "pay"],
    ["How many years of experience do you have with React?", "skill_years"],
    ["Years of React experience", "skill_years"],
    ["Total years of professional experience", "total_years"],
    ["Are you legally authorised to work in the UAE?", "work_rights"],
    ["Do you have the right to work in Saudi Arabia?", "work_rights"],
    ["Will you now or in the future require visa sponsorship?", "sponsorship"],
    ["What is your notice period?", "start_date"],
    ["When can you start?", "start_date"],
    ["Phone number", "contact"],
    ["Email address", "contact"],
    ["First Name", "contact"],
    ["Last name", "contact"],
    ["Gender", "contact"],
    ["Current Location", "contact"],
    ["Country of residence", "contact"],
    ["Phone country code", "contact"],
  ])("%s is the typed fact %s", (question, topic) => {
    expect(typedFactTopic(question)).toEqual({ kind: "typed", topic });
  });

  it.each([
    "How did you hear about us?",
    "Why do you want to work here?",
    "Are you willing to relocate?",
    "Company name",
    "Preferred work location",
  ])("%s is not a typed fact", (question) => {
    expect(typedFactTopic(question)).toEqual({ kind: "none" });
  });
});

describe("findExactAnswer", () => {
  it("fills only the same normalised question on the same field kind", () => {
    expect(findExactAnswer(bank, "1. Are you willing to relocate", "yes_no", [])).toEqual({
      kind: "exact",
      answer: relocate,
    });
    expect(findExactAnswer(bank, "Are you willing to relocate?", "short_text", [])).toEqual({ kind: "none" });
    expect(findExactAnswer(bank, "Are you willing to relocate to Riyadh?", "yes_no", [])).toEqual({ kind: "none" });
  });

  it("needs the saved option among the field's options", () => {
    expect(findExactAnswer(bank, "How did you hear about us?", "single_choice", ["linkedin", "Indeed"])).toEqual({
      kind: "exact",
      answer: hear,
    });
    expect(findExactAnswer(bank, "How did you hear about us?", "single_choice", ["Indeed", "Referral"])).toEqual({
      kind: "none",
    });
  });
});

describe("answerCandidates", () => {
  it("returns lookalikes by shared words, most first, ignoring filler words", () => {
    const found = answerCandidates(bank, "Are you willing to relocate to Riyadh?", 5);
    expect(found.map((c) => c.answer.id)).toEqual(["ans_relocate1", "ans_remote001"]);
    expect(found[0]?.sharedWords).toBeGreaterThan(found[1]?.sharedWords ?? 0);
    expect(answerCandidates(bank, "Do you have a driving licence?", 5)).toEqual([]);
    expect(answerCandidates(bank, "Are you willing to relocate?", 1)).toHaveLength(1);
  });
});

describe("answerFitsField", () => {
  it("checks the kind and, for choices, the options", () => {
    expect(answerFitsField({ kind: "yes_no", yes: true }, "yes_no", [])).toBe(true);
    expect(answerFitsField({ kind: "yes_no", yes: true }, "short_text", [])).toBe(false);
    expect(answerFitsField({ kind: "single_choice", option: "LinkedIn" }, "single_choice", ["LINKEDIN"])).toBe(true);
    expect(answerFitsField({ kind: "multi_choice", options: ["a", "b"] }, "multi_choice", ["a", "c"])).toBe(false);
  });
});
