import type { AnswerFact, SavedAnswer } from "@shukatsu/shared/domain";
import { asksForSignature, clearlyDiffers, numbersIn, typedFactTopic } from "@shukatsu/shared/rules/answers";
import { normaliseForMatch } from "@shukatsu/shared/rules/text";
import type { ToolInput, ToolOutcome } from "@shukatsu/shared/tools";
import type { DataFolder } from "@/lib/data-folder";
import type { Database, Reader, Writer } from "@/lib/db/database";
import { refuseFailingTexts } from "@/lib/text-rules";
import { findAnswerById, findSameQuestion, insertAnswer, replaceAnswer } from "@/modules/answers/answers.service";
import { resumeText } from "@/modules/cv/cv.service";
import { readProfile } from "@/modules/profile/profile.service";
import { answerText, factHolds } from "./answer-facts";

type Input = ToolInput<"save_answer">;
type Outcome = ToolOutcome<"save_answer">;
type Refusal = Extract<Outcome, { error: unknown }>;

export const skillNames = (r: Reader) => readProfile(r).facts.skills.items.map((skill) => skill.name);

/** Whether a saved answer may be given to this question as the same one in other words. */
export const mayBeSameQuestion = (question: string, saved: SavedAnswer, skills: readonly string[]) =>
  !asksForSignature(saved.question) && !clearlyDiffers(question, saved.question, skills);

const notFound = (what: "answer" | "resume_file", id: string): Refusal => ({
  error: {
    code: "not_found",
    message: what === "answer" ? "No saved answer has this id." : "No kept CV has this id.",
    what,
    id,
  },
});

const alreadySaved = (existing: SavedAnswer): Refusal => ({
  error: { code: "already_saved", message: "This question already has a saved answer.", existing },
});

const originalOf = (r: Reader, answer: SavedAnswer) =>
  answer.source.kind === "same_question" ? (findAnswerById(r, answer.source.answerId) ?? answer) : answer;

/** Copies the saved answer to this other wording of its question. */
function matchWording(
  w: Writer,
  question: string,
  sourceId: SavedAnswer["id"],
  now: SavedAnswer["createdAt"],
): Outcome {
  const named = findAnswerById(w, sourceId);
  if (!named) return notFound("answer", sourceId);
  const original = originalOf(w, named);
  if (!mayBeSameQuestion(question, original, skillNames(w)))
    return {
      error: {
        code: "different_question",
        message: "This is not the saved question in other words. Look for a fact that settles it, or ask the user.",
        existing: original,
      },
    };
  const same = findSameQuestion(w, question, original.answer);
  if (same) return alreadySaved(same);
  const source = { kind: "same_question", answerId: original.id } as const;
  return {
    result: { kind: "saved", answer: insertAnswer(w, question, original.answer, source, now), replaced: false },
  };
}

/** The facts with each named answer's original, or the first one that does not hold. */
function checkFacts(
  r: Reader,
  facts: readonly AnswerFact[],
  answer: string,
  cvTexts: ReadonlyMap<string, string | null>,
): { facts: AnswerFact[] } | Refusal {
  const checked: AnswerFact[] = [];
  const saysYes = normaliseForMatch(answer) === "yes";
  for (const fact of facts) {
    const { where } = fact;
    const named = where.kind === "answer" ? findAnswerById(r, where.answerId) : null;
    if (where.kind === "answer" && !named) return notFound("answer", where.answerId);
    if (where.kind === "resume_file" && !cvTexts.has(where.id)) return notFound("resume_file", where.id);
    const original = named && originalOf(r, named);
    const workedOut = original?.source.kind === "from_facts";
    const cvText = where.kind === "resume_file" ? (cvTexts.get(where.id) ?? "") : "";
    if (workedOut || !factHolds(r, fact, { ...(named && { answer: named }), cvText, saysYes }))
      return {
        error: {
          code: "quote_not_found",
          message: workedOut
            ? "That answer was worked out, not given by the user. Quote the fact it came from."
            : "This quote is not in the place named. Copy the user's own words from it exactly, or ask the user.",
          fact,
        },
      };
    checked.push(original ? { ...fact, where: { kind: "answer", answerId: original.id } } : fact);
  }
  const quoted = new Set(facts.flatMap((fact) => numbersIn(fact.quote)));
  const number = numbersIn(answer).find((n) => !quoted.has(n));
  if (number !== undefined)
    return {
      error: {
        code: "number_not_quoted",
        message: `The answer says ${number}, and no quote holds that number. Quote the fact that does, or ask the user.`,
        number,
      },
    };
  return { facts: checked };
}

/** Stores an answer: the user's own, a saved one copied to another wording, or one worked out from quoted facts. */
export async function saveAnswer(db: Database, folder: DataFolder, input: Input): Promise<Outcome> {
  const { question, answer, source, onExisting } = input;
  const refused =
    answer?.kind === "short_text" || answer?.kind === "long_text"
      ? refuseFailingTexts([{ field: "answer", text: answer.text }])
      : null;
  if (refused) return refused;
  const cvTexts = new Map<string, string | null>();
  if (source.kind === "from_facts")
    for (const { where } of source.facts)
      if (where.kind === "resume_file" && !cvTexts.has(where.id)) {
        const text = await resumeText(db, folder.resumes, where.id);
        if (text !== undefined) cvTexts.set(where.id, text);
      }
  return db.write((w): Outcome => {
    const typed = typedFactTopic(question);
    if (typed.kind === "typed")
      return {
        error: {
          code: "typed_fact_question",
          message: "This question asks for a typed profile fact; save it with save_profile or save_rules.",
          topic: typed.topic,
        },
      };
    if (source.kind !== "user" && asksForSignature(question))
      return {
        error: {
          code: "signature_question",
          message: "This question asks the user to sign or declare something. Only they answer it: ask them.",
        },
      };
    const now = db.now();
    if (source.kind === "same_question" || !answer)
      return matchWording(w, question, (source as { answerId: SavedAnswer["id"] }).answerId, now);
    const same = findSameQuestion(w, question, answer);
    if (onExisting.kind === "fail") {
      if (same) return alreadySaved(same);
      if (source.kind === "user")
        return { result: { kind: "saved", answer: insertAnswer(w, question, answer, source, now), replaced: false } };
      const checked = checkFacts(w, source.facts, answerText(answer), cvTexts);
      if ("error" in checked) return checked;
      const from = { kind: "from_facts", facts: checked.facts } as const;
      return { result: { kind: "saved", answer: insertAnswer(w, question, answer, from, now), replaced: false } };
    }
    const target = findAnswerById(w, onExisting.answerId);
    if (!target) return notFound("answer", onExisting.answerId);
    if (same && same.id !== target.id) return alreadySaved(same);
    return { result: { kind: "saved", answer: replaceAnswer(w, target, question, answer, now), replaced: true } };
  });
}
