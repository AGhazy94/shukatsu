import type {
  AnswerFact,
  AnswerId,
  AnswerSource,
  AnswerValue,
  SavedAnswer,
  UtcDateTime,
} from "@shukatsu/shared/domain";
import { normaliseQuestion } from "@shukatsu/shared/rules/answers";
import type { Reader, Row, Writer } from "@/lib/db/database";
import { newId } from "@/lib/ids";
import { fromJson } from "@/lib/json";

function toSource(row: Row): AnswerSource {
  if (row.same_as) return { kind: "same_question", answerId: row.same_as as AnswerId };
  if (row.facts) return { kind: "from_facts", facts: fromJson<AnswerFact[]>(row.facts) };
  return { kind: "user" };
}

function toAnswer(row: Row): SavedAnswer {
  return {
    id: row.id as AnswerId,
    question: String(row.question),
    answer: fromJson<AnswerValue>(row.answer),
    source: toSource(row),
    createdAt: row.created_at as UtcDateTime,
    updatedAt: row.updated_at as UtcDateTime,
  };
}

export function listAnswers(r: Reader): SavedAnswer[] {
  return r.all("SELECT * FROM answers ORDER BY created_at, id").map(toAnswer);
}

export function findAnswerById(r: Reader, id: AnswerId): SavedAnswer | null {
  const row = r.get("SELECT * FROM answers WHERE id = ?", id);
  return row ? toAnswer(row) : null;
}

/** The answer that would fill this exact question on this field kind. */
export function findSameQuestion(r: Reader, question: string, answer: AnswerValue): SavedAnswer | null {
  const row = r.get(
    "SELECT * FROM answers WHERE question_norm = ? AND field_kind = ?",
    normaliseQuestion(question),
    answer.kind,
  );
  return row ? toAnswer(row) : null;
}

/** Whether the user gave the answer to any of these form questions at or after `since`. A wording the AI matched counts only when the user gave its original then, an answer it worked out never. */
export function answeredSince(r: Reader, questions: readonly string[], since: UtcDateTime): boolean {
  const saved = r.all(
    "SELECT a.question_norm FROM answers a JOIN answers o ON o.id = COALESCE(a.same_as, a.id) WHERE o.facts IS NULL AND o.updated_at >= ?",
    since,
  );
  const norms = new Set(saved.map((a) => a.question_norm));
  return questions.some((q) => norms.has(normaliseQuestion(q)));
}

/** The answers the AI matched or worked out in this time, oldest first. */
export function answersByAi(r: Reader, from: UtcDateTime, to: UtcDateTime): SavedAnswer[] {
  return r
    .all(
      "SELECT * FROM answers WHERE (same_as IS NOT NULL OR facts IS NOT NULL) AND created_at BETWEEN ? AND ? ORDER BY created_at, id",
      from,
      to,
    )
    .map(toAnswer);
}

export function insertAnswer(
  w: Writer,
  question: string,
  answer: AnswerValue,
  source: AnswerSource,
  now: UtcDateTime,
): SavedAnswer {
  const id = newId("ans") as AnswerId;
  w.run(
    "INSERT INTO answers (id, field_kind, question, question_norm, answer, same_as, facts, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    answer.kind,
    question,
    normaliseQuestion(question),
    JSON.stringify(answer),
    source.kind === "same_question" ? source.answerId : null,
    source.kind === "from_facts" ? JSON.stringify(source.facts) : null,
    now,
    now,
  );
  return { id, question, answer, source, createdAt: now, updatedAt: now };
}

/** Deletes the answers worked out from this one: what they quote is gone. */
const deleteWorkedOutFrom = (w: Writer, id: AnswerId) =>
  w.run(
    "DELETE FROM answers WHERE id IN (SELECT a.id FROM answers a, json_each(a.facts) f WHERE json_extract(f.value, '$.where.answerId') = ?)",
    id,
  );

/** The user's new answer, theirs whatever the source was. Its other wordings follow it, unless the question changed too or the wording now has an answer of its own. */
export function replaceAnswer(w: Writer, old: SavedAnswer, question: string, answer: AnswerValue, now: UtcDateTime) {
  const norm = normaliseQuestion(question);
  const value = JSON.stringify(answer);
  deleteWorkedOutFrom(w, old.id);
  if (normaliseQuestion(old.question) !== norm) w.run("DELETE FROM answers WHERE same_as = ?", old.id);
  w.run(
    "UPDATE answers SET field_kind = ?, question = ?, question_norm = ?, answer = ?, same_as = NULL, facts = NULL, updated_at = ? WHERE id = ?",
    answer.kind,
    question,
    norm,
    value,
    now,
    old.id,
  );
  w.run(
    "DELETE FROM answers AS a WHERE a.same_as = ? AND EXISTS (SELECT 1 FROM answers b WHERE b.id <> a.id AND b.question_norm = a.question_norm AND b.field_kind = ?)",
    old.id,
    answer.kind,
  );
  w.run(
    "UPDATE answers SET field_kind = ?, answer = ?, updated_at = ? WHERE same_as = ?",
    answer.kind,
    value,
    now,
    old.id,
  );
  return findAnswerById(w, old.id) as SavedAnswer;
}

/** Deletes an answer with its other wordings and what was worked out from it; false when no answer has this id. */
export function deleteAnswer(w: Writer, id: AnswerId): boolean {
  deleteWorkedOutFrom(w, id);
  return w.run("DELETE FROM answers WHERE id = ?", id).changes > 0;
}
