import type { AnswerFact, AnswerValue, SavedAnswer } from "@shukatsu/shared/domain";
import { normaliseForMatch, phraseAt } from "@shukatsu/shared/rules/text";
import type { Reader, Writer } from "@/lib/db/database";
import { deleteAnswer, listAnswers } from "@/modules/answers/answers.service";
import { readProfile, readRules } from "@/modules/profile/profile.service";

/** A run of text in reading order. `given` is false for what the user did not write: a form's question, a field's name. */
type Piece = { text: string; given: boolean };

/** What an answer says, as text. */
export function answerText(answer: AnswerValue): string {
  switch (answer.kind) {
    case "short_text":
    case "long_text":
      return answer.text;
    case "yes_no":
      return answer.yes ? "Yes" : "No";
    case "number":
      return String(answer.value);
    case "single_choice":
      return answer.option;
    case "multi_choice":
      return answer.options.join(", ");
    case "date":
      return answer.date;
  }
}

/** The quote as whole words in a row, at least one of them given by the user. */
function holds(pieces: readonly Piece[], quote: string): boolean {
  const wanted = normaliseForMatch(quote);
  if (wanted.length < 2) return false;
  const words = pieces.flatMap(({ text, given }) =>
    normaliseForMatch(text)
      .split(" ")
      .filter(Boolean)
      .map((word) => ({ word, given })),
  );
  const length = wanted.split(" ").length;
  return phraseAt(
    words.map((w) => w.word),
    wanted,
  ).some((start) => words.slice(start, start + length).some((w) => w.given));
}

const isScalar = (value: unknown) => value !== null && typeof value !== "object";

/** A profile part two ways: every field name and value in order, and each record's own values alone ("Arabic native"). */
function profilePieces(part: unknown): Piece[][] {
  const whole: Piece[] = [];
  const records: Piece[][] = [];
  const visit = (value: unknown, given: boolean) => {
    if (Array.isArray(value)) for (const item of value) visit(item, given);
    else if (value && typeof value === "object") {
      const entries = Object.entries(value);
      records.push(
        entries.flatMap(([key, v]) =>
          isScalar(v) && key !== "id" && key !== "state" ? [{ text: String(v), given: true }] : [],
        ),
      );
      for (const [key, v] of entries) {
        whole.push({ text: key, given: false });
        // An id and "unanswered" are Shukatsu's own words.
        visit(v, given && key !== "id" && key !== "state");
      }
    } else if (value !== null && value !== undefined) whole.push({ text: String(value), given });
  };
  visit(part, true);
  return [whole, ...records];
}

/** Whether a fact's quote is in the profile section, the rules or the saved answer it names. A CV's text is read by the caller. A claim the user always answers No to never holds up a yes. */
export function factHolds(
  r: Reader,
  { where, quote }: AnswerFact,
  source: { answer?: SavedAnswer; cvText?: string; saysYes?: boolean },
): boolean {
  if (where.kind === "resume_file") return holds([{ text: source.cvText ?? "", given: true }], quote);
  if (where.kind === "answer")
    return (
      source.answer !== undefined &&
      holds(
        [
          { text: source.answer.question, given: false },
          { text: answerText(source.answer.answer), given: true },
        ],
        quote,
      )
    );
  const rules = where.part === "rules" ? readRules(r) : null;
  const { facts } = readProfile(r);
  if (source.saysYes) facts.skills.claimsAlwaysNo = [];
  const part = where.part === "rules" ? (rules?.state === "set" ? rules.rules : null) : facts[where.part];
  return profilePieces(part).some((pieces) => holds(pieces, quote));
}

/** Deletes the worked-out answers whose profile or rules quote is no longer there, after either changed. */
export function dropDeadAnswers(w: Writer) {
  for (const { id, source } of listAnswers(w)) {
    if (source.kind !== "from_facts") continue;
    if (source.facts.some((fact) => fact.where.kind === "profile" && !factHolds(w, fact, {}))) deleteAnswer(w, id);
  }
}
