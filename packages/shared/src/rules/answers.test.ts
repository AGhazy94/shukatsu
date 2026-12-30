import { describe, expect, it } from "vitest";
import type { AnswerId, AnswerValue, SavedAnswer, UtcDateTime } from "../domain";
import {
  answerCandidates,
  answerFitsField,
  clearlyDiffers,
  findExactAnswer,
  findSkill,
  normaliseQuestion,
  numbersIn,
  payAsked,
  typedFactTopic,
} from "./answers";
import { DISTRACTORS, REWORDED } from "./answers.fixtures";

const at = "2026-12-20T00:00:00.000Z" as UtcDateTime;
const saved = (id: string, question: string, answer: AnswerValue): SavedAnswer => ({
  id: `ans_${id}` as AnswerId,
  question,
  answer,
  source: { kind: "user" },
  createdAt: at,
  updatedAt: at,
});
const relocate = saved("relocate1", "Are you willing to relocate?", { kind: "yes_no", yes: true });
const hear = saved("hearabout", "How did you hear about us?", { kind: "single_choice", option: "LinkedIn" });
const remoteOk = saved("remote001", "Are you willing to work remotely?", { kind: "yes_no", yes: true });
const bank = [relocate, hear, remoteOk];

describe("payAsked", () => {
  it.each([
    ["Current Salary", "current"],
    ["What is your current net salary in EGP?", "current"],
    ["What is your current total monthly salary (SAR)?", "current"],
    ["Last drawn salary", "current"],
    ["كم الراتب الحالي؟", "current"],
    ["Expected monthly salary (AED)", "wanted"],
    ["What are your salary expectations?", "wanted"],
    ["Hourly rate in USD", "wanted"],
    ["What is your current and expected salary?", "both"],
  ])("reads %j as %s", (question, asked) => {
    expect(payAsked(question)).toBe(asked);
  });
});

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

  it("keeps an amount the question starts with", () => {
    expect(normaliseQuestion("3-5 years with React?")).toBe("3 5 years with react");
    expect(normaliseQuestion("2.5 years with React?")).toBe("2 5 years with react");
    expect(normaliseQuestion("4. 5 years with React?")).toBe("5 years with react");
  });
});

describe("typedFactTopic", () => {
  it.each([
    ["What is your expected salary in AED?", "pay"],
    ["Current monthly compensation", "pay"],
    ["What is your hourly rate?", "pay"],
    ["Your expected rate", "pay"],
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
    "How would you rate your English?",
    "WhatsApp number",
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

  it("puts the right saved question in the top five for nearly every rewording", () => {
    const questions = [...REWORDED.map(([question]) => question), ...DISTRACTORS];
    const all = questions.map((question, i) => saved(`q${i}`, question, { kind: "yes_no", yes: true }));
    const places = REWORDED.map(([, asked], i) =>
      answerCandidates(all, asked, 5).findIndex((c) => c.answer.id === `ans_q${i}`),
    );
    expect(places.filter((place) => place >= 0).length).toBeGreaterThanOrEqual(47);
    expect(places.filter((place) => place === 0).length).toBeGreaterThanOrEqual(39);
  });

  it("finds an original through a wording matched to it, and returns the original once", () => {
    const wording: SavedAnswer = {
      ...saved("wording01", "Could you move to another city?", { kind: "yes_no", yes: true }),
      source: { kind: "same_question", answerId: relocate.id },
    };
    const found = answerCandidates([...bank, wording], "Would you move city?", 5);
    expect(found.map((c) => c.answer.id)).toEqual(["ans_relocate1"]);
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

describe("numbersIn", () => {
  it.each([
    ["a team of three", [3]],
    ["3+ years", [3]],
    ["10,000 users", [10000]],
    ["10 000 users", [10000]],
    ["5k users", [5000]],
    ["2.5 years", [2.5]],
    ["twenty-five people", [25]],
    ["two hundred people", [200]],
    ["3 to 5", [3, 5]],
    ["your 1st job", [1]],
    ["فريق من ثلاثة", [3]],
    ["٥ سنوات", [5]],
    ["one of our offices", []],
    ["the office", []],
  ])("%s", (text, numbers) => expect(numbersIn(text)).toEqual(numbers));
});

describe("clearlyDiffers", () => {
  it.each([
    ["Have you led a team of three?", "Have you led a team of ten?"],
    ["Do you have 3+ years as a lead?", "Do you have 5+ years as a lead?"],
    ["Have you led a team?", "Have you led a team of 10 or more?"],
    ["Can you travel?", "Can you not travel?"],
    ["Can you work with supervision?", "Can you work without supervision?"],
    ["Do you smoke?", "Don’t you smoke?"],
    ["Are you able to travel?", "Are you unable to travel?"],
    ["Are you still in a notice period?", "Are you no longer in a notice period?"],
    ["هل يمكنك السفر؟", "هل لا يمكنك السفر؟"],
    ["العمل مع إشراف", "العمل بدون إشراف"],
    ["Have you used Next.js?", "Have you used Vue.js?"],
    ["Have you used C++?", "Have you used C#?"],
    ["Have you used AWS?", "Have you used GCP?"],
    ["Do you have experience with React?", "Do you have experience with Angular?"],
    ["Would you move to Dubai?", "Would you move to Riyadh?"],
  ])("%s | %s", (a, b) => expect(clearlyDiffers(a, b)).toBe(true));

  it.each([
    ["Are you willing to relocate?", "Would you be open to relocation?"],
    ["How did you hear about us?", "How did you hear about BrightWave?"],
    ["Do you hold a driving licence?", "Do you hold a driving licence? (Yes/No)"],
    ["Can you travel?", "Please say whether or not you can travel"],
    ["2. Have you used React.js?", "7) Did you use React?"],
    ["Have you led 3 people?", "Did you lead three people?"],
    ["Have You Used Docker At Work?", "Did you use Docker?"],
  ])("%s ~ %s", (a, b) => expect(clearlyDiffers(a, b)).toBe(false));

  it("knows a skill written in lower case from the profile's skill names", () => {
    const [a, b] = ["do you know react", "do you know spring boot"];
    expect(clearlyDiffers(a, b)).toBe(false);
    expect(clearlyDiffers(a, b, ["React", "Spring Boot"])).toBe(true);
  });
});

describe("findSkill", () => {
  const skills = ["Frontend development", "LLM", "React", "Angular", "C", "JavaScript"].map((name) => ({ name }));
  it.each([
    ["Front-End Development", "Frontend development"],
    ["Large Language Models (LLM)", "LLM"],
    ["React.js", "React"],
    ["React.js?", "React"],
    ["javascript", "JavaScript"],
  ])("%s is %s", (asked, name) => expect(findSkill(skills, asked)?.name).toBe(name));

  it.each(["React Native", "React (Native)", "JavaScript (React)", "Angular.js", "C++", "C#", "Java", "Vue"])(
    "never takes another skill for %s",
    (asked) => expect(findSkill(skills, asked)).toBeNull(),
  );
});
