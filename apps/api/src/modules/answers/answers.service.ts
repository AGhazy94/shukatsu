import type { AnswerId, AnswerValue, SavedAnswer, UtcDateTime } from "@shukatsu/shared/domain";
import { normaliseQuestion } from "@shukatsu/shared/rules/answers";
import type { Reader, Row, Writer } from "@/lib/db/database";
import { newId } from "@/lib/ids";
import { fromJson } from "@/lib/json";

function toAnswer(row: Row): SavedAnswer {
  return {
    id: row.id as AnswerId,
    question: String(row.question),
    answer: fromJson<AnswerValue>(row.answer),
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

/** Whether any of these form questions got its stored answer at or after `since`. */
export function answeredSince(r: Reader, questions: readonly string[], since: UtcDateTime): boolean {
  const saved = r.all("SELECT question_norm FROM answers WHERE updated_at >= ?", since);
  const norms = new Set(saved.map((a) => a.question_norm));
  return questions.some((q) => norms.has(normaliseQuestion(q)));
}

export function insertAnswer(w: Writer, question: string, answer: AnswerValue, now: UtcDateTime): SavedAnswer {
  const id = newId("ans") as AnswerId;
  w.run(
    "INSERT INTO answers (id, field_kind, question, question_norm, answer, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    id,
    answer.kind,
    question,
    normaliseQuestion(question),
    JSON.stringify(answer),
    now,
    now,
  );
  return { id, question, answer, createdAt: now, updatedAt: now };
}

export function replaceAnswer(w: Writer, id: AnswerId, question: string, answer: AnswerValue, now: UtcDateTime) {
  w.run(
    "UPDATE answers SET field_kind = ?, question = ?, question_norm = ?, answer = ?, updated_at = ? WHERE id = ?",
    answer.kind,
    question,
    normaliseQuestion(question),
    JSON.stringify(answer),
    now,
    id,
  );
  return findAnswerById(w, id) as SavedAnswer;
}

/** False when no answer has this id. */
export function deleteAnswer(w: Writer, id: AnswerId): boolean {
  return w.run("DELETE FROM answers WHERE id = ?", id).changes > 0;
}
