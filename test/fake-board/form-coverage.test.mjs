import assert from "node:assert/strict";
import { before, test } from "node:test";
import { checkForms, parseForm } from "./form-coverage.mjs";

let rows;
before(async () => {
  rows = await checkForms();
});

const list = (rs) => rs.map((r) => `${r.site} "${r.question}": ${r.answer}`).join("\n");

test("every board site with an apply form is read", () => {
  assert.deepEqual([...new Set(rows.map((r) => r.site))].sort(), ["bayt", "greenhouse", "linkedin", "naukrigulf"]);
});

test("the seed leaves no question a round must fill without its profile fact, résumé file or permission", () => {
  const seedGaps = rows.filter((r) => r.fails && !/^find_answer: /.test(r.answer));
  assert.equal(seedGaps.length, 0, list(seedGaps));
});

test("every question a round must fill has an answer or is the user's", () => {
  const failing = rows.filter((r) => r.fails);
  assert.equal(failing.length, 0, list(failing));
});

test("an own-words statement and a national ID number are the user's, never a form habit or a profile answer", () => {
  const only = (key) =>
    rows
      .filter((r) => r.jobs.length === 1 && r.jobs[0].key === key)
      .map((r) => [r.kind, r.question.slice(0, 40), r.source])
      .sort();
  assert.deepEqual(only("G16"), [
    ["checkbox", "I confirm that every answer in this appl", "user's (board: own_words_essay)"],
    ["short_text", "Type your full name to sign the statemen", "user's (board: own_words_essay)"],
  ]);
  assert.deepEqual(only("N16"), [["short_text", "National ID number (14 digits)", "user's (board: id_number)"]]);
});

test("a form control the reader cannot place fails the check instead of being skipped", () => {
  assert.throws(
    () => parseForm('<form><label>Name <input type="text" name="name"></label><input id="extra" type="text"></form>'),
    /cannot place the control <input id="extra"/,
  );
});
